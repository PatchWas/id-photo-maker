import { useEffect, useMemo, useState } from 'react';
import type { HeadTop } from './mask';
import { openHairGaps } from './hairGaps';
import type { Parsing } from './parsing';

/**
 * The person's alpha with wall patches inside the hair opened up. Most photos have none, so the
 * hair finder is only loaded for a photo whose colours show a possible patch. Until it answers,
 * or when it can't run, the alpha stays as it is.
 */
export function useHairGaps(src: HTMLCanvasElement | null, alpha: Float32Array | null, head: HeadTop | null): Float32Array | null {
  const [found, setFound] = useState<{ src: HTMLCanvasElement; parts: Parsing } | null>(null);
  const px = useMemo(() => (src && alpha && head ? src.getContext('2d')!.getImageData(0, 0, src.width, src.height).data : null), [src, !!alpha, !!head]);
  const parts = found && found.src === src ? found.parts : null;

  const maybe = useMemo(
    () => !!(px && src && alpha && !parts && openHairGaps(px, src.width, src.height, alpha, head) !== alpha),
    [px, src, alpha, head, parts],
  );
  useEffect(() => {
    if (!maybe || !src) return;
    let live = true;
    void import('./parsing').then(async ({ parse }) => {
      const p = await parse(src);
      if (live && p) setFound({ src, parts: p });
    });
    return () => {
      live = false;
    };
  }, [maybe, src]);

  return useMemo(() => (px && src && alpha && parts ? openHairGaps(px, src.width, src.height, alpha, head, parts) : alpha), [px, src, alpha, head, parts]);
}
