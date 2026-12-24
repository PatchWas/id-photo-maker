// Retouch tools: skin, whitening, makeup and face shape. Classic image processing guided by the
// face landmarks the app already finds on this device; nothing is uploaded and no extra model is
// needed. Pure functions on RGBA pixels (no DOM), so they run in tests too.
//
// Everything works on the finished photo in output pixels, after the background, outfit and
// light. Sizes follow the face, so the preview and the export look the same.
import type { Pt } from './geometry';
import { boxMean } from './lightMath';

/** All sliders. 0 = no change. */
export interface Retouch {
  // face shape
  slim: number; // 0..100
  jaw: number; // 0..100
  eyes: number; // 0..100
  nose: number; // 0..100
  /** Level the shoulders: + lowers the one on the right of the photo, - the one on the left. */
  shoulders: number; // -50..50
  // skin
  whiten: number; // 0..100
  tone: number; // -50 (cool) .. 50 (warm)
  smooth: number; // 0..100
  even: number; // 0..100
  darkCircles: number; // 0..100
  brightEyes: number; // 0..100
  // makeup
  lips: number; // 0..100
  lipColor: string;
  blush: number; // 0..100
  brows: number; // 0..100
  // whole photo
  brightness: number; // -50..50
  contrast: number; // -50..50
}

export type RetouchKey = Exclude<keyof Retouch, 'lipColor'>;

export const LIP_COLORS = ['#C9737A', '#D4574E', '#B8324A', '#C8577E', '#A5604F'];

export const initialRetouch: Retouch = {
  slim: 0,
  jaw: 0,
  eyes: 0,
  nose: 0,
  shoulders: 0,
  whiten: 0,
  tone: 0,
  smooth: 0,
  even: 0,
  darkCircles: 0,
  brightEyes: 0,
  lips: 0,
  lipColor: LIP_COLORS[0],
  blush: 0,
  brows: 0,
  brightness: 0,
  contrast: 0,
};

export const SHAPE_KEYS = ['slim', 'jaw', 'eyes', 'nose', 'shoulders'] as const satisfies readonly RetouchKey[];
export const SKIN_KEYS = ['whiten', 'tone', 'smooth', 'even', 'darkCircles', 'brightEyes'] as const satisfies readonly RetouchKey[];
export const MAKEUP_KEYS = ['lips', 'blush', 'brows'] as const satisfies readonly RetouchKey[];
export const LIGHT_KEYS = ['brightness', 'contrast'] as const satisfies readonly RetouchKey[];
/** The skin sliders that "Auto beauty" sets in one tap. */
export const BEAUTY_KEYS = ['smooth', 'even', 'darkCircles', 'brightEyes'] as const satisfies readonly RetouchKey[];

export type BeautyLevel = 'off' | 'natural' | 'clear' | 'full';
export const BEAUTY_LEVELS: Record<BeautyLevel, Pick<Retouch, (typeof BEAUTY_KEYS)[number]>> = {
  off: { smooth: 0, even: 0, darkCircles: 0, brightEyes: 0 },
  natural: { smooth: 30, even: 30, darkCircles: 30, brightEyes: 15 },
  clear: { smooth: 55, even: 55, darkCircles: 50, brightEyes: 30 },
  full: { smooth: 80, even: 80, darkCircles: 70, brightEyes: 45 },
};

/** The one-tap level these sliders match, or null when the user set their own mix. */
export const beautyLevel = (r: Retouch): BeautyLevel | null =>
  (Object.keys(BEAUTY_LEVELS) as BeautyLevel[]).find((l) => BEAUTY_KEYS.every((k) => BEAUTY_LEVELS[l][k] === r[k])) ?? null;

/** Is any of these sliders away from zero? */
export const anyOn = (r: Retouch, keys: readonly RetouchKey[]) => keys.some((k) => r[k] !== 0);

/* ---------- face geometry ---------- */

