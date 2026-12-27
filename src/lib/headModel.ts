// Maths around the head model of the Posture button (LivePortrait, see training/posture/): which part
// of the photo it sees, and which key points it is asked to draw. Pure functions, no DOM.
import type { Pt } from './geometry';
import type { Affine } from './outfitModel';

/** Side of the picture the model draws. It looks at the same picture at half this size. */
export const HEAD_SIZE = 512;
/** Side of the square it sees, in heights of the face from brows to chin. It was trained with this much around the face. */
const CROP = 2.3;
/** The face sits a little below the middle of the square, to leave room for hair. */
const RAISE = 0.125;

// MediaPipe face mesh indices. "Right" is the person's right: the left side of the photo.
const [EYE_R_OUT, EYE_R_IN, EYE_L_IN, EYE_L_OUT, IRIS_R, IRIS_L] = [33, 133, 362, 263, 468, 473];
/** Brows, chin and sides of the face. */
const EDGE = [105, 334, 66, 296, 152, 148, 377, 234, 454, 132, 361, 58, 288];

const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Photo pixels → the model's square, with the eyes level. `pts` is the face mesh in photo pixels. */
export function headCrop(pts: Pt[]): Affine | null {
  if (pts.length <= EYE_L_OUT) return null;
  const r = mid(pts[EYE_R_OUT], pts[EYE_R_IN]),
    l = mid(pts[EYE_L_IN], pts[EYE_L_OUT]);
  const n = Math.hypot(l.x - r.x, l.y - r.y);
  if (!(n > 4)) return null;
  const ux = (l.x - r.x) / n,
    uy = (l.y - r.y) / n;
  const u = EDGE.map((i) => pts[i].x * ux + pts[i].y * uy),
    v = EDGE.map((i) => pts[i].y * ux - pts[i].x * uy);
  const [u0, u1, v0, v1] = [Math.min(...u), Math.max(...u), Math.min(...v), Math.max(...v)];
  const side = Math.max(u1 - u0, v1 - v0) * CROP;
  const k = HEAD_SIZE / side;
  return {
    a: k * ux,
    b: -k * uy,
    c: k * uy,
    d: k * ux,
    e: HEAD_SIZE / 2 - (k * (u0 + u1)) / 2,
    f: HEAD_SIZE / 2 - k * ((v0 + v1) / 2 - RAISE * side),
  };
}

/** Where the eyes look: 0 = the irises are in the middle, + = towards the right of the photo, in eye widths. */
export function gaze(pts: Pt[]): number {
  if (pts.length <= IRIS_L) return 0;
  const at = (from: number, to: number, iris: number) => {
    const d = { x: pts[to].x - pts[from].x, y: pts[to].y - pts[from].y };
    return ((pts[iris].x - pts[from].x) * d.x + (pts[iris].y - pts[from].y) * d.y) / (d.x * d.x + d.y * d.y || 1) - 0.5;
  };
  return (at(EYE_R_OUT, EYE_R_IN, IRIS_R) + at(EYE_L_IN, EYE_L_OUT, IRIS_L)) / 2;
}

/** What to change about the head. */
export interface HeadMove {
  /** Turn a face that looks to one side straight to the camera. */
  face: boolean;
  /** Tip the head sideways, in degrees (+ = clockwise in the photo). */
  tip: number;
  /** `gaze()` of the photo: the eyes are brought back to the camera. */
  gaze: number;
}

/** What the first network says about a picture (one picture, 21 key points in 3D). */
export interface HeadPose {
  pitch: Float32Array;
  yaw: Float32Array;
  roll: Float32Array;
  t: Float32Array;
  exp: Float32Array;
  scale: Float32Array;
  kp: Float32Array;
}
export const KEY_POINTS = 21;

/** The network answers angles as chances for 66 steps of 3 degrees. */
export function degrees(bins: Float32Array): number {
  const top = Math.max(...bins);
  let sum = 0,
    at = 0;
  bins.forEach((b, i) => {
    const e = Math.exp(b - top);
    sum += e;
    at += e * i;
  });
  return (at / sum) * 3 - 97.5;
}

/** Rows of the transposed rotation matrix Rz·Ry·Rx, angles in degrees. */
function rotation(pitch: number, yaw: number, roll: number): number[][] {
  const [x, y, z] = [pitch, yaw, roll].map((d) => (d * Math.PI) / 180);
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
  return [
    [cz * cy, sz * cy, -sy],
    [cz * sy * sx - sz * cx, sz * sy * sx + cz * cx, cy * sx],
    [cz * sy * cx + sz * sx, sz * sy * cx - cz * sx, cy * cx],
  ];
}

