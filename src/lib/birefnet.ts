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

/**
 * Phones, tablets and low-memory computers can't run this model: it needs about 2 GB of
 * GPU memory at its peak, and iOS closes the whole tab ("A problem repeatedly occurred")
 * when a page uses that much. They keep the MediaPipe person model instead.
 */
export function tooLittleMemory(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: { mobile?: boolean } };
  const ua = nav.userAgent;
  // iPadOS reports itself as a Mac; touch points tell them apart.
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1);
  const mobile = ios || nav.userAgentData?.mobile === true || /Android|Mobi/i.test(ua);
  return mobile || (typeof nav.deviceMemory === 'number' && nav.deviceMemory < 8);
}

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

let fetched: Promise<boolean> | null = null;
/**
 * Download the model in the background (when the site opens), without setting it up on the
 * GPU yet. Resolves to false where it can't run here.
 */
export function preloadMatting(): Promise<boolean> {
  if (fetched) return fetched;
  if (!supported()) {
    status = 'unavailable';
    return (fetched = Promise.resolve(false));
  }
  status = 'loading';
  const done = reply(['fetched']);
  getWorker().postMessage({ type: 'fetch', cfg: cfg() });
  fetched = done.then((m) => {
    if (m.ok) return true;
    if (m.type === 'crash' || m.error !== 'Error: no-webgpu') console.warn('High-quality background model could not download:', m.error);
    stop();
    return false;
  });
  return fetched;
}

/** Set the model up on the GPU (first photo only). Downloads it first if that hasn't happened. */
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

/**
 * Person mask from BiRefNet, or null if it can't run here. `progress` gets the download
 * progress (0..1) while the model is fetched the first time.
 */
export async function matte(canvas: HTMLCanvasElement, progress?: (loaded: number, total: number) => void): Promise<Mask | null> {
  onLoad = progress ?? null;
  try {
    const r = await (runner ??= start());
    onLoad = null;
    if (!r) return null;
    // A slow or small GPU shouldn't hold the user up: after 90 s use the standard model instead.
    return await Promise.race([r.run(canvas), new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), 90000))]);
  } catch (e) {
    // e.g. the GPU lacks a feature the model needs: don't try again on this device, and free the GPU
    console.warn('High-quality background model failed, using the standard one:', e);
    stop();
    return null;
  } finally {
    onLoad = null;
  }
}