// MediaPipe face mesh indices. "Right" is the person's right: the left side of the photo.
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const LIPS_OUT = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];
const LIPS_IN = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191];
const EYES = [
  [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
  [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466],
];
const EYE_CORNERS = [
  [33, 133],
  [362, 263],
];
const BROWS = [
  [70, 63, 105, 66, 107, 55, 65, 52, 53, 46],
  [300, 293, 334, 296, 336, 285, 295, 282, 283, 276],
];
const CHEEKS = [
  [50, 205],
  [280, 425],
];
const NOSTRILS = [98, 97, 2, 326, 327, 278, 1, 48];
const [NOSE_R, NOSE_L, NOSE_TIP] = [48, 278, 1];
const [SIDE_R, SIDE_L, CHIN, FOREHEAD, MOUTH_R, MOUTH_L] = [234, 454, 152, 10, 61, 291];
/** Landmarks a face needs for the retouch tools (the mesh without the irises). */
export const MESH_POINTS = 468;

const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const luma = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

/* ---------- soft masks ---------- */

/** A mask over part of the image: values 0..1, row by row. */
interface Region {
  x0: number;
  y0: number;
  w: number;
  h: number;
  a: Float32Array;
}

function region(pts: Pt[], pad: number, W: number, H: number): Region | null {
  const xs = pts.map((p) => p.x),
    ys = pts.map((p) => p.y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs) - pad)),
    y0 = Math.max(0, Math.floor(Math.min(...ys) - pad));
  const x1 = Math.min(W, Math.ceil(Math.max(...xs) + pad)),
    y1 = Math.min(H, Math.ceil(Math.max(...ys) + pad));
  return x1 - x0 < 2 || y1 - y0 < 2 ? null : { x0, y0, w: x1 - x0, h: y1 - y0, a: new Float32Array((x1 - x0) * (y1 - y0)) };
}

/** The part of a whole-image skin map that holds this face and any skin near it (ears, neck, chest). */
function skinRegion(skin: Float32Array, oval: Pt[], fw: number, W: number, H: number): Region | null {
  const m = region(oval, fw * 0.08, W, H);
  if (!m) return null;
  let { x0, y0 } = m,
    x1 = x0 + m.w,
    y1 = y0 + m.h;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (skin[y * W + x] > 0.05) {
        if (x < x0) x0 = x;
        if (x >= x1) x1 = x + 1;
        if (y < y0) y0 = y;
        if (y >= y1) y1 = y + 1;
      }
  const w = x1 - x0,
    h = y1 - y0;
  const a = new Float32Array(w * h);
  for (let y = 0; y < h; y++) a.set(skin.subarray((y0 + y) * W + x0, (y0 + y) * W + x1), y * w);
  return { x0, y0, w, h, a };
}

/** Fill a polygon (even-odd) with `v`. */
function fill(m: Region, poly: Pt[], v = 1) {
  for (let y = 0; y < m.h; y++) {
    const cy = m.y0 + y + 0.5;
    const cross: number[] = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i],
        q = poly[(i + 1) % poly.length];
      if (p.y <= cy !== q.y <= cy) cross.push(p.x + ((cy - p.y) / (q.y - p.y)) * (q.x - p.x));
    }
    cross.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cross.length; i += 2) {
      const a = Math.max(0, Math.ceil(cross[i] - m.x0 - 0.5)),
        b = Math.min(m.w - 1, Math.floor(cross[i + 1] - m.x0 - 0.5));
      for (let x = a; x <= b; x++) m.a[y * m.w + x] = v;
    }
  }
}

/** Soften the edge of a mask over about `r` pixels. */
function soften(m: Region, r: number) {
  const k = Math.max(1, Math.round(r / 2));
  m.a = boxMean(boxMean(m.a, m.w, m.h, k), m.w, m.h, k);
}

/** Push the points of a polygon away from its centre by `d` pixels. */
function grow(poly: Pt[], d: number): Pt[] {
  const c = poly.reduce((s, p) => ({ x: s.x + p.x / poly.length, y: s.y + p.y / poly.length }), { x: 0, y: 0 });
  return poly.map((p) => {
    const l = dist(p, c) || 1;
    return { x: p.x + ((p.x - c.x) / l) * d, y: p.y + ((p.y - c.y) / l) * d };
  });
}

function each(m: Region, W: number, f: (o: number, a: number, i: number) => void) {
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++) {
      const i = y * m.w + x;
      if (m.a[i] > 0.003) f(((m.y0 + y) * W + m.x0 + x) * 4, m.a[i], i);
    }
}

/* ---------- colour tools ---------- */

