# ID Photo Maker: train a small in-browser "outfit" model on synthetic data.
# One command does everything: prompts -> FLUX.2 klein 4B pairs -> masks -> training -> ONNX export.
# Every stage resumes from what is already in --out, and every stage has a time budget,
# so it fits in one Kaggle run (12 h limit). Only synthetic images are used.
#
# Licenses (checked 18 Dec 2026): FLUX.2 klein 4B = Apache-2.0, DINOv2-small = Apache-2.0 (training loss only,
# not shipped), MediaPipe Face Landmarker = Apache-2.0. The exported model is our own.
import argparse, glob, json, os, random, sys, time, urllib.request

ap = argparse.ArgumentParser()
ap.add_argument("--out", default="/kaggle/working")
ap.add_argument("--persons", type=int, default=1500, help="max synthetic people (each gets every outfit)")
ap.add_argument("--size", default="512x640", help="WxH of generated photos")
ap.add_argument("--gen-hours", type=float, default=6.5)
ap.add_argument("--train-hours", type=float, default=4.0)
ap.add_argument("--train-steps", type=int, default=60000)
ap.add_argument("--holdout", type=int, default=24)
ap.add_argument("--channels", default="48,96,192,384,384")
ap.add_argument("--device", default="auto", help="auto | cpu (cpu only for a smoke test)")
ap.add_argument("--stages", default="prompts,encode,generate,masks,train,export")
args = ap.parse_args()
T0 = time.time()
W, H = (int(v) for v in args.size.split("x"))
OUT = args.out; os.makedirs(OUT, exist_ok=True)
PAIRS = f"{OUT}/pairs"; EMB = f"{OUT}/emb"; os.makedirs(PAIRS, exist_ok=True); os.makedirs(EMB, exist_ok=True)
STAGES = set(args.stages.split(","))
import torch
NG = torch.cuda.device_count() if args.device == "auto" else 0
DEV = "cuda:0" if NG else "cpu"
print(f"GPUs: {NG} {[torch.cuda.get_device_name(i) for i in range(NG)]}", flush=True)
FLUX = os.environ.get("FLUX_PATH", "black-forest-labs/FLUX.2-klein-4B")

KEEP = " Keep the face, hair, expression, pose, lighting and the background exactly the same."
OUTFITS = [
    "Change the person's clothes to a dark navy suit jacket over a plain white collared shirt, no tie." + KEEP,
    "Change the person's clothes to a black suit jacket over a plain white collared shirt with a dark navy tie." + KEEP,
    "Change the person's clothes to a plain white collared button-up shirt with no jacket and no tie." + KEEP,
]
OUTFIT_NAMES = ["navy_suit", "black_suit_tie", "white_shirt"]

