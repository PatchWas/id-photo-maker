import { describe, expect, it } from 'vitest';
import { CANON, MODEL_H, MODEL_W, apply, invert, jawMask, modelFrame, fillJacket, fitClothes, isPatterned, overlay, plainClothes, wallOnly, toModel } from '../src/lib/outfitModel';
import type { BodyMaps } from '../src/lib/outfitModel';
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

describe('fitting the new clothes to the photo', () => {
  // Wall on both sides, a neck in the middle, hair on the left of the head, a top below y = 60.
  const w = 120,
    h = 120,
    n = w * h;
  const WALL = [240, 240, 240],
    SKIN = [220, 180, 160],
    HAIR = [20, 18, 20],
    YELLOW = [240, 220, 60],
    NAVY = [30, 40, 90];
  const at = (x: number, y: number) => y * w + x;
  const inHair = (x: number, y: number) => x >= 30 && x < 45 && y < 90;
  const inTop = (x: number, y: number) => y >= 60 && x >= 15 && x < 105 && !inHair(x, y);
  const inNeck = (x: number, y: number) => y < 60 && x >= 45 && x < 80;
  const picture = (top: number[], skin = SKIN) => {
    const px = new Uint8ClampedArray(n * 4).fill(255);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set(inHair(x, y) ? HAIR : inTop(x, y) ? top : inNeck(x, y) ? skin : WALL, at(x, y) * 4);
    return px;
  };
  const maps = (): BodyMaps => {
    const make = (f: (x: number, y: number) => boolean) => Float32Array.from({ length: n }, (_, i) => (f(i % w, (i / w) | 0) ? 1 : 0));
    return { hair: make(inHair), clothes: make(inTop), skin: make(inNeck), face: make((x, y) => inNeck(x, y) && y < 30), background: make((x, y) => !inHair(x, y) && !inTop(x, y) && !inNeck(x, y)) };
  };
  const inStripe = (x: number, y: number) => x >= 80 && x < 95 && y >= 60;
  const mislabel = (m: BodyMaps, as: 'hair' | 'background') => {
    for (let i = 0; i < n; i++) if (inStripe(i % w, (i / w) | 0)) (m.clothes[i] = 0), (m[as][i] = 1);
    return m;
  };

  it('replaces a stripe of the old top that was taken for the wall or for hair', () => {
    for (const as of ['background', 'hair'] as const) {
      const use = fitClothes(picture(NAVY), picture(YELLOW), mislabel(maps(), as), maps(), 40, w, h);
      expect(use[at(87, 100)]).toBeGreaterThan(0.95);
    }
  });
  it('keeps the face, the neck, the hair and the wall of the photo', () => {
    const use = fitClothes(picture(NAVY), picture(YELLOW), maps(), maps(), 40, w, h);
    expect(use[at(62, 20)]).toBeLessThan(0.05);
    expect(use[at(62, 45)]).toBeLessThan(0.05); // neck, below the chin
    expect(use[at(36, 75)]).toBeLessThan(0.05); // hair over the shoulder
    expect(use[at(118, 20)]).toBeLessThan(0.05);
    expect(use[at(60, 90)]).toBeGreaterThan(0.95); // clothes
  });
  it('moves new skin to the skin colour of the photo', () => {
    const out = picture(NAVY, [200, 170, 160]);
    fitClothes(out, picture(YELLOW), maps(), maps(), 40, w, h);
    const i = at(62, 57) * 4; // by the collar, where the new picture is used
    expect(Math.abs(out[i] - SKIN[0])).toBeLessThan(4);
    expect(Math.abs(out[i + 1] - SKIN[1])).toBeLessThan(4);
  });
  it('tells a striped top from a plain one', () => {
    const px = picture(YELLOW);
    expect(isPatterned(px, maps())).toBe(false);
    for (let y = 60; y < h; y++) for (let x = 45; x < 105; x++) if (x % 10 < 5) px.set([250, 250, 250], at(x, y) * 4);
    expect(isPatterned(px, maps())).toBe(true);
  });
  it('paints the old top plain, also where a stripe reads as wall lower down', () => {
    const m = maps();
    for (let y = 80; y < h; y++) for (let x = 80; x < 95; x++) (m.clothes[at(x, y)] = 0), (m.background[at(x, y)] = 1);
    const wall = wallOnly(m, w, h);
    const out = plainClothes(picture(YELLOW), m, wall, NAVY, w, h);
    expect(Math.abs(out[at(87, 100) * 4] - NAVY[0])).toBeLessThan(3);
    expect(out[at(62, 30) * 4]).toBe(SKIN[0]);
    expect(out[at(36, 40) * 4]).toBe(HAIR[0]);
  });
  it('fills pale patches at the sides of a dark jacket, not the shirt', () => {
    const out = picture(NAVY);
    for (const x of [62, 95]) out.set([240, 240, 245], at(x, 100) * 4);
    const m = maps();
    fillJacket(out, m, wallOnly(m, w, h), NAVY, 62, 20, w, h);
    expect(out[at(95, 100) * 4]).toBeLessThan(110);
    expect(out[at(62, 100) * 4]).toBe(240);
  });
});
