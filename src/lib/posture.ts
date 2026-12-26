// Posture: turn a face that looks to one side back to the camera, and level the shoulders.
// Uses the face mesh and the person map the app already makes on this device; nothing is uploaded.
// Pure functions on points and maps (no DOM), so they run in tests too.
//
// The face mesh has depth, so turning the head moves every part of the face by as much as its
// depth says (the nose most, the ears hardly at all). Level shoulders turn the body around the neck.
import type { Pt } from './geometry';

/** A face mesh point. `z` is its depth, on the same scale as x: smaller is closer to the camera. */
export interface FacePt extends Pt {
  z?: number;
}

/** Most the face can be turned and the shoulders levelled, in degrees. Past this it stops looking real. */
export const MAX_TURN = 10;
export const MAX_SHOULDERS = 12;

const DEG = 180 / Math.PI;
const [SIDE_R, SIDE_L, CHIN, FOREHEAD] = [234, 454, 152, 10];
/** Points that carry the face along: outline, brows, eyes, nose, cheeks and mouth. */
const OUTLINE = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];
const FEATURES = [
  70, 105, 107, 336, 334, 300, 33, 159, 133, 145, 362, 386, 263, 374, 151, 168, 6, 195, 4, 1, 2, 98, 327, 48, 278, 50, 280, 205, 425, 117, 346,
  61, 291, 0, 17, 37, 267, 84, 314, 199,
];

/** How much of the turn the outline of the face follows. */
const OUTLINE_FOLLOWS = 0.1;

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Solve A·x = b for several right-hand sides at once (Gaussian elimination with pivoting). `m` holds [A | b]. */
function solve(m: Float64Array[], cols: number): void {
  const n = m.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(m[r][i]) > Math.abs(m[p][i])) p = r;
    [m[i], m[p]] = [m[p], m[i]];
    const d = m[i][i] || 1e-12;
    for (let c = i; c < n + cols; c++) m[i][c] /= d;
    for (let r = 0; r < n; r++) {
      const f = r === i ? 0 : m[r][i];
      if (f) for (let c = i; c < n + cols; c++) m[r][c] -= f * m[i][c];
    }
  }
}

const bend = (r2: number) => (r2 > 1e-12 ? r2 * Math.log(r2) : 0);

/** The smoothest move (thin-plate spline) that takes each `at` point by its `by`. */
function spline(at: Pt[], by: Pt[], stiff: number): (x: number, y: number) => [number, number] {
  const n = at.length;
  const m = Array.from({ length: n + 3 }, () => new Float64Array(n + 5));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) m[i][j] = bend((at[i].x - at[j].x) ** 2 + (at[i].y - at[j].y) ** 2);
    m[i][i] += stiff;
    [1, at[i].x, at[i].y].forEach((v, k) => (m[i][n + k] = m[n + k][i] = v));
    m[i][n + 3] = by[i].x;
    m[i][n + 4] = by[i].y;
  }
  solve(m, 2);
  return (x, y) => {
    let dx = m[n][n + 3] + m[n + 1][n + 3] * x + m[n + 2][n + 3] * y,
      dy = m[n][n + 4] + m[n + 1][n + 4] * x + m[n + 2][n + 4] * y;
    for (let i = 0; i < n; i++) {
      const k = bend((x - at[i].x) ** 2 + (y - at[i].y) ** 2);
      dx += m[i][n + 3] * k;
      dy += m[i][n + 4] * k;
    }
    return [dx, dy];
  };
}

/** Where the mesh points are once the head has turned by `deg` around its upright axis. */
export function turnedFace(pts: FacePt[], deg: number): FacePt[] {
  if (!deg || pts[SIDE_R].z == null) return pts;
  const a = pts[SIDE_R],
    b = pts[SIDE_L];
  const hw = Math.hypot(a.x - b.x, a.y - b.y, a.z! - b.z!) / 2;
  if (hw < 6) return pts;
  // axis: through the middle of the head, a little behind the ears
  const o = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z! + b.z!) / 2 + hw * 0.15 };
  // sideways is square to the face's own upright line, so a tilted head turns around its own neck
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const ux = (b.x - a.x) / l,
    uy = (b.y - a.y) / l;
  const cos = Math.cos(deg / DEG),
    sin = Math.sin(deg / DEG);
  return pts.map((p) => {
    const u = (p.x - o.x) * ux + (p.y - o.y) * uy,
      z = (p.z ?? o.z) - o.z;
    const d = u * cos - z * sin - u;
    return { x: p.x + ux * d, y: p.y + uy * d, z: o.z + u * sin + z * cos };
  });
}

/** How far a point is moved: the pixel shown at `p` is taken from p + move(p). */
type Move = (x: number, y: number) => [number, number];

