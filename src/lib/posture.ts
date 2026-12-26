// Posture: how far the head and shoulders are off, and the "Level shoulders" slider.
// Uses the face mesh and the person map the app already makes on this device; nothing is uploaded.
// Pure functions on points and maps (no DOM), so they run in tests too.
//
// The one-tap correction (autoPosture.ts) makes both shoulders mirror each other with evenShoulders():
// the clothes move under their own outline and the wall stays. The slider bends all below the neck.
import type { Pt } from './geometry';
import { sample } from './retouch';

/** Most the shoulders can be levelled with the slider, in degrees. Past this it stops looking real. */
export const MAX_SHOULDERS = 12;

const DEG = 180 / Math.PI;
const [SIDE_R, SIDE_L, CHIN, FOREHEAD] = [234, 454, 152, 10];

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How far a point is moved: the pixel shown at `p` is taken from p + move(p). */
type Move = (x: number, y: number) => [number, number];

/** How far the photo itself reaches from a point: down, left and right (negative = outside it). */
export interface Room {
  down: (x: number, y: number) => number;
  left: (x: number, y: number) => number;
  right: (x: number, y: number) => number;
}

/** `d`, but never past the edge that is `room` away: the clothes stretch a little instead of running out. */
const within = (d: number, room: number) => (d <= 0 ? d : room <= 0 ? 0 : room * (1 - Math.exp(-d / room)));

