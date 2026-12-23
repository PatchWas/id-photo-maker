import { describe, expect, it } from 'vitest';
import { REACH, lightOn, stretch } from '../src/lib/glassTouch';

const box = { left: 100, top: 100, width: 100, height: 40 };

describe('lightOn', () => {
  it('is full under the pointer, dimmer beside it, and gone out of reach', () => {
    expect(lightOn(box, 150, 120).lit).toBe(1);
    const near = lightOn(box, 210, 120).lit;
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThanOrEqual(0.5);
    expect(lightOn(box, 200 + REACH, 120).lit).toBe(0);
  });
  it('knows which side the light comes from', () => {
    expect(lightOn(box, 100, 120)).toMatchObject({ rx: -1, ry: 0 });
    expect(lightOn(box, 150, 300).ry).toBe(1);
  });
});

describe('stretch', () => {
  it('swells evenly when pressed without a pull', () => {
    const s = stretch(box, 0, 0);
    expect(s).toMatchObject({ tx: 0, ty: 0 });
    expect(s.sx).toBeGreaterThan(1);
  });
  it('leans towards the pull, longer that way, and never runs off', () => {
    const s = stretch(box, 60, 0);
    expect(s.tx).toBeGreaterThan(0);
    expect(s.sx).toBeGreaterThan(stretch(box, 0, 0).sx);
    expect(stretch(box, 5000, -5000).tx).toBeLessThan(8);
    expect(stretch(box, 5000, 0).sx).toBeLessThanOrEqual(1.12);
  });
});