# ---------------------------------------------------------------- prompts
def make_prompts(n, seed=1):
    r = random.Random(seed)
    ages = ["18-year-old", "22-year-old", "27-year-old", "33-year-old", "40-year-old", "48-year-old", "57-year-old", "66-year-old"]
    eth = ["Thai", "Thai", "Southeast Asian", "East Asian", "South Asian", "Black", "White", "Hispanic", "Middle Eastern", "Filipino", "Vietnamese", "Indonesian"]
    hair_m = ["short black hair", "buzz cut", "short wavy hair", "side-parted hair", "short grey hair", "curly short hair", "bald head", "medium-length hair", "slicked-back hair"]
    hair_w = ["hair tied back", "shoulder-length straight hair", "short bob", "long straight hair falling over the shoulders", "hair in a bun",
              "curly hair tied back", "short pixie cut", "long wavy hair over one shoulder", "a plain dark headscarf covering the hair", "hair in a low ponytail"]
    clothes = ["a grey crew-neck t-shirt", "a white t-shirt", "a black t-shirt", "a navy polo shirt", "a red hoodie", "a pink hoodie", "a green sweater",
               "a beige knit sweater", "a striped t-shirt", "a denim shirt", "a yellow t-shirt", "a dark green polo shirt", "a blue checked shirt",
               "a black hoodie", "an open flannel shirt over a white tank top", "a maroon sweatshirt", "a light blue collared shirt", "a white blouse",
               "a floral dress", "a brown leather jacket over a t-shirt", "a grey zip-up jacket", "a turtleneck sweater", "a sleeveless top", "a v-neck t-shirt",
               "a school uniform white shirt", "a patterned batik shirt", "an orange t-shirt", "a purple sweater"]
    bgs = ["plain white background", "plain light blue background", "plain light grey background", "plain blue background", "plain off-white background",
           "plain red background", "plain dark blue background"]
    light = ["even studio lighting", "soft window light from the left", "soft window light from the right", "soft even lighting",
             "slightly warm indoor lighting", "bright flat lighting", "slightly uneven room lighting"]
    build = ["", "", "slim build, ", "broad shoulders, ", "heavier build, "]
    out = []
    for i in range(n):
        g = r.choice(["man", "woman"])
        h = r.choice(hair_m if g == "man" else hair_w)
        ex = r.choice(["", "", "", "wearing glasses, "] + (["with a light beard, ", "with a moustache, "] if g == "man" else []))
        out.append(f"Passport-style photo of a {r.choice(ages)} {r.choice(eth)} {g} facing the camera, neutral expression, mouth closed, "
                   f"{h}, {ex}{r.choice(build)}wearing {r.choice(clothes)}, {r.choice(bgs)}, {r.choice(light)}, "
                   f"head and shoulders centered, photorealistic, sharp focus")
    return out

if "prompts" in STAGES and not os.path.exists(f"{OUT}/prompts.json"):
    json.dump(make_prompts(args.persons), open(f"{OUT}/prompts.json", "w"), indent=0)
prompts = json.load(open(f"{OUT}/prompts.json"))[: args.persons]

# ---------------------------------------------------------------- encode prompts (text encoder only)
if "encode" in STAGES:
    todo = [(f"o{j}", p) for j, p in enumerate(OUTFITS)] + [(f"{i:05d}", p) for i, p in enumerate(prompts)]
    todo = [(k, p) for k, p in todo if not os.path.exists(f"{EMB}/{k}.pt")]
    if todo:
        from diffusers import Flux2KleinPipeline
        te_dev = "cuda:1" if NG > 1 else DEV
        pipe = Flux2KleinPipeline.from_pretrained(FLUX, transformer=None, vae=None, torch_dtype=torch.bfloat16).to(te_dev)
        t = time.time()
        for k, p in todo:
            with torch.no_grad():
                e = pipe.encode_prompt(p, device=te_dev)
            e = e[0] if isinstance(e, tuple) else e
            torch.save(e.to("cpu", torch.bfloat16).clone(), f"{EMB}/{k}.pt")
        print(f"encoded {len(todo)} prompts in {time.time()-t:.0f}s", flush=True)
        del pipe; torch.cuda.empty_cache() if NG else None

# ---------------------------------------------------------------- generate pairs
def finite_ok(img):
    import numpy as np
    a = np.asarray(img, dtype=np.float32)
    return np.isfinite(a).all() and a.std() > 8

