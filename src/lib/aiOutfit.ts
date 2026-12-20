// AI outfit change ("Optional (not for official documents)"). A small model trained for this
// app (training/outfit/) repaints the clothes below the jaw as a navy suit, a black suit and
// tie, or a white shirt. It runs in a Web Worker on this device; the photo is never uploaded.
// Where it can't run (no model on the site, old browser, the artifact build), the Outfit
// tab says so. Long hair in front of the body is tucked behind the new clothes (src/lib/parsing.ts).
import type { Markers } from './geometry';
import { AI_OUTFITS, type AiOutfitId } from './outfit';
import { GROW, GROW_SMALL, apply, invert, jawMask, modelFrame, tuckHair, type Affine } from './outfitModel';
import { tooLittleMemory } from './device';
import { parse } from './parsing';
import { newCanvas } from './render';

declare const __AI_MODE__: 'local' | 'cdn';

const MODEL_BASE = './outfit/';
const base = () => new URL(MODEL_BASE, document.baseURI).href;

let available: Promise<boolean> | null = null;
/** True when this site serves the model and the browser can run it. */
export function aiOutfitAvailable(): Promise<boolean> {
  return (available ??=
    __AI_MODE__ === 'local' && typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined'
      ? fetch(base() + 'manifest.json', { cache: 'no-cache' })
          .then((r) => (r.ok ? r.json() : null))
          .then(
            (m) => Array.isArray(m?.parts) && m.parts.length > 0,
            () => false, // e.g. a dev server answering with the app page
          )
      : Promise.resolve(false));
}

type Msg = { type: string; [k: string]: unknown };
let worker: Worker | null = null;
let ready: Promise<boolean> | null = null;
let onProgress: ((loaded: number, total: number) => void) | null = null;
const pending = new Map<number, { ok: (m: Msg) => void }>();
let nextId = 1;

function start(): Promise<boolean> {
  if (ready) return ready;
  const w = new Worker(new URL('./aiOutfit.worker.ts', import.meta.url), { type: 'module' });
  worker = w;
  ready = new Promise<boolean>((resolve) => {
    w.onmessage = (e: MessageEvent<Msg>) => {
      const m = e.data;
      if (m.type === 'progress') onProgress?.(m.loaded as number, m.total as number);
      else if (m.type === 'ready') {
        if (!m.ok) console.warn('AI outfit model could not load:', m.error);
        resolve(!!m.ok);
      } else if (m.type === 'result') {
        pending.get(m.id as number)?.ok(m);
        pending.delete(m.id as number);
      }
    };
    w.onerror = (e) => {
      console.warn('AI outfit worker failed:', e.message);
      for (const p of pending.values()) p.ok({ type: 'result', error: 'worker crashed' });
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

export interface OutfitJob {
  /** The photo as it will be shown: the working copy, or the cut-out on its new background. */
  photo: HTMLCanvasElement;
  markers: Markers;
  outfit: AiOutfitId;
}

/**
 * Make the outfit layer: a transparent canvas the size of `photo` with the new clothes on it,
 * to draw over the photo. Null when the model can't run here. `progress` gets the model
 * download progress the first time.
 */
export async function makeOutfitLayer(job: OutfitJob, progress?: (loaded: number, total: number) => void): Promise<HTMLCanvasElement | null> {
  const frame = modelFrame(job.markers, job.photo.width, job.photo.height, tooLittleMemory() ? GROW_SMALL : GROW);
  if (!frame) return null;
  const { T, w, h } = frame;
  onProgress = progress ?? null;
  const ok = await start().finally(() => (onProgress = null));
  if (!ok || !worker) return null;

  // The photo in model space. Pixels outside the photo repeat its edge, like a photo that goes on.
  const mctx = newCanvas(w, h)[1];
  mctx.imageSmoothingQuality = 'high';
  mctx.setTransform(T.a, T.b, T.c, T.d, T.e, T.f);
  drawClamped(mctx, job.photo);
  let rgba: Uint8ClampedArray = mctx.getImageData(0, 0, w, h).data;
  const mask = jawMask(job.markers, T, w, h);
  // Long hair in front of the body goes behind the new clothes; the rest of the hair stays on
  // top, and the clothes stay off the background.
  const p = await parse(job.photo);
  let keep: Float32Array | null = null,
    force: Float32Array | null = null;
  if (p) {
    const mv = (a: Float32Array) => warp(a, p.w, p.h, job.photo, T, w, h);
    const t = tuckHair(rgba, { hair: mv(p.hair), background: mv(p.background), clothes: mv(p.clothes) }, apply(T, job.markers.chin), w, h);
    rgba = t.rgba;
    keep = t.keep;
    force = t.force;
  }

  const id = nextId++;
  const res = await new Promise<Msg>((ok) => {
    pending.set(id, { ok });
    const transfer: Transferable[] = [rgba.buffer, mask.buffer];
    if (keep) transfer.push(keep.buffer);
    if (force) transfer.push(force.buffer);
    worker!.postMessage({ type: 'run', id, rgba, mask, keep, force, w, h, outfit: AI_OUTFITS.indexOf(job.outfit) }, transfer);
  });
  if (res.error) {
    console.warn('AI outfit failed:', res.error);
    return null;
  }
  const [oc, octx] = newCanvas(w, h);
  octx.putImageData(new ImageData(res.rgba as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
  const [layer, lctx] = newCanvas(job.photo.width, job.photo.height);
  const B = invert(T);
  lctx.imageSmoothingQuality = 'high';
  lctx.setTransform(B.a, B.b, B.c, B.d, B.e, B.f);
  lctx.drawImage(oc, 0, 0);
  return layer;
}

/** A 0..1 map at (pw×ph) over the photo, moved into model space (w×h). */
function warp(data: Float32Array, pw: number, ph: number, photo: HTMLCanvasElement, T: Affine, w: number, h: number): Float32Array {
  const [c, ctx] = newCanvas(pw, ph);
  const img = ctx.createImageData(pw, ph);
  for (let i = 0; i < data.length; i++) {
    const v = Math.round(Math.min(1, Math.max(0, data[i])) * 255);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const mctx = newCanvas(w, h)[1];
  const sx = photo.width / pw,
    sy = photo.height / ph;
  // photo pixels = map pixels × (sx, sy), then the photo → model transform
  mctx.setTransform(T.a * sx, T.b * sx, T.c * sy, T.d * sy, T.e, T.f);
  drawClamped(mctx, c);
  const d = mctx.getImageData(0, 0, w, h).data;
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4] / 255;
  return out;
}

/** Draw `img` at (0,0) and stretch its outer rows and columns outwards. */
function drawClamped(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement) {
  const w = img.width,
    h = img.height,
    far = 4 * Math.max(w, h);
  ctx.drawImage(img, 0, h - 1, w, 1, 0, h - 1, w, far); // below
  ctx.drawImage(img, 0, 0, w, 1, 0, -far, w, far + 1); // above
  ctx.drawImage(img, 0, 0, 1, h, -far, 0, far + 1, h); // left
  ctx.drawImage(img, w - 1, 0, 1, h, w - 1, 0, far, h); // right
  ctx.drawImage(img, 0, h - 1, 1, 1, -far, h - 1, far + 1, far); // bottom corners
  ctx.drawImage(img, w - 1, h - 1, 1, 1, w - 1, h - 1, far, far);
  ctx.drawImage(img, 0, 0);
}