/** Eye key points, and how far one step of gaze moves each (found by trying it on portraits). */
const EYE_POINTS: [point: number, step: number][] = [
  [11, 0.0007],
  [15, 0.001],
];
/** One step of gaze moves the irises by about this much (in eye widths). */
const GAZE_STEP = 0.014;
const MAX_GAZE_STEPS = 14;
/** People who look at the camera are off by up to this much. */
const GAZE_FINE = 0.03;
/** The drawn head tips a little less than asked. */
const TIP_GAIN = 1.05;

/** Key points of the head as it is (`from`) and as it should be (`to`). */
export function keyPoints(p: HeadPose, m: HeadMove): { from: Float32Array; to: Float32Array } {
  const pitch = degrees(p.pitch),
    yaw = degrees(p.yaw),
    roll = degrees(p.roll);
  const steps = Math.abs(m.gaze) < GAZE_FINE ? 0 : Math.max(-MAX_GAZE_STEPS, Math.min(MAX_GAZE_STEPS, -m.gaze / GAZE_STEP));
  const place = (R: number[][], look: number) => {
    const out = new Float32Array(KEY_POINTS * 3);
    for (let i = 0; i < KEY_POINTS; i++)
      for (let k = 0; k < 3; k++) {
        const o = i * 3;
        const e = p.exp[o + k] + (k === 0 ? look * (EYE_POINTS.find(([q]) => q === i)?.[1] ?? 0) : 0);
        out[o + k] = p.scale[0] * (p.kp[o] * R[0][k] + p.kp[o + 1] * R[1][k] + p.kp[o + 2] * R[2][k] + e) + (k < 2 ? p.t[k] : 0);
      }
    return out;
  };
  return {
    from: place(rotation(pitch, yaw, roll), 0),
    to: place(rotation(pitch, m.face ? 0 : yaw, roll + m.tip * TIP_GAIN), steps),
  };
}

/** Add the small correction that keeps the neck on the shoulders: a move per key point, then one for all. */
export function stitched(to: Float32Array, delta: Float32Array): Float32Array {
  const n = KEY_POINTS * 3;
  return to.map((v, i) => v + delta[i] + (i % 3 < 2 ? delta[n + (i % 3)] : 0));
}

/** RGBA of the square at half size → model input (NCHW, 0..1). */
export function headInput(rgba: Uint8ClampedArray): Float32Array {
  const n = rgba.length / 4;
  const x = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) x[k * n + i] = rgba[i * 4 + k] / 255;
  return x;
}

/** How far the drawing (0..1, HEAD_SIZE square) may be from its input on average. A graphics chip that miscalculates gives noise. */
const BROKEN = 0.2;

/** Model output → RGBA that fades out towards the sides of the square. null when it can't be a picture of the same person. */
export function headPatch(out: Float32Array, input: Float32Array): Uint8ClampedArray | null {
  const S = HEAD_SIZE,
    n = S * S,
    h = S / 2;
  let off = 0;
  for (let k = 0; k < 3; k++) for (let i = 0; i < h * h; i += 3) off += Math.abs(out[k * n + 2 * Math.floor(i / h) * S + 2 * (i % h)] - input[k * h * h + i]);
  if (!(off / (h * h) < BROKEN)) return null; // also when it is NaN
  const rgba = new Uint8ClampedArray(n * 4);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      for (let k = 0; k < 3; k++) rgba[i * 4 + k] = crisp(out, k * n + i, x, y) * 255;
      rgba[i * 4 + 3] = 255 * fade(x) * fade(y);
    }
  return rgba;
}

/** The model draws a little softer than a photo: this much of the finest detail is added back. */
const CRISP = 0.6;
/** Pixel `o` (at x, y) of one colour, sharpened against its neighbours. */
function crisp(p: Float32Array, o: number, x: number, y: number): number {
  const S = HEAD_SIZE;
  if (!x || !y || x === S - 1 || y === S - 1) return p[o];
  const near = (2 * (p[o - 1] + p[o + 1] + p[o - S] + p[o + S]) + p[o - S - 1] + p[o - S + 1] + p[o + S - 1] + p[o + S + 1]) / 12;
  return p[o] + (p[o] - near) * CRISP;
}

const fade = (v: number) => {
  const d = (Math.min(v, HEAD_SIZE - 1 - v) / HEAD_SIZE - 0.02) / 0.06;
  const t = Math.min(1, Math.max(0, d));
  return t * t * (3 - 2 * t);
};
