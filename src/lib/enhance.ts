// Blur check and gentle sharpening for soft or out-of-focus uploads.
// Classic image processing only (no AI model): nothing is invented, so the face stays
// the person's real face. Everything runs on the device.
import type { Markers } from './geometry';

/** Head height (crown to chin) the blur check works at: about the head size in a Thai 1-inch photo. */
export const MEASURE_HEAD_PX = 260;
/** Blur scores (0 = sharp, 1 = very soft). Our own tuned values, not an official measure. */
export const BLUR = {
  /** At or above this the photo counts as soft and sharpening switches on by itself. */
  soft: 0.47,
  /** At or above this sharpening runs at full strength. */
  full: 0.68,
  /** At or above this a retake is suggested even after sharpening. */
  retake: 0.74,
};

export interface Px {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

const luma = (d: Uint8ClampedArray, i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

/**
 * No-reference blur score (Crete et al., 2007): how much a strong extra blur changes the
 * picture. A sharp picture loses much of its fine detail (low score); a soft one hardly
 * changes (high score). Range 0..1.
 */
export function blurScore(img: Px): number {
  const { data, width: w, height: h } = img;
  if (w < 12 || h < 12) return 0;
  const F = new Float32Array(w * h);
  for (let p = 0; p < w * h; p++) F[p] = luma(data, p * 4);
  const R = 4; // 9-tap box blur
  const bh = new Float32Array(w * h);
  const bv = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sh = 0,
        sv = 0;
      for (let k = -R; k <= R; k++) {
        sh += F[y * w + Math.min(w - 1, Math.max(0, x + k))];
        sv += F[Math.min(h - 1, Math.max(0, y + k)) * w + x];
      }
      bh[y * w + x] = sh / (2 * R + 1);
      bv[y * w + x] = sv / (2 * R + 1);
    }
  }
  let sFh = 0,
    sVh = 0,
    sFv = 0,
    sVv = 0;
  for (let y = 1; y < h; y++) {
    for (let x = 1; x < w; x++) {
      const p = y * w + x;
      const dFh = Math.abs(F[p] - F[p - 1]);
      const dBh = Math.abs(bh[p] - bh[p - 1]);
      const dFv = Math.abs(F[p] - F[p - w]);
      const dBv = Math.abs(bv[p] - bv[p - w]);
      sFh += dFh;
      sVh += Math.max(0, dFh - dBh);
      sFv += dFv;
      sVv += Math.max(0, dFv - dBv);
    }
  }
  if (sFh < 1e-6 || sFv < 1e-6) return 1;
  return Math.max((sFh - sVh) / sFh, (sFv - sVv) / sFv);
}

/** Face box (crown to chin, a little wider than the face) in source pixels. */
export function faceBox(m: Markers, w: number, h: number) {
  const u = Math.hypot(m.chin.x - m.crown.x, m.chin.y - m.crown.y);
  const cx = (m.crown.x + m.chin.x) / 2;
  const x0 = Math.max(0, Math.round(cx - u * 0.42));
  const x1 = Math.min(w, Math.round(cx + u * 0.42));
  const y0 = Math.max(0, Math.round(Math.min(m.crown.y, m.chin.y) + u * 0.12)); // skip the hair top: often soft by nature
  const y1 = Math.min(h, Math.round(Math.max(m.crown.y, m.chin.y)));
  return { x0, y0, x1, y1, u };
}

/** Blur score of the face, measured at about the size it will have in the photo. Null when the face is too small to judge. */
export function measureFace(src: HTMLCanvasElement, m: Markers): number | null {
  const b = faceBox(m, src.width, src.height);
  if (b.u < 24 || b.x1 - b.x0 < 12 || b.y1 - b.y0 < 12) return null;
  const k = MEASURE_HEAD_PX / b.u;
  const c = document.createElement('canvas');
  c.width = Math.max(12, Math.round((b.x1 - b.x0) * k));
  c.height = Math.max(12, Math.round((b.y1 - b.y0) * k));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0, 0, 0, c.width, c.height);
  return blurScore(ctx.getImageData(0, 0, c.width, c.height));
}

/** Suggested sharpening strength (0..100) for a blur score; 0 = leave the photo alone. */
export function suggestAmount(score: number | null): number {
  if (score == null || score < BLUR.soft) return 0;
  const a = (score - BLUR.soft) / (BLUR.full - BLUR.soft);
  return Math.round(Math.min(1, Math.max(0.35, a)) * 100 / 5) * 5;
}

function gaussKernel(sigma: number) {
  const r = Math.max(1, Math.ceil(sigma * 2.5));
  const k = new Float32Array(2 * r + 1);
  let s = 0;
  for (let i = -r; i <= r; i++) s += k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma));
  for (let i = 0; i < k.length; i++) k[i] /= s;
  return { k, r };
}

function gaussBlur(src: Float32Array, w: number, h: number, sigma: number) {
  const { k, r } = gaussKernel(sigma);
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += src[row + Math.min(w - 1, Math.max(0, x + i))] * k[i + r];
      tmp[row + x] = s;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x] * k[i + r];
      out[y * w + x] = s;
    }
  }
  return out;
}

/**
 * Sharpen in place: an unsharp mask on brightness only (no colour fringes), with
 *  - a small noise gate so flat skin and grain are not made rougher,
 *  - a halo limit: no pixel goes much brighter or darker than its neighbours already are,
 *  - a second, wider pass at low strength to bring back some lost local contrast.
 * `amount` 0..100. `scale` = output pixels per head-height of MEASURE_HEAD_PX (so the radius follows the face size).
 */
export function sharpen(img: Px, amount: number, scale = 1) {
  const a = Math.min(1, Math.max(0, amount / 100));
  if (a <= 0) return;
  const { data: d, width: w, height: h } = img;
  const Y = new Float32Array(w * h);
  for (let p = 0; p < w * h; p++) Y[p] = luma(d, p * 4);
  const s = Math.max(0.6, scale);
  const fine = gaussBlur(Y, w, h, (0.9 + 0.9 * a) * s);
  const wide = gaussBlur(Y, w, h, (3 + 3 * a) * s);
  const kFine = 0.7 + 1.6 * a;
  const kWide = 0.25 * a;
  const gate = 2.5; // luma levels treated as noise
  const over = 6 + 10 * a; // allowed overshoot past the local min/max
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const v = Y[p];
      let hf = v - fine[p];
      const m = Math.abs(hf);
      hf *= m < gate ? 0 : m < 2 * gate ? (m - gate) / gate : 1;
      let t = v + kFine * hf + kWide * (v - wide[p]);
      let lo = v,
        hi = v;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = Math.min(h - 1, Math.max(0, y + dy)) * w;
        for (let dx = -1; dx <= 1; dx++) {
          const q = Y[yy + Math.min(w - 1, Math.max(0, x + dx))];
          if (q < lo) lo = q;
          else if (q > hi) hi = q;
        }
      }
      t = Math.min(hi + over, Math.max(lo - over, t));
      const delta = t - v;
      if (delta === 0) continue;
      const i = p * 4;
      d[i] += delta;
      d[i + 1] += delta;
      d[i + 2] += delta;
    }
  }
}
