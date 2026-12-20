// Pure maths for the AI outfit model (no DOM, unit-tested in tests/outfitModel.test.ts).
//
// The model was trained on 512×640 head-and-shoulders portraits with the face in a fixed
// place. Before a run, the user's photo is turned, scaled and moved so the face lands in
// that same place ("model space"); afterwards the result is mapped back onto the photo.
// Only the area below the jaw may change, so the face and hair are never touched.
import type { Markers, Pt } from './geometry';

export const MODEL_W = 512;
export const MODEL_H = 640;
/** Where the training faces sit (measured with MediaPipe on the training images). */
export const CANON = {
  eyes: { x: 0.5 * MODEL_W, y: 0.364 * MODEL_H },
  /** Eyes-to-chin distance in model pixels. */
  d: 0.29 * MODEL_H,
  /** Typical jaw corners relative to the chin, in eyes-to-chin units. */
  jaw: { l: { x: -0.47, y: -0.29 }, r: { x: 0.47, y: -0.29 } },
};

/** 2D affine map as canvas setTransform(a, b, c, d, e, f): x' = a x + c y + e, y' = b x + d y + f. */
export interface Affine {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}
export const apply = (m: Affine, p: Pt): Pt => ({ x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f });

/** Head axes: ex along the eye line, ey down the face, and the eyes-to-chin distance. */
function axes(m: Markers) {
  const ex = { x: Math.cos(m.roll), y: Math.sin(m.roll) },
    ey = { x: -Math.sin(m.roll), y: Math.cos(m.roll) };
  const d = (m.chin.x - m.eyes.x) * ey.x + (m.chin.y - m.eyes.y) * ey.y;
  return { ex, ey, d };
}

/** Photo pixels → model pixels, or null when the markers are unusable. */
export function toModel(m: Markers): Affine | null {
  const { ex, ey, d } = axes(m);
  if (!(d > 4)) return null;
  const k = CANON.d / d;
  return {
    a: k * ex.x,
    b: k * ey.x,
    c: k * ex.y,
    d: k * ey.y,
    e: CANON.eyes.x - k * (ex.x * m.eyes.x + ex.y * m.eyes.y),
    f: CANON.eyes.y - k * (ey.x * m.eyes.x + ey.y * m.eyes.y),
  };
}

/** Most the canvas may grow past the training frame on each side, in model pixels (keeps runs fast). */
export const GROW = { side: 256, below: 320 };
/**
 * Smaller growth for phones. The model's memory use grows with the canvas (about 2 GB at the
 * full 1024×960, about 0.75 GB at 704×704), and iOS closes the tab past roughly 1.5 GB.
 * The training frame already holds the area an ID photo crops to, so the saved photo is
 * covered; only far edges of the editor preview may keep the old clothes.
 */
export const GROW_SMALL = { side: 96, below: 64 };

/**
 * The canvas the model runs on: the training frame (512×640, face in the trained place),
 * widened and lengthened to cover the whole photo, so the old clothes don't show at the
 * sides of a close-up. Sizes are multiples of 16 (the U-Net halves them four times).
 */
export function modelFrame(m: Markers, srcW: number, srcH: number, grow = GROW): { T: Affine; w: number; h: number } | null {
  const T0 = toModel(m);
  if (!T0) return null;
  const pts = [apply(T0, { x: 0, y: 0 }), apply(T0, { x: srcW, y: 0 }), apply(T0, { x: 0, y: srcH }), apply(T0, { x: srcW, y: srcH })];
  const minX = Math.min(...pts.map((p) => p.x)),
    maxX = Math.max(...pts.map((p) => p.x)),
    maxY = Math.max(...pts.map((p) => p.y));
  const x0 = Math.max(-grow.side, Math.floor(Math.min(0, minX) / 16) * 16);
  const x1 = Math.min(MODEL_W + grow.side, Math.ceil(Math.max(MODEL_W, maxX) / 16) * 16);
  const y1 = Math.min(MODEL_H + grow.below, Math.ceil(Math.max(MODEL_H, maxY) / 16) * 16);
  return { T: { ...T0, e: T0.e - x0 }, w: x1 - x0, h: y1 };
}

export function invert(m: Affine): Affine {
  const det = m.a * m.d - m.b * m.c;
  return {
    a: m.d / det,
    b: -m.b / det,
    c: -m.c / det,
    d: m.a / det,
    e: (m.c * m.f - m.d * m.e) / det,
    f: (m.b * m.e - m.a * m.f) / det,
  };
}

/**
 * The area the model may change, in model space (1 = may change), the same shape it was
 * trained with: everything below a line through the jaw corners and just under the chin,
 * softened with a Gaussian blur.
 */
