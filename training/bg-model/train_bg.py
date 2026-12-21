"""Fine-tune BiRefNet-lite (MIT) on P3M-10k (MIT; cite Li et al., ACM MM 2021) for ID photos.

Runs on a free Kaggle GPU (T4 or P100, 16 GB). Steps:
  1. Download P3M-10k from the Hugging Face mirror nobg/P3M-10K and unpack it to small files.
  2. Score the starting model on the test portraits (P3M-500-NP, real faces), photo + ID-style wall.
  3. Train with the BiRefNet matting losses, half of the samples pasted on ID-style walls and
     some cropped to head and shoulders like an ID photo. Saves a checkpoint every 30 min and
     can resume. BatchNorm stays frozen (small batches).
  4. Keep the epoch with the best test score, score it on all 500 test portraits, export
     birefnet_ft.onnx for the browser and write results.jpg.
Everything goes to OUT (/kaggle/working on Kaggle).

Settings come from environment variables: HOURS (training time, default 8), BATCH (2), RES (1024),
EVAL_N (test portraits scored after each epoch, 100), SMOKE=1 for a tiny CPU run.
"""
import os, io, sys, time, json, math, random, glob
import numpy as np
import torch, torch.nn as nn, torch.nn.functional as F
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from evalset import evaluate, estimate_fg, id_wall, blur  # noqa: E402
from export_onnx import load as load_model  # noqa: E402

SMOKE = os.environ.get('SMOKE') == '1'
OUT = os.environ.get('OUT', '/kaggle/working' if os.path.isdir('/kaggle/working') else os.path.join(HERE, 'out'))
DATA = os.environ.get('DATA', '/tmp/p3m-data' if os.path.isdir('/kaggle') else os.path.join(HERE, 'data'))
HOURS = float(os.environ.get('HOURS', '0.02' if SMOKE else '8'))
BATCH = int(os.environ.get('BATCH', '1' if SMOKE else '2'))
RES = int(os.environ.get('RES', '256' if SMOKE else '1024'))
EVAL_N = int(os.environ.get('EVAL_N', '2' if SMOKE else '100'))
EVAL_EVERY = int(os.environ.get('EVAL_EVERY', '2' if SMOKE else '1500'))  # steps between test scores
WARMUP = int(os.environ.get('WARMUP', '1' if SMOKE else '500'))  # steps of slowly rising learning rate
LR = float(os.environ.get('LR', '3e-6'))
DEV = 'cuda' if torch.cuda.is_available() else 'cpu'
MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)
os.makedirs(OUT, exist_ok=True)
T0 = time.time()


def log(*a):
    s = f'[{(time.time() - T0) / 60:6.1f} min] ' + ' '.join(str(x) for x in a)
    print(s, flush=True)
    with open(os.path.join(OUT, 'train_log.txt'), 'a') as f:
        f.write(s + '\n')


# ---------------------------------------------------------------- data
def fetch(split, files):
    from huggingface_hub import hf_hub_download
    return [hf_hub_download('nobg/P3M-10K', f'data/{split}-{i:05d}-of-{files:05d}.parquet', repo_type='dataset') for i in range(files)]


def _unpack_one(job):
    import pyarrow.parquet as pq
    fi, p, dst, limit, max_side = job
    pf, k = pq.ParquetFile(p), 0
    for rg in range(pf.num_row_groups):
        for r in pf.read_row_group(rg).to_pylist():
            name = os.path.join(dst, f'{fi:02d}_{k:05d}')
            if not os.path.exists(name + '.png'):
                im = Image.open(io.BytesIO(r['image']['bytes'])).convert('RGB')
                a = Image.open(io.BytesIO(r['mask']['bytes'])).convert('L')
                s = min(1, max_side / max(im.size))
                if s < 1:
                    sz = (round(im.width * s), round(im.height * s))
                    im, a = im.resize(sz, Image.BICUBIC), a.resize(sz, Image.BICUBIC)
                im.save(name + '.jpg', quality=95)
                a.save(name + '.tmp.png')
                os.replace(name + '.tmp.png', name + '.png')  # .png last: marks the pair complete
            k += 1
            if limit and k >= limit:
                return


def unpack(parquets, dst, limit=None, max_side=1280):
    """Write each portrait as dst/FF_NNNNN.jpg + .png (alpha), longer side at most max_side."""
    from multiprocessing import Pool
    os.makedirs(dst, exist_ok=True)
    jobs = [(i, p, dst, limit, max_side) for i, p in enumerate(parquets)]
    with Pool(min(4, len(jobs))) as pool:
        pool.map(_unpack_one, jobs)
    return sorted(f[:-4] + '.jpg' for f in glob.glob(os.path.join(dst, '*.png')) if not f.endswith('.tmp.png'))


