import { useEffect, useState } from 'react';

/**
 * Where the skin is (face, ears, neck), as a small canvas whose alpha is the chance of skin.
 * It covers the whole working photo. Found on this device by the segmenter, and only once a
 * skin tool is used. null until it is ready or when it can't run: then only the face counts.
 */
export function useSkinMap(src: HTMLCanvasElement | null, needed: boolean): HTMLCanvasElement | null {
  const [found, setFound] = useState<{ src: HTMLCanvasElement; map: HTMLCanvasElement } | null>(null);
  const ready = !!found && found.src === src;
  useEffect(() => {
    if (!needed || !src || ready) return;
    let live = true;
    void import('./parsing').then(async ({ parse }) => {
      const p = await parse(src);
      if (!live || !p) return;
      const map = document.createElement('canvas');
      map.width = p.w;
      map.height = p.h;
      const img = new ImageData(p.w, p.h);
      for (let i = 0; i < p.skin.length; i++) img.data[i * 4 + 3] = Math.round(p.skin[i] * 255);
      map.getContext('2d')!.putImageData(img, 0, 0);
      setFound({ src, map });
    });
    return () => {
      live = false;
    };
  }, [needed, src, ready]);
  return ready ? found.map : null;
}
