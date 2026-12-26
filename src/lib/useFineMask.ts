import { useEffect, useRef, useState } from 'react';
import { cancelMatting, mattingPossible, matte } from './birefnet';
import type { Mask } from './mask';

export type FineMaskRun = { status: 'off' } | { status: 'loading'; loaded: number; total: number } | { status: 'working' } | { status: 'done' };

/**
 * The high-quality person mask (BiRefNet) of `src`, made only while it is `wanted`: the model is a large
 * download, so it waits until the user picks a new background. `mask` is null while it is being made;
 * where the model can't run, or the user cancels, it is `base`, the standard mask.
 */
export function useFineMask(src: HTMLCanvasElement | null, base: Mask | null, wanted: boolean): { mask: Mask | null; run: FineMaskRun; cancel: () => void } {
  // Kept per picture, so undo and picking another colour are instant
  const made = useRef(new WeakMap<HTMLCanvasElement, Mask>());
  const [download, setDownload] = useState<{ loaded: number; total: number } | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const [, rerender] = useState(0);

  const fine = base?.method === 'birefnet' ? base : src ? made.current.get(src) : undefined;
  const needed = wanted && !!src && !!base && !fine && !cancelled && mattingPossible();

  // Going back to the original background and picking a colour again is a new try
  useEffect(() => {
    if (!wanted) setCancelled(false);
  }, [wanted]);

  useEffect(() => {
    if (!needed || !src) return;
    let live = true;
    void matte(src, (loaded, total) => live && setDownload({ loaded, total })).then((m) => {
      if (m) made.current.set(src, m);
      if (live) rerender((n) => n + 1);
    });
    return () => {
      live = false;
      setDownload(null);
    };
  }, [needed, src]);

  const cancel = () => {
    cancelMatting();
    setCancelled(true);
  };
  const run: FineMaskRun = !needed ? { status: wanted && fine ? 'done' : 'off' } : download && download.loaded < download.total ? { status: 'loading', ...download } : { status: 'working' };
  return { mask: needed ? null : wanted && fine ? fine : base, run, cancel };
}