export function jawMask(m: Markers, T: Affine, w = MODEL_W, h = MODEL_H): Float32Array {
  const H = MODEL_H; // offsets are in training units, whatever the canvas size
  const chin = apply(T, m.chin);
  const jaw = m.jaw ?? CANON.jaw;
  // After alignment the head axes are the model's x and y, and eyes-to-chin is CANON.d.
  const jl = { x: chin.x + jaw.l.x * CANON.d, y: chin.y + jaw.l.y * CANON.d };
  const jr = { x: chin.x + jaw.r.x * CANON.d, y: chin.y + jaw.r.y * CANON.d };
  const poly: Pt[] = [
    { x: 0, y: jl.y + 0.03 * H },
    { x: jl.x, y: jl.y + 0.02 * H },
    { x: chin.x, y: chin.y + 0.015 * H },
    { x: jr.x, y: jr.y + 0.02 * H },
    { x: w, y: jr.y + 0.03 * H },
    { x: w, y: h + 1 },
    { x: 0, y: h + 1 },
  ];
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const py = y + 0.5;
    for (let x = 0; x < w; x++) if (inside(poly, x + 0.5, py)) out[y * w + x] = 1;
  }
  gaussian(out, w, h, (4 * MODEL_W) / 384);
  return out;
}

function inside(poly: Pt[], x: number, y: number) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i],
      b = poly[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

/** Approximate Gaussian blur (three box blurs), edges clamped. In place. */
export function gaussian(a: Float32Array, w: number, h: number, sigma: number) {
  const r = Math.max(1, Math.round(Math.sqrt((12 * sigma * sigma) / 3 + 1) / 2));
  const tmp = new Float32Array(a.length);
  for (let pass = 0; pass < 3; pass++) {
    box(a, tmp, w, h, r, 1, w); // rows
    box(tmp, a, h, w, r, w, 1); // columns
  }
}
/** Box blur along lines: `n` samples per line, `lines` lines, `step` between samples, `stride` between lines. */
function box(src: Float32Array, dst: Float32Array, n: number, lines: number, r: number, step: number, stride: number) {
  const k = 1 / (2 * r + 1);
  for (let l = 0; l < lines; l++) {
    const o = l * stride;
    const at = (i: number) => src[o + Math.min(n - 1, Math.max(0, i)) * step];
    let s = 0;
    for (let i = -r; i <= r; i++) s += at(i);
    for (let i = 0; i < n; i++) {
      dst[o + i * step] = s * k;
      s += at(i + r + 1) - at(i - r);
    }
  }
}

/** RGBA (0..255) → model input, NCHW in -1..1. */
export function toInput(rgba: Uint8ClampedArray, w: number, h: number): Float32Array {
  const n = w * h;
  const x = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) x[k * n + i] = rgba[i * 4 + k] / 127.5 - 1;
  return x;
}

/**
 * Turn the model's output into an overlay (RGBA, model space). Alpha is the jaw mask, but
 * only where the model really changed the picture: elsewhere the photo shows through, so
 * the background and anything the model left alone keep their exact colours. `keep` (0..1,
 * 1 = may change) holds back hair that falls over the clothes and the background beside the
 * person. `force` (0..1) marks areas it must cover anyway (tucked hair). The overlay also
 * fades out at the canvas edges.
 */
export function overlay(
  out: Float32Array,
  input: Uint8ClampedArray,
  mask: Float32Array,
  w: number,
  h: number,
  keep: Float32Array | null = null,
  force: Float32Array | null = null,
): Uint8ClampedArray {
  const n = w * h;
  const diff = new Float32Array(n);
  const rgb = new Uint8ClampedArray(n * 3);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = 0; k < 3; k++) {
      const v = Math.round((out[k * n + i] + 1) * 127.5);
      rgb[i * 3 + k] = v;
      s += Math.abs(v - input[i * 4 + k]);
    }
    diff[i] = s / 3;
  }
  gaussian(diff, w, h, 2);
  const gate = new Float32Array(n);
  for (let i = 0; i < n; i++) gate[i] = Math.min(1, Math.max(0, (diff[i] - 4) / 12));
  gaussian(gate, w, h, 1.5);
  const res = new Uint8ClampedArray(n * 4);
  const fade = 6;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const edge = Math.min(1, (x + 0.5) / fade, (w - x - 0.5) / fade, (h - y - 0.5) / fade);
      res[i * 4] = rgb[i * 3];
      res[i * 4 + 1] = rgb[i * 3 + 1];
      res[i * 4 + 2] = rgb[i * 3 + 2];
      // `force`: areas the model must cover even where its colour is close to the input (tucked hair)
      const g = force ? Math.max(gate[i], force[i]) : gate[i];
      res[i * 4 + 3] = Math.round(255 * mask[i] * g * edge * (keep ? keep[i] : 1));
    }
  }
  return res;
}

