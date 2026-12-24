import { describe, expect, it } from 'vitest';
import { BEAUTY_LEVELS, MESH_POINTS, anyOn, beautyLevel, initialRetouch, retouchColour, shapeShift, warp, SHAPE_KEYS, type Retouch } from '../src/lib/retouch';
import { toOutput, turn } from '../src/lib/geometry';

const W = 200,
  H = 260;
const SKIN = [205, 160, 135];
/** A flat face: only the landmarks the tools read are placed, the rest sit on the nose. */
const pts = (() => {
  const p = Array.from({ length: MESH_POINTS }, () => ({ x: 100, y: 120 }));
  const put = (i: number, x: number, y: number) => (p[i] = { x, y });
  put(234, 50, 110), put(454, 150, 110), put(10, 100, 50), put(152, 100, 190);
  put(33, 65, 105), put(133, 88, 105), put(362, 112, 105), put(263, 135, 105);
  put(61, 82, 160), put(291, 118, 160), put(48, 90, 135), put(278, 110, 135), put(1, 100, 130);
  put(50, 68, 135), put(205, 75, 145), put(280, 132, 135), put(425, 125, 145);
  const lips = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];
  lips.forEach((i, k) => put(i, 100 - 18 * Math.cos((k / 20) * 2 * Math.PI), 160 + 8 * Math.sin((k / 20) * 2 * Math.PI)));
  return p;
})();
const photo = () => {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const face = ((x - 100) / 50) ** 2 + ((y - 120) / 70) ** 2 < 1;
      d.set([...(face ? SKIN : [67, 142, 219]), 255], (y * W + x) * 4);
    }
  return d;
};
const px = (d: Uint8ClampedArray, x: number, y: number) => [...d.slice((y * W + x) * 4, (y * W + x) * 4 + 3)];
const skin = Float32Array.from({ length: W * H }, () => 1); // even a map that is wrong everywhere
const run = (r: Partial<Retouch>) => {
  const d = photo();
  retouchColour(d, W, H, { pts, skin }, { ...initialRetouch, ...r });
  return d;
};
const shape = (r: Partial<Retouch>) => shapeShift(pts, { ...initialRetouch, ...r });

describe('retouch', () => {
  it('changes nothing with every slider at 0', () => {
    expect(run({})).toEqual(photo());
    expect(shape({})).toBeNull();
    expect(anyOn(initialRetouch, SHAPE_KEYS)).toBe(false);
  });
  it('lightens skin and leaves the background colour alone', () => {
    const d = run({ whiten: 100, tone: 50, smooth: 100, even: 100 });
    expect(px(d, 100, 80)[1]).toBeGreaterThan(SKIN[1] + 8);
    expect(px(d, 10, 10)).toEqual([67, 142, 219]);
    expect(px(d, 5, 200)).toEqual([67, 142, 219]);
  });
  it('tints the lips only', () => {
    const d = run({ lips: 100, lipColor: '#B8324A' });
    const [r, g] = px(d, 100, 160);
    expect(r - g).toBeGreaterThan(SKIN[0] - SKIN[1] + 30);
    expect(px(d, 100, 80)).toEqual(SKIN);
  });
  it('knows which one-tap level is on', () => {
    expect(beautyLevel(initialRetouch)).toBe('off');
    expect(beautyLevel({ ...initialRetouch, ...BEAUTY_LEVELS.clear })).toBe('clear');
    expect(beautyLevel({ ...initialRetouch, smooth: 12 })).toBeNull();
  });
  it('slims both cheeks the same and keeps the chin, eyes and far background', () => {
    const f = shape({ slim: 100, jaw: 100 })!;
    const [l] = f(52, 150),
      [r] = f(148, 150);
    expect(r).toBeGreaterThan(2); // pixels come from further out: the face gets narrower
    expect(l).toBeCloseTo(-r, 5);
    for (const [x, y] of [[100, 190], [100, 105], [100, 10]]) expect(Math.hypot(...f(x, y))).toBeLessThan(0.01);
    expect(Math.hypot(...f(2, 150))).toBeLessThan(0.5);
  });
  it('never folds the picture, even with everything at the most', () => {
    const f = shape({ slim: 100, jaw: 100, eyes: 100, nose: 100, shoulders: 50 })!;
    for (let y = 0; y < H; y += 3) for (let x = 1; x < W; x++) expect(x + f(x, y)[0]).toBeGreaterThan(x - 1 + f(x - 1, y)[0]);
    for (let x = 0; x < W; x += 3) for (let y = 1; y < H; y++) expect(y + f(x, y)[1]).toBeGreaterThan(y - 1 + f(x, y - 1)[1]);
  });
  it('lowers only the shoulder the slider points to', () => {
    const f = shape({ shoulders: 50 })!;
    expect(f(190, 250)[1]).toBeLessThan(-2);
    expect(f(10, 250)[1]).toBeCloseTo(0);
    expect(f(190, 120)[1]).toBeCloseTo(0);
  });
  it('gives back the same picture when nothing moves', () => {
    expect(warp(photo(), W, H, W, H, () => [0, 0])).toEqual(photo());
  });
});

describe('turn', () => {
  it('keeps the point it turns around in place', () => {
    const f = { c: { x: 300, y: 400 }, s: 0.5, rot: 0.1 };
    const p = { x: 280, y: 330 };
    const a = toOutput(f, 300, 384, p),
      b = toOutput(turn(f, -0.15, p), 300, 384, p);
    expect(b.x).toBeCloseTo(a.x);
    expect(b.y).toBeCloseTo(a.y);
  });
});
