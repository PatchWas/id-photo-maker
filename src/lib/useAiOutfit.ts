import { useEffect, useRef, useState } from 'react';
import type { AppState } from '../state';
import { cloudConsent, isAiOutfit, onDevice } from './outfit';
import { makeOutfitLayer } from './aiOutfit';
import { cloudOutfitConfigured } from '../config/cloud';
import { cloudPaused, makeCloudOutfitLayer, type CloudError } from './cloudOutfit';
import { newCanvas } from './render';
import { personMask } from './upload';
import type { Mask } from './mask';
import type { Markers } from './geometry';
import { tooLittleMemory } from './device';

/** The photo with the new outfit on, still on its own background. */
export interface Dressed {
  /** The new clothes on a transparent canvas, to draw over `src`. */
  layer: HTMLCanvasElement;
  /** `src` with the clothes drawn on it. */
  photo: HTMLCanvasElement;
  /** Person mask of `photo`: the outline of the new clothes, for a new background. */
  mask: Mask;
  /** The photo it was made from. */
  src: HTMLCanvasElement;
}

export type AiOutfitRun =
  | { status: 'off' }
  | { status: 'loading'; loaded: number; total: number }
  /** `dressed` is the previous result for the same outfit, shown until the new one is ready. */
  | { status: 'working'; dressed?: Dressed; id?: string }
  /** `fellBack` is why the cloud model wasn't used, when it was tried first. */
  | { status: 'done'; dressed: Dressed; id: string; fellBack?: CloudError }
  | { status: 'failed'; fellBack?: CloudError };

/** A finished outfit, kept so that undo, redo and picking it again are instant and use no cloud quota. */
interface Kept {
  by: 'cloud' | 'device';
  id: string;
  markers: Markers;
  dressed: Dressed;
}

/**
 * Runs the AI outfit model when an AI outfit is picked, and again when the photo or the head
 * markers change (not when the photo is only moved or zoomed).
 *
 * The outfit goes on the photo as it was taken, and the background is replaced afterwards: the
 * model's picture always holds a rim of background around the clothes, so clothes made on one
 * background can't be laid over another. It also means a new background colour needs no new run.
 */
export function useAiOutfit(state: AppState): AiOutfitRun {
  const { photo, markers, mask } = state;
  const id = state.outfit.id;
  const cloud = state.outfit.cloud;
  const [run, setRun] = useState<AiOutfitRun>({ status: 'off' });
  const replacing = useRef(false);
  replacing.current = state.bg.mode === 'replace';
  // The last few outfits for this photo, newest last (each is two photo-sized pictures).
  const kept = useRef<{ full: HTMLCanvasElement | null; list: Kept[] }>({ full: null, list: [] });
  const full = photo?.full ?? null;

  useEffect(() => {
    if (kept.current.full !== full) kept.current = { full, list: [] };
    if (!photo || !markers || !isAiOutfit(id)) {
      setRun({ status: 'off' });
      return;
    }
    let live = true;
    const abort = new AbortController();
    const runId = (cloud ? 'cloud:' : '') + id;
    const useCloud = cloud && cloudOutfitConfigured() && cloudConsent() === 'yes' && !cloudPaused();
    const hit = kept.current.list.find((k) => k.by === (useCloud ? 'cloud' : 'device') && k.id === id && k.markers === markers && k.dressed.src === photo.src);
    if (hit) {
      setRun({ status: 'done', dressed: hit.dressed, id: runId });
      return;
    }
    // keep the last result for this outfit on screen meanwhile
    setRun((r) => ((r.status === 'done' || r.status === 'working') && r.id === runId && r.dressed?.src === photo.src ? { status: 'working', dressed: r.dressed, id: runId } : { status: 'working' }));
    // wait for slider drags (edge softness, markers) to settle before a multi-second run
    const timer = setTimeout(async () => {
      const src = photo.src;
      const finish = async (layer: HTMLCanvasElement, by: Kept['by'], fellBack?: CloudError) => {
        const [c, ctx] = newCanvas(src.width, src.height);
        ctx.drawImage(src, 0, 0);
        ctx.drawImage(layer, 0, 0);
        const m = await personMask(c, mask, state.bg.tolerance, replacing.current);
        if (!live) return;
        const dressed: Dressed = { layer, photo: c, mask: m, src };
        kept.current.list = [...kept.current.list, { by, id, markers, dressed }].slice(tooLittleMemory() ? -2 : -4);
        setRun({ status: 'done', dressed, id: runId, fellBack });
      };
      // The cloud model first (when the site has one and the user agreed); the on-device model
      // when it can't answer, e.g. once the day's free allowance is used up.
      let fellBack: CloudError | undefined;
      if (cloud && cloudOutfitConfigured() && cloudConsent() === 'yes' && !cloudPaused()) {
        const r = await makeCloudOutfitLayer({ photo: src, markers, outfit: id }, abort.signal);
        if (!live) return;
        if ('layer' in r) {
          await finish(r.layer, 'cloud');
          return;
        }
        fellBack = r.error;
      }
      if (!onDevice(id)) {
        // only the cloud model knows this outfit
        setRun({ status: 'failed', fellBack: fellBack ?? 'needsCloud' });
        return;
      }
      const layer = await makeOutfitLayer({ photo: src, markers, outfit: id }, (loaded, total) => live && setRun({ status: 'loading', loaded, total }));
      if (!live) return;
      if (layer) await finish(layer, 'device', fellBack);
      else setRun({ status: 'failed', fellBack });
      // each cloud run is a request to the service, so wait longer for drags to end
    }, cloud ? 1200 : 350);
    return () => {
      live = false;
      abort.abort();
      clearTimeout(timer);
    };
    // `mask` only says which mask method to use, and `bg.tolerance` is applied again in App
  }, [photo, markers, id, cloud]); // eslint-disable-line react-hooks/exhaustive-deps

  return run;
}

/** The outfit to show now, if any. */
export const dressedOf = (r: AiOutfitRun): Dressed | null => (r.status === 'done' || r.status === 'working' ? (r.dressed ?? null) : null);
