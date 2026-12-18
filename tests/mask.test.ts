import { describe, expect, it } from 'vitest';
import { edgeMask } from '../src/lib/mask';

describe('edgeMask', () => {
  it('separates a dark subject from a plain light wall', () => {
    const w = 40, h = 40;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const person = Math.hypot(x - 20, y - 18) < 8 || (y > 28 && x > 8 && x < 32);
        const v = person ? 60 : 235 + ((x + y) % 5);
        data.set([v, v, v, 255], i);
      }
    const m = edgeMask({ width: w, height: h, data, colorSpace: 'srgb' } as ImageData, 40);
    expect(m.data[18 * w + 20]).toBe(1); // face
    expect(m.data[2 * w + 2]).toBe(0); // wall
    expect(m.data[35 * w + 20]).toBe(1); // shoulders touching the bottom edge stay
  });
});

import { cleanEdges } from '../src/lib/mask';

describe('cleanEdges (hair edge cleanup)', () => {
  // Dark hair (40) on a blue wall (60,120,220). Left half is hair, right half wall,
  // with a soft 20 px blend between them, plus wall-coloured gaps inside the hair near the edge.
  const W = 600, H = 60;
  const hair = [40, 35, 30], wall = [60, 120, 220];
  const px = new Uint8ClampedArray(W * H * 4);
  const trueA = new Float32Array(W * H);
  const mask = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let a = Math.min(1, Math.max(0, (310 - x) / 20)); // 1 up to x=290, 0 from x=310
      const gap = x >= 280 && x < 290 && y % 6 < 2; // wall showing between strands
      if (gap) a = 0;
      trueA[i] = a;
      for (let c = 0; c < 3; c++) px[i * 4 + c] = Math.round(a * hair[c] + (1 - a) * wall[c]);
      px[i * 4 + 3] = 255;
      mask[i] = x < 300 ? 1 : 0; // a blurry model mask that calls everything up to x=300 "person"
    }

  const out = cleanEdges(px, W, H, mask, 1);
  const blueness = (o: Uint8ClampedArray, i: number) => o[i * 4 + 2] - o[i * 4];

  it('drops alpha where the wall shows between strands', () => {
    const i = 0 * W + 285; // a gap pixel
    expect(out[i * 4 + 3]).toBeLessThan(60);
    expect(out[(3 * W + 285) * 4 + 3]).toBeGreaterThan(200); // a strand pixel next to it stays
  });

  it('removes the wall colour from half-transparent hair pixels', () => {
    const i = 30 * W + 302; // ~60% wall in the original
    expect(blueness(px, i)).toBeGreaterThan(80);
    expect(blueness(out, i)).toBeLessThan(30); // now looks like hair
    expect(out[i * 4 + 3]).toBeLessThan(160); // and is see-through to the new colour
  });

  it('keeps solid hair and wall untouched', () => {
    const inside = 30 * W + 100, outside = 30 * W + 500;
    expect(out[inside * 4 + 3]).toBe(255);
    expect([...out.slice(inside * 4, inside * 4 + 3)]).toEqual(hair);
    expect(out[outside * 4 + 3]).toBe(0);
  });

  it('is a plain alpha copy when switched off', () => {
    const off = cleanEdges(px, W, H, mask, 0);
    expect(off[(30 * W + 298) * 4 + 3]).toBe(255);
    expect(off[(30 * W + 298) * 4 + 2]).toBe(px[(30 * W + 298) * 4 + 2]);
  });
});
