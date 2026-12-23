import { describe, expect, it } from 'vitest';
import { addSameColourHair, brighten, fillLocks, hairColour, type HairMaps } from '../src/lib/hairOnClothes';

describe('brighten', () => {
  it('opens up the shadows and keeps black, white and alpha', () => {
    const out = brighten(new Uint8ClampedArray([0, 20, 255, 128]), 0.4);
    expect(out[0]).toBe(0);
    expect(out[1]).toBeGreaterThan(80);
    expect(out[2]).toBe(255);
    expect(out[3]).toBe(128);
  });
});

describe('hair on clothes of the same colour', () => {
  // A lock of black hair (x 30..60) over the whole height; the top starts at y = 50.
  // The segmenter is sure of the hair above the top, and calls the lock clothes below it.
  const W = 100, H = 100;
  const make = (top: number[]) => {
    const data = new Uint8ClampedArray(W * H * 4);
    const hair = new Float32Array(W * H), clothes = new Float32Array(W * H), background = new Float32Array(W * H), seen = new Float32Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const lock = x >= 30 && x < 60;
        const shade = 18 + (x % 4) * 6;
        const c = lock ? [shade, shade, shade] : y >= 50 ? top : [220, 220, 225];
        data.set([...c, 255], i * 4);
        if (lock) seen[i] = 0.9;
        if (lock && y < 50) hair[i] = 0.95;
        else if (y >= 50) clothes[i] = lock ? 0.9 : 0.98;
        else background[i] = 1;
        if (lock && y >= 50) hair[i] = 0.1;
      }
    const base: HairMaps = { w: W, h: H, hair, clothes, background };
    return { base, look: { ...base, hair: seen }, photo: { data, w: W, h: H }, seen };
  };
  const at = (a: Float32Array, x: number, y: number) => a[y * W + x];

  it('adds the hair that a brightened look finds on a black top', () => {
    const { base, look, photo } = make([22, 22, 24]);
    const out = addSameColourHair(base, [look], photo);
    expect(at(base.hair, 45, 75)).toBeLessThan(0.2);
    expect(at(out, 45, 75)).toBeGreaterThan(0.95);
    expect(at(out, 80, 75)).toBeLessThan(0.05); // the top itself is not hair
  });

  it('never adds pixels that are not the colour of the hair', () => {
    const { base, look, photo } = make([240, 240, 245]);
    const wrong = { ...look, hair: new Float32Array(W * H).fill(0.9) }; // a look that calls everything hair
    const out = addSameColourHair(base, [wrong], photo);
    expect(at(out, 80, 75)).toBeLessThan(0.05);
    expect(at(out, 80, 20)).toBeLessThan(0.05); // nor the wall
  });

  it('never takes hair away', () => {
    const { base, look, photo } = make([22, 22, 24]);
    const out = addSameColourHair(base, [{ ...look, hair: new Float32Array(W * H) }], photo);
    for (let i = 0; i < out.length; i++) expect(out[i]).toBeGreaterThanOrEqual(base.hair[i]);
  });

  it('leaves a photo without visible hair as it is', () => {
    const { base, look, photo } = make([22, 22, 24]);
    const bald = { ...base, hair: new Float32Array(W * H) };
    expect(hairColour(photo.data, bald.hair)).toBeNull();
    expect(addSameColourHair(bald, [look], photo)).toBe(bald.hair);
  });
});

describe('fillLocks', () => {
  const W = 100, H = 100;
  const map = (on: (x: number, y: number) => boolean) => Float32Array.from({ length: W * H }, (_, i) => (on(i % W, (i / W) | 0) ? 1 : 0));

  it('fills a short gap in a thick lock', () => {
    const out = fillLocks(map((x, y) => x >= 30 && x < 60 && (y < 50 || y > 62)), W, H);
    expect(out[56 * W + 45]).toBe(1);
    expect(out[56 * W + 75]).toBe(0);
  });

  it('leaves a long gap and a gap under a thin strand open', () => {
    expect(fillLocks(map((x, y) => x >= 30 && x < 60 && (y < 30 || y > 70)), W, H)[50 * W + 45]).toBe(0);
    expect(fillLocks(map((x, y) => (y < 50 && x === 45) || (y > 62 && x >= 30 && x < 60)), W, H)[56 * W + 45]).toBe(0);
  });
});
