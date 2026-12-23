import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppState } from '../state';
import type { Patch } from '../App';
import { amend as amendStep, emptyHistory, isPending, record, restore, snapshotOf, stepBack, stepForward, type History } from './history';

/** An edit is one step once nothing has changed for this long (wheel zoom, arrow keys). */
const SETTLE_MS = 500;

export interface EditHistory {
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  /** While held, all changes become one step (the marker editor). */
  hold: (on: boolean) => void;
  /** Like `set`, for backing out of an edit that was just made: it leaves no step of its own. */
  amend: (p: Patch) => void;
}

/**
 * Undo / redo for the editor. It watches the state, so every edit is covered without each
 * control having to report it. A drag of a slider or of the photo is one step: a step ends
 * when the pointer goes down again, or when changes stop with no pointer held.
 */
export function useHistory(state: AppState, set: (p: Patch) => void): EditHistory {
  const history = useRef<History>(emptyHistory);
  const latest = useRef(state);
  latest.current = state;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pointerDown = useRef(false);
  const held = useRef(false);
  const amending = useRef(false);
  const [, rerender] = useState(0);

  const update = useCallback((next: History) => {
    history.current = next;
    rerender((n) => n + 1);
  }, []);
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const snap = snapshotOf(latest.current);
    if (isPending(history.current, snap)) update(record(history.current, snap));
  }, [update]);
  const schedule = useCallback(() => {
    clearTimeout(timer.current);
    if (!held.current && !pointerDown.current) timer.current = setTimeout(flush, SETTLE_MS);
  }, [flush]);

  useEffect(() => {
    const snap = snapshotOf(state);
    if (amending.current) {
      amending.current = false;
      update(amendStep(history.current, snap));
    } else if (isPending(history.current, snap)) schedule();
    else {
      clearTimeout(timer.current);
      history.current = record(history.current, snap);
    }
  }, [state, schedule, update]);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!e.isPrimary) return; // second finger of a pinch
      if (!held.current) flush();
      pointerDown.current = true;
    };
    const up = (e: PointerEvent) => {
      if (!e.isPrimary) return;
      pointerDown.current = false;
      schedule();
    };
    addEventListener('pointerdown', down, true);
    addEventListener('pointerup', up, true);
    addEventListener('pointercancel', up, true);
    return () => {
      clearTimeout(timer.current);
      removeEventListener('pointerdown', down, true);
      removeEventListener('pointerup', up, true);
      removeEventListener('pointercancel', up, true);
    };
  }, [flush, schedule]);

  const actions = useMemo(() => {
    const go = (step: (h: History) => History) => {
      flush();
      const next = step(history.current);
      if (next === history.current || !next.now) return;
      const snap = next.now;
      update(next);
      latest.current = { ...latest.current, ...restore(latest.current, snap) };
      set((s) => restore(s, snap));
    };
    return {
      undo: () => go(stepBack),
      redo: () => go(stepForward),
      hold: (on: boolean) => {
        if (on) flush();
        held.current = on;
        if (!on) schedule();
      },
      amend: (p: Patch) => {
        flush();
        amending.current = true;
        set(p);
      },
    };
  }, [flush, schedule, set, update]);

  const h = history.current;
  const pending = isPending(h, snapshotOf(state));
  return { ...actions, canUndo: pending || h.past.length > 0, canRedo: !pending && h.future.length > 0 };
}
