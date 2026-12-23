import { describe, expect, it } from 'vitest';
import { insideFrame } from '../src/lib/photoFrame';

type RGB = [number, number, number];
const W = 200,
  H = 260;
const WALL: RGB = [170, 168, 160],
  DARK: RGB = [55, 58, 60],
  WHITE: RGB = [240, 240, 240];

/** A portrait: wall, a head with dark hair down one side, and clothes from y = 180. */
const portrait = (shirt: RGB) => (x: number, y: number): RGB => {
  if (x > 120 && x < 150 && y > 60) return [45, 42, 40];
  if (y > 180 && Math.abs(x - 100) < 60 + (y - 180)) return shirt;
  if ((x - 100) ** 2 / 40 ** 2 + (y - 100) ** 2 / 55 ** 2 < 1) return [215, 170, 145];
  return WALL;
};
function draw(f: (x: number, y: number) => RGB) {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.set([...f(x, y), 255], (y * W + x) * 4);
  return px;
}

describe('insideFrame', () => {
  it('finds a dark border, also when dark hair touches it', () => {
    const p = portrait(WHITE);
    const box = insideFrame(draw((x, y) => (x < 10 || x >= 188 || y < 12 || y >= 245 ? DARK : p(x, y))), W, H)!;
    expect(box.x).toBeGreaterThanOrEqual(10);
    expect(box.x).toBeLessThan(16);
    expect(box.y).toBeGreaterThanOrEqual(12);
    expect(box.x + box.w).toBeLessThanOrEqual(188);
    expect(box.y + box.h).toBeLessThanOrEqual(245);
    expect(box.y + box.h).toBeGreaterThan(238);
  });
  it('leaves the top alone when the border is only below and beside the picture', () => {
    const p = portrait(WHITE);
    expect(insideFrame(draw((x, y) => (x < 10 || x >= 188 || y >= 245 ? DARK : p(x, y))), W, H)!.y).toBe(0);
  });
  it('leaves normal portraits alone, whatever the clothes', () => {
    for (const shirt of [WHITE, DARK, WALL]) expect(insideFrame(draw(portrait(shirt)), W, H)).toBeNull();
  });
  it('leaves a head and shoulders on a plain background alone', () => {
    const p = portrait(WHITE);
    expect(insideFrame(draw((x, y) => (y > 230 ? WALL : p(x, y))), W, H)).toBeNull();
  });
});
