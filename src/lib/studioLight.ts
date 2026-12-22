// "Studio light" ("Optional (not for official documents)"): evens out the light on the person
// like a studio photo. A small model trained for this app (training/relight/) looks at the whole
// photo and predicts smooth brightness and colour maps; we apply them only to the person, at the
// strength the user picks. It runs in a Web Worker on this device; the photo is never uploaded.
import { applyMaps, grey, keepBrightness } from './lightMath';
import { newCanvas } from './render';

declare const __AI_MODE__: 'local' | 'cdn';

const MODEL_BASE = './relight/';
const base = () => new URL(MODEL_BASE, document.baseURI).href;
/** Long side of the maps after edge-aware upsampling (enough for smooth light). */
const GUIDE_SIDE = 512;

let available: Promise<boolean> | null = null;
/** True when this site serves the model and the browser can run it. */
export function studioLightAvailable(): Promise<boolean> {
  return (available ??=
    __AI_MODE__ === 'local' && typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined'
      ? fetch(base() + 'manifest.json', { cache: 'no-cache' })
          .then((r) => (r.ok ? r.json() : null))
          .then(
            (m) => Array.isArray(m?.parts) && m.parts.length > 0 && Array.isArray(m?.input),
            () => false, // e.g. a dev server answering with the app page
          )
      : Promise.resolve(false));
}

type Msg = { type: string; [k: string]: unknown };
let worker: Worker | null = null;
let ready: Promise<boolean> | null = null;
let input: [number, number] = [256, 320];
let onProgress: ((loaded: number, total: number) => void) | null = null;
const pending = new Map<number, (m: Msg) => void>();
let nextId = 1;

function start(): Promise<boolean> {
  if (ready) return ready;
  const w = new Worker(new URL('./studioLight.worker.ts', import.meta.url), { type: 'module' });
  worker = w;
  ready = new Promise<boolean>((resolve) => {
    w.onmessage = (e: MessageEvent<Msg>) => {
      const m = e.data;
      if (m.type === 'progress') onProgress?.(m.loaded as number, m.total as number);
      else if (m.type === 'ready') {
        if (!m.ok) console.warn('Studio light model could not load:', m.error);
        else if (Array.isArray(m.input)) input = m.input as [number, number];
        resolve(!!m.ok);
      } else if (m.type === 'result') {
        pending.get(m.id as number)?.(m);
        pending.delete(m.id as number);
      }
    };
    w.onerror = (e) => {
      console.warn('Studio light worker failed:', e.message);
      for (const p of pending.values()) p({ type: 'result', error: 'worker crashed' });
      pending.clear();
      resolve(false);
    };
  });
  w.postMessage({ type: 'init', base: base() });
  ready.then((ok) => {
    if (!ok) {
      w.terminate();
      worker = null;
    }
  });
  return ready;
}

/** Light maps for one photo: 6 planes (gain RGB, bias RGB) at gw×gh, already edge-aligned. */
export interface LightMaps {
  maps: Float32Array;
  gw: number;
  gh: number;
}

const cache = new WeakMap<HTMLCanvasElement, LightMaps>();

/** Run the model on `photo` (the whole working photo). Null when it can't run here. */
export async function lightMaps(photo: HTMLCanvasElement, progress?: (loaded: number, total: number) => void): Promise<LightMaps | null> {
  const hit = cache.get(photo);
  if (hit) return hit;
  onProgress = progress ?? null;
  const ok = await start().finally(() => (onProgress = null));
  if (!ok || !worker) return null;

  // model input: the photo resized to the model's size, RGB -1..1, planar
  const [W, H] = input;
  const ictx = newCanvas(W, H)[1];
  ictx.imageSmoothingQuality = 'high';
  ictx.drawImage(photo, 0, 0, W, H);
  const d = ictx.getImageData(0, 0, W, H).data;
  const x = new Float32Array(3 * W * H);
  for (let i = 0; i < W * H; i++) for (let k = 0; k < 3; k++) x[k * W * H + i] = d[i * 4 + k] / 127.5 - 1;

  // edge guide: the photo in grey at about GUIDE_SIDE on its long side
  const sc = Math.min(1, GUIDE_SIDE / Math.max(photo.width, photo.height));
  const gw = Math.max(8, Math.round(photo.width * sc)),
    gh = Math.max(8, Math.round(photo.height * sc));
  const gctx = newCanvas(gw, gh)[1];
  gctx.imageSmoothingQuality = 'high';
  gctx.drawImage(photo, 0, 0, gw, gh);
  const guide = grey(gctx.getImageData(0, 0, gw, gh).data, gw, gh);

  const id = nextId++;
  const res = await new Promise<Msg>((ok) => {
    pending.set(id, ok);
    worker!.postMessage({ type: 'run', id, x, guide, gw, gh }, [x.buffer, guide.buffer]);
  });
  if (res.error) {
    console.warn('Studio light failed:', res.error);
    return null;
  }
  const out = { maps: res.maps as Float32Array, gw, gh };
  cache.set(photo, out);
  return out;
}

/**
 * A copy of `img` (same size as the photo the maps were made for) with the light applied at
 * `strength` 0..1. With `person` (0..1 per pixel, img's size) the change fades out on the
 * background, so only the person is relit. The person's average brightness stays as it was.
 * Alpha is kept, so a cut-out stays a cut-out.
 */
export function applyLight(img: HTMLCanvasElement, l: LightMaps, strength: number, person?: Float32Array | null): HTMLCanvasElement {
  const { width: w, height: h } = img;
  const [c, ctx] = newCanvas(w, h);
  ctx.drawImage(img, 0, 0);
  if (strength <= 0) return c;
  const data = ctx.getImageData(0, 0, w, h);
  const before = new Uint8ClampedArray(data.data);
  applyMaps(data.data, w, h, l.maps, l.gw, l.gh, strength);
  const mask = person && person.length === w * h ? person : null;
  // even out the light without making the person brighter or darker overall
  keepBrightness(before, data.data, mask);
  if (mask) {
    const p = data.data;
    for (let i = 0; i < w * h; i++) {
      const a = mask[i];
      if (a >= 1) continue;
      for (let k = 0; k < 3; k++) {
        const o = i * 4 + k;
        p[o] = before[o] + (p[o] - before[o]) * a;
      }
    }
  }
  ctx.putImageData(data, 0, 0);
  return c;
}