/** What a face looks like, in output pixels: landmarks plus an optional map of where skin is. */
export interface FaceInput {
  /** MediaPipe face mesh in output pixels. */
  pts: Pt[];
  /** Chance of skin per output pixel (0..1), from the segmenter. Without it only the face oval counts as skin. */
  skin?: Float32Array | null;
}

/** Average skin colour, from patches on both cheeks. */
function skinColour(d: Uint8ClampedArray, W: number, H: number, pts: Pt[]): [number, number, number] {
  const r = Math.max(1, Math.round(dist(pts[SIDE_R], pts[SIDE_L]) * 0.04));
  const px: [number, number, number][] = [];
  for (const i of CHEEKS.flat()) {
    const cx = Math.round(pts[i].x),
      cy = Math.round(pts[i].y);
    for (let y = Math.max(0, cy - r); y <= Math.min(H - 1, cy + r); y++)
      for (let x = Math.max(0, cx - r); x <= Math.min(W - 1, cx + r); x++) {
        const o = (y * W + x) * 4;
        px.push([d[o], d[o + 1], d[o + 2]]);
      }
  }
  if (!px.length) return [200, 160, 140];
  // the middle half by brightness, so a highlight or a strand of hair doesn't count
  px.sort((a, b) => luma(...a) - luma(...b));
  const m = px.slice(Math.floor(px.length / 4), Math.max(Math.floor(px.length / 4) + 1, Math.ceil((px.length * 3) / 4)));
  return [0, 1, 2].map((k) => m.reduce((s, p) => s + p[k], 0) / m.length) as [number, number, number];
}

/** How far a pixel may be from the skin colour (in Cb/Cr) and still count as skin. */
const CHROMA_SIGMA = 16;

/** Skin, whitening, eyes and makeup, in place. */
export function retouchColour(d: Uint8ClampedArray, W: number, H: number, face: FaceInput, r: Retouch) {
  const { pts } = face;
  if (pts.length < MESH_POINTS) return;
  if (!anyOn(r, SKIN_KEYS) && !anyOn(r, MAKEUP_KEYS)) return;
  const fw = dist(pts[SIDE_R], pts[SIDE_L]);
  if (fw < 12) return;
  const at = (idx: readonly number[]) => idx.map((i) => pts[i]);
  const tone = skinColour(d, W, H, pts);
  const tl = luma(...tone);
  const tcb = tone[2] - tl,
    tcr = tone[0] - tl;
  /** 0..1: does this pixel have the colour of this person's skin? Hair, eyes and clothes don't. */
  const skinLike = (o: number) => {
    const l = luma(d[o], d[o + 1], d[o + 2]);
    // chroma shrinks with brightness, so compare at the skin's own brightness
    const k = tl / Math.max(24, l);
    const a = (d[o + 2] - l) * k - tcb,
      b = (d[o] - l) * k - tcr;
    return Math.exp(-(a * a + b * b) / (2 * CHROMA_SIGMA * CHROMA_SIGMA * 2)) * smoothstep(tl * 0.28, tl * 0.55, l);
  };

  // Lifting the forehead line a little covers skin up to the hair; skinLike stops at the hair.
  const up = { x: (pts[FOREHEAD].x - pts[CHIN].x) * 0.06, y: (pts[FOREHEAD].y - pts[CHIN].y) * 0.06 };
  const oval = OVAL.map((i) => (pts[i].y < pts[SIDE_R].y && pts[i].y < pts[SIDE_L].y ? { x: pts[i].x + up.x, y: pts[i].y + up.y } : pts[i]));

  if (anyOn(r, ['whiten', 'tone', 'smooth', 'even'])) {
    const m = face.skin ? skinRegion(face.skin, oval, fw, W, H) : region(oval, fw * 0.08, W, H);
    if (m) {
      const f = face.skin ? region(oval, fw * 0.08, W, H) : m;
      if (f) {
        fill(f, oval);
        soften(f, fw * 0.05);
        if (f !== m)
          each(f, W, (o, a) => {
            const i = (Math.floor(o / 4 / W) - m.y0) * m.w + ((o / 4) % W) - m.x0;
            m.a[i] = Math.max(m.a[i], a);
          });
      }
      each(m, W, (o, a, i) => (m.a[i] = a * skinLike(o)));
      soften(m, Math.max(2, fw * 0.012)); // no speckle where the colour test flickers
      if (r.smooth || r.even) smoothSkin(d, W, m, pts, fw, r.smooth / 100, r.even / 100);
      if (r.whiten || r.tone) whiten(d, W, m, r.whiten / 100, r.tone / 50);
    }
  }
  if (r.darkCircles) for (const s of [0, 1]) underEye(d, W, H, pts, s, fw, r.darkCircles / 100, skinLike);
  if (r.brightEyes) for (const e of EYES) brightEye(d, W, H, at(e), fw, r.brightEyes / 100);
  if (r.brows) for (const b of BROWS) brow(d, W, H, at(b), fw, tl, r.brows / 100);
  if (r.blush) for (const s of [0, 1]) blush(d, W, H, pts, s, fw, r.blush / 100, skinLike);
  if (r.lips) lips(d, W, H, at(LIPS_OUT), at(LIPS_IN), fw, hex(r.lipColor), r.lips / 100);
}

