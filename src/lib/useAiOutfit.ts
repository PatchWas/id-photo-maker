import { useEffect, useState } from 'react';
import type { AppState } from '../state';
import { isAiOutfit } from './outfit';
import { makeOutfitLayer } from './aiOutfit';
import { newCanvas } from './render';

export type AiOutfitRun =
  | { status: 'off' }
  | { status: 'loading'; loaded: number; total: number }
  /** `layer` is the previous result for the same outfit, shown until the new one is ready. */
  | { status: 'working'; layer?: HTMLCanvasElement; id?: string }
  | { status: 'done'; layer: HTMLCanvasElement; id: string }
  | { status: 'failed' };

/**
 * Runs the AI outfit model when an AI outfit is picked, and again when the photo, the head
 * markers or the background change (not when the photo is only moved or zoomed).
 */
export function useAiOutfit(state: AppState, cut: HTMLCanvasElement | null): AiOutfitRun {
  const { photo, markers } = state;
  const id = state.outfit.id;
  const bg = state.bg.mode === 'replace' && cut ? state.bg.color : null;
  const [run, setRun] = useState<AiOutfitRun>({ status: 'off' });

  useEffect(() => {
    if (!photo || !markers || !isAiOutfit(id)) {
      setRun({ status: 'off' });
      return;
    }
    let live = true;
    // keep the last result for this outfit on screen meanwhile
    setRun((r) => ((r.status === 'done' || r.status === 'working') && r.id === id ? { status: 'working', layer: r.layer, id } : { status: 'working' }));
    // wait for slider drags (edge softness, markers) to settle before a multi-second run
    const timer = setTimeout(async () => {
      let input = photo.src;
      if (bg && cut) {
        const [c, ctx] = newCanvas(photo.src.width, photo.src.height);
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(cut, 0, 0);
        input = c;
      }
      const layer = await makeOutfitLayer({ photo: input, markers, outfit: id }, (loaded, total) => live && setRun({ status: 'loading', loaded, total }));
      if (!live) return;
      setRun(layer ? { status: 'done', layer, id } : { status: 'failed' });
    }, 350);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [photo, markers, id, bg, cut]);

  return run;
}

/** The layer to draw now, if any. */
export const outfitLayerOf = (r: AiOutfitRun) => (r.status === 'done' || r.status === 'working' ? (r.layer ?? null) : null);
