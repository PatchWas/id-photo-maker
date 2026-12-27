// Turn the eyes to the camera. The iris moves as one piece between the eyelids, the white next to it stretches or
// narrows, and lids, lashes and skin stay where they are. Pure maths on the pixels: no AI model, nothing to download.
import type { Pt } from './geometry';

/** Face mesh points: the corner and the lids of each eye from the left of the photo to the right, the iris and its rim. */
const EYES = [
  { top: [33, 246, 161, 160, 159, 158, 157, 173, 133], low: [33, 7, 163, 144, 145, 153, 154, 155, 133], iris: 468, rim: [469, 470, 471, 472] },
  { top: [362, 398, 384, 385, 386, 387, 388, 466, 263], low: [362, 382, 381, 380, 374, 373, 390, 249, 263], iris: 473, rim: [474, 475, 476, 477] },
];
/** People who look at the camera are off by up to this much (in eye widths, as everything here). */
const FINE = 0.03;
/** On a head that is turned, irises that look at the camera sit to the other side, by this much per degree (measured on 60 portraits). */
const PER_DEGREE = -0.006;
/** Further than this there is too little white beside the iris to stretch. The AI model has to redraw the eyes then. */
export const FAR = 0.13;
/** Eyes that are open less than this are half closed. */
const OPEN = 0.15;

interface Eye {
  /** The left corner, and one eye width along the eye. */
  from: Pt;
  along: Pt;
  width: number;
  /** The lids: how far down they are, at 0 to 1 along the eye. */
  top: (a: number) => number;
  low: (a: number) => number;
  /** Middle of the iris along the eye, and its radius. */
  iris: number;
  radius: number;
}

/** Height of a line of points at `a`. */
function curve(line: Pt[]) {
  return (a: number) => {
    let i = 1;
    while (i < line.length - 1 && line[i].x < a) i++;
    const p = line[i - 1],
      q = line[i];
    return p.y + (q.y - p.y) * Math.min(1, Math.max(0, (a - p.x) / (q.x - p.x || 1)));
  };
}

function eyesOf(pts: Pt[]): Eye[] | null {
  if (pts.length < 478) return null;
  return EYES.map(({ top, low, iris, rim }) => {
    const from = pts[top[0]],
      to = pts[top[top.length - 1]];
    const along = { x: to.x - from.x, y: to.y - from.y };
    const width = Math.hypot(along.x, along.y) || 1;
    const local = (p: Pt) => ({
      x: ((p.x - from.x) * along.x + (p.y - from.y) * along.y) / width ** 2,
      y: ((p.y - from.y) * along.x - (p.x - from.x) * along.y) / width ** 2,
    });
    const c = pts[iris];
    return {
      from,
      along,
      width,
      top: curve(top.map((i) => local(pts[i]))),
      low: curve(low.map((i) => local(pts[i]))),
      iris: local(c).x,
      radius: rim.reduce((sum, i) => sum + Math.hypot(pts[i].x - c.x, pts[i].y - c.y), 0) / rim.length / width,
    };
  });
}

/**
 * How far the irises have to go to the right of the photo to look at the camera, or 0 when they do or can't
 * be moved. `yaw` is where the head points, in degrees.
 */
export function eyeShift(pts: Pt[], yaw = 0): number {
  const eyes = eyesOf(pts);
  if (!eyes || eyes.some((e) => e.low(0.5) - e.top(0.5) < OPEN)) return 0;
  // Both together: the irises of people who look at the camera are each a little off, but to opposite sides.
  const off = (eyes[0].iris + eyes[1].iris) / 2 - 0.5 - PER_DEGREE * yaw;
  return Math.abs(off) < FINE ? 0 : -off;
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Sharp sampling (Catmull-Rom): the eyes are what people look at first, and plain averaging blurs them. */
function sharp(src: Uint8ClampedArray, W: number, H: number, x: number, y: number, k: number): number {
  const x0 = Math.floor(x),
    y0 = Math.floor(y);
  const weights = (t: number) => [((2 - t) * t - 1) * t * 0.5, ((3 * t - 5) * t * t + 2) * 0.5, ((4 - 3 * t) * t + 1) * t * 0.5, (t - 1) * t * t * 0.5];
  const wx = weights(x - x0),
    wy = weights(y - y0);
  let sum = 0;
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 4; i++) {
      const px = Math.min(W - 1, Math.max(0, x0 + i - 1)),
        py = Math.min(H - 1, Math.max(0, y0 + j - 1));
      sum += src[(py * W + px) * 4 + k] * wx[i] * wy[j];
    }
  return sum;
}

