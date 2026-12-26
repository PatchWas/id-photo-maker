// High-quality person cut-out with BiRefNet-lite (MIT), the default background method.
// It runs on the GPU in a Web Worker (WebGPU). Where WebGPU is missing or the model can't
// load, the app keeps using the MediaPipe person model (and, without that, the plain-wall
// method). Everything stays on the device: the site serves the model files itself.
import type { Mask } from './mask';
import { tooLittleMemory } from './device';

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
/** False where the model can't run, or has failed. Without a GPU this is known only after the first try. */
export const mattingPossible = () => status !== 'unavailable' && supported();

const supported = () => __AI_MODE__ === 'local' && typeof Worker !== 'undefined' && 'gpu' in navigator && !tooLittleMemory();

let worker: Worker | null = null;
const listeners = new Set<(m: { type: string; [k: string]: unknown }) => void>();
function getWorker(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL('./birefnet.worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (e) => {
    if (e.data.type === 'progress') onLoad?.(e.data.loaded, e.data.total);
    for (const l of [...listeners]) l(e.data);
  };
  w.onerror = (e) => {
    console.warn('High-quality background model could not start:', e.message);
    for (const l of [...listeners]) l({ type: 'crash' });
  };
  worker = w;
  return w;
}
const cfg = () => ({ modelBase: new URL(MODEL_BASE, document.baseURI).href });
function stop() {
  worker?.terminate();
  worker = null;
  listeners.clear();
  status = 'unavailable';
  runner = Promise.resolve(null);
}

/** Wait for the first reply of one of `types` from the worker. */
function reply(types: string[]): Promise<{ type: string; [k: string]: unknown }> {
  return new Promise((resolve) => {
    const l = (m: { type: string; [k: string]: unknown }) => {
      if (m.type !== 'crash' && !types.includes(m.type)) return;
      listeners.delete(l);
      resolve(m);
    };
    listeners.add(l);
  });
}

/** Download the model (the browser keeps it for later visits) and set it up on the GPU. */
function start(): Promise<Runner | null> {
  if (!supported()) {
    status = 'unavailable';
    return Promise.resolve(null);
  }
  status = 'loading';
  const w = getWorker();
  const pending = new Map<number, { ok: (m: Mask) => void; fail: (e: Error) => void }>();
  let next = 1;
  listeners.add((m) => {
    if (m.type === 'crash') for (const p of pending.values()) p.fail(new Error('worker crashed'));
    if (m.type !== 'result') return;
    const p = pending.get(m.id as number);
    pending.delete(m.id as number);
    if (!p) return;
    if (m.error) p.fail(new Error(m.error as string));
    else p.ok({ w: m.w as number, h: m.h as number, data: m.data as Float32Array, method: 'birefnet' });
  });
  const ready = reply(['ready']);
  w.postMessage({ type: 'init', cfg: cfg() });
  return ready.then((m) => {
    if (!m.ok) {
      if (m.type === 'crash' || m.error !== 'Error: no-webgpu') console.warn('High-quality background model could not load:', m.error);
      stop();
      return null;
    }
    status = 'ready';
    return {
      async run(canvas) {
        const image = await createImageBitmap(canvas);
        const id = next++;
        return new Promise<Mask>((ok, fail) => {
          pending.set(id, { ok, fail });
          w.postMessage({ type: 'run', id, image }, [image]);
        });
      },
    };
  });
}

/** Stop a download or a run the user no longer wants. The next `matte` starts again; finished parts of the download are kept. */
export function cancelMatting() {
  worker?.terminate();
  worker = null;
  listeners.clear();
  onLoad = null;
  runner = null;
  status = 'idle';
}

/**
 * Person mask from BiRefNet, or null if it can't run here. The first call downloads the model, so
 * call it only when the user picks something that needs it. `progress` gets the download progress.
 * After `cancelMatting` a call that was waiting never settles.
 */
export async function matte(canvas: HTMLCanvasElement, progress?: (loaded: number, total: number) => void): Promise<Mask | null> {
  const mine = progress ?? null;
  onLoad = mine;
  const loading = (runner ??= start());
  try {
    const r = await loading;
    if (!r) return null;
    // A slow or small GPU shouldn't hold the user up: after 90 s use the standard model instead.
    return await Promise.race([r.run(canvas), new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), 90000))]);
  } catch (e) {
    if (runner !== loading) return null; // cancelled, and perhaps started again since
    // e.g. the GPU lacks a feature the model needs: don't try again on this device, and free the GPU
    console.warn('High-quality background model failed, using the standard one:', e);
    stop();
    return null;
  } finally {
    if (onLoad === mine) onLoad = null;
  }
}