/** Smaller pores and spots (smooth) and fewer red or dark patches (even), away from the eyes, brows, nostrils and lips. */
function smoothSkin(d: Uint8ClampedArray, W: number, m: Region, pts: Pt[], fw: number, smooth: number, even: number) {
  const at = (idx: readonly number[], g: number) => grow(idx.map((i) => pts[i]), g * fw);
  const n = m.w * m.h;
  const keep: Region = { ...m, a: new Float32Array(n) };
  for (const e of EYES) fill(keep, at(e, 0.025));
  for (const b of BROWS) fill(keep, at(b, 0.02));
  fill(keep, at(LIPS_OUT, 0.015));
  fill(keep, at(NOSTRILS, 0.01));
  soften(keep, fw * 0.025);
  const ch = [0, 1, 2].map(() => new Float32Array(n));
  const wm = new Float32Array(n);
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++) {
      const i = y * m.w + x,
        o = ((m.y0 + y) * W + m.x0 + x) * 4;
      wm[i] = m.a[i] * (1 - keep.a[i]) + 1e-4;
      for (let k = 0; k < 3; k++) ch[k][i] = d[o + k] * wm[i];
    }
  // Averages over skin only, so hair and lips never bleed in.
  const blur = (radius: number) => {
    const two = (a: Float32Array) => boxMean(boxMean(a, m.w, m.h, radius), m.w, m.h, radius);
    const w = two(wm);
    return ch.map((c) => two(c).map((v, i) => v / w[i]));
  };
  const near = blur(Math.max(1, Math.round(fw * 0.022)));
  const wide = even ? blur(Math.max(2, Math.round(fw * 0.09))) : null;
  each(m, W, (o, a, i) => {
    const s = a * (1 - keep.a[i]);
    if (s <= 0.003) return;
    if (wide) {
      // colour towards the surrounding skin; darker patches up, brightness of the face shape kept
      const l0 = luma(d[o], d[o + 1], d[o + 2]),
        lw = luma(wide[0][i], wide[1][i], wide[2][i]);
      const dark = lw - l0;
      const lift = dark > 0 ? dark * 0.45 * Math.exp(-(dark * dark) / 1800) : 0;
      const l1 = l0 + lift;
      for (let k = 0; k < 3; k++) {
        const target = l1 + (wide[k][i] - lw);
        d[o + k] += (target - d[o + k]) * even * s * 0.7;
      }
    }
    if (smooth) {
      const dr = near[0][i] - d[o],
        dg = near[1][i] - d[o + 1],
        db = near[2][i] - d[o + 2];
      const diff = Math.abs(dr) + Math.abs(dg) + Math.abs(db);
      const w = smooth * s * 0.85 * Math.exp(-(diff * diff) / 5000);
      d[o] += dr * w;
      d[o + 1] += dg * w;
      d[o + 2] += db * w;
    }
  });
}

/** Lighter skin on a log curve (shadows and highlights stay), and a cooler or warmer tint. */
function whiten(d: Uint8ClampedArray, W: number, m: Region, amount: number, tone: number) {
  const b = 1 + amount * 1.6;
  const lut = Float32Array.from({ length: 256 }, (_, v) => (amount ? (255 * Math.log((v / 255) * (b - 1) + 1)) / Math.log(b) : v));
  each(m, W, (o, a) => {
    const l = luma(d[o], d[o + 1], d[o + 2]);
    for (let k = 0; k < 3; k++) {
      let v = lut[d[o + k]];
      // a warm tint adds red and takes blue away, a cool one the opposite; none near white
      v += tone * (k === 0 ? 7 : k === 2 ? -11 : 0) * (1 - smoothstep(200, 255, l));
      d[o + k] += (v - d[o + k]) * a;
    }
  });
}