/** The iris is darker than the white next to it. Not so behind dark glasses, where there is nothing to move. */
function visible(src: Uint8ClampedArray, W: number, H: number, e: Eye): boolean {
  const light = (a: number) => {
    const b = (e.top(a) + e.low(a)) / 2;
    const x = Math.round(e.from.x + a * e.along.x - b * e.along.y),
      y = Math.round(e.from.y + a * e.along.y + b * e.along.x);
    const o = (Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))) * 4;
    return src[o] * 0.3 + src[o + 1] * 0.6 + src[o + 2] * 0.1;
  };
  const mean = (from: number, to: number) => {
    let sum = 0;
    for (let i = 0; i < 9; i++) sum += light(from + ((to - from) * i) / 8);
    return sum / 9;
  };
  const dark = mean(e.iris - e.radius * 0.8, e.iris + e.radius * 0.8);
  const left = e.iris - e.radius,
    right = 1 - e.iris - e.radius;
  const white = left > right ? mean(0.35 * left, 0.85 * left) : mean(1 - 0.85 * right, 1 - 0.35 * right);
  return dark < 0.85 * white;
}

/** The photo with both irises moved by `wanted`, as far as that looks natural, or null when the eyes can't be seen well enough. */
export function turnEyes(src: Uint8ClampedArray, W: number, H: number, pts: Pt[], wanted: number): Uint8ClampedArray<ArrayBuffer> | null {
  const eyes = eyesOf(pts);
  const shift = Math.min(FAR, Math.max(-FAR, wanted));
  if (!eyes || !shift || !eyes.every((e) => visible(src, W, H, e))) return null;
  const out = new Uint8ClampedArray(src);
  for (const e of eyes) {
    const rim = e.radius * 1.12; // with the soft dark edge
    const was = [Math.max(0.02, e.iris - rim), Math.min(0.98, e.iris + rim)];
    const is = [Math.max(0.04, was[0] + shift), Math.min(0.96, was[1] + shift)];
    /** What is at `a` now, was here before. */
    const before = (a: number) =>
      a < is[0] ? (a / is[0]) * was[0] : a > is[1] ? 1 - ((1 - a) / (1 - is[1])) * (1 - was[1]) : was[0] + ((a - is[0]) / (is[1] - is[0])) * (was[1] - was[0]);
    const reach = e.width * 0.75;
    const cx = e.from.x + e.along.x / 2,
      cy = e.from.y + e.along.y / 2;
    for (let y = Math.max(0, Math.floor(cy - reach)); y < Math.min(H, cy + reach); y++)
      for (let x = Math.max(0, Math.floor(cx - reach)); x < Math.min(W, cx + reach); x++) {
        const dx = x - e.from.x,
          dy = y - e.from.y;
        const a = (dx * e.along.x + dy * e.along.y) / e.width ** 2,
          b = (dy * e.along.x - dx * e.along.y) / e.width ** 2;
        if (a <= 0 || a >= 1) continue;
        const top = e.top(a),
          low = e.low(a);
        const still = 1 - smooth(0, 0.045, Math.max(top - b, b - low)); // the lids and lashes stay
        if (!still) continue;
        const t = (b - top) / (low - top || 1);
        const o = (y * W + x) * 4;
        const da = (before(a) - a) * still;
        // Along the lids follow their curve, so that the skin beyond them never comes into the eye.
        const db = (e.top(a + da) - top) * (1 - smooth(0, 0.5, t)) + (e.low(a + da) - low) * smooth(0.5, 1, t);
        const sx = x + da * e.along.x - db * e.along.y,
          sy = y + da * e.along.y + db * e.along.x;
        for (let k = 0; k < 3; k++) out[o + k] = sharp(src, W, H, sx, sy, k);
      }
  }
  return out;
}
