import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppState } from '../state';
import type { Patch } from '../App';
import { correctPosture, type PostureResult } from './autoPosture';

export type PostureStatus = { status: 'off' } | { status: 'loading'; loaded: number; total: number } | { status: 'working' } | { status: 'done'; result: PostureResult };

export interface PostureRun {
  run: PostureStatus;
  /** Measure and correct the photo. */
  start: () => void;
  /** Stop, or forget what was corrected. */
  clear: () => void;
}

/** The one-tap posture correction: one job at a time, for the photo on screen. */
export function usePosture(state: AppState, set: (p: Patch) => void): PostureRun {
  const [found, setFound] = useState<PostureStatus>({ status: 'off' });
  const job = useRef<AbortController | null>(null);
  const full = state.photo?.full ?? null;

  const clear = useCallback(() => {
    job.current?.abort();
    job.current = null;
    setFound({ status: 'off' });
  }, []);
  // Another photo or size drops an answer that is still on its way.
  useEffect(() => clear, [full, state.preset, clear]);

  const start = () => {
    if (job.current) return;
    const ctl = new AbortController();
    job.current = ctl;
    setFound({ status: 'working' });
    correctPosture(state, ctl.signal, (loaded, total) => ctl.signal.aborted || setFound(loaded < total ? { status: 'loading', loaded, total } : { status: 'working' }))
      .catch((e) => {
        console.warn('Posture correction failed:', e);
        return null;
      })
      .then((result) => {
        if (ctl.signal.aborted) return;
        job.current = null;
        setFound(result ? { status: 'done', result } : { status: 'off' });
        if (result) set(result.patch);
      });
  };
  return { run: found, start, clear };
}
