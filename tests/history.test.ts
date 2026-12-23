import { describe, expect, it } from 'vitest';
import { initialState, type AppState } from '../src/state';
import { MAX_STEPS, MAX_TOUCH_LAYERS, amend, emptyHistory, isPending, record, restore, snapshotOf, stepBack, stepForward, type History } from '../src/lib/history';

const canvas = (name: string) => ({ name }) as unknown as HTMLCanvasElement;
const full = canvas('full');
const src = canvas('src');
const open: AppState = { ...initialState, photo: { src, full, name: 'a.jpg' }, framing: { c: { x: 1, y: 2 }, s: 1, rot: 0 } };
const start = record(emptyHistory, snapshotOf(open));
const color = (c: string): AppState => ({ ...open, bg: { ...open.bg, color: c, mode: 'replace' } });
const run = (states: AppState[], h: History = start) => states.reduce((a, s) => record(a, snapshotOf(s)), h);

describe('history', () => {
  it('has no steps for a photo that was just opened', () => {
    expect(start.past).toHaveLength(0);
    expect(stepBack(start)).toBe(start);
    expect(stepForward(start)).toBe(start);
  });
  it('steps back and forward through edits', () => {
    const h = run([color('#111111'), color('#222222')]);
    const back = stepBack(h);
    expect(back.now!.bg.color).toBe('#111111');
    expect(stepBack(back).now!.bg.mode).toBe('keep');
    expect(stepForward(back)).toEqual(h);
  });
  it('drops the undone steps after a new edit', () => {
    const h = run([color('#333333')], stepBack(run([color('#111111')])));
    expect(h.future).toHaveLength(0);
    expect(h.past).toHaveLength(1);
  });
  it('makes no step when nothing visible changed', () => {
    const h = run([{ ...open, framing: { ...open.framing!, c: { ...open.framing!.c } }, note: 'x', outfit: { ...open.outfit, cloud: !open.outfit.cloud } }]);
    expect(h.past).toHaveLength(0);
  });
  it('starts again for a new photo', () => {
    const other = { ...open, photo: { src, full: canvas('other'), name: 'b.jpg' } };
    const h = run([color('#111111'), other]);
    expect(h.past).toHaveLength(0);
    expect(isPending(h, snapshotOf(other))).toBe(false);
  });
  it('leaves no step for an edit that was cancelled', () => {
    const picked: AppState = { ...open, outfit: { ...open.outfit, id: 'ai_navy' } };
    expect(amend(run([picked]), snapshotOf(open)).past).toHaveLength(0);
  });
  it('limits the steps and the brush layers it keeps', () => {
    const many = Array.from({ length: MAX_STEPS + 20 }, (_, i) => color(`#${i}`));
    expect(run(many).past).toHaveLength(MAX_STEPS);
    const brushed = Array.from({ length: 12 }, () => ({ ...open, touch: new Float32Array(1) }));
    expect(new Set(run(brushed).past.map((s) => s.touch)).size).toBe(MAX_TOUCH_LAYERS);
  });
  it('keeps the cloud choice and a finished AI enhance result when undoing', () => {
    const result = { src: canvas('hd'), k: 2 } as unknown as NonNullable<AppState['aiEnhance']['result']>;
    const now: AppState = { ...open, outfit: { ...open.outfit, cloud: false }, aiEnhance: { on: true, result, base: { src, score: null, sharpen: false } } };
    const back = restore(now, snapshotOf({ ...open, outfit: { ...open.outfit, cloud: true } }));
    expect(back.outfit!.cloud).toBe(false);
    expect(back.aiEnhance).toMatchObject({ on: false, result });
    expect(back.photo!.src).toBe(src);
  });
});
