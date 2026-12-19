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
export function jawMask(m: Markers, T: Affine): Float32Array {
  const w = MODEL_W,
    h = MODEL_H;
  const chin = apply(T, m.chin);
  const jaw = m.jaw ?? CANON.jaw;
  // After alignment the head axes are the model's x and y, and eyes-to-chin is CANON.d.
  const jl = { x: chin.x + jaw.l.x * CANON.d, y: chin.y + jaw.l.y * CANON.d };
  const jr = { x: chin.x + jaw.r.x * CANON.d, y: chin.y + jaw.r.y * CANON.d };
  const poly: Pt[] = [
    { x: 0, y: jl.y + 0.03 * h },
    { x: jl.x, y: jl.y + 0.02 * h },
    { x: chin.x, y: chin.y + 0.015 * h },
    { x: jr.x, y: jr.y + 0.02 * h },
    { x: w, y: jr.y + 0.03 * h },
    { x: w, y: h + 1 },
    { x: 0, y: h + 1 },
  ];
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const py = y + 0.5;
    for (let x = 0; x < w; x++) if (inside(poly, x + 0.5, py)) out[y * w + x] = 1;
  }
  gaussian(out, w, h, (4 * w) / 384);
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
 * the background and anything the model left alone keep their exact colours. The overlay
 * also fades out at the model's left, right and bottom edges.
 */
export function overlay(out: Float32Array, input: Uint8ClampedArray, mask: Float32Array, w: number, h: number): Uint8ClampedArray {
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
      res[i * 4 + 3] = Math.round(255 * mask[i] * gate[i] * edge);
    }
  }
  return res;
}