if "generate" in STAGES:
    from diffusers import Flux2KleinPipeline
    from PIL import Image
    dtype = torch.float16 if NG else torch.bfloat16
    if NG and torch.cuda.is_bf16_supported(including_emulation=False):
        dtype = torch.bfloat16
    pipe = Flux2KleinPipeline.from_pretrained(FLUX, text_encoder=None, tokenizer=None, torch_dtype=dtype).to(DEV)
    outfit_emb = [torch.load(f"{EMB}/o{j}.pt").to(DEV, dtype) for j in range(len(OUTFITS))]
    def run(**kw):
        return pipe(width=W, height=H, num_inference_steps=4, guidance_scale=1.0, **kw).images[0]
    deadline = T0 + args.gen_hours * 3600
    n_done = 0; t_gen = time.time()
    for i in range(len(prompts)):
        if time.time() > deadline: print("generate: time budget reached", flush=True); break
        k = f"{i:05d}"
        if all(os.path.exists(f"{PAIRS}/{k}_b{j}.png") for j in range(len(OUTFITS))): continue
        if os.path.exists(f"{PAIRS}/{k}_skip"): continue
        g = lambda s: torch.Generator(DEV).manual_seed(s)
        a_path = f"{PAIRS}/{k}_a.png"
        if not os.path.exists(a_path):
            img = run(prompt_embeds=torch.load(f"{EMB}/{k}.pt").to(DEV, dtype), generator=g(i))
            if not finite_ok(img) and dtype == torch.float16:
                # fp16 overflow guard: retry this model in bf16 (emulated on older GPUs; slower but stable)
                print("fp16 output looked broken, switching to bfloat16", flush=True)
                dtype = torch.bfloat16; pipe.to(dtype=dtype); outfit_emb = [e.to(dtype) for e in outfit_emb]
                img = run(prompt_embeds=torch.load(f"{EMB}/{k}.pt").to(DEV, dtype), generator=g(i))
            if not finite_ok(img):
                open(f"{PAIRS}/{k}_skip", "w").write("bad base image"); continue
            img.save(a_path)
        src = Image.open(a_path).convert("RGB")
        for j in range(len(OUTFITS)):
            b_path = f"{PAIRS}/{k}_b{j}.png"
            if os.path.exists(b_path): continue
            out = run(image=src, prompt_embeds=outfit_emb[j], generator=g(100000 + 10 * i + j))
            out.save(b_path + ".tmp.png"); os.replace(b_path + ".tmp.png", b_path)
        n_done += 1
        if n_done % 10 == 0 or n_done == 1:
            print(f"generate: person {i} done, {(time.time()-t_gen)/n_done:.1f}s per person, dtype {dtype}", flush=True)
    del pipe; torch.cuda.empty_cache() if NG else None

# ---------------------------------------------------------------- masks (MediaPipe: everything below the jaw)
def get_landmarker():
    import mediapipe as mp
    from mediapipe.tasks.python import vision, BaseOptions
    task = f"{OUT}/face_landmarker.task"
    if not os.path.exists(task):
        urllib.request.urlretrieve("https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task", task)
    return mp, vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=task), num_faces=1))

def jaw_mask(mp, lm, rgb):
    import numpy as np, cv2
    h, w = rgb.shape[:2]
    r = lm.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)))
    if not r.face_landmarks: return None
    L = np.array([[p.x * w, p.y * h] for p in r.face_landmarks[0]])
    chin, jl, jr = L[152], L[172], L[397]
    m = np.zeros((h, w), np.float32)
    pts = np.array([[0, jl[1] + 0.03 * h], [jl[0], jl[1] + 0.02 * h], [chin[0], chin[1] + 0.015 * h],
                    [jr[0], jr[1] + 0.02 * h], [w, jr[1] + 0.03 * h], [w, h], [0, h]], np.int32)
    cv2.fillPoly(m, [pts], 1.0)
    return cv2.GaussianBlur(m, (0, 0), 4 * w / 384)

