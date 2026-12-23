import { describe, expect, it } from 'vitest';
import { lensShift } from '../src/lib/liquidGlass';

describe('lensShift', () => {
  const at = (x: number, y: number) => lensShift(x, y, 200, 44, 22, 18);
  it('leaves the middle of the glass flat', () => {
    expect(at(100, 22)).toEqual([0, 0]);
  });
  it('bends towards the middle, strongest at the rim', () => {
    const [x, y] = at(100, 0.5);
    expect(x).toBeCloseTo(0);
    expect(y).toBeGreaterThan(0.5);
    expect(at(100, 6)[1]).toBeLessThan(y);
    expect(at(100, 43.5)[1]).toBeCloseTo(-y);
    expect(at(0.5, 22)[0]).toBeGreaterThan(0.5);
  });
  it('stays in range everywhere, corners included', () => {
    for (let y = 0.5; y < 44; y++) for (let x = 0.5; x < 200; x++) for (const v of at(x, y)) expect(Math.abs(v)).toBeLessThanOrEqual(1);
  });
});
