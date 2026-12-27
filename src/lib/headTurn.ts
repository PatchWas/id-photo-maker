// Redraws the head of a photo so that it faces the camera, for the Posture button ("Optional (not for
// official documents)"). A neural network draws the head and neck from the photo; the shoulders and
// the wall stay the photo's own. It runs in a Web Worker on this device; the photo is never uploaded.
// The model is a large download, so it is fetched only when a photo needs it, and kept by the browser.
import type { Pt } from './geometry';
import { HEAD_SIZE, headCrop, headInput, type HeadMove } from './headModel';
import { newCanvas } from './render';

declare const __AI_MODE__: 'local' | 'cdn';

const base = () => new URL('./posture/', document.baseURI).href;

let available: Promise<boolean> | null = null;
/** True when this site serves the model and the browser can run it. */
export function headTurnAvailable(): Promise<boolean> {
  return (available ??=
    __AI_MODE__ === 'local' && typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined'
      ? fetch(base() + 'manifest.json', { cache: 'no-cache' })
          .then((r) => (r.ok ? r.json() : null))
          .then(
            (m) => typeof m?.files === 'object',
            () => {
              available = null; // offline: look again next time
              return false;
            },
          )
      : Promise.resolve(false));
}

/** Draw `src` with its edge pixels stretched outwards, so a square that reaches past the photo has no hard border. */
function drawExtended(ctx: CanvasRenderingContext2D, src: HTMLCanvasElement) {
  const { width: w, height: h } = src;
  const m = Math.max(w, h) * 2;
  // corners, then sides (each reaching under the next by a pixel), then the photo
  for (const [sx, x] of [[0, -m], [w - 1, w - 1]]) for (const [sy, y] of [[0, -m], [h - 1, h - 1]]) ctx.drawImage(src, sx, sy, 1, 1, x, y, m + 1, m + 1);
  ctx.drawImage(src, 0, 0, w, 1, 0, -m, w, m + 1);
  ctx.drawImage(src, 0, h - 1, w, 1, 0, h - 1, w, m + 1);
  ctx.drawImage(src, 0, 0, 1, h, -m, 0, m + 1, h);
  ctx.drawImage(src, w - 1, 0, 1, h, w - 1, 0, m + 1, h);
  ctx.drawImage(src, 0, 0);
}

/**
 * A copy of `src` with the head changed by `move`. `face` is the face mesh in photo pixels. Null when it
 * can't be done here. The worker ends with every run, which gives its memory back to the page.
 */
export async function redrawHead(src: HTMLCanvasElement, face: Pt[], move: HeadMove, signal: AbortSignal, progress: (loaded: number, total: number) => void): Promise<HTMLCanvasElement | null> {
  const T = headCrop(face);
  if (!T || !(await headTurnAvailable()) || signal.aborted) return null;

  const S = HEAD_SIZE;
  const [big, bctx] = newCanvas(S, S);
  bctx.imageSmoothingQuality = 'high';
  bctx.setTransform(T.a, T.b, T.c, T.d, T.e, T.f);
  drawExtended(bctx, src);
  const sctx = newCanvas(S / 2, S / 2)[1];
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(big, 0, 0, S / 2, S / 2);
  const x = headInput(sctx.getImageData(0, 0, S / 2, S / 2).data);

  const worker = new Worker(new URL('./headTurn.worker.ts', import.meta.url), { type: 'module' });
  const rgba = await new Promise<Uint8ClampedArray<ArrayBuffer> | null>((resolve) => {
    signal.addEventListener('abort', () => resolve(null), { once: true });
    worker.onerror = (e) => {
      console.warn('Posture worker failed:', e.message);
      resolve(null);
    };
    worker.onmessage = ({ data: m }) => {
      if (m.type === 'progress') progress(m.loaded, m.total);
      else if (m.type === 'working') progress(1, 1);
      else {
        if (m.error) console.warn('Posture correction failed:', m.error);
        resolve(m.rgba ?? null);
      }
    };
    worker.postMessage({ base: base(), x, move }, [x.buffer]);
  });
  worker.terminate();
  if (!rgba || signal.aborted) return null;

  const [patch, pctx] = newCanvas(S, S);
  pctx.putImageData(new ImageData(rgba, S, S), 0, 0);
  const [out, octx] = newCanvas(src.width, src.height);
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(src, 0, 0);
  const back = new DOMMatrix([T.a, T.b, T.c, T.d, T.e, T.f]).inverse();
  octx.setTransform(back);
  octx.drawImage(patch, 0, 0);
  octx.resetTransform();
  return out;
}
