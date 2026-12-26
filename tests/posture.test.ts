import { describe, expect, it } from 'vitest';
import { MAX_SHOULDERS, MAX_TURN, postureMove, shoulderTilt, straighten, turnedFace, type FacePt, type Room } from '../src/lib/posture';

const W = 400,
  H = 500;
/** A round head (half an egg) centred on x = 200: the nose is closest to the camera, the ears furthest away. */
const pts: FacePt[] = (() => {
  const p: FacePt[] = Array.from({ length: 468 }, (_, i) => {
    const a = (i * 2.399963) % (2 * Math.PI),
      r = 0.85 * Math.sqrt((i + 0.5) / 468);
    const u = r * Math.cos(a),
      v = r * Math.sin(a);
    return { x: 200 + 60 * u, y: 200 + 80 * v, z: -60 * Math.sqrt(1 - u * u - v * v) };
  });
  const oval = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
  oval.forEach((i, k) => (p[i] = { x: 200 + 60 * Math.sin((k / 36) * 2 * Math.PI), y: 200 - 80 * Math.cos((k / 36) * 2 * Math.PI), z: 0 }));
  p[234] = { x: 140, y: 200, z: 0 };
  p[454] = { x: 260, y: 200, z: 0 };
  p[1] = { x: 200, y: 205, z: -70 };
  return p;
})();
const wide: Room = { down: () => 1e4, left: () => 1e4, right: () => 1e4 };
const move = (turn: number, shoulders: number, room = wide) => postureMove(pts, { turn, shoulders }, room)!;

describe('turning the face', () => {
  it('moves the nose the way the slider points, and the ears hardly at all', () => {
    const t = turnedFace(pts, 10);
    expect(t[1].x - pts[1].x).toBeGreaterThan(8);
    expect(Math.abs(t[234].x - pts[234].x)).toBeLessThan(4);
    const f = move(10, 0);
    // the nose shown at its new place comes from its old place
    expect(t[1].x + f(t[1].x, t[1].y)[0]).toBeCloseTo(pts[1].x, -0.5);
  });
  it('leaves the wall, the hair outline and the shoulders where they are', () => {
    const f = move(MAX_TURN, 0);
    for (const [x, y] of [[20, 200], [380, 200], [200, 20], [60, 450], [340, 450]]) expect(Math.hypot(...f(x, y))).toBeLessThan(0.01);
  });
  it('does nothing without depth in the face mesh', () => {
    expect(postureMove(pts.map(({ x, y }) => ({ x, y })), { turn: 8, shoulders: 0 }, wide)).toBeNull();
  });
  it('is off with both settings at 0', () => expect(postureMove(pts, { turn: 0, shoulders: 0 }, wide)).toBeNull());
});

describe('levelling the shoulders', () => {
  it('lowers one side, lifts the other and keeps the head still', () => {
    const f = move(0, 8);
    expect(f(330, 350)[1]).toBeLessThan(-10); // right side comes from higher up: it is lower now
    expect(f(70, 350)[1]).toBeGreaterThan(10);
    expect(f(200, 200)).toEqual([0, 0]);
  });
  it('never reads past the bottom of the photo', () => {
    const f = move(0, MAX_SHOULDERS, { down: (_, y) => H - y, left: (x) => x, right: (x) => W - x });
    for (let x = 0; x < W; x += 7)
      for (let y = 240; y < H; y += 7) {
        const [dx, dy] = f(x, y);
        expect(y + dy).toBeLessThanOrEqual(H);
        expect(x + dx).toBeGreaterThanOrEqual(0);
        expect(x + dx).toBeLessThanOrEqual(W);
      }
  });
  it('never folds the picture, even with everything at the most', () => {
    for (const s of [-1, 1]) {
      const f = move(MAX_TURN * s, MAX_SHOULDERS, { down: (_, y) => H - y, left: (x) => x, right: (x) => W - x });
      for (let y = 0; y < H; y += 3) for (let x = 1; x < W; x++) expect(x + f(x, y)[0]).toBeGreaterThan(x - 1 + f(x - 1, y)[0]);
      for (let x = 0; x < W; x += 3) for (let y = 1; y < H; y++) expect(y + f(x, y)[1]).toBeGreaterThanOrEqual(y - 1 + f(x, y - 1)[1]);
    }
  });
});

/** A map with a body under a straight line through (200, 330), tilted by `deg`. */
function body(deg: number, hairLeft = false) {
  const background = new Float32Array(W * H),
    hair = new Float32Array(W * H);
  const k = Math.tan((deg * Math.PI) / 180);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const head = ((x - 200) / 60) ** 2 + ((y - 200) / 80) ** 2 < 1 || (Math.abs(x - 200) < 30 && y > 200);
      const o = y * W + x;
      background[o] = head || y > 330 + (x - 200) * k ? 0 : 1;
      if (hairLeft && x < 190) hair[o] = 1 - background[o];
    }
  return { w: W, h: H, background, hair };
}

describe('measuring the shoulders', () => {
  it('finds the tilt', () => {
    for (const d of [-9, -4, 0, 5, 10]) expect(Math.abs(shoulderTilt(body(d), pts, W, H, 0)! - d)).toBeLessThan(0.6);
  });
  it('gives no answer when hair covers a shoulder', () => expect(shoulderTilt(body(6, true), pts, W, H, 0)).toBeNull());
});

describe('straighten', () => {
  it('leaves a straight photo alone', () => {
    for (const yaw of [-3, -1.4, 0, 2]) expect(straighten(yaw, 1, 0)).toEqual({ turn: 0, shoulders: 0 });
    expect(straighten(null, null, 0.1)).toEqual({ turn: 0, shoulders: 0 });
  });
  it('turns back what is off, up to the most that looks real', () => {
    expect(straighten(8.3, 5, 0)).toEqual({ turn: -9, shoulders: -5 });
    expect(straighten(-40, -30, 0)).toEqual({ turn: MAX_TURN, shoulders: MAX_SHOULDERS });
  });
  it('counts the turn of the whole photo', () => {
    // level shoulders, but the photo is turned 6 degrees to level the head
    expect(straighten(0, 0, (6 * Math.PI) / 180)).toEqual({ turn: 0, shoulders: 6 });
  });
});
