import { describe, expect, it } from 'vitest';
import { swipeStep, wrapIndex } from '../src/lib/carousel';

describe('swipeStep', () => {
  it('moves on after a long enough drag', () => {
    expect(swipeStep(-120, 0, 390)).toBe(1);
    expect(swipeStep(120, 0, 390)).toBe(-1);
  });
  it('springs back after a short, slow drag', () => {
    expect(swipeStep(-40, 0, 390)).toBe(0);
    expect(swipeStep(40, 0.1, 390)).toBe(0);
  });
  it('moves on after a short flick', () => {
    expect(swipeStep(-30, -0.8, 390)).toBe(1);
    expect(swipeStep(30, 0.8, 390)).toBe(-1);
  });
  it('springs back when flicked the other way before letting go', () => {
    expect(swipeStep(-200, 0.8, 390)).toBe(0);
    expect(swipeStep(200, -0.8, 390)).toBe(0);
  });
});

describe('wrapIndex', () => {
  it('loops in both directions', () => {
    expect([-4, -1, 0, 2, 3, 7].map((p) => wrapIndex(p, 3))).toEqual([2, 2, 0, 2, 0, 1]);
  });
});
