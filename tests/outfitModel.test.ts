import { describe, expect, it } from 'vitest';
import { CANON, MODEL_H, MODEL_W, apply, invert, jawMask, modelFrame, overlay, pushPull, toModel, tuckHair } from '../src/lib/outfitModel';
import type { Markers } from '../src/lib/geometry';

const tilted: Markers = { crown: { x: 380, y: 150 }, eyes: { x: 400, y: 320 }, chin: { x: 380, y: 560 }, roll: Math.atan2(-20, 240) * -1 };

describe('toModel', () => {
  it('puts the eyes and chin where the training faces have them', () => {
    const m: Markers = { crown: { x: 500, y: 100 }, eyes: { x: 500, y: 300 }, chin: { x: 500, y: 600 }, roll: 0 };
    const T = toModel(m)!;
    const e = apply(T, m.eyes),
      c = apply(T, m.chin);
    expect(e.x).toBeCloseTo(CANON.eyes.x);
    expect(e.y).toBeCloseTo(CANON.eyes.y);
    expect(c.x).toBeCloseTo(CANON.eyes.x);
    expect(c.y).toBeCloseTo(CANON.eyes.y + CANON.d);
  });
  it('levels a tilted head and maps back exactly', () => {
    const T = toModel(tilted)!;
    const e = apply(T, tilted.eyes);
    expect(e.x).toBeCloseTo(CANON.eyes.x);
    // a point along the eye line stays at eye height
    const along = { x: tilted.eyes.x + 50 * Math.cos(tilted.roll), y: tilted.eyes.y + 50 * Math.sin(tilted.roll) };
    expect(apply(T, along).y).toBeCloseTo(CANON.eyes.y);
    const back = apply(invert(T), apply(T, { x: 123, y: 456 }));
    expect(back.x).toBeCloseTo(123);
    expect(back.y).toBeCloseTo(456);
  });
  it('refuses unusable markers', () => {
    expect(toModel({ crown: { x: 0, y: 0 }, eyes: { x: 10, y: 10 }, chin: { x: 10, y: 11 }, roll: 0 })).toBeNull();
  });
});

describe('jawMask', () => {
  it('only lets the area below the jaw change', () => {
    const m: Markers = { crown: { x: 500, y: 100 }, eyes: { x: 500, y: 300 }, chin: { x: 500, y: 600 }, roll: 0 };
    const mask = jawMask(m, toModel(m)!);
    expect(mask.length).toBe(MODEL_W * MODEL_H);
    const at = (x: number, y: number) => mask[Math.round(y) * MODEL_W + Math.round(x)];
    expect(at(CANON.eyes.x, CANON.eyes.y)).toBe(0); // face
    expect(at(CANON.eyes.x, CANON.eyes.y + CANON.d - 20)).toBe(0); // mouth / chin
    expect(at(CANON.eyes.x, MODEL_H - 10)).toBeCloseTo(1); // chest
    expect(at(10, MODEL_H - 10)).toBeCloseTo(1); // shoulder
  });
});

describe('overlay', () => {
  it('is see-through where the model left the picture alone', () => {
    const w = 32,
      h = 32,
      n = w * h;
    const input = new Uint8ClampedArray(n * 4).fill(200);
    const out = new Float32Array(3 * n).fill(200 / 127.5 - 1);
    // the model repaints the lower half dark
    for (let k = 0; k < 3; k++) for (let i = n / 2; i < n; i++) out[k * n + i] = -0.8;
    const mask = new Float32Array(n).fill(1);
    const o = overlay(out, input, mask, w, h);
    expect(o[(4 * w + 16) * 4 + 3]).toBe(0); // unchanged top half
    expect(o[(26 * w + 16) * 4 + 3]).toBeGreaterThan(200); // repainted, away from the edge
    expect(Math.abs(o[(26 * w + 16) * 4] - 25.5)).toBeLessThan(1);
  });
});