/**
 * Shoulder line for tucking long hair behind the new clothes: how far below the chin the
 * top of the jacket sits, by distance from the face centre (both in eyes-to-chin units).
 * Measured on the training suits with MediaPipe's clothes class (median of 150 people), and
 * lowered next to the neck so hair there ends at the collar.
 */
const SHOULDER_X = [0, 0.45, 0.6, 0.75, 1.0, 1.3, 1.6, 2.0, 3.0, 6.0];
const SHOULDER_Y = [0.3, 0.2, 0.1, 0.14, 0.27, 0.42, 0.6, 0.82, 1.3, 2.8];
function shoulderY(x: number) {
  const ax = Math.abs(x);
  for (let i = 1; i < SHOULDER_X.length; i++)
    if (ax <= SHOULDER_X[i]) return SHOULDER_Y[i - 1] + ((ax - SHOULDER_X[i - 1]) / (SHOULDER_X[i] - SHOULDER_X[i - 1])) * (SHOULDER_Y[i] - SHOULDER_Y[i - 1]);
  return SHOULDER_Y[SHOULDER_Y.length - 1];
}

export interface Parts {
  hair: Float32Array;
  background: Float32Array;
  clothes: Float32Array;
}

/**
 * Tuck long hair behind the new clothes, as a studio would: hair that falls in front of the
 * body below the shoulder line is painted over with the outfit; hair above it stays on top.
 * Returns the model input with that hair filled in with the clothes' colours (so the model
 * draws clothes there), `force` (the filled area, which the outfit must cover), and `keep` (0..1, 1 = the outfit may show): not on the remaining hair,
 * and not on the background more than a few pixels beside the person. All in model space.
 */
export function tuckHair(rgba: Uint8ClampedArray, p: Parts, chin: Pt, w: number, h: number): { rgba: Uint8ClampedArray; keep: Float32Array; force: Float32Array } {
  const n = w * h;
  const front = new Float32Array(n),
    hairLeft = new Float32Array(n);
  // the segmenter often misses the dark ends of long hair over the clothes: also count dark
  // pixels joined to confident hair (within ~0.6 eyes-to-chin) as hair
  const luma = new Float32Array(n);
  for (let i = 0; i < n; i++) luma[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  const sure = darkReach(p.hair, luma, p.background, w, h, Math.round(0.6 * CANON.d));
  for (let y = 0; y < h; y++) {
    const Y = (y + 0.5 - chin.y) / CANON.d;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const below = Math.min(1, Math.max(0, ((Y - (shoulderY((x + 0.5 - chin.x) / CANON.d) - 0.03)) * CANON.d) / 4));
      // hair ends over the clothes are often only 0.2-0.5 "hair": count them fully
      const dark = sure[i] * Math.min(1, Math.max(0, (95 - luma[i]) / 30));
      front[i] = Math.max(Math.min(1, Math.max(0, (p.hair[i] - 0.1) / 0.35)), dark) * below;
      hairLeft[i] = p.hair[i] * (1 - below);
    }
  }
  // fill the hair in front of the body from nearby clothes (else from any non-hair body pixel)
  const near = maxFilter(front.map((v) => (v > 0.2 ? 1 : 0)), w, h, 2);
  const src = new Float32Array(n);
  let total = 0;
  for (let i = 0; i < n; i++) total += src[i] = (1 - near[i]) * (1 - p.hair[i]) * Math.min(1, Math.max(0, (p.clothes[i] - 0.5) * 4));
  if (total < 50) for (let i = 0; i < n; i++) src[i] = (1 - near[i]) * (1 - p.hair[i]) * (1 - p.background[i]);
  const fill = pushPull(rgba, src, w, h);
  // a little past the hair's soft edge, so no dark fringe is left for the model to copy
  const amt = maxFilter(front.map((v) => Math.min(1, v * 3)), w, h, 3);
  gaussian(amt, w, h, 1.5);
  const out = new Uint8ClampedArray(rgba);
  for (let i = 0; i < n; i++) {
    const a = amt[i];
    if (a <= 0) continue;
    for (let k = 0; k < 3; k++) out[i * 4 + k] = rgba[i * 4 + k] * (1 - a) + fill[i * 3 + k] * a;
  }
  // where the outfit may show
  const person = new Float32Array(n);
  for (let i = 0; i < n; i++) person[i] = 1 - p.background[i];
  const grown = maxFilter(person, w, h, 6); // the new jacket may be a bit wider than the old top
  gaussian(grown, w, h, 2);
  const keep = new Float32Array(n);
  for (let i = 0; i < n; i++) keep[i] = Math.min(1, Math.max(0, grown[i])) * Math.min(1, Math.max(0, 1 - hairLeft[i]));
  return { rgba: out, keep, force: amt };
}

