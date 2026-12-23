import { describe, expect, it } from 'vitest';
import { enhanceScales, portraitBox, readEvents, scaleTouch, showEnhanced, spaceError } from '../src/lib/aiEnhance';
import { initialState, type AppState } from '../src/state';
import { toOutput } from '../src/lib/geometry';

const canvas = (width: number, height: number) => ({ width, height }) as HTMLCanvasElement;
const m = { crown: { x: 500, y: 200 }, eyes: { x: 500, y: 380 }, chin: { x: 500, y: 600 }, roll: 0 };

describe('AI enhance', () => {
  it('sends the head and shoulders, not the whole photo', () => {
    const b = portraitBox(m, 1600, 1600);
    expect(b).toEqual({ x: 0, y: 0, w: 1020, h: 1080 });
    expect(portraitBox({ ...m, crown: { x: -900, y: 0 }, chin: { x: -900, y: 100 } }, 300, 400)).toEqual({ x: 0, y: 0, w: 300, h: 400 });
  });

  it('never enlarges what it sends and never shrinks the photo', () => {
    const small = enhanceScales({ x: 0, y: 0, w: 300, h: 384 }, 300, 384, 230, 0.6);
    expect(small.send).toBe(1);
    expect(small.k).toBeCloseTo(1280 / 384);
    const big = enhanceScales({ x: 0, y: 0, w: 1100, h: 1300 }, 1200, 1600, 800, 0.6);
    expect(big.send).toBeCloseTo(260 / 800);
    expect(big.k).toBe(1);
    expect(enhanceScales({ x: 0, y: 0, w: 1100, h: 1300 }, 1200, 1600, 800, 0.2).send).toBeCloseTo(360 / 800);
  });

  it('keeps the framing in place when switched on and off again', () => {
    const base = { src: canvas(300, 384), score: 0.6, sharpen: true };
    const s: AppState = {
      ...initialState,
      photo: { src: base.src, full: base.src, name: 'a' },
      markers: { crown: { x: 150, y: 40 }, eyes: { x: 150, y: 130 }, chin: { x: 150, y: 260 }, roll: 0 },
      framing: { c: { x: 140, y: 200 }, s: 1.2, rot: 0.1 },
      enhance: { on: true, amount: 60, score: 0.6 },
      aiEnhance: { on: false, base, result: { src: canvas(900, 1152), k: 3, score: 0.2 } },
    };
    const on = { ...s, ...showEnhanced(s, true) };
    expect(on.photo!.src.width).toBe(900);
    expect(on.enhance).toMatchObject({ on: false, score: 0.2 });
    const a = toOutput(s.framing!, 300, 384, s.markers!.chin),
      b = toOutput(on.framing!, 300, 384, on.markers!.chin);
    expect(b.x).toBeCloseTo(a.x);
    expect(b.y).toBeCloseTo(a.y);
    const off = { ...on, ...showEnhanced(on, false) };
    expect(off.photo!.src).toBe(base.src);
    expect(off.framing!.s).toBeCloseTo(1.2);
    expect(off.enhance).toMatchObject({ on: true, score: 0.6 });
  });

  it('scales brush edits', () => {
    expect([...scaleTouch(new Float32Array([1, -1]), 2, 1, 4, 2)]).toEqual([1, 1, -1, -1, 1, 1, -1, -1]);
  });

  it('reads the Gradio event stream', () => {
    expect(readEvents('event: heartbeat\ndata: null\n\nevent: complete\ndata: ["abc"]\n\n')).toEqual({ data: ['abc'] });
    expect(readEvents('event: error\ndata: "You have exceeded your GPU quota"\n\n')).toEqual({ error: '"You have exceeded your GPU quota"' });
    expect(readEvents('event: heartbeat\ndata: null\n\n')).toBeNull();
    expect(spaceError('You have exceeded your GPU quota (30s requested vs. 2s left).')).toBe('quota');
    expect(spaceError('null')).toBe('failed');
  });
});