describe('modelFrame', () => {
  it('widens the canvas to cover the whole photo width, keeping the face in place', () => {
    // eyes-to-chin 300 px in a 1100×1300 photo: the training frame covers only the middle
    const m: Markers = { crown: { x: 550, y: 150 }, eyes: { x: 550, y: 450 }, chin: { x: 550, y: 750 }, roll: 0 };
    const f = modelFrame(m, 1100, 1300)!;
    expect(f.w % 16).toBe(0);
    expect(f.h % 16).toBe(0);
    expect(f.w).toBeGreaterThan(MODEL_W);
    const left = apply(f.T, { x: 0, y: 1000 }),
      right = apply(f.T, { x: 1100, y: 1000 });
    expect(left.x).toBeGreaterThanOrEqual(0);
    expect(right.x).toBeLessThanOrEqual(f.w);
    // eyes-to-chin still the trained size
    expect(apply(f.T, m.chin).y - apply(f.T, m.eyes).y).toBeCloseTo(CANON.d);
  });
  it('keeps the training frame for a photo that fits inside it', () => {
    const m: Markers = { crown: { x: 500, y: 100 }, eyes: { x: 500, y: 400 }, chin: { x: 500, y: 800 }, roll: 0 };
    const f = modelFrame(m, 1000, 1200)!;
    expect(f.w).toBe(MODEL_W);
    expect(f.h).toBe(MODEL_H);
  });
});

describe('tuckHair', () => {
  // 512-wide canvas, chin at (256, 400): the shoulder line is about 0.27 head units below the
  // chin at one unit to the side
  const w = 512,
    h = 640,
    n = w * h,
    chin = { x: 256, y: 400 };
  const rgba = new Uint8ClampedArray(n * 4);
  const hair = new Float32Array(n),
    background = new Float32Array(n),
    clothes = new Float32Array(n);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const lock = x >= 40 && x < 90 && y > 150; // long hair falling down the image's left side
      if (x < 20) background[i] = 1;
      else if (lock) hair[i] = y > 560 ? 0.05 : 1; // the segmenter misses the lock's dark ends
      else if (y > 430) clothes[i] = 1;
      const button = x >= 300 && x < 310 && y >= 600 && y < 610; // dark, but not joined to hair
      const c = lock || button ? [40, 30, 20] : y > 430 ? [250, 250, 250] : [200, 200, 200];
      rgba.set([...c, 255], i * 4);
    }
  const { rgba: out, keep, force } = tuckHair(rgba, { hair, background, clothes }, chin, w, h);
  const at = (x: number, y: number) => y * w + x;
  it('fills hair below the shoulder line with the clothes colour', () => {
    expect(out[at(65, 600) * 4]).toBeGreaterThan(200);
  });
  it('lets the outfit cover hair below the shoulder line but not above it', () => {
    expect(keep[at(65, 600)]).toBeGreaterThan(0.95);
    expect(keep[at(65, 300)]).toBeLessThan(0.05);
    expect(out[at(65, 300) * 4]).toBe(40); // hair above the line is untouched
  });
  it('also tucks dark hair ends the segmenter missed, but not other dark spots', () => {
    expect(force[at(65, 620)]).toBeGreaterThan(0.95);
    expect(out[at(65, 620) * 4]).toBeGreaterThan(200);
    expect(force[at(305, 605)]).toBe(0);
  });
  it('keeps the outfit off the background away from the person', () => {
    expect(keep[at(2, 600)]).toBeLessThan(0.05);
  });
});

describe('pushPull', () => {
  it('fills unknown pixels with the colour of the known ones', () => {
    const w = 16,
      h = 16,
      n = w * h;
    const rgba = new Uint8ClampedArray(n * 4);
    const wt = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const known = i % w < 8;
      rgba.set(known ? [100, 150, 200, 255] : [0, 0, 0, 255], i * 4);
      wt[i] = known ? 1 : 0;
    }
    const f = pushPull(rgba, wt, w, h);
    expect(f[(5 * w + 14) * 3]).toBeCloseTo(100, 0);
    expect(f[(5 * w + 3) * 3 + 2]).toBeCloseTo(200, 0);
  });
});
