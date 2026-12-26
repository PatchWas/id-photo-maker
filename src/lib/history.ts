// Undo / redo for the editor. A step is a snapshot of everything the user can change on the
// photo; canvases, masks and brush layers are kept by reference (they are never changed in place).
import type { AppState } from '../state';

const KEYS = ['preset', 'photo', 'markers', 'markerSource', 'mask', 'framing', 'bg', 'touch', 'retouch', 'enhance', 'aiEnhance', 'posed', 'face', 'quality', 'outfit', 'light'] as const;
export type Snapshot = Pick<AppState, (typeof KEYS)[number]>;

export interface History {
  past: Snapshot[];
  /** The last recorded state; null before a photo is opened. */
  now: Snapshot | null;
  future: Snapshot[];
}

export const emptyHistory: History = { past: [], now: null, future: [] };

export const MAX_STEPS = 50;
/** Brush layers are the only large thing a step can own (about 8 MB each), so keep only a few. */
export const MAX_TOUCH_LAYERS = 5;

export const snapshotOf = (s: AppState): Snapshot => Object.fromEntries(KEYS.map((k) => [k, s[k]])) as unknown as Snapshot;

const sameValue = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * True when both look the same to the user. The mask follows from the photo and its settings,
 * a finished AI enhance result changes nothing until it is shown (`photo.src`), and `outfit.cloud`
 * is a privacy setting, not an edit.
 */
export const sameEdit = (a: Snapshot, b: Snapshot) =>
  a.preset === b.preset &&
  a.photo?.src === b.photo?.src &&
  a.touch === b.touch &&
  a.outfit.id === b.outfit.id &&
  sameValue(a.framing, b.framing) &&
  sameValue(a.markers, b.markers) &&
  sameValue(a.bg, b.bg) &&
  sameValue(a.retouch, b.retouch) &&
  sameValue(a.enhance, b.enhance) &&
  sameValue(a.light, b.light);

/** Drop the oldest steps over the limits. */
function trim(past: Snapshot[]): Snapshot[] {
  const layers = new Set<Float32Array>();
  let from = past.length;
  while (from > 0 && past.length - from < MAX_STEPS) {
    const { touch } = past[from - 1];
    if (touch && !layers.has(touch) && layers.size === MAX_TOUCH_LAYERS) break;
    if (touch) layers.add(touch);
    from--;
  }
  return from ? past.slice(from) : past;
}

/** Is `snap` an edit that is not recorded yet? */
export const isPending = (h: History, snap: Snapshot) => !!h.now && !!snap.photo && h.now.photo?.full === snap.photo.full && !sameEdit(h.now, snap);

/** Record the current state: a new step if something changed, a fresh start for a new photo. */
export function record(h: History, snap: Snapshot): History {
  if (isPending(h, snap)) return { past: trim([...h.past, h.now!]), now: snap, future: [] };
  if (!snap.photo) return h.now ? emptyHistory : h;
  if (h.now?.photo?.full !== snap.photo.full) return { ...emptyHistory, now: snap };
  return { ...h, now: snap }; // same edit: keep the newest mask and AI enhance result
}

/** The current state replaces the last step, for an edit the user cancelled before it finished. */
export function amend(h: History, snap: Snapshot): History {
  const prev = h.past[h.past.length - 1];
  return { ...h, past: prev && sameEdit(prev, snap) ? h.past.slice(0, -1) : h.past, now: snap };
}

export function stepBack(h: History): History {
  if (!h.now || !h.past.length) return h;
  return { past: h.past.slice(0, -1), now: h.past[h.past.length - 1], future: [h.now, ...h.future] };
}

export function stepForward(h: History): History {
  if (!h.now || !h.future.length) return h;
  return { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1) };
}

/** What to put back in the app for `snap`. */
export function restore(s: AppState, snap: Snapshot): Partial<AppState> {
  return {
    ...snap,
    outfit: { ...snap.outfit, cloud: s.outfit.cloud },
    // Keep a finished AI enhance result, so switching it on again doesn't use the visitor's free GPU time.
    aiEnhance: snap.aiEnhance.result ? snap.aiEnhance : { ...s.aiEnhance, on: false },
  };
}
