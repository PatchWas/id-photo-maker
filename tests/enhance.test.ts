import { describe, expect, it } from 'vitest';
import { BLUR, blurScore, sharpen, suggestAmount, type Px } from '../src/lib/enhance';

/** Grey test card: a checkerboard of 8 px squares, optionally box-blurred. */
function card(blurR = 0, w = 96, h = 96): Px {
  const g = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = ((x >> 3) + (y >> 3)) % 2 ? 200 : 60;
  let src = g;
  for (let pass = 0; pass < 2 && blurR > 0; pass++) {
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let s = 0,
          n = 0;
        for (let k = -blurR; k <= blurR; k++) {
          const xx = pass ? x : x + k,
            yy = pass ? y + k : y;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          s += src[yy * w + xx];
          n++;
        }
        out[y * w + x] = s / n;
      }
    src = out;
  }
  const data = new Uint8ClampedArray(w * h * 4);
  for (let p = 0; p < w * h; p++) data.set([src[p], src[p], src[p], 255], p * 4);
  return { data, width: w, height: h };
}

const edgeContrast = (img: Px) => {
  // brightness step across the vertical edge at x = 8, middle of a square row
  const row = 4 * img.width;
  return Math.abs(img.data[(row + 9) * 4] - img.data[(row + 6) * 4]);
};

describe('blur check', () => {
  it('scores a blurred picture higher than a sharp one', () => {
    const sharp = blurScore(card(0));
    const soft = blurScore(card(2));
    const softer = blurScore(card(4));
    expect(sharp).toBeLessThan(soft);
    expect(soft).toBeLessThan(softer);
  });

  it('leaves sharp photos alone and scales strength with blur', () => {
    expect(suggestAmount(null)).toBe(0);
    expect(suggestAmount(BLUR.soft - 0.01)).toBe(0);
    expect(suggestAmount(BLUR.soft)).toBeGreaterThan(0);
    expect(suggestAmount(BLUR.full)).toBe(100);
    expect(suggestAmount(0.99)).toBe(100);
  });
});

describe('sharpen', () => {
  it('makes soft edges crisper', () => {
    const img = card(2);
    const before = edgeContrast(img);
    sharpen(img, 80);
    expect(edgeContrast(img)).toBeGreaterThan(before);
  });

  it('does not change a flat area or the alpha channel', () => {
    const w = 32,
      data = new Uint8ClampedArray(w * w * 4).fill(150);
    sharpen({ data, width: w, height: w }, 100);
    expect(data.every((v) => v === 150)).toBe(true);
  });

  it('does nothing at strength 0', () => {
    const img = card(2);
    const copy = img.data.slice();
    sharpen(img, 0);
    expect(img.data).toEqual(copy);
  });
});
