import { useEffect, useState } from 'react';
import type { AppState } from '../state';
import { cloudConsent, isAiOutfit, onDevice } from './outfit';
import { makeOutfitLayer } from './aiOutfit';
import { cloudOutfitConfigured, cloudPaused, makeCloudOutfitLayer, type CloudError } from './cloudOutfit';
import { newCanvas } from './render';

export type AiOutfitRun =
  | { status: 'off' }
  | { status: 'loading'; loaded: number; total: number }
  /** `layer` is the previous result for the same outfit, shown until the new one is ready. */
  | { status: 'working'; layer?: HTMLCanvasElement; id?: string }
  /** `fellBack` is why the cloud model wasn't used, when it was tried first. */
  | { status: 'done'; layer: HTMLCanvasElement; id: string; fellBack?: CloudError }
  | { status: 'failed'; fellBack?: CloudError };

/**
 * Runs the AI outfit model when an AI outfit is picked, and again when the photo, the head
 * markers or the background change (not when the photo is only moved or zoomed).
 */
export function useAiOutfit(state: AppState, cut: HTMLCanvasElement | null): AiOutfitRun {
  const { photo, markers } = state;
  const id = state.outfit.id;
  const cloud = state.outfit.cloud;
  const bg = state.bg.mode === 'replace' && cut ? state.bg.color : null;
  const [run, setRun] = useState<AiOutfitRun>({ status: 'off' });

  useEffect(() => {
    if (!photo || !markers || !isAiOutfit(id)) {
      setRun({ status: 'off' });
      return;
    }
    let live = true;
    const abort = new AbortController();
    const runId = (cloud ? 'cloud:' : '') + id;
    // keep the last result for this outfit on screen meanwhile
    setRun((r) => ((r.status === 'done' || r.status === 'working') && r.id === runId ? { status: 'working', layer: r.layer, id: runId } : { status: 'working' }));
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
      // The cloud model first (when the site has one and the user agreed); the on-device model
      // when it can't answer, e.g. once the day's free allowance is used up.
      let fellBack: CloudError | undefined;
      if (cloud && cloudOutfitConfigured() && cloudConsent() === 'yes' && !cloudPaused()) {
        const r = await makeCloudOutfitLayer({ photo: input, markers, outfit: id }, abort.signal);
        if (!live) return;
        if ('layer' in r) {
          setRun({ status: 'done', layer: r.layer, id: runId });
          return;
        }
        fellBack = r.error;
      }
      if (!onDevice(id)) {
        // only the cloud model knows this outfit
        setRun({ status: 'failed', fellBack: fellBack ?? 'needsCloud' });
        return;
      }
      const layer = await makeOutfitLayer({ photo: input, markers, outfit: id }, (loaded, total) => live && setRun({ status: 'loading', loaded, total }));
      if (!live) return;
      setRun(layer ? { status: 'done', layer, id: runId, fellBack } : { status: 'failed', fellBack });
      // each cloud run is a request to the service, so wait longer for drags to end
    }, cloud ? 1200 : 350);
    return () => {
      live = false;
      abort.abort();
      clearTimeout(timer);
    };
  }, [photo, markers, id, cloud, bg, cut]);

  return run;
}

/** The layer to draw now, if any. */
export const outfitLayerOf = (r: AiOutfitRun) => (r.status === 'done' || r.status === 'working' ? (r.layer ?? null) : null);