class P3M(torch.utils.data.Dataset):
    def __init__(self, files):
        self.files = files

    def __len__(self):
        return len(self.files)

    def __getitem__(self, i):
        rng = np.random.default_rng()
        img = np.asarray(Image.open(self.files[i]).convert('RGB'), np.float32) / 255
        a = np.asarray(Image.open(self.files[i][:-4] + '.png'), np.float32) / 255
        H, W = a.shape
        # crop: ID-style head and shoulders (30%), or a random 75-100% crop
        ys, xs = np.where(a > 0.5)
        if len(ys) and rng.random() < 0.3:
            top, bot = ys.min(), ys.max()
            hh = (bot - top) * rng.uniform(0.45, 0.8)
            y0 = max(0, int(top - hh * rng.uniform(0.05, 0.25)))
            y1 = min(H, int(top + hh))
            cx, ww = xs.mean(), hh * rng.uniform(0.75, 1.0)
            x0, x1 = max(0, int(cx - ww / 2)), min(W, int(cx + ww / 2))
        else:
            s = rng.uniform(0.75, 1.0)
            ch, cw = int(H * s), int(W * s)
            y0, x0 = rng.integers(0, H - ch + 1), rng.integers(0, W - cw + 1)
            y1, x1 = y0 + ch, x0 + cw
        if y1 - y0 > 32 and x1 - x0 > 32:
            img, a = img[y0:y1, x0:x1], a[y0:y1, x0:x1]
        img = np.asarray(Image.fromarray((img * 255).astype(np.uint8)).resize((RES, RES), Image.BILINEAR), np.float32) / 255
        a = np.asarray(Image.fromarray((a * 255).astype(np.uint8)).resize((RES, RES), Image.BILINEAR), np.float32) / 255
        if rng.random() < 0.5:
            img, a = img[:, ::-1], a[:, ::-1]
        # half of the time: the same person on an ID-style wall, sometimes with a door edge behind
        if rng.random() < 0.5:
            fg = estimate_fg(np.ascontiguousarray(img), np.ascontiguousarray(a))
            wall = id_wall(RES, RES, rng)
            if rng.random() < 0.2:
                x = rng.integers(0, RES)
                w = rng.integers(RES // 20, RES // 4)
                wall[:, x:x + w] = np.clip(wall[:, x:x + w] * rng.uniform(0.7, 1.1) + rng.uniform(-0.05, 0.05, 3), 0, 1)
            img = fg * a[..., None] + wall * (1 - a[..., None])
        # light colour changes
        img = np.clip((img - 0.5) * rng.uniform(0.85, 1.15) + 0.5 + rng.uniform(-0.06, 0.06), 0, 1)
        x = (img - MEAN) / STD
        return torch.from_numpy(np.ascontiguousarray(x.transpose(2, 0, 1))), torch.from_numpy(np.ascontiguousarray(a))[None]


# ---------------------------------------------------------------- losses (BiRefNet "Matting" weights)
def ssim_loss(p, g, win=11):
    sigma = 1.5
    k = torch.exp(-((torch.arange(win, device=p.device) - win // 2) ** 2) / (2 * sigma ** 2))
    k = (k / k.sum())
    w = (k[:, None] @ k[None, :])[None, None]
    mu1, mu2 = F.conv2d(p, w, padding=win // 2), F.conv2d(g, w, padding=win // 2)
    s1 = F.conv2d(p * p, w, padding=win // 2) - mu1 ** 2
    s2 = F.conv2d(g * g, w, padding=win // 2) - mu2 ** 2
    s12 = F.conv2d(p * g, w, padding=win // 2) - mu1 * mu2
    C1, C2 = 0.01 ** 2, 0.03 ** 2
    m = ((2 * mu1 * mu2 + C1) * (2 * s12 + C2)) / ((mu1 ** 2 + mu2 ** 2 + C1) * (s1 + s2 + C2))
    return 1 - m.mean()


def pix_loss(preds, gt):
    loss = 0
    for p in preds:
        if p.shape[2:] != gt.shape[2:]:
            p = F.interpolate(p, size=gt.shape[2:], mode='bilinear', align_corners=True)
        p = p.float()
        ps = p.sigmoid()
        loss = loss + 30 * F.binary_cross_entropy_with_logits(p, gt) + 100 * (ps - gt).abs().mean() + 10 * ssim_loss(ps, gt)
    return loss


def train_step(model, x, gt):
    (gdt_pred, gdt_label), preds = model(x)[0]
    # The losses run in float32: under float16 the SSIM terms lose so much precision that the loss
    # goes negative (run 2 started at -1.5 and the first epoch wrecked the pretrained weights).
    with torch.autocast(x.device.type, enabled=False):
        return _losses(gdt_pred, gdt_label, preds, gt.float())


def _losses(gdt_pred, gdt_label, preds, gt):
    loss = pix_loss(preds, gt)
    for gp, gl in zip(gdt_pred, gdt_label):
        # BiRefNet's gradient-attention loss: BCE(sigmoid(pred), sigmoid(label)), written with logits
        # (plain binary_cross_entropy is not allowed under mixed precision).
        gp = F.interpolate(gp.float(), size=gl.shape[2:], mode='bilinear', align_corners=True)
        loss = loss + F.binary_cross_entropy_with_logits(gp, gl.float().sigmoid())
    return loss


def freeze_bn(model):
    for m in model.modules():
        if isinstance(m, nn.modules.batchnorm._BatchNorm):
            m.eval()
            for p in m.parameters():
                p.requires_grad_(False)


# ---------------------------------------------------------------- eval
def predictor(model):
    def predict(img):
        H, W = img.shape[:2]
        x = np.asarray(Image.fromarray((img * 255).astype(np.uint8)).resize((RES, RES), Image.BILINEAR), np.float32) / 255
        x = torch.from_numpy(((x - MEAN) / STD).transpose(2, 0, 1)[None].copy()).to(DEV)
        with torch.no_grad(), torch.autocast(DEV, dtype=torch.float16, enabled=DEV == 'cuda'):
            o = model(x)[-1].float().sigmoid()[0, 0]
        o = F.interpolate(o[None, None], size=(H, W), mode='bilinear', align_corners=False)[0, 0]
        return o.clamp(0, 1).cpu().numpy()
    return predict


def score(r):
    """One number, lower is better: hair/edge error on both test sets, plus a heavy cost per wrong cut-out."""
    return sum(r[k]['edge'] + 2 * r[k]['mad'] + 200 * r[k]['wrong'] for k in ('photo', 'idwall'))


def results_jpg(model, test_parquet, path, n=6):
    from evalset import load_split
    pred = predictor(model)
    rows = []
    rng = np.random.default_rng(1)
    blue = np.array([59, 111, 212], np.float32) / 255
    for img, gt in load_split(test_parquet, n):
        fg = estimate_fg(img, gt)
        comp = fg * gt[..., None] + id_wall(*gt.shape, rng) * (1 - gt[..., None])
        tiles = []
        for src in (img, comp):
            a = pred(src)[..., None]
            tiles += [src, estimate_fg(src, a[..., 0]) * a + blue * (1 - a)]
        row = np.concatenate([np.asarray(Image.fromarray((t * 255).astype(np.uint8)).resize((240, 320))) for t in tiles], 1)
        rows.append(row)
    Image.fromarray(np.concatenate(rows, 0)).save(path, quality=90)


# ---------------------------------------------------------------- main
def main():
    log('device', DEV, torch.cuda.get_device_name(0) if DEV == 'cuda' else '', 'batch', BATCH, 'res', RES, 'hours', HOURS, 'lr', LR)
    if SMOKE:
        test_pq = os.environ['TEST_PARQUET']
        train_files = unpack([test_pq], os.path.join(DATA, 'train'), limit=4)
    else:
        test_pq = fetch('P3M_500_NP', 1)[0]
        log('downloading P3M-10k train (11 files, ~5.5 GB)')
        train_files = unpack(fetch('train', 11), os.path.join(DATA, 'train'))
    log('train portraits', len(train_files))

    model = load_model().to(DEV)
    state_path = os.path.join(OUT, 'train_state.pt')
    best_path = os.path.join(OUT, 'best.pt')
    resume = os.environ.get('RESUME') or (state_path if os.path.exists(state_path) else None)
    opt = torch.optim.AdamW([p for p in model.parameters()], lr=LR, weight_decay=0)
    scaler = torch.amp.GradScaler('cuda', enabled=DEV == 'cuda')
    st = {'epoch': 0, 'step': 0, 'best': None, 'history': [], 'base': None}
    if resume:
        ck = torch.load(resume, map_location='cpu', weights_only=False)
        model.load_state_dict(ck['model'])
        opt.load_state_dict(ck['opt'])
        st = ck['st']
        log('resumed from', resume, 'epoch', st['epoch'], 'step', st['step'])
        if os.environ.get('RESUME') and os.path.exists(os.path.join(os.path.dirname(resume), 'best.pt')) and not os.path.exists(best_path):
            import shutil
            shutil.copy(os.path.join(os.path.dirname(resume), 'best.pt'), best_path)

    if st['base'] is None:
        model.eval()
        st['base'] = evaluate(predictor(model), test_pq, EVAL_N)
        st['best'] = score(st['base'])
        log('starting model', json.dumps(st['base']), 'score', round(st['best'], 2))

    dl = torch.utils.data.DataLoader(P3M(train_files), batch_size=BATCH, shuffle=True, num_workers=0 if SMOKE else int(os.environ.get('WORKERS', '2')), drop_last=True, persistent_workers=not SMOKE)
    deadline = T0 + HOURS * 3600
    last_save = time.time()

    def save():
        torch.save({'model': model.state_dict(), 'opt': opt.state_dict(), 'st': st}, state_path)

    def test():
        model.eval()
        r = evaluate(predictor(model), test_pq, EVAL_N)
        sc = score(r)
        st['history'].append({'epoch': st['epoch'], 'step': st['step'], 'scores': r, 'score': sc})
        log('test', json.dumps(r), 'score', round(sc, 2), '(best', round(st['best'], 2), ')')
        if sc < st['best']:
            st['best'] = sc
            torch.save(model.state_dict(), best_path)
            log('new best, saved best.pt')
        save()
        model.train()
        freeze_bn(model)

    done = False
    while not done:
        model.train()
        freeze_bn(model)
        t, n, run = time.time(), 0, 0.0
        for x, gt in dl:
            x, gt = x.to(DEV, non_blocking=True), gt.to(DEV, non_blocking=True)
            for g in opt.param_groups:
                g['lr'] = LR * min(1.0, (st['step'] + 1) / WARMUP)
            try:
                with torch.autocast(DEV, dtype=torch.float16, enabled=DEV == 'cuda'):
                    loss = train_step(model, x, gt)
                opt.zero_grad(set_to_none=True)
                scaler.scale(loss).backward()
            except torch.cuda.OutOfMemoryError:
                if BATCH > 1 and st['step'] < 200:
                    log(f'out of GPU memory at batch {BATCH}: restarting with batch 1')
                    os.environ['BATCH'] = '1'
                    os.execv(sys.executable, [sys.executable] + sys.argv)
                raise
            scaler.unscale_(opt)
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            scaler.step(opt)
            scaler.update()
            st['step'] += 1
            n += 1
            run += loss.item()
            if n % 100 == 0 or n <= 5 or n in (20, 50) or SMOKE:
                log(f'epoch {st["epoch"]} step {n}/{len(dl)} loss {run / n:.3f} {(time.time() - t) / n:.2f} s/step')
            if st['step'] % EVAL_EVERY == 0:
                test()
                last_save = time.time()
            elif time.time() - last_save > 1800:
                save()
                last_save = time.time()
            if time.time() > deadline or (SMOKE and n >= 2):
                done = True
                break
        else:
            st['epoch'] += 1
    if st['step'] % EVAL_EVERY:
        test()

    # final: best (or starting) model on all 500 test portraits, export for the browser
    final = load_model().to(DEV)
    if os.path.exists(best_path):
        final.load_state_dict(torch.load(best_path, map_location=DEV))
    final.eval()
    full_n = EVAL_N if SMOKE else None
    res = {'start': st['base'], 'best_epoch_scores': None}
    res['final_500'] = evaluate(predictor(final), test_pq, full_n)
    base = load_model().to(DEV).eval()
    res['start_500'] = evaluate(predictor(base), test_pq, full_n)
    res['history'] = st['history']
    json.dump(res, open(os.path.join(OUT, 'results.json'), 'w'), indent=1)
    log('start model, all test portraits', json.dumps(res['start_500']))
    log('trained model, all test portraits', json.dumps(res['final_500']))
    results_jpg(final, test_pq, os.path.join(OUT, 'results.jpg'))
    # Export in a fresh process, so the training memory is free again.
    del final, base, model, opt
    import gc, subprocess
    gc.collect()
    torch.cuda.empty_cache() if DEV == 'cuda' else None
    if os.path.exists(best_path):
        subprocess.run([sys.executable, os.path.join(HERE, 'export_onnx.py'), os.path.join(OUT, 'birefnet_ft.onnx'), best_path], check=True)
        log('exported birefnet_ft.onnx. Done.')
    else:
        log('training never beat the starting model: nothing to export. Done.')


if __name__ == '__main__':
    try:
        main()
    except BaseException:
        import traceback
        log('STOPPED WITH AN ERROR:\n' + traceback.format_exc())
        raise