/** Ellipse mask along the eye line, fading to its edge. */
function ellipse(c: Pt, rx: number, ry: number, angle: number, W: number, H: number): Region | null {
  const m = region([c], Math.max(rx, ry), W, H);
  if (!m) return null;
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++) {
      const dx = m.x0 + x + 0.5 - c.x,
        dy = m.y0 + y + 0.5 - c.y;
      const u = (dx * cos + dy * sin) / rx,
        v = (dy * cos - dx * sin) / ry;
      m.a[y * m.w + x] = 1 - smoothstep(0.15, 1, Math.hypot(u, v));
    }
  return m;
}

const roll = (pts: Pt[]) => Math.atan2(pts[263].y - pts[33].y, pts[263].x - pts[33].x);

function underEye(d: Uint8ClampedArray, W: number, H: number, pts: Pt[], side: number, fw: number, s: number, skinLike: (o: number) => number) {
  const [a, b] = EYE_CORNERS[side].map((i) => pts[i]);
  const w = dist(a, b),
    ang = roll(pts);
  const c = mid(a, b);
  const at = { x: c.x - Math.sin(ang) * w * 0.52, y: c.y + Math.cos(ang) * w * 0.52 };
  const m = ellipse(at, w * 0.72, w * 0.36, ang, W, H);
  if (!m) return;
  // not on the lashes or the eye itself
  const eye: Region = { ...m, a: new Float32Array(m.a.length) };
  fill(eye, grow(EYES[side].map((i) => pts[i]), fw * 0.012));
  soften(eye, fw * 0.015);
  // the cheek just below is the goal
  const goal = ellipse({ x: at.x - Math.sin(ang) * w * 0.55, y: at.y + Math.cos(ang) * w * 0.55 }, w * 0.45, w * 0.25, ang, W, H);
  if (!goal) return;
  const sum = [0, 0, 0, 0];
  each(goal, W, (o, v) => {
    const g = v * skinLike(o);
    for (let k = 0; k < 3; k++) sum[k] += d[o + k] * g;
    sum[3] += g;
  });
  if (sum[3] < 1) return;
  const target = [0, 1, 2].map((k) => sum[k] / sum[3]);
  const tl = luma(target[0], target[1], target[2]);
  each(m, W, (o, v, i) => {
    const l = luma(d[o], d[o + 1], d[o + 2]);
    const dark = Math.max(0, tl - l);
    const k = v * (1 - Math.min(1, eye.a[i] * 1.5)) * s * smoothstep(tl * 0.25, tl * 0.6, l);
    const l1 = l + dark * 0.6;
    for (let c2 = 0; c2 < 3; c2++) {
      const own = d[o + c2] - l;
      d[o + c2] += (l1 + own * 0.6 + (target[c2] - tl) * 0.4 - d[o + c2]) * k;
    }
  });
}

/** Clearer whites and a little more contrast in the iris. */
function brightEye(d: Uint8ClampedArray, W: number, H: number, eye: Pt[], fw: number, s: number) {
  const m = region(eye, fw * 0.02, W, H);
  if (!m) return;
  fill(m, eye);
  soften(m, Math.max(1, fw * 0.008));
  each(m, W, (o, a) => {
    const l = luma(d[o], d[o + 1], d[o + 2]);
    const white = smoothstep(70, 150, l);
    const k = a * s;
    for (let c = 0; c < 3; c++) {
      const v = d[o + c];
      const grey = v + (l - v) * 0.5 * white; // less red in the white of the eye
      const up = grey + (255 - grey) * 0.3 * white + (1 - white) * smoothstep(25, 70, l) * 16;
      d[o + c] += (up - v) * k;
    }
  });
}