/** The move that shows the head turned by `deg`. The outline of the hair and the wall stay where they are. */
function turnMove(pts: FacePt[], deg: number): Move | null {
  const to = turnedFace(pts, deg);
  if (to === pts) return null;
  const chin = pts[CHIN],
    top = pts[FOREHEAD];
  const h = Math.hypot(chin.x - top.x, chin.y - top.y);
  const hw = Math.hypot(pts[SIDE_R].x - pts[SIDE_L].x, pts[SIDE_R].y - pts[SIDE_L].y) / 2;
  if (h < 12 || hw < 6) return null;
  // An oval around the head, in its own upright axes, where the move has faded to nothing.
  const vx = (chin.x - top.x) / h,
    vy = (chin.y - top.y) / h;
  const c = { x: (pts[SIDE_R].x + pts[SIDE_L].x + chin.x + top.x) / 4, y: (pts[SIDE_R].y + pts[SIDE_L].y + chin.y + top.y) / 4 };
  const across = hw * 1.65,
    up = h * 0.95,
    down = h * 0.5 + hw * 0.75;
  const ring = Array.from({ length: 28 }, (_, i) => {
    const a = (i / 28) * 2 * Math.PI;
    const u = Math.cos(a) * across,
      v = Math.sin(a) * (Math.sin(a) > 0 ? down : up);
    return { x: c.x + u * vy + v * vx, y: c.y - u * vx + v * vy };
  });
  // Work in half face widths, so the result doesn't depend on the size of the picture.
  const unit = (p: Pt) => ({ x: (p.x - c.x) / hw, y: (p.y - c.y) / hw });
  // The features turn with the head, but the outline only follows a little: the photo has no more
  // hair or ear to show there, so a full turn would blow up the cheek that was turned away.
  const along = (i: number, k: number): FacePt => ({ x: pts[i].x + (to[i].x - pts[i].x) * k, y: pts[i].y + (to[i].y - pts[i].y) * k });
  const moved = [...FEATURES.map((i) => [i, 1]), ...OUTLINE.map((i) => [i, OUTLINE_FOLLOWS])].map(([i, k]) => ({ from: pts[i], to: along(i, k) }));
  const at = [...moved.map((m) => unit(m.to)), ...ring.map(unit)];
  const by = [...moved.map((m) => ({ x: (m.from.x - m.to.x) / hw, y: (m.from.y - m.to.y) / hw })), ...ring.map(() => ({ x: 0, y: 0 }))];
  const s = spline(at, by, 0.15);
  // Read it off a grid: far quicker than asking the spline for every pixel.
  const R = Math.max(across, up, down) / hw,
    N = 72,
    step = (2 * R) / N;
  const gx = new Float32Array((N + 1) * (N + 1)),
    gy = new Float32Array((N + 1) * (N + 1));
  for (let j = 0; j <= N; j++)
    for (let i = 0; i <= N; i++) {
      const x = i * step - R,
        y = j * step - R;
      const u = (x * vy - y * vx) / (across / hw),
        v = x * vx + y * vy;
      const r = Math.hypot(u, v / ((v > 0 ? down : up) / hw));
      const k = 1 - smoothstep(0.8, 1, r);
      if (!k) continue;
      const [dx, dy] = s(x, y);
      gx[j * (N + 1) + i] = dx * k * hw;
      gy[j * (N + 1) + i] = dy * k * hw;
    }
  return (x, y) => {
    const fx = ((x - c.x) / hw + R) / step,
      fy = ((y - c.y) / hw + R) / step;
    if (!(fx >= 0 && fy >= 0 && fx < N && fy < N)) return [0, 0];
    const i = Math.floor(fx),
      j = Math.floor(fy),
      tx = fx - i,
      ty = fy - j,
      o = j * (N + 1) + i;
    const mix = (g: Float32Array) => (g[o] * (1 - tx) + g[o + 1] * tx) * (1 - ty) + (g[o + N + 1] * (1 - tx) + g[o + N + 2] * tx) * ty;
    return [mix(gx), mix(gy)];
  };
}

/** How far the photo itself reaches from a point: down, left and right (negative = outside it). */
export interface Room {
  down: (x: number, y: number) => number;
  left: (x: number, y: number) => number;
  right: (x: number, y: number) => number;
}

/** `d`, but never past the edge that is `room` away: the clothes stretch a little instead of running out. */
const within = (d: number, room: number) => (d <= 0 ? d : room <= 0 ? 0 : room * (1 - Math.exp(-d / room)));

/** The move that turns the body by `deg` around the neck (clockwise lowers the right of the photo). */
function bodyMove(pts: FacePt[], deg: number, room: Room): Move {
  const chin = pts[CHIN];
  const h = Math.hypot(chin.x - pts[FOREHEAD].x, chin.y - pts[FOREHEAD].y);
  const pivot = { x: chin.x, y: chin.y + h * 0.15 };
  const cos = Math.cos(deg / DEG),
    sin = Math.sin(deg / DEG);
  return (x, y) => {
    const w = smoothstep(chin.y - h * 0.25, chin.y + h * 0.2, y);
    if (!w) return [0, 0];
    const u = x - pivot.x,
      v = y - pivot.y;
    // Half of the sideways part: enough to look like a turned body, while a tie or a row of buttons stays upright.
    const dx = (v * sin * 0.5) * w,
      dy = (v * cos - u * sin - v) * w;
    return [dx > 0 ? within(dx, room.right(x, y)) : -within(-dx, room.left(x, y)), within(dy, room.down(x, y))];
  };
}

