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

/**
 * Put back the photo's background where both the photo and the new picture show background,
 * after moving the new picture's background colour to the photo's (FLUX shifts it a little).
 * Changes `out` in place; returns how much of the new picture to use there (0..1).
 */
export function matchBackground(out: Uint8ClampedArray, input: Uint8ClampedArray, bgIn: Float32Array, bgOut: Float32Array, w: number, h: number): Float32Array {
  const n = bgIn.length;
  const diffs: number[][] = [[], [], []];
  for (let i = 0; i < n; i += 3) if (bgIn[i] > 0.9 && bgOut[i] > 0.9) for (let k = 0; k < 3; k++) diffs[k].push(input[i * 4 + k] - out[i * 4 + k]);
  const off = diffs.map((d) => (d.length > 200 ? d.sort((a, b) => a - b)[d.length >> 1] : 0));
  // Background in both, over a wide area only: thin light stripes on a shirt can read as
  // background, and the old shirt would show through the new one there.
  const both = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) out[i * 4 + k] = out[i * 4 + k] + off[k] * bgOut[i];
    both[i] = Math.min(bgIn[i], bgOut[i]);
  }
  return offWall(both, w, h);
}

/** 1 on and just around everything that isn't `wall`. */
export function offWall(wall: Float32Array, w: number, h: number): Float32Array {
  const use = maxFilter(wall.map((v) => 1 - v), w, h, Math.round(w / 40));
  gaussian(use, w, h, 3);
  return use;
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
 * the background and anything the model left alone keep their exact colours. The overlay also
 * fades out at the canvas edges. `fitClothes` then holds back the face, neck and hair.
 */
export function overlay(
  out: Float32Array,
  input: Uint8ClampedArray,
  mask: Float32Array,
  w: number,
  h: number,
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
      const g = gate[i];
      res[i * 4 + 3] = Math.round(255 * mask[i] * g * edge);
    }
  }
  return res;
}

/** Hair, background and skin chances (0..1) of one picture, in model space. */
export interface BodyMaps {
  hair: Float32Array;
  background: Float32Array;
  /** Face only (not the neck). */
  face: Float32Array;
  /** Face, neck and body skin. */
  skin: Float32Array;
  clothes: Float32Array;
}

/**
 * Fit the new picture `out` (RGBA) to the photo `input`, and return how much of it to use (0..1):
 *
 * - The face and the neck stay the photo's own. A generated picture never has the chin in exactly
 *   the same place or shade, so a neck taken from it leaves a line that looks like a double chin.
 * - New skin, where the old clothes covered the neck, is moved to the photo's skin colour.
 * - Hair that falls over the clothes stays on top (see `realHair`).
 * - The background stays the photo's own, but only where *both* pictures show background: a light
 *   stripe on the old clothes can read as background in the photo alone, and would show through.
 *   When `wall` is given, it says where the background is instead.
 */
export function fitClothes(
  out: Uint8ClampedArray,
  input: Uint8ClampedArray,
  before: BodyMaps,
  after: BodyMaps,
  chinY: number,
  w: number,
  h: number,
  wall: Float32Array | null = null,
): Float32Array {
  const n = w * h;
  const use = wall ? offWall(wall, w, h) : matchBackground(out, input, before.background, after.background, w, h);

  // Skin in both pictures, less a margin where a collar's edge and its shadow lie.
  const notBoth = new Float32Array(n);
  for (let i = 0; i < n; i++) notBoth[i] = Math.min(before.skin[i], after.skin[i]) > 0.5 ? 0 : 1;
  const edge = maxFilter(notBoth, w, h, SKIN_MARGIN);
  const own = edge.map((v) => 1 - v);
  matchSkin(out, input, own, after.skin, w, h);
  gaussian(own, w, h, SKIN_MARGIN / 2);

  const { hair, colour } = realHair(input, before, after, chinY, w, h);
  const beside = maxFilter(before.clothes, w, h, BESIDE);
  for (let i = 0; i < n; i++) {
    // The segmenter is rarely fully sure (about 0.9 on a shirt); a soft 0.9 would let a tenth of
    // the old clothes show through the new ones, so firm up the middle of the range.
    use[i] = firm(use[i]) * firm(1 - hair[i]) * (1 - own[i]) * firm(1 - before.face[i]);
    // hair drawn on the wall, wider than the person's own
    use[i] *= firm(1 - Math.min(before.background[i], after.hair[i]));
    // The outer strands carry a glow of the old clothes: give them the colour of the rest of the hair.
    const tint = colour ? firm(beside[i]) * firm(before.hair[i]) * (1 - own[i]) * (1 - use[i]) : 0;
    if (tint > 0) {
      const l = lum(input, i),
        a = use[i] + tint;
      for (let k = 0; k < 3; k++) out[i * 4 + k] = (use[i] * out[i * 4 + k] + tint * l * colour![k]) / a;
      use[i] = a;
    }
  }
  return use;
}

