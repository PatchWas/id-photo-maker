import { describe, expect, it } from 'vitest';
import { eyeShift, FAR, turnEyes } from '../src/lib/eyes';
import type { Pt } from '../src/lib/geometry';

const W = 300,
  H = 120,
  WIDE = 80; // one eye
const TOP = [
  [33, 246, 161, 160, 159, 158, 157, 173, 133],
  [362, 398, 384, 385, 386, 387, 388, 466, 263],
];
const LOW = [
  [33, 7, 163, 144, 145, 153, 154, 155, 133],
  [362, 382, 381, 380, 374, 373, 390, 249, 263],
];
const left = [40, 180],
  R = 13;
const lid = (a: number, open: number) => 4 * a * (1 - a) * open * WIDE;

/** Two eyes whose irises are `off` eye widths beside the middle. */
function face(off: number, open = 0.2) {
  const pts: Pt[] = Array.from({ length: 478 }, () => ({ x: 0, y: 0 }));
  const px = new Uint8ClampedArray(W * H * 4).fill(180); // skin
  left.forEach((x0, k) => {
    TOP[k].forEach((i, n) => (pts[i] = { x: x0 + (n / 8) * WIDE, y: 60 - lid(n / 8, open) }));
    LOW[k].forEach((i, n) => (pts[i] = { x: x0 + (n / 8) * WIDE, y: 60 + lid(n / 8, open) }));
    const c = { x: x0 + (0.5 + off) * WIDE, y: 60 };
    const iris = k ? 473 : 468;
    pts[iris] = c;
    [[R, 0], [0, -R], [-R, 0], [0, R]].forEach(([dx, dy], n) => (pts[iris + 1 + n] = { x: c.x + dx, y: c.y + dy }));
    for (let y = 0; y < H; y++)
      for (let x = x0; x <= x0 + WIDE; x++) {
        if (Math.abs(y - 60) > lid((x - x0) / WIDE, open)) continue;
        px.fill(Math.hypot(x - c.x, y - c.y) < R ? 30 : 240, (y * W + x) * 4, (y * W + x) * 4 + 3);
      }
  });
  return { pts, px };
}
/** Middle of the dark part of each eye, in eye widths beside the middle of the eye. */
const seen = (px: Uint8ClampedArray) =>
  left.map((x0) => {
    let sum = 0,
      n = 0;
    for (let x = x0; x <= x0 + WIDE; x++) if (px[(60 * W + x) * 4] < 100) (sum += x), n++;
    return (sum / n - x0) / WIDE - 0.5;
  });

describe('turning the eyes to the camera', () => {
  it('leaves eyes alone that look at the camera, are half closed or have no iris points', () => {
    expect(eyeShift(face(0.02).pts)).toBe(0);
    expect(eyeShift(face(0.1, 0.05).pts)).toBe(0);
    expect(eyeShift(face(0.1).pts.slice(0, 468))).toBe(0);
  });
  it('knows that the irises sit a little to the side on a turned head', () => {
    expect(eyeShift(face(-0.06).pts, 10)).toBe(0);
    expect(eyeShift(face(-0.06).pts)).toBeCloseTo(0.06);
  });
  it('centres both irises and keeps the lids and the skin', () => {
    for (const off of [-0.1, 0.1]) {
      const { pts, px } = face(off);
      const out = turnEyes(px, W, H, pts, eyeShift(pts))!;
      for (const o of seen(out)) expect(Math.abs(o)).toBeLessThan(0.02);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const x0 = left[x < 150 ? 0 : 1];
          const a = Math.min(1, Math.max(0, (x - x0) / WIDE));
          if (Math.abs(y - 60) > lid(a, 0.2) + 5) expect(out[(y * W + x) * 4]).toBe(180);
        }
    }
  });
  it('goes no further than looks natural', () => {
    const { pts, px } = face(0.2);
    const [l] = seen(turnEyes(px, W, H, pts, eyeShift(pts))!);
    expect(l).toBeGreaterThan(0.2 - FAR - 0.03);
  });
  it('does nothing behind dark glasses', () => {
    const { pts, px } = face(0.1);
    expect(turnEyes(px.fill(20), W, H, pts, -0.1)).toBeNull();
  });
});
