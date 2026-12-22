import { describe, expect, it } from 'vitest';
import { applyMaps, guidedFilter, keepBrightness, resizePlanes } from '../src/lib/lightMath';

/** Maps with one gain and bias for every pixel. */
function flatMaps(w: number, h: number, gain: number, bias: number) {
  const m = new Float32Array(6 * w * h);
  m.fill(gain, 0, 3 * w * h);
  m.fill(bias, 3 * w * h);
  return m;
}

describe('resizePlanes', () => {
  it('matches bilinear upsampling with align_corners=False', () => {
    // PyTorch: F.interpolate([0, 1], size=4, mode='bilinear') -> [0, 0.25, 0.75, 1]
    const out = resizePlanes(new Float32Array([0, 1]), 1, 2, 1, 4, 1);
    expect([...out].map((v) => +v.toFixed(4))).toEqual([0, 0.25, 0.75, 1]);
  });
  it('keeps each plane separate', () => {
    const out = resizePlanes(new Float32Array([1, 1, 1, 1, 5, 5, 5, 5]), 2, 2, 2, 3, 3);
    expect(out.slice(0, 9).every((v) => v === 1)).toBe(true);
    expect(out.slice(9).every((v) => v === 5)).toBe(true);
  });
});

describe('guidedFilter', () => {
  it('leaves a flat map flat', () => {
    const w = 20,
      h = 16;
    const I = Float32Array.from({ length: w * h }, (_, i) => (i % w < 10 ? 0.2 : 0.8));
    const out = guidedFilter(I, new Float32Array(w * h).fill(1.3), w, h, 3, 1e-3);
    for (const v of out) expect(v).toBeCloseTo(1.3, 4);
  });
  it('keeps a step that follows the guide sharp', () => {
    const w = 20,
      h = 4;
    const I = Float32Array.from({ length: w * h }, (_, i) => (i % w < 10 ? 0 : 1));
    const p = Float32Array.from({ length: w * h }, (_, i) => (i % w < 10 ? 1 : 2));
    const out = guidedFilter(I, p, w, h, 4, 1e-4);
    expect(out[9]).toBeCloseTo(1, 2);
    expect(out[10]).toBeCloseTo(2, 2);
  });
});

describe('applyMaps', () => {
  const px = () => new Uint8ClampedArray([100, 50, 200, 128, 10, 20, 30, 255]);
  it('changes nothing at strength 0', () => {
    const a = px();
    applyMaps(a, 2, 1, flatMaps(1, 1, 2, 0.3), 1, 1, 0);
    expect([...a]).toEqual([...px()]);
  });
  it('changes nothing with neutral maps', () => {
    const a = px();
    applyMaps(a, 2, 1, flatMaps(3, 3, 1, 0), 3, 3, 1);
    expect([...a]).toEqual([...px()]);
  });
  it('blends gain and bias by strength and keeps alpha', () => {
    const a = px();
    applyMaps(a, 2, 1, flatMaps(1, 1, 2, 0.1), 1, 1, 0.5);
    // v * (1 + 0.5 * (2 - 1)) + 0.5 * 0.1
    const f = (v: number) => Math.min(255, Math.round(((v / 255) * 1.5 + 0.05) * 255));
    expect([...a]).toEqual([f(100), f(50), f(200), 128, f(10), f(20), f(30), 255]);
  });
});

describe('keepBrightness', () => {
  it('brings the average brightness back to the original', () => {
    const before = new Uint8ClampedArray([100, 100, 100, 255, 50, 50, 50, 255]);
    const after = new Uint8ClampedArray([150, 150, 150, 255, 100, 100, 100, 255]);
    keepBrightness(before, after);
    expect((after[0] + after[4]) / 2).toBeCloseTo(75, 0);
    // the light still moved: the dark pixel was lifted more than the bright one
    expect(after[4] / after[0]).toBeCloseTo(100 / 150, 1);
  });
  it('only counts the person', () => {
    const before = new Uint8ClampedArray([100, 100, 100, 255, 200, 200, 200, 0]);
    const after = new Uint8ClampedArray([120, 120, 120, 255, 200, 200, 200, 0]);
    keepBrightness(before, after);
    expect(after[0]).toBe(100);
  });
});
