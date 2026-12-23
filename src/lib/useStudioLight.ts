import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import type { AppState } from '../state';
import { refineMask } from './mask';
import { applyLight, lightMaps, type LightMaps } from './studioLight';

export type StudioLightRun =
  | { status: 'off' }
  | { status: 'loading'; loaded: number; total: number }
  | { status: 'working' }
  | { status: 'done' }
  | { status: 'failed' };

/** The relit photo and cut-out to draw instead of the plain ones (null = draw the plain one). */
export interface LitImages {
  src: HTMLCanvasElement | null;
  cut: HTMLCanvasElement | null;
}

/**
 * Studio light: runs the light model once per photo when switched on, then applies its maps
 * to the person at the chosen strength. On the cut-out (new background) only the person has
 * pixels; on the original background the change fades out where the person mask ends.
 * The maps are measured on the photo's own clothes, so an AI outfit (`outfitLayer`) is left alone.
 */
export function useStudioLight(state: AppState, cut: HTMLCanvasElement | null, outfitLayer: HTMLCanvasElement | null): { run: StudioLightRun; lit: LitImages } {
  const { photo, mask } = state;
  const on = state.light.on;
  const strength = useDeferredValue(state.light.strength);
  const [maps, setMaps] = useState<{ photo: HTMLCanvasElement; maps: LightMaps } | null>(null);
  const [run, setRun] = useState<StudioLightRun>({ status: 'off' });

  useEffect(() => {
    if (!photo || !on) {
      setRun({ status: 'off' });
      return;
    }
    if (maps?.photo === photo.src) {
      setRun({ status: 'done' });
      return;
    }
    let live = true;
    setRun({ status: 'working' });
    lightMaps(photo.src, (loaded, total) => live && setRun({ status: 'loading', loaded, total })).then(
      (m) => {
        if (!live) return;
        if (m) setMaps({ photo: photo.src, maps: m });
        setRun(m ? { status: 'done' } : { status: 'failed' });
      },
      () => live && setRun({ status: 'failed' }),
    );
    return () => {
      live = false;
    };
  }, [photo, on]); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = on && photo && maps?.photo === photo.src ? maps.maps : null;
  // Person mask at the working photo's size, lightly softened, for the original background.
  const person = useMemo(() => (ready && photo && mask && !cut ? refineMask(mask, photo.src.width, photo.src.height, 3, 0) : null), [ready, photo, mask, cut]);
  // Where the light may change the cut-out: everywhere but on the AI outfit's clothes.
  const notOutfit = useMemo(() => {
    if (!ready || !cut || !outfitLayer) return null;
    const d = outfitLayer.getContext('2d')!.getImageData(0, 0, outfitLayer.width, outfitLayer.height).data;
    return Float32Array.from({ length: d.length / 4 }, (_, i) => 1 - d[i * 4 + 3] / 255);
  }, [ready, cut, outfitLayer]);
  const lit = useMemo<LitImages>(() => {
    if (!ready || !photo) return { src: null, cut: null };
    const s = strength / 100;
    if (cut) return { src: null, cut: applyLight(cut, ready, s, notOutfit) };
    return { src: applyLight(photo.src, ready, s, person), cut: null };
  }, [ready, photo, cut, person, notOutfit, strength]);

  return { run, lit };
}
