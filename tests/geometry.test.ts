import { describe, expect, it } from 'vitest';
import { autoFrame, frameStats, nudge, toOutput, toSource, type Markers } from '../src/lib/geometry';

const m: Markers = { crown: { x: 500, y: 200 }, eyes: { x: 500, y: 420 }, chin: { x: 500, y: 700 }, roll: 0 };

describe('autoFrame', () => {
  it('puts head size and eye line in the middle of the ranges (US 2x2)', () => {
    const spec = { W: 600, H: 600, headPct: [50, 69] as [number, number], eyePct: [56, 69] as [number, number] };
    const f = autoFrame(m, spec);
    const s = frameStats(f, m, 600, 600, 1000, 1400);
    expect(s.headPct).toBeCloseTo(59.5, 5);
    expect(s.eyePct).toBeCloseTo(62.5, 5);
    expect(toOutput(f, 600, 600, m.eyes).x).toBeCloseTo(300, 5);
  });
  it('without an eye rule keeps the crown inside the frame', () => {
    const spec = { W: 413, H: 531, headPct: [64.4, 75.6] as [number, number], eyePct: null };
    const f = autoFrame(m, spec);
    const s = frameStats(f, m, 413, 531, 1000, 1400);
    expect(s.headPct).toBeCloseTo(70, 5);
    expect(s.crownY).toBeGreaterThan(0);
    expect(s.chinY).toBeLessThan(531);
  });
  it('levels a tilted head', () => {
    const a = 0.1;
    const tilted: Markers = { ...m, roll: a };
    const f = autoFrame(tilted, { W: 600, H: 600, headPct: [50, 69], eyePct: null });
    expect(f.rot).toBeCloseTo(a);
  });
});

describe('transforms', () => {
  it('toSource inverts toOutput', () => {
    const f = { c: { x: 300, y: 400 }, s: 0.7, rot: 0.2 };
    const p = { x: 123, y: 456 };
    const back = toSource(f, 413, 531, toOutput(f, 413, 531, p));
    expect(back.x).toBeCloseTo(p.x);
    expect(back.y).toBeCloseTo(p.y);
  });
  it('nudge moves the photo by output pixels', () => {
    const f = { c: { x: 300, y: 400 }, s: 0.5, rot: 0.3 };
    const p = { x: 200, y: 250 };
    const a = toOutput(f, 600, 600, p);
    const b = toOutput(nudge(f, 10, -5), 600, 600, p);
    expect(b.x - a.x).toBeCloseTo(10);
    expect(b.y - a.y).toBeCloseTo(-5);
  });
  it('reports when the photo does not cover the frame', () => {
    const f = { c: { x: 50, y: 50 }, s: 1, rot: 0 };
    expect(frameStats(f, m, 600, 600, 1000, 1400).covers).toBe(false);
  });
});

describe('Thai 1-inch default (300x384 px guide)', () => {
  it('is 300x384 px and frames the head near the top with shoulders showing', async () => {
    const { PRESETS, presetPixels } = await import('../src/lib/presets');
    const p = PRESETS.find((x) => x.id === 'th-1in')!;
    expect(presetPixels(p)).toEqual({ w: 300, h: 384 });
    const spec = { W: 300, H: 384, headPct: p.head_height_pct as [number, number], eyePct: p.eye_line_from_bottom_pct as [number, number] };
    // Proportions of a real face (eyes ~54% of the way from crown to chin), as in the guide.
    const face: Markers = { crown: { x: 500, y: 300 }, eyes: { x: 500, y: 435 }, chin: { x: 500, y: 550 }, roll: 0 };
    const s = frameStats(autoFrame(face, spec), face, 300, 384, 1000, 1400);
    expect(s.crownY / 384).toBeGreaterThan(0.03); // a little space above the hair
    expect(s.crownY / 384).toBeLessThan(0.09);
    expect(s.chinY / 384).toBeLessThan(0.7); // neck and shoulders below
  });
  it('crops out the arms on a real long-hair portrait (Benz, 18 Dec)', async () => {
    const { PRESETS, presetPixels } = await import('../src/lib/presets');
    // Markers MediaPipe found on the test photo (472x618); the arms show at the bottom corners.
    const face: Markers = { crown: { x: 236, y: 33.5 }, eyes: { x: 235.6, y: 222.7 }, chin: { x: 236.1, y: 380.3 }, roll: 0 };
    for (const id of ['th-1in', 'th-2in']) {
      const p = PRESETS.find((x) => x.id === id)!;
      const { w, h } = presetPixels(p);
      const spec = { W: w, H: h, headPct: p.head_height_pct as [number, number], eyePct: p.eye_line_from_bottom_pct as [number, number] };
      const f = autoFrame(face, spec);
      for (const arm of [{ x: 10, y: 601 }, { x: 460, y: 600 }]) {
        const o = toOutput(f, w, h, arm);
        expect(o.x < 0 || o.x > w || o.y > h).toBe(true);
      }
      expect(frameStats(f, face, w, h, 472, 618).crownY).toBeGreaterThan(h * 0.03);
    }
  });
});

describe('autoFrame on a tightly cropped photo', () => {
  const m: Markers = { crown: { x: 500, y: 100 }, eyes: { x: 500, y: 340 }, chin: { x: 500, y: 600 }, roll: 0 };
  const spec = { W: 300, H: 384, headPct: [58, 66] as [number, number], eyePct: null };
  const pct = (w: number) => {
    const src = { w, h: 2000 };
    const c = { ...m, crown: { x: w / 2, y: 100 }, eyes: { x: w / 2, y: 340 }, chin: { x: w / 2, y: 600 } };
    return frameStats(autoFrame(c, spec, src), c, 300, 384, src.w, src.h).headPct;
  };
  it('keeps the usual head size when the photo is wide enough', () => expect(pct(1000)).toBeCloseTo(62));
  it('makes the head just large enough to fill the sides', () => {
    expect(pct(610)).toBeGreaterThan(62);
    expect(pct(610)).toBeLessThan(65);
  });
  it('never goes past the preset range', () => expect(pct(400)).toBeLessThanOrEqual(66));
});