/** The move that turns the body by `deg` around the neck (+ lowers the right of the photo), or null when it is off. */
export function postureMove(pts: Pt[], deg: number, room: Room): Move | null {
  if (!deg || pts.length <= SIDE_L) return null;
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

/* ---------- measuring ---------- */

/** Chances per pixel (0..1) of a small map that covers the whole photo. */
export interface BodyMap {
  w: number;
  h: number;
  background: Float32Array;
  hair: Float32Array;
}

/** How many of the 30 columns must show a shoulder on both sides. A sliver in the corner of a close-up tells nothing. */
const MIN_COLUMNS = 12;
/** How far the chin swings to the side with the sine of the turn, in half face widths. Measured on 6 portraits before and after the turn. */
const CHIN_SWING = 1.7;

/** Half the width of the face, in the units of the points. */
const halfFace = (pts: Pt[]) => Math.hypot(pts[SIDE_L].x - pts[SIDE_R].x, pts[SIDE_L].y - pts[SIDE_R].y) / 2;

/** The chin as it would be with the face to the camera: the middle between the shoulders. */
function middle(pts: Pt[], hw: number, roll: number, yaw: number): Pt {
  const aside = hw * CHIN_SWING * Math.sin(yaw / DEG);
  return { x: pts[CHIN].x - aside * Math.cos(roll), y: pts[CHIN].y - aside * Math.sin(roll) };
}

/** Height of the shoulder line `u` to the side of `mid`, looking down along lines turned by `a`; null where it can't be seen. */
function outline(map: BodyMap, mid: Pt, hw: number, W: number, H: number) {
  const cell = (x: number, y: number) => {
    const i = Math.floor((x / W) * map.w),
      j = Math.floor((y / H) * map.h);
    return i < 0 || j < 0 || i >= map.w || j >= map.h ? -1 : j * map.w + i;
  };
  const step = Math.max(0.5, Math.min(W / map.w, H / map.h) / 3);
  return (u: number, a: number): number | null => {
    const cos = Math.cos(a),
      sin = Math.sin(a);
    const at = (v: number) => cell(mid.x + u * cos - v * sin, mid.y + u * sin + v * cos);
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
}

/**
 * Tilt of the shoulders in the photo, in degrees (+ = the right side of the photo is lower), or null
 * when they can't be seen well enough. Compares the outline of the clothes at the same distance to the
 * left and right of the chin. Hair over the shoulders is skipped. `pts` are in photo pixels (W×H).
 * `yaw` (degrees) tells how far the chin has moved to the side of the neck.
 */
export function shoulderTilt(map: BodyMap, pts: Pt[], W: number, H: number, roll: number, yaw = 0): number | null {
  const hw = halfFace(pts);
  if (hw < 6) return null;
  const top = outline(map, middle(pts, hw, roll, yaw), hw, W, H);
  const measure = (a: number): number | null => {
    const tilts: number[] = [];
    for (let u = 0.9 * hw; u < 2.4 * hw; u += hw * 0.05) {
      const l = top(-u, a),
        r = top(u, a);
      if (l != null && r != null) tilts.push(Math.atan2(r - l, 2 * u));
    }
    if (tilts.length < MIN_COLUMNS) return null;
    tilts.sort((p, q) => p - q);
    const q = (k: number) => tilts[Math.floor((tilts.length - 1) * k)];
    return (q(0.75) - q(0.25)) * DEG > 6 ? null : a + q(0.5); // both sides must tell the same story
  };
  // The second look goes straight down on the shoulders, so both are measured at the same distance.
  const first = measure(roll);
  const second = first == null ? null : measure(first);
  return second == null ? null : second * DEG;
}

/* ---------- making both shoulders alike ---------- */

/** Columns the shoulders are compared in, from the neck outwards, in half face widths. */
const COLUMN = 0.05,
  NECK = 0.75,
  REACH = 3.2;
/** Most a shoulder is moved up or down, in half face widths. More would show on the sleeves. */
const MAX_MOVE = 0.5;

export interface ShoulderShape {
  mid: Pt;
  hw: number;
  roll: number;
  /** Per column: the outline on the left and right of the photo, and how much of a shoulder (not hair) is seen there (0..1). */
  left: { line: Float32Array; seen: Float32Array };
  right: { line: Float32Array; seen: Float32Array };
  /** Per column: how far the right side has to go down and the left side up to meet in the middle. */
  move: Float32Array;
  /** The biggest difference between the sides, in half face widths. */
  uneven: number;
  /** More than can be evened out without it showing. */
  tooMuch: boolean;
}

/** Fill the gaps of a line from its neighbours. */
function filled(line: (number | null)[]): Float32Array {
  const out = new Float32Array(line.length);
  let a = -1;
  line.forEach((v, i) => {
    if (v == null) return;
    // a straight run from the last known column, or the same height up to the first one
    for (let k = a + 1; k <= i; k++) out[k] = a < 0 ? v : out[a] + ((v - out[a]) * (k - a)) / (i - a);
    a = i;
  });
  if (a >= 0) out.fill(out[a], a + 1);
  return out;
}

function smoothed(a: Float32Array, r: number): Float32Array {
  let out = a;
  for (let pass = 0; pass < 2; pass++) {
    const from = out;
    out = from.map((_, i) => {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += from[Math.min(from.length - 1, Math.max(0, i + k))];
      return sum / (2 * r + 1);
    });
  }
  return out;
}

/** The outline of both shoulders next to an upright head, and what makes them mirror each other. null when too little is seen. */
export function shoulderShape(map: BodyMap, pts: Pt[], W: number, H: number, roll: number, yaw = 0): ShoulderShape | null {
  const hw = halfFace(pts);
  if (hw < 6 || Math.abs(yaw) > TOO_FAR) return null; // from the side, the two shoulders don't look alike
  const mid = middle(pts, hw, roll, yaw);
  const top = outline(map, mid, hw, W, H);
  const n = Math.round(REACH / COLUMN);
  const look = (side: 1 | -1) => Array.from({ length: n }, (_, i) => (i * COLUMN < NECK ? null : top(side * i * COLUMN * hw, roll)));
  const l = look(-1),
    r = look(1);
  // Outside the shoulder the outline drops down the arm: a height tells nothing there.
  const last = (a: (number | null)[]) => {
    const steep = a.findIndex((v, i) => v != null && a[i - 4] != null && v - a[i - 4]! > 4 * COLUMN * hw * 1.4);
    return steep < 0 ? n : steep - 4;
  };
  const end = Math.min(last(l), last(r));
  const diff = l.map((v, i) => (v == null || r[i] == null || i > end ? null : (v - r[i]!) / 2));
  if (diff.filter((v) => v != null).length < MIN_COLUMNS) return null;
  const cap = MAX_MOVE * hw;
  // From the middle of the chest outwards the movement grows evenly, as when a body turns, so the collar gets no kink.
  const near = Math.round((NECK + 0.15) / COLUMN);
  const wanted = smoothed(filled(diff), 3);
  const beside = wanted.map((v) => Math.min(cap, Math.max(-cap, v)));
  const move = smoothed(beside.map((v, i) => (i < near ? (beside[near] * i) / near : v)), 2);
  move[0] = 0;
  const line = (a: (number | null)[]) => ({ line: smoothed(filled(a), 1), seen: smoothed(Float32Array.from(a, (v) => (v == null ? 0 : 1)), 2) });
  return { mid, hw, roll, left: line(l), right: line(r), move, uneven: (2 * Math.max(...move.map(Math.abs))) / hw, tooMuch: wanted.some((v) => Math.abs(v) > cap) };
}

/**
 * Draw the photo with both shoulders alike. The body moves up or down under its own outline; the wall
 * behind it stays where it is, and the strip that a lowered shoulder uncovers is filled with the wall
 * right above it. Head, neck and the middle of the chest stay too.
 */
export function evenShoulders(src: Uint8ClampedArray, W: number, H: number, s: ShoulderShape): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(src);
  const cos = Math.cos(s.roll),
    sin = Math.sin(s.roll);
  const rim = s.hw * 0.05, // the edge of the clothes and its blur
    fade = s.hw * 0.06;
  const body = new Float32Array(4),
    wall = new Float32Array(4),
    bent = new Float32Array(4);
  const n = s.move.length;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const dx = x - s.mid.x,
        dy = y - s.mid.y;
      const u = dx * cos + dy * sin,
        v = dy * cos - dx * sin;
      if (v < -s.hw) continue;
      const side = u < 0 ? s.left : s.right;
      const c = Math.min(n - 1.001, Math.abs(u) / (COLUMN * s.hw));
      const i = Math.floor(c),
        f = c - i;
      const at = (a: Float32Array) => a[i] + (a[i + 1] - a[i]) * f;
      const move = at(s.move) * (u < 0 ? -1 : 1); // + = down
      if (Math.abs(move) < 0.02) continue;
      const line = at(side.line),
        seen = at(side.seen);
      const take = (tv: number, into: Float32Array) => {
        const k = tv - v;
        sample(src, W, H, x - k * sin, y + k * cos, into);
      };
      // A lifted body needs more photo below; near the bottom edge it stretches instead.
      const room = (H - 1.5 - y) / cos;
      const from = v - (move < 0 ? -within(-move, room) : move);
      const edge = line + move - rim;
      const isBody = smoothstep(edge - fade, edge, v);
      take(from, body);
      if (isBody < 1 && seen > 0) {
        const last = line - rim - fade;
        take(v < last ? v : last - (v - last) * 0.6, wall);
      }
      // Hair hangs over the outline here: bend it along softly instead of cutting it from the wall.
      // The same below the neck, where there is no outline: jaw and chin stay.
      if (seen < 1) take(v - (v - from) * smoothstep(Math.max(-0.3 * s.hw, line - 1.2 * s.hw), Math.max(0.4 * s.hw, line), v), bent);
      const o = (y * W + x) * 4;
      for (let k = 0; k < 4; k++) {
        const cut = isBody >= 1 || seen <= 0 ? body[k] : wall[k] + (body[k] - wall[k]) * isBody;
        out[o + k] = seen >= 1 ? cut : bent[k] + (cut - bent[k]) * seen;
      }
    }
  return out;
}

