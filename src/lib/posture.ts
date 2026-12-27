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
  /** Face, neck and body skin, to find the middle of the collar. */
  skin?: Float32Array;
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
  REACH = 3.6;
/** Most a shoulder is moved up or down, in half face widths. More would show on the sleeves. */
const MAX_MOVE = 0.6;
/** Most the collar and the edges of the neck are moved to the side, and the arms in or out, in half face widths. */
const MAX_ASIDE = 0.4;
const TWISTED = 0.45;
/** Where the neck meets the shoulders. */
const NECK_SIDE = 0.85;
/** Rows the neck is followed in, from the chin down, in half face widths. */
const ROW = 0.05,
  ROWS = 45;
/** The neck leans from this far above the chin, behind the jaw, and at most this steeply. */
const NECK_TOP = 0.5,
  MAX_LEAN = 0.22;

interface ShoulderSide {
  /** Per column: the outline in the photo. */
  line: Float32Array;
  /** Per column: the outline after the sideways part, before it goes up or down. */
  next: Float32Array;
  /** Per column: how much of a shoulder (not hair) is seen there (0..1). */
  seen: Float32Array;
  /** Per column: how far to the right of it the new content comes from. */
  slide: Float32Array;
}

export interface ShoulderShape {
  mid: Pt;
  hw: number;
  roll: number;
  left: ShoulderSide;
  right: ShoulderSide;
  /** The body is turned to one side. */
  twisted: boolean;
  /** Per row below the chin: how far the middle of the neck is to the right. */
  neck: Float32Array;
  /** Between these heights below the chin the neck ends and the chest begins. */
  collar: [number, number];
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

/** A map of a square part of the photo around head and neck: finer than the one of the whole photo. */
export interface CloseMap {
  map: BodyMap;
  x: number;
  y: number;
  size: number;
}
/** Where to look closely: the square around the head and neck, in photo pixels. */
export function closeUp(pts: Pt[]): { x: number; y: number; size: number } {
  const hw = halfFace(pts);
  return { x: pts[CHIN].x - 2.4 * hw, y: pts[CHIN].y - 2.6 * hw, size: 4.8 * hw };
}

/**
 * The outline of both shoulders next to an upright head, and what makes them mirror each other. null when
 * too little is seen. `close` tells more exactly where the neck stands; null leaves the neck as it is.
 */
export function shoulderShape(map: BodyMap, pts: Pt[], W: number, H: number, roll: number, yaw = 0, close?: CloseMap | null): ShoulderShape | null {
  const hw = halfFace(pts);
  if (hw < 6 || Math.abs(yaw) > TOO_FAR) return null; // from the side, the two shoulders don't look alike
  const mid = middle(pts, hw, roll, yaw);
  const top = outline(map, mid, hw, W, H);
  const n = Math.round(REACH / COLUMN);
  const look = (side: 1 | -1) => Array.from({ length: n }, (_, i) => (i * COLUMN < NECK ? null : top(side * i * COLUMN * hw, roll)));
  const l = look(-1),
    r = look(1);
  // Outside the shoulder the outline drops down the arm: a height tells nothing there.
  const end = (a: (number | null)[]) => {
    // (close to the neck a steep line is the collar)
    const steep = a.findIndex((v, i) => i * COLUMN > 1.4 && v != null && a[i - 4] != null && v - a[i - 4]! > 4 * COLUMN * hw * 1.4);
    return steep < 0 ? null : steep - 4;
  };
  const endL = end(l),
    endR = end(r);
  if (l.filter((v, i) => v != null && r[i] != null && i <= Math.min(endL ?? n, endR ?? n)).length < MIN_COLUMNS) return null;

  // Sideways: the middle of the collar, the edges of the neck and the arms each go to where they mirror the other side.
  const seat = l.concat(r).filter((v) => v != null).sort((p, q) => p! - q!)[0]!; // top of the shoulders
  const arms = armSpan(map, mid, hw, W, H, roll, seat);
  const uneven = arms ? (arms[1] - arms[0]) / 2 : 0;
  // One arm much further out: the body is turned away. Moving its collar would tear it off the neck.
  const twisted = Math.abs(uneven) > TWISTED;
  // a body turned to the side hides one edge of the neck, so there its middle can't be told
  const spine = twisted || close === null
    ? null
    : close
      ? neckLine(close.map, { x: mid.x - close.x, y: mid.y - close.y }, hw, close.size, close.size, roll)
      : neckLine(map, mid, hw, W, H, roll);
  const neck = Float32Array.from({ length: ROWS }, (_, i) => (spine ? spine.lean * (Math.min(i, spine.tip) * ROW + NECK_TOP) * hw : 0));
  const aside = neck[ROWS - 1] / hw;
  // where the edge of the neck runs into the shoulders
  const foot = [l, r].map((a) => filled(a)[Math.round(NECK_SIDE / COLUMN)]);
  const footAt = (foot[0] + foot[1]) / 2 / hw;
  const footRow = Math.round(Math.min(ROWS - 1, Math.max(0, footAt / ROW)));
  const neckOff = (neck[footRow] / hw) * smoothstep(-0.2, 0.2, footAt);
  const armOff = limit(uneven, twisted ? MAX_ASIDE / 2 : MAX_ASIDE);
  const reach = arms ? (arms[0] + arms[1]) / 2 : 2.4;
  const slide = () =>
    smoothed(
      Float32Array.from({ length: n }, (_, i) => {
        const u = i * COLUMN;
        const between = (a: number, b: number, from: number, to: number) => a + (b - a) * Math.min(1, Math.max(0, (u - from) / (to - from)));
        const v = u < NECK_SIDE ? between(aside, neckOff, 0, NECK_SIDE) : u < reach ? between(neckOff, armOff, NECK_SIDE, reach) : between(armOff, 0, reach + 0.3, reach + 1.5);
        return v * hw;
      }),
      2,
    );
  const slides = [slide(), slide()]; // both sides move the same way: what one arm gains the other loses

  const lines = [filled(l), filled(r)];
  const known = [l, r].map((a) => Float32Array.from(a, (v) => (v == null ? 0 : 1)));
  /** What stands in a column after the sideways part. */
  const slid = (a: Float32Array, k: 0 | 1) =>
    a.map((_, i) => {
      const c = Math.min(n - 1.001, Math.max(0, i + ((k ? 1 : -1) * slides[k][i]) / (COLUMN * hw)));
      const j = Math.floor(c);
      return a[j] + (a[j + 1] - a[j]) * (c - j);
    });
  const [nl, nr] = [slid(lines[0], 0), slid(lines[1], 1)],
    [kl, kr] = [slid(known[0], 0), slid(known[1], 1)];
  const last = Math.min(endL ?? n, endR ?? n);
  const diff = Array.from(nl, (v, i) => (kl[i] < 0.99 || kr[i] < 0.99 || i > last ? null : (v - nr[i]) / 2));
  if (diff.every((v) => v == null)) return null;

  const cap = MAX_MOVE * hw;
  // From the middle of the chest outwards the movement grows evenly, as when a body turns, so the collar gets no kink.
  const near = Math.round((NECK + 0.15) / COLUMN);
  const wanted = smoothed(filled(diff), 3);
  const beside = wanted.map((v) => Math.min(cap, Math.max(-cap, v)));
  const move = smoothed(beside.map((v, i) => (i < near ? (beside[near] * i) / near : v)), 2);
  move[0] = 0;
  // Down the arm a column has no outline to keep to: there the arm and the wall beside it move together.
  const arm = Math.min(n - 1, last);
  const flat = (a: Float32Array) => smoothed(a.map((v, i) => (i > arm ? a[arm] : v)), 1);
  const side = (k: 0 | 1): ShoulderSide => ({
    line: flat(lines[k]),
    next: flat(k ? nr : nl),
    seen: smoothed(known[k].map((v, i) => (last < n && i > last - 3 ? 0 : Math.min(v, (k ? kr : kl)[i]))), 2),
    slide: slides[k],
  });
  const biggest = (a: Float32Array) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return {
    mid,
    hw,
    roll,
    left: side(0),
    right: side(1),
    neck,
    twisted,
    collar: [footRow * ROW * hw, Math.max(footRow + 6, spine?.tip ?? 0) * ROW * hw],
    move,
    uneven: Math.max(2 * biggest(move), biggest(slides[0]), biggest(slides[1]), biggest(neck)) / hw,
    tooMuch: wanted.some((v) => Math.abs(v) > cap),
  };
}

/** Looks at a map in half face widths: to the side of the chin and down from it. -1 = outside the photo. */
const lookup = (map: BodyMap, mid: Pt, hw: number, W: number, H: number, roll: number) => {
  const cos = Math.cos(roll) * hw,
    sin = Math.sin(roll) * hw;
  return (u: number, v: number) => {
    const i = Math.floor(((mid.x + u * cos - v * sin) / W) * map.w),
      j = Math.floor(((mid.y + u * sin + v * cos) / H) * map.h);
    return i >= 0 && j >= 0 && i < map.w && j < map.h ? j * map.w + i : -1;
  };
};
const median = (a: number[]) => a.sort((p, q) => p - q)[a.length >> 1];

/** How far each arm reaches to the left and right below the shoulders; null when one of them is cut off by the photo. */
function armSpan(map: BodyMap, mid: Pt, hw: number, W: number, H: number, roll: number, seat: number): [number, number] | null {
  const at = lookup(map, mid, hw, W, H, roll);
  const spans: [number, number][] = [];
  for (let v = seat / hw + 0.9; v < seat / hw + 1.6; v += 0.05) {
    const edge = (side: 1 | -1) => {
      for (let u = 1; u < 3.4; u += 0.02) {
        const o = at(side * u, v);
        if (o < 0) return null;
        // the wall must go on: at the edge of the photo the map is often wrong
        const next = at(side * (u + 0.12), v);
        if (map.background[o] >= 0.5) return next >= 0 && map.background[next] >= 0.5 ? u : null;
      }
      return null;
    };
    const a = edge(-1),
      b = edge(1);
    if (a != null && b != null) spans.push([a, b]);
  }
  return spans.length < 5 ? null : [median(spans.map((s) => s[0])), median(spans.map((s) => s[1]))];
}

const limit = (v: number, most: number) => Math.min(most, Math.max(-most, v));

/**
 * How the bare neck leans: how far its middle goes to the right per step down, and the row where the collar
 * closes. null when hair hides an edge or there is no neck to see.
 */
function neckLine(map: BodyMap, mid: Pt, hw: number, W: number, H: number, roll: number): { lean: number; tip: number } | null {
  const { skin } = map;
  if (!skin) return null;
  const at = lookup(map, mid, hw, W, H, roll);
  const bare = (u: number, v: number) => {
    const o = at(u, v);
    return o >= 0 && skin[o] > 0.5;
  };
  const hairy = (u: number, v: number) => {
    const o = at(u, v);
    return o < 0 || map.hair[o] > 0.4;
  };
  const d = 0.02;
  const leans: number[] = [];
  let from = 0,
    tip = 0;
  for (let i = 2; i < ROWS; i++) {
    const v = i * ROW;
    // each row starts from what touches the one above
    const start = [0, 1, -1, 2, -2, 4, -4, 6, -6].map((k) => from + k * d).find((u) => bare(u, v));
    if (start == null) break;
    let a = start,
      b = start;
    while (b < 1.4 && bare(b + d, v)) b += d;
    while (a > -1.4 && bare(a - d, v)) a -= d;
    if (b - a > 2.1) break; // bare shoulders
    from = (a + b) / 2;
    if (hairy(a - 0.08, v) || hairy(b + 0.08, v) || Math.abs(from) > 0.7) continue;
    leans.push(from / (v + NECK_TOP));
    tip = i;
  }
  // the lower rows tell most: further up the shadow of the jaw blurs the edges. Not the very last ones
  // alone, since a crooked collar cuts them off to one side
  return leans.length < 4 ? null : { lean: limit(median(leans.slice(-Math.ceil(leans.length * 0.6))), MAX_LEAN), tip };
}

/**
 * Draw the photo with both shoulders alike. The body moves up, down and sideways under its own outline; the wall
 * behind it stays where it is, and the strip that a lowered shoulder uncovers is filled with the wall
 * right above it. The head stays too.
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
  const leans = s.neck.some((v) => Math.abs(v) > 0.02);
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
      const slide = at(side.slide);
      if (Math.abs(move) < 0.02 && Math.abs(slide) < 0.02 && !leans) continue;
      const line = at(side.line),
        seen = at(side.seen);
      const take = (du: number, tv: number, into: Float32Array) => {
        const k = tv - v;
        sample(src, W, H, x + du * cos - k * sin, y + du * sin + k * cos, into);
      };
      // A lifted body needs more photo below; near the bottom edge it stretches instead.
      const room = (H - 1.5 - y) / cos;
      const from = v - (move < 0 ? -within(-move, room) : move);
      const edge = at(side.next) + move - rim;
      const isBody = smoothstep(edge - fade, edge, v);
      // Sideways the neck is set straight row by row; the shoulders beside it and the chest below it move as one piece each.
      const row = Math.min(ROWS - 1.001, Math.max(0, v / (ROW * s.hw)));
      const above = s.neck[Math.floor(row)];
      const lean = above + (s.neck[Math.floor(row) + 1] - above) * (row % 1);
      const beside = smoothstep(NECK_SIDE * s.hw, (NECK_SIDE + 0.35) * s.hw, Math.abs(u));
      // just under the jaw line, whose shadow would smear if it were stretched
      const jaw = (0.1 - 1.3 * (1 - Math.sqrt(1 - Math.min(1, Math.abs(u) / s.hw) ** 2))) * s.hw;
      const under = Math.max(jaw, -0.2 * s.hw);
      const inner = lean * smoothstep(under, under + 0.4 * s.hw, v) + (slide - s.neck[ROWS - 1]) * smoothstep(s.collar[0], s.collar[1], v);
      take(inner + (slide - inner) * beside, from, body);
      if (isBody < 1 && seen > 0) {
        const last = line - rim - fade;
        take(0, v < last ? v : last - (v - last) * 0.6, wall);
      }
      // Hair hangs over the outline here: bend it along softly instead of cutting it from the wall. The
      // same below the neck, where there is no outline: the movement grows from the jaw (which rises
      // towards the ears) down to the outline, so both ways put the edge of the clothes in the same place.
      if (seen < 1) {
        const out = Math.min(1, Math.abs(u) / (NECK_SIDE * s.hw));
        const end = 0.6 * s.hw * (1 - out) + (edge - rim) * out;
        // over well more than the distance moved, or the skin would fold; and never up into the jaw
        const start = Math.max(jaw, Math.min(-0.35 * s.hw * out, end - Math.max(0.3 * s.hw, 2 * Math.abs(move))));
        const low = Math.max(end, start + Math.max(0.1 * s.hw, 3 * Math.abs(move) * (1 - out) + 1.8 * Math.abs(move) * out));
        const w = smoothstep(start, low, v);
        take(inner * (1 - beside) + slide * w * beside, v - (v - from) * w, bent);
      }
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