/** Darken the hairs of the brow; skin between them changes little, so it stays natural. */
function brow(d: Uint8ClampedArray, W: number, H: number, poly: Pt[], fw: number, skin: number, s: number) {
  const m = region(poly, fw * 0.03, W, H);
  if (!m) return;
  fill(m, grow(poly, fw * 0.004));
  soften(m, fw * 0.022);
  each(m, W, (o, a) => {
    const l = luma(d[o], d[o + 1], d[o + 2]);
    const hair = 0.35 + 0.65 * (1 - smoothstep(skin * 0.55, skin * 0.98, l));
    const k = 1 - a * s * hair * 0.5;
    for (let c = 0; c < 3; c++) d[o + c] *= k;
  });
}

function blush(d: Uint8ClampedArray, W: number, H: number, pts: Pt[], side: number, fw: number, s: number, skinLike: (o: number) => number) {
  const [hi, lo] = CHEEKS[side].map((i) => pts[i]);
  const c = { x: hi.x * 0.7 + lo.x * 0.3, y: hi.y * 0.7 + lo.y * 0.3 };
  const m = ellipse(c, fw * 0.23, fw * 0.15, roll(pts) + (side ? -0.35 : 0.35), W, H);
  if (!m) return;
  each(m, W, (o, a) => {
    const k = a * s * 0.34 * skinLike(o);
    d[o] += (Math.min(255, d[o] * 1.03) - d[o]) * k;
    d[o + 1] += (d[o + 1] * 0.74 - d[o + 1]) * k;
    d[o + 2] += (d[o + 2] * 0.8 - d[o + 2]) * k;
  });
}

