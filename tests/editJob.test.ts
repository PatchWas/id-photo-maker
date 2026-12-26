import { describe, expect, it } from 'vitest';
import { editJob, type EditRuns } from '../src/lib/editJob';

const idle: EditRuns = { outfit: { status: 'off' }, outfitBy: 'cloud', background: { status: 'off' }, light: { status: 'off' }, enhance: 'idle', posture: { status: 'off' } };

describe('editJob', () => {
  it('shows nothing when no edit is running', () => {
    expect(editJob(idle)).toBeNull();
    expect(editJob({ ...idle, outfit: { status: 'failed' }, light: { status: 'done' }, enhance: { error: 'failed' } })).toBeNull();
  });
  it('tells a cloud outfit from an on-device one', () => {
    expect(editJob({ ...idle, outfit: { status: 'working' } })?.kind).toBe('outfitCloud');
    expect(editJob({ ...idle, outfitBy: 'device', outfit: { status: 'loading', loaded: 1, total: 4 } })).toEqual({ kind: 'outfit', download: { loaded: 1, total: 4 } });
  });
  it('shows nothing for an outfit that cannot be made now', () => {
    expect(editJob({ ...idle, outfitBy: null, outfit: { status: 'working' } })).toBeNull();
  });
  it('shows the background model download', () => {
    expect(editJob({ ...idle, background: { status: 'loading', loaded: 1, total: 4 } })).toEqual({ kind: 'background', download: { loaded: 1, total: 4 } });
    expect(editJob({ ...idle, background: { status: 'done' } })).toBeNull();
  });
  it('shows the posture correction before the edits that run again on its result', () => {
    expect(editJob({ ...idle, posture: { status: 'loading', loaded: 1, total: 4 }, light: { status: 'working' } })).toEqual({ kind: 'posture', download: { loaded: 1, total: 4 } });
  });
  it('shows AI enhance first, then the outfit, then the light', () => {
    const all: EditRuns = { ...idle, outfit: { status: 'working' }, light: { status: 'working' }, enhance: 'working' };
    expect(editJob(all)?.kind).toBe('enhance');
    expect(editJob({ ...all, enhance: 'idle' })?.kind).toBe('outfitCloud');
    expect(editJob({ ...all, enhance: 'idle', outfit: { status: 'off' } })?.kind).toBe('light');
  });
});
