// Posture: how far the head and shoulders are off, and the "Level shoulders" slider.
// Uses the face mesh and the person map the app already makes on this device; nothing is uploaded.
// Pure functions on points and maps (no DOM), so they run in tests too.
//
// The one-tap correction (autoPosture.ts) turns the whole photo until the shoulders are level and has
// the head redrawn to match (headTurn.ts), so nothing is bent. The slider bends the body around the neck.
import type { Pt } from './geometry';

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

/**
 * Tilt of the shoulders in the photo, in degrees (+ = the right side of the photo is lower), or null
 * when they can't be seen well enough. Compares the outline of the clothes at the same distance to the
 * left and right of the chin. Hair over the shoulders is skipped. `pts` are in photo pixels (W×H).
 * `yaw` (degrees) tells how far the chin has moved to the side of the neck.
 */
export function shoulderTilt(map: BodyMap, pts: Pt[], W: number, H: number, roll: number, yaw = 0): number | null {
  const hw = Math.hypot(pts[SIDE_L].x - pts[SIDE_R].x, pts[SIDE_L].y - pts[SIDE_R].y) / 2;
  if (hw < 6) return null;
  const aside = hw * CHIN_SWING * Math.sin(yaw / DEG);
  const chin = { x: pts[CHIN].x - aside * Math.cos(roll), y: pts[CHIN].y - aside * Math.sin(roll) };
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

/** Smaller angles than these can't be told from a straight pose, so they are left alone. */
const STRAIGHT = { turn: 3.5, shoulders: 3 };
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
