import { useEffect, useMemo, useRef, useState } from 'react';
import { checkMask, type CheckedMask } from './cutCheck';
import { openHairGaps } from './hairGaps';
import type { HeadTop } from './mask';
import type { Parsing } from './parsing';

/** On very slow internet, show the unchecked cut-out after this long; the repaired one follows when it is ready. */
const PATIENCE = 30000;

/**
 * The person's alpha after the check: missing ears and hair put back (cutCheck.ts), wall patches inside
 * the hair opened up (hairGaps.ts). `checking` is true until then, and `result` is null, so a flawed
 * cut-out is never shown first. Where the hair finder can't run, the alpha stays as it is.
 * `skip` shows the unchecked cut-out without waiting. `detailed`: the alpha is from the high-quality model.
 */
export function useCutCheck(
  src: HTMLCanvasElement | null,
  alpha: Float32Array | null,
  head: HeadTop | null,
  detailed: boolean,
): { result: { alpha: Float32Array; skin: Float32Array | null } | null; checking: boolean; skip: () => void } {
  // Kept per picture, so another colour or undo is instant. null: the hair finder can't run.
  const made = useRef(new WeakMap<HTMLCanvasElement, Parsing | null>());
  const [late, setLate] = useState<HTMLCanvasElement | null>(null);
  const [, rerender] = useState(0);

  const parts = src ? made.current.get(src) : undefined;
  const wanted = !!(src && alpha && head);
  const needed = wanted && parts === undefined;
  useEffect(() => {
    if (!needed || !src) return;
    let live = true;
    const timer = setTimeout(() => setLate(src), PATIENCE);
    void import('./parsing')
      .then(({ parse }) => parse(src))
      .catch(() => null)
      .then((p) => {
        clearTimeout(timer);
        made.current.set(src, p);
        if (live) rerender((n) => n + 1);
      });
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [needed, src]);

  const checking = needed && late !== src;
  const result = useMemo(() => {
    if (!src || !alpha || checking) return null;
    if (!head || !parts) return { alpha, skin: null };
    const { width: W, height: H } = src;
    const px = src.getContext('2d')!.getImageData(0, 0, W, H).data;
    const checked: CheckedMask = checkMask(px, W, H, alpha, parts, head, detailed);
    return { alpha: openHairGaps(px, W, H, checked.alpha, head, parts), skin: checked.skin };
  }, [src, alpha, head, parts, checking, detailed]);
  return { result, checking, skip: () => setLate(src) };
}
