import { describe, expect, it } from 'vitest';
import type { Pt } from '../src/lib/geometry';
import { MAX_SHOULDERS, postureMove, posturePlan, shoulderTilt, type Room } from '../src/lib/posture';

const W = 400,
  H = 500;
/** A round head (half an egg) centred on x = 200. */
const pts: Pt[] = (() => {
  const p: Pt[] = Array.from({ length: 468 }, (_, i) => {
    const a = (i * 2.399963) % (2 * Math.PI),
      r = 0.85 * Math.sqrt((i + 0.5) / 468);
    const u = r * Math.cos(a),
      v = r * Math.sin(a);
    return { x: 200 + 60 * u, y: 200 + 80 * v };
  });
  const oval = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
  oval.forEach((i, k) => (p[i] = { x: 200 + 60 * Math.sin((k / 36) * 2 * Math.PI), y: 200 - 80 * Math.cos((k / 36) * 2 * Math.PI) }));
  p[234] = { x: 140, y: 200 };
  p[454] = { x: 260, y: 200 };
  p[1] = { x: 200, y: 205 };
  return p;
})();
const wide: Room = { down: () => 1e4, left: () => 1e4, right: () => 1e4 };
const move = (deg: number, room = wide) => postureMove(pts, deg, room)!;

describe('levelling the shoulders', () => {
  it('is off at 0', () => expect(postureMove(pts, 0, wide)).toBeNull());
  it('lowers one side, lifts the other and keeps the head still', () => {
    const f = move(8);
    expect(f(330, 350)[1]).toBeLessThan(-10); // right side comes from higher up: it is lower now
    expect(f(70, 350)[1]).toBeGreaterThan(10);
    expect(f(200, 200)).toEqual([0, 0]);
  });
  it('never reads past the bottom of the photo', () => {
    const f = move(MAX_SHOULDERS, { down: (_, y) => H - y, left: (x) => x, right: (x) => W - x });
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
      const f = move(MAX_SHOULDERS * s, { down: (_, y) => H - y, left: (x) => x, right: (x) => W - x });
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
  it('is not misled by a chin that swings to the side of the neck', () => {
    const yaw = 14,
      aside = 60 * 1.7 * Math.sin((yaw * Math.PI) / 180);
    const turned = pts.map((p) => ({ x: p.x + aside, y: p.y }));
    // round shoulders: lower the further they are from the neck
    const m = body(0);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) m.background[y * W + x] = y > 300 + Math.abs(x - 200) * 0.4 || Math.abs(x - 200) < 50 ? 0 : 1;
    expect(Math.abs(shoulderTilt(m, turned, W, H, 0, yaw)!)).toBeLessThan(0.6);
    expect(Math.abs(shoulderTilt(m, turned, W, H, 0)!)).toBeGreaterThan(3);
  });
  it('gives no answer when hair covers a shoulder', () => expect(shoulderTilt(body(6, true), pts, W, H, 0)).toBeNull());
});

describe('posturePlan', () => {
  it('leaves a straight photo alone', () => {
    for (const yaw of [-3, -1.4, 0, 2]) expect(posturePlan(yaw, 1, 0)).toEqual({ face: false, tip: 0, tooFar: false });
    expect(posturePlan(null, null, 0.1)).toEqual({ face: false, tip: 0, tooFar: false });
  });
  it('finds a face that looks to one side', () => {
    expect(posturePlan(8.3, 0, 0).face).toBe(true);
    expect(posturePlan(-31, 0, 0)).toMatchObject({ face: true, tooFar: true });
  });
  it('tips the head by as much as it is off the shoulders', () => {
    expect(posturePlan(0, 0, (6 * Math.PI) / 180).tip).toBeCloseTo(-6); // tilted head, level shoulders
    expect(posturePlan(0, 6, (6 * Math.PI) / 180).tip).toBeCloseTo(0); // the whole person leans: turning the photo is enough
    expect(posturePlan(0, 40, 0).tip).toBe(15);
  });
});