/** Smaller angles than these can't be told from a straight pose, so they are left alone. */
const STRAIGHT = { turn: 3.5, shoulders: 3 };
/** Shoulders that differ by less than this (half face widths) look alike. */
export const ALIKE = 0.05;
/** The same for the shoulders when the head is redrawn anyway. */
const ALSO = 0.7;
/** The head pose of people who look straight at the camera is a little off zero. Measured on 26 straight portraits. */
const YAW_OFFSET = -0.7;
/** Most the head is tipped to match the shoulders, in degrees. */
const MAX_TIP = 15;
/** Past this the far side of the face can't be seen in the photo, and drawing it is guesswork. */
const TOO_FAR = 25;

export interface PosturePlan {
  /** The face looks to one side. */
  face: boolean;
  /** How far to tip the head so that it is upright when the shoulders are level, in degrees (+ = clockwise). */
  tip: number;
  tooFar: boolean;
}

/** What is off in this photo. `yaw` from the face check, `shoulders` from shoulderTilt(), `roll` of the head in radians. */
export function posturePlan(yaw: number | null, shoulders: number | null, roll: number): PosturePlan {
  const y = yaw == null ? 0 : yaw - YAW_OFFSET;
  const s = shoulders == null ? 0 : shoulders - roll * DEG;
  const face = Math.abs(y) >= STRAIGHT.turn;
  return {
    face,
    tip: Math.abs(s) < (face ? ALSO : STRAIGHT.shoulders) ? 0 : Math.min(MAX_TIP, Math.max(-MAX_TIP, s)),
    tooFar: Math.abs(y) > TOO_FAR,
  };
}