if "masks" in STAGES:
    import numpy as np, cv2
    mp, lm = get_landmarker(); n = 0
    for a in sorted(glob.glob(f"{PAIRS}/*_a.png")):
        k = os.path.basename(a)[:-6]; mp_path = f"{PAIRS}/{k}_m.png"
        if os.path.exists(mp_path) or os.path.exists(f"{PAIRS}/{k}_skip"): continue
        if not all(os.path.exists(f"{PAIRS}/{k}_b{j}.png") for j in range(len(OUTFITS))): continue
        rgb = cv2.cvtColor(cv2.imread(a), cv2.COLOR_BGR2RGB)
        m = jaw_mask(mp, lm, rgb)
        if m is None: open(f"{PAIRS}/{k}_skip", "w").write("no face"); continue
        # drop people whose outfit edit barely changed anything (FLUX ignored the prompt)
        changed = [np.abs(cv2.imread(f"{PAIRS}/{k}_b{j}.png").astype(np.float32) - rgb[..., ::-1]).mean(-1)[m > 0.5].mean() for j in range(len(OUTFITS))]
        if min(changed) < 6: open(f"{PAIRS}/{k}_skip", "w").write(f"edit too small {changed}"); continue
        cv2.imwrite(mp_path, (m * 255).astype(np.uint8)); n += 1
    print(f"masks: {n} new", flush=True)

# ---------------------------------------------------------------- model
import torch.nn as nn, torch.nn.functional as F
NO = len(OUTFITS)
def blk(i, o): return nn.Sequential(nn.Conv2d(i, o, 3, padding=1), nn.GroupNorm(8, o), nn.SiLU(), nn.Conv2d(o, o, 3, padding=1), nn.GroupNorm(8, o), nn.SiLU())
class UNet(nn.Module):
    """(photo, mask, outfit one-hot) -> photo with new clothes inside the mask only."""
    def __init__(s, c):
        super().__init__()
        s.inc = blk(4 + NO, c[0])
        s.down = nn.ModuleList([blk(c[i] + NO, c[i + 1]) for i in range(len(c) - 1)])
        s.up = nn.ModuleList([blk(c[i + 1] + c[i], c[i]) for i in reversed(range(len(c) - 1))])
        s.outc = nn.Conv2d(c[0], 3, 1)
    def forward(s, x, m, outfit):
        oh = outfit[:, :, None, None]
        h = [s.inc(torch.cat([x, m, oh.expand(-1, -1, x.shape[2], x.shape[3])], 1))]
        for dn in s.down:
            z = F.avg_pool2d(h[-1], 2)
            h.append(dn(torch.cat([z, oh.expand(-1, -1, z.shape[2], z.shape[3])], 1)))
        y = h.pop()
        for up in s.up:
            skip = h.pop()
            y = up(torch.cat([F.interpolate(y, size=skip.shape[-2:], mode="bilinear", align_corners=False), skip], 1))
        y = torch.tanh(s.outc(y))
        return y * m + x * (1 - m)
class Disc(nn.Module):
    def __init__(s):
        super().__init__()
        L, c = [], 7 + NO
        for o, st in ((64, 2), (128, 2), (256, 2), (256, 1)): L += [nn.Conv2d(c, o, 4, st, 1), nn.LeakyReLU(0.2)]; c = o
        s.n = nn.Sequential(*L, nn.Conv2d(c, 1, 4, 1, 1))
    def forward(s, x, m, oh, y): return s.n(torch.cat([x, m, oh[:, :, None, None].expand(-1, -1, x.shape[2], x.shape[3]), y], 1))
CH = tuple(int(c) for c in args.channels.split(","))

def keys_ready():
    ks = sorted(os.path.basename(f)[:-6] for f in glob.glob(f"{PAIRS}/*_m.png"))
    return ks[: -args.holdout], ks[-args.holdout:]