/**
 * Fill RGB from the pixels with weight > 0 (coarse to fine "push-pull"): each pixel gets the
 * weighted colour of its known neighbourhood, from ever larger areas where nothing is known.
 * Returns RGB (3 per pixel).
 */
export function pushPull(rgba: Uint8ClampedArray, weight: Float32Array, w: number, h: number): Float32Array {
  type Level = { w: number; h: number; c: Float32Array; k: Float32Array };
  const base: Level = { w, h, c: new Float32Array(w * h * 3), k: Float32Array.from(weight) };
  for (let i = 0; i < w * h; i++) for (let j = 0; j < 3; j++) base.c[i * 3 + j] = rgba[i * 4 + j] * weight[i];
  const levels: Level[] = [base];
  while (levels[levels.length - 1].w > 1 || levels[levels.length - 1].h > 1) {
    const a = levels[levels.length - 1];
    const lw = Math.ceil(a.w / 2),
      lh = Math.ceil(a.h / 2);
    const b: Level = { w: lw, h: lh, c: new Float32Array(lw * lh * 3), k: new Float32Array(lw * lh) };
    for (let y = 0; y < a.h; y++)
      for (let x = 0; x < a.w; x++) {
        const i = y * a.w + x,
          o = (y >> 1) * lw + (x >> 1);
        b.k[o] += a.k[i];
        for (let j = 0; j < 3; j++) b.c[o * 3 + j] += a.c[i * 3 + j];
      }
    levels.push(b);
  }
  // colours (not premultiplied) from coarse to fine
  let up: Float32Array | null = null;
  let upW = 0,
    upH = 0;
  for (let l = levels.length - 1; l >= 0; l--) {
    const a = levels[l];
    const col = new Float32Array(a.w * a.h * 3);
    for (let y = 0; y < a.h; y++)
      for (let x = 0; x < a.w; x++) {
        const i = y * a.w + x;
        const t = Math.min(1, a.k[i] * (l === 0 ? 1 : 4 ** -l * 4));
        for (let j = 0; j < 3; j++) {
          const own = a.k[i] > 1e-6 ? a.c[i * 3 + j] / a.k[i] : 0;
          const coarse = up ? sample(up, upW, upH, (x + 0.5) / 2 - 0.5, (y + 0.5) / 2 - 0.5, j) : own;
          col[i * 3 + j] = own * t + coarse * (1 - t);
        }
      }
    up = col;
    upW = a.w;
    upH = a.h;
  }
  return up!;
}

/** Bilinear sample of channel j of an RGB image (edges clamped). */
function sample(c: Float32Array, w: number, h: number, x: number, y: number, j: number) {
  const cx = Math.min(w - 1, Math.max(0, x)),
    cy = Math.min(h - 1, Math.max(0, y));
  const x0 = Math.floor(cx),
    y0 = Math.floor(cy),
    x1 = Math.min(w - 1, x0 + 1),
    y1 = Math.min(h - 1, y0 + 1),
    fx = cx - x0,
    fy = cy - y0;
  const v = (xx: number, yy: number) => c[(yy * w + xx) * 3 + j];
  return (v(x0, y0) * (1 - fx) + v(x1, y0) * fx) * (1 - fy) + (v(x0, y1) * (1 - fx) + v(x1, y1) * fx) * fy;
}

/**
 * 1 where a pixel is dark (luma < 95), not background, and joined through such pixels to
 * confident hair within `reach` steps (4-connected); else 0.
 */
function darkReach(hair: Float32Array, luma: Float32Array, bg: Float32Array, w: number, h: number, reach: number): Float32Array {
  const n = w * h;
  const out = new Float32Array(n);
  const dist = new Int32Array(n).fill(-1);
  let queue: number[] = [];
  for (let i = 0; i < n; i++)
    if (hair[i] > 0.5) {
      dist[i] = 0;
      queue.push(i);
    }
  for (let step = 1; step <= reach && queue.length; step++) {
    const next: number[] = [];
    for (const i of queue) {
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= n || dist[j] >= 0) continue;
        if (luma[j] >= 95 || bg[j] > 0.7) continue;
        dist[j] = step;
        out[j] = 1;
        next.push(j);
      }
    }
    queue = next;
  }
  return out;
}

/** Square max filter of radius r (separable). */
function maxFilter(a: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(a.length),
    out = new Float32Array(a.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let m = 0;
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) m = Math.max(m, a[y * w + k]);
      tmp[y * w + x] = m;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let m = 0;
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) m = Math.max(m, tmp[k * w + x]);
      out[y * w + x] = m;
    }
  return out;
}