const SKIN_MARGIN = 6;
/** How far from the old clothes hair may be mixed with them. */
const BESIDE = 6;
const lum = (px: Uint8ClampedArray, i: number) => 0.3 * px[i * 4] + 0.59 * px[i * 4 + 1] + 0.11 * px[i * 4 + 2];
const firm = (v: number) => Math.min(1, Math.max(0, (v - 0.15) / 0.7));

/**
 * The background, less what lies below the first clothes in a column (a light stripe on a top can
 * read as background).
 */
export function wallOnly(m: BodyMaps, w: number, h: number): Float32Array {
  const out = Float32Array.from(m.background);
  for (let x = 0; x < w; x++) {
    let on = false;
    for (let y = 0; y < h; y++) {
      on ||= m.clothes[y * w + x] > 0.3;
      if (on) out[y * w + x] = 0;
    }
  }
  return out;
}

/** True when the old clothes have bold stripes, checks or prints: much of them is far from their main colour. */
export function isPatterned(input: Uint8ClampedArray, m: BodyMaps): boolean {
  const at: number[] = [];
  for (let i = 0; i < m.clothes.length; i += 3) if (m.clothes[i] > 0.9 && m.hair[i] < 0.05) at.push(i);
  if (at.length < 100) return false;
  const main = [0, 1, 2].map((k) => at.map((i) => input[i * 4 + k]).sort((a, b) => a - b)[at.length >> 1]);
  const far = at.filter((i) => Math.max(...main.map((v, k) => Math.abs(input[i * 4 + k] - v))) > 70);
  return far.length / at.length > 0.05;
}

/**
 * The photo (RGBA) with the old clothes painted in one plain colour, for the on-device model. It
 * copies bold stripes and checks into the new clothes, and leaves patches of the old ones far from
 * the face; starting from the colour of the new outfit, neither shows. `wall` is from `wallOnly`.
 */
export function plainClothes(input: Uint8ClampedArray, m: BodyMaps, wall: Float32Array, colour: readonly number[], w: number, h: number): Uint8ClampedArray {
  const n = w * h;
  const area = new Float32Array(n);
  for (let i = 0; i < n; i++) area[i] = Math.max(0, 1 - m.hair[i] - m.skin[i] - wall[i]);
  gaussian(area, w, h, 1.5);
  const out = Uint8ClampedArray.from(input);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) out[i * 4 + k] += (colour[k] - out[i * 4 + k]) * firm(area[i]);
  return out;
}

/**
 * The on-device model leaves pale patches on a dark jacket near the shoulders and sleeves. Paint
 * them in the jacket's `colour`; the shirt and tie, within `half` pixels of the chin's `x`, stay.
 */
export function fillJacket(out: Uint8ClampedArray, m: BodyMaps, wall: Float32Array, colour: readonly number[], x: number, half: number, w: number, h: number) {
  const pale = new Float32Array(w * h);
  for (let i = 0; i < pale.length; i++) {
    const side = (Math.abs((i % w) - x) - half) / 12;
    if (side > 0) pale[i] = Math.min(1, side) * Math.min(1, Math.max(0, (lum(out, i) - 60) / 30)) * (1 - wall[i]) * (1 - m.hair[i]);
  }
  const area = maxFilter(pale, w, h, 3); // with the blurry rim of each patch
  gaussian(area, w, h, 2);
  for (let i = 0; i < area.length; i++) for (let k = 0; k < 3; k++) out[i * 4 + k] += (colour[k] - out[i * 4 + k]) * area[i];
}