# ---------------------------------------------------------------- train
if "train" in STAGES:
    import numpy as np
    from PIL import Image
    train_keys, test_keys = keys_ready()
    json.dump(test_keys, open(f"{OUT}/test_keys.json", "w"))
    print(f"train: {len(train_keys)} people x {NO} outfits, {len(test_keys)} held out", flush=True)
    def to_t(p, gray=False):
        a = np.asarray(Image.open(p).convert("L" if gray else "RGB"), np.uint8)
        return torch.from_numpy(a[..., None] if gray else a).permute(2, 0, 1).contiguous()
    data = [(to_t(f"{PAIRS}/{k}_a.png"), to_t(f"{PAIRS}/{k}_m.png", True), [to_t(f"{PAIRS}/{k}_b{j}.png") for j in range(NO)]) for k in train_keys]
    G, D = UNet(CH).to(DEV), Disc().to(DEV)
    print(f"G params {sum(p.numel() for p in G.parameters())/1e6:.1f}M", flush=True)
    oG = torch.optim.AdamW(G.parameters(), 2e-4, betas=(0.5, 0.999)); oD = torch.optim.AdamW(D.parameters(), 2e-4, betas=(0.5, 0.999))
    ck = f"{OUT}/train_state.pt"; it0 = 0
    if os.path.exists(ck):
        st = torch.load(ck, map_location=DEV); G.load_state_dict(st["G"]); D.load_state_dict(st["D"]); oG.load_state_dict(st["oG"]); oD.load_state_dict(st["oD"]); it0 = st["it"]
        print("resumed at", it0, flush=True)
    from transformers import Dinov2Model
    dino = Dinov2Model.from_pretrained(os.environ.get("DINO_PATH", "facebook/dinov2-small")).to(DEV).eval()
    for p in dino.parameters(): p.requires_grad_(False)
    mean = torch.tensor([0.485, 0.456, 0.406], device=DEV).view(1, 3, 1, 1); std = torch.tensor([0.229, 0.224, 0.225], device=DEV).view(1, 3, 1, 1)
    def feats(z):
        z = F.interpolate((z + 1) / 2, size=(224, 224), mode="bilinear", align_corners=False)
        return dino(pixel_values=(z - mean) / std).last_hidden_state
    S = min(384, W); B = 8 if NG else 2
    def batch():
        xs, ms, ts, ohs = [], [], [], []
        for _ in range(B):
            a, m, bs = random.choice(data); j = random.randrange(NO)
            hh, ww = a.shape[1:]
            y0 = random.randint(min(int(hh * 0.3), hh - S), hh - S); x0 = random.randint(0, ww - S)
            sl = (slice(None), slice(y0, y0 + S), slice(x0, x0 + S))
            a_, m_, b_ = a[sl].float() / 127.5 - 1, m[sl].float() / 255, bs[j][sl].float() / 127.5 - 1
            t_ = b_ * m_ + a_ * (1 - m_)
            if random.random() < 0.5: a_, m_, t_ = a_.flip(-1), m_.flip(-1), t_.flip(-1)
            gain = 1 + 0.15 * (torch.rand(3, 1, 1) - 0.5); a_ = (a_ * gain).clamp(-1, 1); t_ = (t_ * gain).clamp(-1, 1)
            xs.append(a_); ms.append(m_); ts.append(t_); ohs.append(F.one_hot(torch.tensor(j), NO).float())
        return [torch.stack(v).to(DEV) for v in (xs, ms, ts, ohs)]
    amp = dict(device_type="cuda", dtype=torch.float16) if NG else dict(device_type="cpu", dtype=torch.bfloat16)
    scaler = torch.amp.GradScaler("cuda", enabled=bool(NG))
    deadline = time.time() + args.train_hours * 3600; t = time.time()
    it = it0
    for it in range(it0 + 1, args.train_steps + 1):
        x, m, tg, oh = batch()
        lr = 2e-4 * min(1.0, (args.train_steps - it) / (0.2 * args.train_steps) + 0.05)   # linear decay over the last 20 %
        for o in (oG, oD):
            for pg in o.param_groups: pg["lr"] = lr
        with torch.autocast(**amp):
            y = G(x, m, oh)
            ld = F.softplus(-D(x, m, oh, tg)).mean() + F.softplus(D(x, m, oh, y.detach())).mean()
        oD.zero_grad(); scaler.scale(ld).backward(); scaler.step(oD)
        with torch.autocast(**amp):
            adv = F.softplus(-D(x, m, oh, y)).mean()
            l1 = (F.l1_loss(y, tg, reduction="none") * (0.1 + m)).mean() / (0.1 + m).mean()
            perc = F.mse_loss(feats(y.float()), feats(tg))
            lg = 100 * l1 + 10 * perc + adv
        oG.zero_grad(); scaler.scale(lg).backward(); scaler.step(oG); scaler.update()
        if it % 200 == 0 or it == it0 + 1:
            print(f"train it {it} l1 {l1.item():.4f} perc {perc.item():.4f} adv {adv.item():.3f} d {ld.item():.3f} "
                  f"{(time.time()-t)/(it-it0):.2f}s/it", flush=True)
        if it % 1000 == 0 or time.time() > deadline:
            torch.save({"G": G.state_dict(), "D": D.state_dict(), "oG": oG.state_dict(), "oD": oD.state_dict(), "it": it}, ck + ".tmp"); os.replace(ck + ".tmp", ck)
        if time.time() > deadline: print("train: time budget reached", flush=True); break
    torch.save({"G": G.state_dict(), "D": D.state_dict(), "oG": oG.state_dict(), "oD": oD.state_dict(), "it": it}, ck)
    torch.save(G.state_dict(), f"{OUT}/G.pt")