export interface PostureSettings {
  /** Turn of the head in degrees: + towards the right of the photo. */
  turn: number;
  /** Turn of the shoulders in degrees: + lowers the one on the right of the photo. */
  shoulders: number;
}

/** The combined move, or null when nothing is on. */
export function postureMove(pts: FacePt[], p: PostureSettings, room: Room): Move | null {
  if (pts.length <= SIDE_L) return null;
  const head = p.turn ? turnMove(pts, p.turn) : null;
  const body = p.shoulders ? bodyMove(pts, p.shoulders, room) : null;
  if (!head || !body) return head ?? body;
  return (x, y) => {
    const [ax, ay] = head(x, y);
    const [bx, by] = body(x + ax, y + ay);
    return [ax + bx, ay + by];
  };
}

/* ---------- measuring ---------- */

/** Chances per pixel (0..1) of a small map that covers the whole photo. */
export interface BodyMap {
  w: number;
  h: number;
  background: Float32Array;
  hair: Float32Array;
}

/**
 * Tilt of the shoulders in the photo, in degrees (+ = the right side of the photo is lower), or null
 * when they can't be seen well enough. Compares the outline of the clothes at the same distance to the
 * left and right of the chin. Hair over the shoulders is skipped. `pts` are in photo pixels (W×H).
 */
export function shoulderTilt(map: BodyMap, pts: Pt[], W: number, H: number, roll: number): number | null {
  const chin = pts[CHIN];
  const hw = Math.hypot(pts[SIDE_L].x - pts[SIDE_R].x, pts[SIDE_L].y - pts[SIDE_R].y) / 2;
  if (hw < 6) return null;
  const cell = (x: number, y: number) => {
    const i = Math.floor((x / W) * map.w),
      j = Math.floor((y / H) * map.h);
    return i < 0 || j < 0 || i >= map.w || j >= map.h ? -1 : j * map.w + i;
  };
  /** Height of the shoulder line `u` to the side of the chin, looking down along lines turned by `a`. */
  const top = (u: number, a: number): number | null => {
    const cos = Math.cos(a),
      sin = Math.sin(a);
    const at = (v: number) => cell(chin.x + u * cos - v * sin, chin.y + u * sin + v * cos);
    const step = Math.max(0.5, Math.min(W / map.w, H / map.h) / 3);
    let open = false; // seen the wall above the shoulder
    for (let v = -0.6 * hw; v < 3 * hw; v += step) {
      const o = at(v);
      if (o < 0) {
        if (open || v > 0) return null;
        continue;
      }
      if (map.background[o] >= 0.5) open = true;
      else {
        const inside = at(v + hw * 0.1);
        return open && inside >= 0 && map.hair[inside] <= 0.4 ? v : null;
      }
    }
    return null;
  };
  const measure = (a: number): number | null => {
    const tilts: number[] = [];
    for (let u = 0.9 * hw; u < 2.4 * hw; u += hw * 0.05) {
      const l = top(-u, a),
        r = top(u, a);
      if (l != null && r != null) tilts.push(Math.atan2(r - l, 2 * u));
    }
    if (tilts.length < 4) return null;
    tilts.sort((p, q) => p - q);
    const q = (k: number) => tilts[Math.floor((tilts.length - 1) * k)];
    return (q(0.75) - q(0.25)) * DEG > 6 ? null : a + q(0.5); // both sides must tell the same story
  };
  // The second look goes straight down on the shoulders, so both are measured at the same distance.
  const first = measure(roll);
  if (first == null) return null;
  return (measure(first) ?? first) * DEG;
}

/** Smaller angles than these can't be told from a straight pose, so they are left alone. */
const STRAIGHT = { turn: 3.5, shoulders: 2 };
/** The head pose of people who look straight at the camera is a little off zero. Measured on 26 straight portraits. */
const YAW_OFFSET = -0.7;

const limit = (v: number, max: number) => Math.min(max, Math.max(-max, v));
const half = (v: number) => Math.round(v * 2) / 2 || 0;

/**
 * The settings that straighten this photo. `yaw` from the face check, `shoulders` from shoulderTilt()
 * and `rot` the turn of the whole photo in the frame (radians).
 */
export function straighten(yaw: number | null, shoulders: number | null, rot: number): PostureSettings {
  const y = yaw == null ? 0 : yaw - YAW_OFFSET;
  const s = shoulders == null ? 0 : shoulders - rot * DEG;
  return {
    turn: Math.abs(y) < STRAIGHT.turn ? 0 : half(limit(-y, MAX_TURN)),
    shoulders: Math.abs(s) < STRAIGHT.shoulders ? 0 : half(limit(-s, MAX_SHOULDERS)),
  };
}
