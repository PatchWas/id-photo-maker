import { describe, expect, it } from 'vitest';
import { applyTouch, dab, hasEdits, strokeLine, touchAlpha } from '../src/lib/touchup';

describe('touchup brush', () => {
  it('maps edits onto the model alpha', () => {
    expect(touchAlpha(0.3, 0)).toBeCloseTo(0.3);
    expect(touchAlpha(0.3, 1)).toBeCloseTo(1);
    expect(touchAlpha(0.3, -1)).toBeCloseTo(0);
    expect(touchAlpha(0, 0.5)).toBeCloseTo(0.5);
  });

  it('paints a hard dab fully at the centre and not outside the radius', () => {
    const W = 20, H = 20;
    const l = new Float32Array(W * H);
    const r = dab(l, W, H, 10, 10, 4, 1, -1)!;
    expect(l[10 * W + 10]).toBe(-1);
    expect(l[10 * W + 16]).toBe(0);
    expect(r.x0).toBeGreaterThanOrEqual(5);
    expect(r.x1).toBeLessThanOrEqual(16);
  });

  it('a soft dab fades towards its edge', () => {
    const W = 40, H = 40;
    const l = new Float32Array(W * H);
    dab(l, W, H, 20, 20, 10, 0, 1);
    expect(l[20 * W + 20]).toBeGreaterThan(0.9);
    const mid = l[20 * W + 26];
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(l[20 * W + 20]);
  });

  it('a stroke covers the whole line and stays inside the image', () => {
    const W = 50, H = 10;
    const l = new Float32Array(W * H);
    const r = strokeLine(l, W, H, -5, 5, 60, 5, 3, 1, 1)!;
    for (let x = 0; x < W; x++) expect(l[5 * W + x]).toBe(1);
    expect(r).toEqual({ x0: 0, y0: 2, x1: 50, y1: 9 });
    expect(hasEdits(l)).toBe(true);
  });

  it('restoring brings back the original colour and alpha', () => {
    const cut = new Uint8ClampedArray([10, 10, 10, 0, 50, 50, 50, 255]);
    const src = new Uint8ClampedArray([200, 100, 0, 255, 50, 50, 50, 255]);
    applyTouch(cut, src, new Float32Array([1, -1]));
    expect([...cut]).toEqual([200, 100, 0, 255, 50, 50, 50, 0]);
  });
});