/**
 * The photo's hair without the old clothes that were taken for hair: a stripe that runs down from
 * the shoulder can look like a lock of hair, and cloth shows between the strands at the ends.
 * Such a pixel doesn't have a colour of the hair around the head. To spare hair whose ends have
 * another colour, it must also be a colour of the old clothes, lie right beside them (a mix of
 * both), or not be hair in the new picture. `colour` is the head hair's RGB for a brightness of 1.
 */
export function realHair(input: Uint8ClampedArray, before: BodyMaps, after: BodyMaps, chinY: number, w: number, h: number): { hair: Float32Array; colour: number[] | null } {
  const n = w * h;
  const onHead = (i: number) => before.hair[i] > 0.8 && i < chinY * w;
  const headHair = colourSet(input, n, onHead);
  if (!headHair) return { hair: before.hair, colour: null };
  const sum = [0, 0, 0];
  for (let i = 0; i < n; i++) if (onHead(i)) for (let k = 0; k < 3; k++) sum[k] += input[i * 4 + k];
  const bright = Math.max(1, 0.3 * sum[0] + 0.59 * sum[1] + 0.11 * sum[2]);
  const cloth = colourSet(input, n, (i) => before.clothes[i] > 0.9 && before.hair[i] < 0.05);
  const still = maxFilter(after.hair, w, h, 6);
  const beside = maxFilter(before.clothes, w, h, BESIDE);
  const cut = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (before.hair[i] < 0.02) continue;
    cut[i] = (1 - headHair(i)) * Math.max(1 - firm(still[i]), firm(beside[i]), cloth ? cloth(i) : 0);
  }
  gaussian(cut, w, h, 0.7);
  return { hair: before.hair.map((v, i) => v * (1 - cut[i])), colour: sum.map((v) => v / bright) };
}

/** How well a pixel's colour is represented (0..1) among the `pick`ed pixels; null with too few of them. */
function colourSet(px: Uint8ClampedArray, n: number, pick: (i: number) => boolean): ((i: number) => number) | null {
  const B = 16; // boxes per channel
  const box = (i: number) => (px[i * 4] >> 4) * B * B + (px[i * 4 + 1] >> 4) * B + (px[i * 4 + 2] >> 4);
  const count = new Float32Array(B * B * B);
  let total = 0;
  for (let i = 0; i < n; i++)
    if (pick(i)) {
      count[box(i)]++;
      total++;
    }
  if (total < 200) return null;
  // a colour also counts for the boxes next to its own
  const near = new Float32Array(count.length);
  for (let r = 0; r < B; r++)
    for (let g = 0; g < B; g++)
      for (let b = 0; b < B; b++) {
        const c = count[r * B * B + g * B + b];
        if (!c) continue;
        for (let x = Math.max(0, r - 1); x <= Math.min(B - 1, r + 1); x++)
          for (let y = Math.max(0, g - 1); y <= Math.min(B - 1, g + 1); y++) for (let z = Math.max(0, b - 1); z <= Math.min(B - 1, b + 1); z++) near[x * B * B + y * B + z] += c;
      }
  return (i) => Math.min(1, near[box(i)] / total / 0.005);
}

/**
 * Move the skin of `out` to the photo's skin colour. The difference is measured where both show
 * the same skin (`own`) and spread from there, so it fits the light on each side of the neck.
 */
function matchSkin(out: Uint8ClampedArray, input: Uint8ClampedArray, own: Float32Array, skin: Float32Array, w: number, h: number) {
  const n = w * h;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += own[i];
  if (sum < 200) return;
  // near differences count most; farther away the wide average takes over
  const near = Float32Array.from(own),
    wide = Float32Array.from(own);
  gaussian(near, w, h, 10);
  gaussian(wide, w, h, 50);
  for (let k = 0; k < 3; k++) {
    const a = new Float32Array(n);
    let mean = 0;
    for (let i = 0; i < n; i++) if (own[i]) mean += a[i] = input[i * 4 + k] - out[i * 4 + k];
    mean /= sum;
    const b = Float32Array.from(a);
    gaussian(a, w, h, 10);
    gaussian(b, w, h, 50);
    for (let i = 0; i < n; i++) {
      const far = (b[i] + mean * 0.01) / (wide[i] + 0.01);
      out[i * 4 + k] += ((a[i] + far * 0.05) / (near[i] + 0.05)) * firm(skin[i]);
    }
  }
}

/** Square max filter of radius r (separable). */
export function maxFilter(a: Float32Array, w: number, h: number, r: number): Float32Array {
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
