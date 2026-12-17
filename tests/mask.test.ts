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