# ---------------------------------------------------------------- export + results grid
if "export" in STAGES:
    import numpy as np
    from PIL import Image
    G = UNet(CH); G.load_state_dict(torch.load(f"{OUT}/G.pt", map_location="cpu")); G.eval()
    x = torch.zeros(1, 3, H, W); m = torch.zeros(1, 1, H, W); oh = torch.zeros(1, NO)
    torch.onnx.export(G, (x, m, oh), f"{OUT}/outfit.onnx", input_names=["image", "mask", "outfit"], output_names=["out"], opset_version=17,
                      dynamic_axes={"image": {2: "h", 3: "w"}, "mask": {2: "h", 3: "w"}, "out": {2: "h", 3: "w"}}, dynamo=False)
    json.dump({"outfits": OUTFIT_NAMES, "input_range": "-1..1 RGB, NCHW", "mask": "0..1, 1 = may change (below jaw)",
               "trained_size": [W, H], "channels": CH}, open(f"{OUT}/outfit.json", "w"), indent=1)
    test_keys = json.load(open(f"{OUT}/test_keys.json")) if os.path.exists(f"{OUT}/test_keys.json") else keys_ready()[1]
    rows = []
    for k in test_keys[:12]:
        a = np.asarray(Image.open(f"{PAIRS}/{k}_a.png").convert("RGB"))
        mm = np.asarray(Image.open(f"{PAIRS}/{k}_m.png"), np.float32)[..., None] / 255
        cols = [a]
        for j in range(NO):
            with torch.no_grad():
                y = G(torch.from_numpy(a.astype(np.float32) / 127.5 - 1).permute(2, 0, 1)[None], torch.from_numpy(mm).permute(2, 0, 1)[None],
                      F.one_hot(torch.tensor([j]), NO).float())
            cols.append(((y[0].permute(1, 2, 0).numpy() + 1) * 127.5).clip(0, 255).astype(np.uint8))
            b = np.asarray(Image.open(f"{PAIRS}/{k}_b{j}.png").convert("RGB"), np.float32)
            cols.append((b * mm + a * (1 - mm)).astype(np.uint8))
        rows.append(np.concatenate(cols, 1))
    Image.fromarray(np.concatenate(rows, 0)).resize((len(cols) * W // 2, len(rows) * H // 2)).save(f"{OUT}/results.jpg", quality=88)
    print(f"export: outfit.onnx {os.path.getsize(f'{OUT}/outfit.onnx')/1e6:.1f} MB, results.jpg written "
          "(columns: before, then model / FLUX for each outfit)", flush=True)
print(f"all done in {(time.time()-T0)/3600:.2f} h", flush=True)