const hex = (c: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as [number, number, number];

/** Tint the lips, keeping their own light and texture. */
function lips(d: Uint8ClampedArray, W: number, H: number, outer: Pt[], inner: Pt[], fw: number, colour: [number, number, number], s: number) {
  const m = region(outer, fw * 0.03, W, H);
  if (!m) return;
  fill(m, outer);
  // an open mouth: leave the teeth alone
  const open = Math.max(...inner.map((p) => p.y)) - Math.min(...inner.map((p) => p.y));
  if (open > fw * 0.03) fill(m, inner, 0);
  soften(m, Math.max(1, fw * 0.012));
  let sum = 0,
    n = 0;
  each(m, W, (o, a) => {
    sum += luma(d[o], d[o + 1], d[o + 2]) * a;
    n += a;
  });
  if (n < 1) return;
  const avg = Math.max(20, sum / n);
  const cl = luma(...colour);
  // between the lips' own brightness and the colour's, so dark shades read darker
  const level = (avg * 0.6 + cl * 0.4) / cl;
  each(m, W, (o, a) => {
    const l = luma(d[o], d[o + 1], d[o + 2]) / avg;
    const shine = Math.max(0, l - 1.25) * avg * 0.8;
    for (let c = 0; c < 3; c++) {
      const v = Math.min(255, colour[c] * level * l + shine);
      d[o + c] += (v - d[o + c]) * a * s * 0.75;
    }
  });
}

/* ---------- shape ---------- */

/** How far a point of the finished photo is moved: the pixel shown at `p` is taken from p + shift(p). */
export type Shift = (x: number, y: number) => [number, number];

/** The combined move of all shape sliders, or null when none is on. */
export function shapeShift(pts: Pt[], r: Retouch): Shift | null {
  if (pts.length < MESH_POINTS || !anyOn(r, SHAPE_KEYS)) return null;
  const ang = roll(pts);
  const cos = Math.cos(ang),
    sin = Math.sin(ang);
  // face coordinates: x along the eye line, y down the face, origin between the face sides
  const o = mid(pts[SIDE_R], pts[SIDE_L]);
  const local = (p: Pt): Pt => ({ x: (p.x - o.x) * cos + (p.y - o.y) * sin, y: -(p.x - o.x) * sin + (p.y - o.y) * cos });
  const L = (i: number) => local(pts[i]);
  const hw = dist(pts[SIDE_R], pts[SIDE_L]) / 2;
  if (hw < 6) return null;
  const chin = L(CHIN),
    mouth = mid(L(MOUTH_R), L(MOUTH_L)),
    nose = mid(L(NOSE_R), L(NOSE_L)),
    tip = L(NOSE_TIP),
    top = L(FOREHEAD);
  const noseW = Math.abs(L(NOSE_L).x - L(NOSE_R).x) / 2;
  const eyes = EYE_CORNERS.map(([a, b]) => ({ c: mid(L(a), L(b)), r: dist(pts[a], pts[b]) * 0.95 }));
  const faceH = chin.y - top.y;
  /** Middle of the face at height y: it leans when the head is turned a little. */
  const axis = (y: number) => {
    const t = Math.min(1, Math.max(0, (y - top.y) / faceH));
    return top.x + (chin.x - top.x) * t;
  };
  /** Bump: 0 at `a`, 1 from `b` to `c`, 0 at `d`. */
  const bump = (v: number, a: number, b: number, c: number, d: number) => smoothstep(a, b, v) * (1 - smoothstep(c, d, v));
  const slim = (r.slim / 100) * 0.1 * hw,
    jaw = (r.jaw / 100) * 0.12 * hw,
    big = (r.eyes / 100) * 0.17,
    thin = (r.nose / 100) * 0.2,
    slope = (r.shoulders / 50) * 0.14;

  return (x, y) => {
    const p = local({ x, y });
    let dx = 0,
      dy = 0;
    const ax = p.x - axis(p.y);
    const side = Math.abs(ax) / hw;
    if (slim || jaw) {
      // strongest at the edge of the face, fading into the hair and background
      const across = bump(side, 0.1, 0.8, 1, 2.1);
      if (across > 0) {
        const cheek = bump(p.y, top.y + faceH * 0.3, mouth.y * 0.55, mouth.y, chin.y + faceH * 0.18);
        const low = bump(p.y, mouth.y * 0.4, mouth.y + (chin.y - mouth.y) * 0.35, chin.y - faceH * 0.03, chin.y + faceH * 0.2);
        dx += Math.sign(ax) * across * (slim * cheek + jaw * low);
      }
    }
    if (big)
      for (const e of eyes) {
        const ex = p.x - e.c.x,
          ey = p.y - e.c.y;
        const q = (ex * ex + ey * ey) / (e.r * e.r);
        if (q < 1) {
          const k = big * (1 - q) * (1 - q);
          dx -= ex * k;
          dy -= ey * k;
        }
      }
    if (thin) {
      const nx = (p.x - nose.x) / (noseW * 2.1),
        ny = (p.y - (nose.y * 0.7 + tip.y * 0.3)) / (faceH * 0.2);
      const q = nx * nx + ny * ny;
      if (q < 1) dx += (p.x - nose.x) * thin * (1 - q) * (1 - q);
    }
    if (slope) {
      // Only lowers the higher shoulder: raising one would need photo from below the frame.
      const out = Math.max(0, ax * Math.sign(slope) - hw * 0.45);
      dy -= Math.abs(slope) * out * smoothstep(chin.y, chin.y + faceH * 0.4, p.y);
    }
    return [dx * cos - dy * sin, dx * sin + dy * cos];
  };
}

/**
 * Move pixels by `shift` and scale down by `k` at the same time: `src` is k times the size of
 * the result, so the moved parts stay sharp. (x, y) passed to `shift` are in `src` pixels.
 */
export function warp(src: Uint8ClampedArray, sw: number, sh: number, W: number, H: number, shift: Shift): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(W * H * 4);
  const kx = sw / W,
    ky = sh / H;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const cx = (x + 0.5) * kx,
        cy = (y + 0.5) * ky;
      const [dx, dy] = shift(cx, cy);
      const fx = Math.min(sw - 1, Math.max(0, cx + dx - 0.5)),
        fy = Math.min(sh - 1, Math.max(0, cy + dy - 0.5));
      const x0 = Math.floor(fx),
        y0 = Math.floor(fy);
      const x1 = Math.min(sw - 1, x0 + 1),
        y1 = Math.min(sh - 1, y0 + 1);
      const tx = fx - x0,
        ty = fy - y0;
      const a = (y0 * sw + x0) * 4,
        b = (y0 * sw + x1) * 4,
        c = (y1 * sw + x0) * 4,
        e = (y1 * sw + x1) * 4,
        q = (y * W + x) * 4;
      for (let i = 0; i < 4; i++) out[q + i] = (src[a + i] * (1 - tx) + src[b + i] * tx) * (1 - ty) + (src[c + i] * (1 - tx) + src[e + i] * tx) * ty;
    }
  return out;
}
