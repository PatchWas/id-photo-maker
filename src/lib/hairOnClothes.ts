// Hair that lies on clothes of its own colour (no DOM, unit-tested in tests/hairOnClothes.test.ts).
//
// The hair finder is unsure where black hair falls over a black top, and part of the hair is then
// covered by the new outfit. Extra looks at brightened copies of the photo find most of it, and a
// lock of hair that is found above and below a gap is taken to run through the gap. All of this
// only counts for pixels that have the colour of the person's hair, so photos where the hair and
// the clothes differ in colour come out exactly as before.

import { gaussian, maxFilter } from './outfitModel';

export interface HairMaps {
  w: number;
  h: number;
  /** Chances 0..1 per pixel. */
  hair: Float32Array;
  background: Float32Array;
  clothes: Float32Array;
}

/** RGBA with a brightening gamma curve (below 1 is brighter), which opens up the shadows. */
export function brighten(rgba: Uint8ClampedArray, gamma: number): Uint8ClampedArray<ArrayBuffer> {
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = Math.round(255 * Math.pow(v / 255, gamma));
  const out = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    for (let k = 0; k < 3; k++) out[i + k] = lut[rgba[i + k]];
    out[i + 3] = rgba[i + 3];
  }
  return out;
}

const smooth = (e0: number, e1: number, x: number) => {
  const v = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return v * v * (3 - 2 * v);
};

/** Bilinear sample of a (w×h) map at relative position (u, v) in 0..1. */
function sample(a: Float32Array, w: number, h: number, u: number, v: number): number {
  const x = Math.min(w - 1, Math.max(0, u * w - 0.5)),
    y = Math.min(h - 1, Math.max(0, v * h - 0.5));
  const x0 = Math.floor(x),
    y0 = Math.floor(y);
  const x1 = Math.min(w - 1, x0 + 1),
    y1 = Math.min(h - 1, y0 + 1);
  const fx = x - x0,
    fy = y - y0;
  return (a[y0 * w + x0] * (1 - fx) + a[y0 * w + x1] * fx) * (1 - fy) + (a[y1 * w + x0] * (1 - fx) + a[y1 * w + x1] * fx) * fy;
}

function resize(a: Float32Array, w: number, h: number, W: number, H: number): Float32Array {
  if (w === W && h === H) return a;
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[y * W + x] = sample(a, w, h, (x + 0.5) / W, (y + 0.5) / H);
  return out;
}

/**
 * How much each pixel has the colour of the hair (0..1): its distance to the line from the
 * hair's dark to its light shades. Null when there is too little sure hair to tell.
 */
export function hairColour(px: Uint8ClampedArray, hair: Float32Array): Float32Array | null {
  const lum = (i: number) => 0.3 * px[i * 4] + 0.59 * px[i * 4 + 1] + 0.11 * px[i * 4 + 2];
  const sure: number[] = [];
  for (let i = 0; i < hair.length; i++) if (hair[i] > 0.8) sure.push(i);
  if (sure.length < 50) return null;
  sure.sort((a, b) => lum(a) - lum(b));
  // average colour of a slice of the hair pixels, ordered from dark to light
  const mean = (from: number, to: number) => {
    const s = sure.slice(Math.floor(from * sure.length), Math.ceil(to * sure.length));
    return [0, 1, 2].map((k) => s.reduce((t, i) => t + px[i * 4 + k], 0) / s.length);
  };
  const a = mean(0.05, 0.2),
    b = mean(0.75, 0.9);
  const d = [0, 1, 2].map((k) => b[k] - a[k]);
  const L2 = Math.max(1, d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
  const out = new Float32Array(hair.length);
  for (let i = 0; i < out.length; i++) {
    const e = [0, 1, 2].map((k) => px[i * 4 + k] - a[k]);
    const t = Math.min(1, Math.max(0, (e[0] * d[0] + e[1] * d[1] + e[2] * d[2]) / L2));
    out[i] = 1 - smooth(18, 40, Math.hypot(e[0] - t * d[0], e[1] - t * d[1], e[2] - t * d[2]));
  }
  return out;
}

/** Longest gap in a lock of hair that is bridged, as a part of the photo's height. */
const GAP = 0.22;

const minFilter = (a: Float32Array, w: number, h: number, r: number) => maxFilter(a.map((v) => 1 - v), w, h, r).map((v) => 1 - v);

/**
 * `hair` (0 or 1) with short gaps inside thick locks filled. Hair hangs down, so a gap counts when
 * the same column has hair above and below it. Thin strands don't count as a lock, and slivers
 * are left out, so a loose strand above a curl doesn't pull in the clothes between them.
 */
export function fillLocks(hair: Float32Array, w: number, h: number): Float32Array {
  const r = Math.max(1, Math.round(w * 0.018));
  const thick = maxFilter(minFilter(hair, w, h, r), w, h, r);
  const max = Math.round(h * GAP);
  const gaps = new Float32Array(w * h);
  for (let x = 0; x < w; x++) {
    let last = -1;
    for (let y = 0; y < h; y++) {
      if (thick[y * w + x] < 0.5) continue;
      if (last >= 0 && y - last > 1 && y - last <= max) for (let k = last + 1; k < y; k++) gaps[k * w + x] = 1;
      last = y;
    }
  }
  const wide = maxFilter(minFilter(gaps, w, h, r), w, h, r);
  const all = hair.map((v, i) => Math.max(v, wide[i]));
  // close the slits left between the filled gap and the hair around it
  const c = Math.max(1, Math.round(w * 0.016));
  return minFilter(maxFilter(all, w, h, c), w, h, c);
}

/** The hair map of `base`, with hair on same-colour clothes added. `looks` are the maps of brightened copies, `photo` the plain photo. */
export function addSameColourHair(base: HairMaps, looks: HairMaps[], photo: { data: Uint8ClampedArray; w: number; h: number }): Float32Array {
  const { w, h } = photo;
  const n = w * h;
  const hair = resize(base.hair, base.w, base.h, w, h);
  const clothes = resize(base.clothes, base.w, base.h, w, h);
  const like = hairColour(photo.data, hair);
  if (!like) return base.hair;
  const best = Float32Array.from(hair);
  for (const l of looks) {
    const v = resize(l.hair, l.w, l.h, w, h);
    for (let i = 0; i < n; i++) best[i] = Math.max(best[i], v[i]);
  }
  // Only where the choice is between hair and clothes, and only for hair-coloured pixels.
  const found = new Float32Array(n);
  for (let i = 0; i < n; i++) found[i] = smooth(0.2, 0.6, best[i]) * like[i] * smooth(0.02, 0.1, hair[i] + clothes[i]);
  const filled = fillLocks(found.map((v, i) => (Math.max(v, hair[i]) > 0.5 ? 1 : 0)), w, h);
  gaussian(filled, w, h, 1.5);
  for (let i = 0; i < n; i++) found[i] = Math.max(found[i], filled[i] * like[i] * smooth(0.3, 0.6, clothes[i]));
  const out = new Float32Array(base.hair.length);
  for (let y = 0; y < base.h; y++)
    for (let x = 0; x < base.w; x++) {
      const i = y * base.w + x;
      out[i] = Math.max(base.hair[i], sample(found, w, h, (x + 0.5) / base.w, (y + 0.5) / base.h));
    }
  return out;
}
