// Cloud AI outfit (opt-in, "Optional (not for official documents)"). When the user turns it on
// and agrees, a small head-and-shoulders picture is sent to this site's Cloudflare Worker
// (cloud/outfit-worker), which asks FLUX.2 [klein] 4B on Cloudflare Workers AI to change the
// clothes. Only the clothes are taken back: the face, the hair and the background stay the
// user's own pixels.
// Off unless the site was built with VITE_CLOUD_OUTFIT_URL.
import type { Markers } from './geometry';
import type { AnyOutfitId } from './outfit';
import { GROW, invert, jawMask, keepMask, matchBackground, modelFrame } from './outfitModel';
import { drawClamped, warp } from './aiOutfit';
import { parse, parseWithHair } from './parsing';
import { newCanvas } from './render';

const URL_ = (import.meta.env.VITE_CLOUD_OUTFIT_URL as string | undefined)?.replace(/\/+$/, '') ?? '';
const SITEKEY = (import.meta.env.VITE_TURNSTILE_SITEKEY as string | undefined) ?? '';
/** Biggest side of the picture sent (Workers AI takes inputs under 512×512). */
const SEND_SIDE = 496;
const PAUSE_KEY = 'idp.cloudOutfitPausedUntil';

/** True when this site was built with a cloud outfit service. */
export const cloudOutfitConfigured = () => URL_ !== '';

/** True while the service's free daily allowance is used up (until 00:00 UTC). */
export function cloudPaused(): boolean {
  try {
    return Date.now() < Number(localStorage.getItem(PAUSE_KEY) ?? 0);
  } catch {
    return false;
  }
}
function pauseUntilReset() {
  const d = new Date();
  try {
    localStorage.setItem(PAUSE_KEY, String(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)));
  } catch {
    /* ignore */
  }
}

/** `needsCloud`: an outfit only the cloud model can make, while the cloud can't be used. */
export type CloudError = 'needsCloud' | 'quota' | 'busy' | 'network' | 'refused' | 'failed';
export type CloudResult = { layer: HTMLCanvasElement } | { error: CloudError };

/** Make the outfit layer with the cloud model: a transparent canvas the size of `photo`. */
export async function makeCloudOutfitLayer(job: { photo: HTMLCanvasElement; markers: Markers; outfit: AnyOutfitId }, signal?: AbortSignal): Promise<CloudResult> {
  const frame = modelFrame(job.markers, job.photo.width, job.photo.height, GROW);
  if (!frame || !URL_) return { error: 'failed' };
  const { T, w, h } = frame;
  const [mc, mctx] = newCanvas(w, h);
  mctx.imageSmoothingQuality = 'high';
  mctx.setTransform(T.a, T.b, T.c, T.d, T.e, T.f);
  drawClamped(mctx, job.photo);
  const input = mctx.getImageData(0, 0, w, h).data;

  const p = await parseWithHair(job.photo);
  const hair = p ? warp(p.hair, p.w, p.h, job.photo, T, w, h) : null;
  const bgIn = p ? warp(p.background, p.w, p.h, job.photo, T, w, h) : null;

  const s = SEND_SIDE / Math.max(w, h);
  const [sc, sctx] = newCanvas(Math.round(w * s), Math.round(h * s));
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(mc, 0, 0, sc.width, sc.height);
  const blob = await new Promise<Blob | null>((ok) => sc.toBlob(ok, 'image/jpeg', 0.92));
  if (!blob) return { error: 'failed' };

  const form = new FormData();
  form.append('image', blob, 'photo.jpg');
  form.append('outfit', job.outfit);
  form.append('width', String(w));
  form.append('height', String(h));
  if (SITEKEY) {
    const token = await turnstileToken().catch(() => null);
    if (!token) return { error: 'refused' };
    form.append('turnstile', token);
  }
  let res: Response;
  try {
    res = await fetch(URL_ + '/outfit', { method: 'POST', body: form, signal });
  } catch (e) {
    console.warn('Cloud outfit request failed:', e);
    return { error: 'network' };
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    console.warn('Cloud outfit failed:', res.status, body);
    if (res.status === 429 && body.includes('"quota"')) {
      pauseUntilReset();
      return { error: 'quota' };
    }
    return { error: res.status === 429 || res.status === 503 ? 'busy' : res.status === 403 ? 'refused' : 'failed' };
  }
  const img = await createImageBitmap(await res.blob());
  const [oc, octx] = newCanvas(w, h);
  octx.drawImage(img, 0, 0, w, h);
  img.close();
  const out = octx.getImageData(0, 0, w, h);

  // The new picture shows only on the clothes: hair over them stays on top, and the background
  // stays the photo's own (FLUX tints it a little).
  const mask = jawMask(job.markers, T, w, h);
  const keep = hair && bgIn ? keepMask(hair, bgIn, w, h) : null;
  const po = await parse(oc);
  const bgOut = po ? scaleMap(po.background, po.w, po.h, w, h) : null;
  const use = bgIn && bgOut ? matchBackground(out.data, input, bgIn, bgOut, w, h) : null;
  for (let i = 0; i < w * h; i++) {
    let a = mask[i];
    // The segmenter is rarely fully sure (about 0.9 on a shirt); a soft 0.9 would let a tenth of
    // the old clothes show through the new ones, so firm up the middle of the range.
    if (use) a *= firm(use[i]);
    if (keep) a *= firm(keep[i]);
    out.data[i * 4 + 3] = Math.round(255 * a);
  }
  octx.putImageData(out, 0, 0);

  const [layer, lctx] = newCanvas(job.photo.width, job.photo.height);
  const B = invert(T);
  lctx.imageSmoothingQuality = 'high';
  lctx.setTransform(B.a, B.b, B.c, B.d, B.e, B.f);
  lctx.drawImage(oc, 0, 0);
  return { layer };
}

const firm = (v: number) => Math.min(1, Math.max(0, (v - 0.15) / 0.7));

/** A map at (pw×ph) stretched to (w×h). */
function scaleMap(data: Float32Array, pw: number, ph: number, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(ph - 1, Math.floor(((y + 0.5) * ph) / h));
    for (let x = 0; x < w; x++) out[y * w + x] = data[sy * pw + Math.min(pw - 1, Math.floor(((x + 0.5) * pw) / w))];
  }
  return out;
}

interface Turnstile {
  render(el: HTMLElement, o: Record<string, unknown>): string;
  reset(id: string): void;
  remove(id: string): void;
}
let turnstile: Promise<Turnstile> | null = null;

/** A one-time Cloudflare Turnstile token (bot check). The script loads only when needed. */
function turnstileToken(): Promise<string> {
  turnstile ??= new Promise<Turnstile>((ok, fail) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => ((window as unknown as { turnstile?: Turnstile }).turnstile ? ok((window as unknown as { turnstile: Turnstile }).turnstile) : fail(new Error('no turnstile')));
    s.onerror = () => {
      turnstile = null;
      fail(new Error('turnstile did not load'));
    };
    document.head.appendChild(s);
  });
  return turnstile.then(
    (t) =>
      new Promise<string>((ok, fail) => {
        const box = document.createElement('div');
        box.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:60';
        document.body.appendChild(box);
        const done = () => setTimeout(() => (t.remove(id), box.remove()), 0);
        const id = t.render(box, {
          sitekey: SITEKEY,
          appearance: 'interaction-only',
          callback: (token: string) => (done(), ok(token)),
          'error-callback': () => (done(), fail(new Error('bot check failed'))),
          'timeout-callback': () => (done(), fail(new Error('bot check timed out'))),
        });
      }),
  );
}
