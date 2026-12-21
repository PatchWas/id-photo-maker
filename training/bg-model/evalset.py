"""Test set and scores for the background model. Same code runs here and on Kaggle.

Each P3M-500-NP portrait (real, not face-blurred) is scored twice: on its own photo, and pasted
on an ID-style wall (plain colour with light shading and noise), which is what the app sees.
Scores, per image at full resolution, alpha in 0..1:
  mad      mean |error| x 1000 over the whole photo
  edge     mean |error| x 1000 where the true matte is see-through (hair, soft outline), widened 5 px
  wrong    1 if more than 0.5% of the photo is wrong by more than 0.5 (missing body parts, kept wall)
"""
import io, numpy as np
from PIL import Image

WALLS = [(245, 245, 245), (232, 234, 236), (200, 202, 205), (67, 133, 222), (40, 90, 180), (230, 60, 60), (236, 230, 215)]


def blur(x, r):
    h = r // 2
    for ax in (0, 1):
        pad = [(0, 0)] * x.ndim
        pad[ax] = (h + 1, r - h - 1)
        c = np.cumsum(np.pad(x, pad, mode='edge'), axis=ax, dtype=np.float64)
        n = x.shape[ax]
        x = (np.take(c, range(r, r + n), axis=ax) - np.take(c, range(0, n), axis=ax)) / r
    return x.astype(np.float32)


def estimate_fg(image, alpha):
    S = max(image.shape[:2])
    a = alpha[..., None].astype(np.float32)

    def fb(F, B, r, p):
        wf, wb = a ** p, (1 - a) ** p
        bF = blur(F * wf, r) / (blur(wf, r) + 1e-5)
        bB = blur(B * wb, r) / (blur(wb, r) + 1e-5)
        return np.clip(bF + a * (image - a * bF - (1 - a) * bB), 0, 1), bB

    F, B = fb(image, image, max(3, round(90 * S / 1024)), 4)
    return fb(F, B, max(2, round(6 * S / 1024)), 1)[0]


def id_wall(h, w, rng):
    base = np.array(WALLS[rng.integers(len(WALLS))], np.float32) / 255
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    shade = 1 + 0.06 * rng.uniform(-1, 1) * (yy / h - 0.5) + 0.06 * rng.uniform(-1, 1) * (xx / w - 0.5)
    vign = 1 - 0.08 * rng.uniform(0, 1) * (((xx / w - 0.5) ** 2 + (yy / h - 0.5) ** 2) * 2)
    noise = rng.normal(0, rng.uniform(0.003, 0.015), (h, w, 1)).astype(np.float32)
    return np.clip(base * (shade * vign)[..., None] + noise, 0, 1)


def load_split(parquet, n=None):
    import pyarrow.parquet as pq
    t = pq.read_table(parquet)
    rows = t.slice(0, n or t.num_rows).to_pylist()
    for r in rows:
        img = np.asarray(Image.open(io.BytesIO(r['image']['bytes'])).convert('RGB'), np.float32) / 255
        a = np.asarray(Image.open(io.BytesIO(r['mask']['bytes'])).convert('L'), np.float32) / 255
        yield img, a


def scores(pred, gt):
    err = np.abs(pred - gt)
    band = (gt > 0.01) & (gt < 0.99)
    band = blur(band.astype(np.float32), 11) > 0
    return {
        'mad': err.mean() * 1000,
        'edge': err[band].mean() * 1000 if band.any() else 0.0,
        'wrong': float((err > 0.5).mean() > 0.005),
    }


def evaluate(predict, parquet, n=None, seed=0):
    """predict(img float HxWx3 0..1) -> alpha HxW. Returns mean scores for 'photo' and 'idwall'."""
    rng = np.random.default_rng(seed)
    acc = {'photo': [], 'idwall': []}
    for img, gt in load_split(parquet, n):
        acc['photo'].append(scores(predict(img), gt))
        fg = estimate_fg(img, gt)
        wall = id_wall(*gt.shape, rng)
        comp = fg * gt[..., None] + wall * (1 - gt[..., None])
        acc['idwall'].append(scores(predict(comp), gt))
    return {k: {m: float(np.mean([s[m] for s in v])) for m in v[0]} for k, v in acc.items()}
