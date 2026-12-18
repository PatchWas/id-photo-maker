// High-quality person cut-out with BiRefNet-lite (MIT), the default background method.
// It runs on the GPU in a Web Worker (WebGPU). Where WebGPU is missing or the model can't
// load, the app keeps using the MediaPipe person model (and, without that, the plain-wall
// method). Everything stays on the device: the site serves the model files itself.
import type { Mask } from './mask';

declare const __AI_MODE__: 'local' | 'cdn';

const MODEL_BASE = './birefnet/';

export type MattingStatus = 'idle' | 'loading' | 'ready' | 'unavailable';
interface Runner {
  run(canvas: HTMLCanvasElement): Promise<Mask>;
}
let runner: Promise<Runner | null> | null = null;
let status: MattingStatus = 'idle';
/** Download progress (0..1) and size of the model, for the progress popup. */
let onLoad: ((loaded: number, total: number) => void) | null = null;

export const mattingStatus = () => status;

function start(): Promise<Runner | null> {
  if (__AI_MODE__ !== 'local' || typeof Worker === 'undefined' || !('gpu' in navigator)) {
    status = 'unavailable';
    return Promise.resolve(null);
  }
  status = 'loading';
  const abs = (u: string) => new URL(u, document.baseURI).href;
  const worker = new Worker(new URL('./birefnet.worker.ts', import.meta.url), { type: 'module' });
  const pending = new Map<number, { ok: (m: Mask) => void; fail: (e: Error) => void }>();
  let next = 1;
  return new Promise<Runner | null>((resolve) => {
    worker.onerror = (e) => {
      console.warn('High-quality background model could not start:', e.message);
      worker.terminate();
      status = 'unavailable';
      resolve(null);
    };
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'progress') onLoad?.(m.loaded, m.total);
      else if (m.type === 'ready') {
        if (!m.ok) {
          if (m.error !== 'Error: no-webgpu') console.warn('High-quality background model could not load:', m.error);
          worker.terminate();
          status = 'unavailable';
          resolve(null);
          return;
        }
        status = 'ready';
        resolve({
          async run(canvas) {
            const image = await createImageBitmap(canvas);
            const id = next++;
            return new Promise<Mask>((ok, fail) => {
              pending.set(id, { ok, fail });
              worker.postMessage({ type: 'run', id, image }, [image]);
            });
          },
        });
      } else if (m.type === 'result') {
        const p = pending.get(m.id);
        pending.delete(m.id);
        if (!p) return;
        if (m.error) p.fail(new Error(m.error));
        else p.ok({ w: m.w, h: m.h, data: m.data, method: 'birefnet' });
      }
    };
    worker.postMessage({ type: 'init', cfg: { modelBase: abs(MODEL_BASE) } });
  });
}

/** Start loading the model early. Resolves to null where it can't run. */
export function preloadMatting(): Promise<Runner | null> {
  runner ??= start();
  return runner;
}

/**
 * Person mask from BiRefNet, or null if it can't run here. `progress` gets the download
 * progress (0..1) while the model is fetched the first time.
 */
export async function matte(canvas: HTMLCanvasElement, progress?: (loaded: number, total: number) => void): Promise<Mask | null> {
  onLoad = progress ?? null;
  try {
    const r = await preloadMatting();
    onLoad = null;
    if (!r) return null;
    // A slow or small GPU shouldn't hold the user up: after 90 s use the standard model instead.
    return await Promise.race([r.run(canvas), new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), 90000))]);
  } catch (e) {
    // e.g. the GPU lacks a feature the model needs: don't try again on this device
    console.warn('High-quality background model failed, using the standard one:', e);
    status = 'unavailable';
    runner = Promise.resolve(null);
    return null;
  } finally {
    onLoad = null;
  }
}
