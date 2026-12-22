import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppState } from '../state';
import type { Patch } from '../App';
import { runAiEnhance, showEnhanced, type EnhanceError } from './aiEnhance';

export interface AiEnhanceRun {
  status: 'idle' | 'working' | { error: EnhanceError };
  /** Switch AI enhance on (asks the service once per photo) or off. */
  toggle: (on: boolean) => void;
}

/**
 * AI enhance: one request per photo when the user switches it on. The result is kept, so
 * switching it off and on again doesn't use more of the visitor's free GPU time.
 */
export function useAiEnhance(state: AppState, set: (p: Patch) => void, allowed: boolean): AiEnhanceRun {
  const [status, setStatus] = useState<AiEnhanceRun['status']>('idle');
  const job = useRef<AbortController | null>(null);
  // The uploaded photo: stays the same when the enhanced copy is shown.
  const full = state.photo?.full ?? null;

  const stop = useCallback(() => {
    job.current?.abort();
    job.current = null;
    setStatus('idle');
  }, []);
  // A new photo, or a size that refuses edits, cancels a request that is still running.
  useEffect(() => stop, [full, allowed, stop]);

  const { photo, markers, aiEnhance, enhance } = state;
  const toggle = (on: boolean) => {
    if (!on || !allowed || !photo || !markers) {
      stop();
      set((s) => showEnhanced(s, false));
      return;
    }
    if (aiEnhance.result) {
      set((s) => showEnhanced(s, true));
      return;
    }
    if (job.current) return;
    const ctl = new AbortController();
    job.current = ctl;
    setStatus('working');
    const src = photo.src;
    runAiEnhance(src, markers, enhance.score, ctl.signal)
      .catch((e) => {
        console.warn('AI enhance failed:', e);
        return { error: 'failed' as const };
      })
      .then((r) => {
        if (ctl.signal.aborted) return;
        job.current = null;
        if ('error' in r) {
          setStatus(r);
          return;
        }
        setStatus('idle');
        set((s) => {
          if (s.photo?.src !== src) return {};
          return showEnhanced({ ...s, aiEnhance: { on: false, result: r, base: { src, score: s.enhance.score, sharpen: s.enhance.on } } }, true);
        });
      });
  };
  return { status, toggle };
}
