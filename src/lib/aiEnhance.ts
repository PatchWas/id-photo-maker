// AI enhance (opt-in, "Optional (not for official documents)"). When the user turns it on and
// agrees, a head-and-shoulders copy of the photo is sent to this site's Hugging Face Space
// (cloud/enhance-space), which makes it clearer with SeedVR2 3B. The rest of the photo is only
// scaled up to match.
// Off unless the site was built with VITE_CLOUD_ENHANCE_URL.
import type { Markers, Framing } from './geometry';
import type { AppState } from '../state';
import { BLUR, measureFace } from './enhance';
import { newCanvas } from './render';

const URL_ = (import.meta.env.VITE_CLOUD_ENHANCE_URL as string | undefined)?.replace(/\/+$/, '') ?? '';
const CONSENT_KEY = 'idp.cloudEnhanceConsent';
/** Limits of the service (cloud/enhance-space/app.py). */
const MAX_IN = 1024;
const OUT_SIDE = 1280;
/** Longest side of the finished working photo (same as an upload). */
const MAX_SIDE = 1600;
/** Head height sent: a soft photo holds no more detail than this, and the model does better on a small, crisp picture than on a big, soft one. */
const HEAD_SOFT = 260;
const HEAD_SHARP = 360;
const TIMEOUT_MS = 150_000;

/** True when this site was built with an AI enhance service. */
export const aiEnhanceConfigured = () => URL_ !== '';

/** True once the user has agreed to send photos for AI enhance. A "no" is not kept: the switch is off by default, so they are asked only when they turn it on. */
export function enhanceConsent(): boolean {
  try {
    return localStorage.getItem(CONSENT_KEY) === '1';
  } catch {
    return false;
  }
}
export function giveEnhanceConsent() {
  try {
    localStorage.setItem(CONSENT_KEY, '1');
  } catch {
    /* private mode: ask again next time */
  }
}

export interface Enhanced {
  /** The enhanced working photo, `k` times the size of the one it was made from. */
  src: HTMLCanvasElement;
  k: number;
  /** Blur score of the face afterwards. */
  score: number | null;
}
export type EnhanceError = 'quota' | 'waking' | 'network' | 'failed';
export type EnhanceResult = Enhanced | { error: EnhanceError };

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Head and shoulders, with room for every preset's framing, inside the photo. */
export function portraitBox(m: Markers, W: number, H: number): Box {
  const u = Math.hypot(m.chin.x - m.crown.x, m.chin.y - m.crown.y);
  const cx = (m.crown.x + m.chin.x) / 2;
  const top = Math.min(m.crown.y, m.chin.y),
    bottom = Math.max(m.crown.y, m.chin.y);
  const x0 = Math.max(0, Math.floor(cx - u * 1.3)),
    y0 = Math.max(0, Math.floor(top - u * 0.5));
  const x1 = Math.min(W, Math.ceil(cx + u * 1.3)),
    y1 = Math.min(H, Math.ceil(bottom + u * 1.2));
  // A box that makes no sense (markers off the photo) means: use the whole photo.
  return x1 - x0 < 64 || y1 - y0 < 64 ? { x: 0, y: 0, w: W, h: H } : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Scales for one run: `send` = picture sent, `k` = how much bigger the working photo becomes (never smaller). */
export function enhanceScales(box: Box, W: number, H: number, headPx: number, score: number | null) {
  const head = score != null && score >= BLUR.soft ? HEAD_SOFT : HEAD_SHARP;
  const send = Math.min(1, head / Math.max(1, headPx), MAX_IN / Math.max(box.w, box.h));
  const k = Math.max(1, Math.min(OUT_SIDE / Math.max(box.w, box.h), MAX_SIDE / Math.max(W, H)));
  return { send, k };
}

/** Send the head and shoulders to the service and build the enhanced working photo. */
export async function runAiEnhance(src: HTMLCanvasElement, markers: Markers, score: number | null, signal: AbortSignal): Promise<EnhanceResult> {
  const { width: W, height: H } = src;
  const box = portraitBox(markers, W, H);
  const u = Math.hypot(markers.chin.x - markers.crown.x, markers.chin.y - markers.crown.y);
  const { send, k } = enhanceScales(box, W, H, u, score);

  const [sc, sctx] = newCanvas(Math.max(64, Math.round(box.w * send)), Math.max(64, Math.round(box.h * send)));
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(src, box.x, box.y, box.w, box.h, 0, 0, sc.width, sc.height);
  const image = sc.toDataURL('image/jpeg', 0.95).split(',')[1];

  const res = await callSpace([image, OUT_SIDE], signal);
  if (typeof res !== 'string') return res;
  let img: HTMLImageElement;
  try {
    img = new Image();
    img.src = 'data:image/jpeg;base64,' + res;
    await img.decode();
  } catch {
    return { error: 'failed' };
  }

  const bw = Math.round(box.w * k),
    bh = Math.round(box.h * k);
  const [pc, pctx] = newCanvas(bw, bh);
  pctx.imageSmoothingQuality = 'high';
  pctx.drawImage(img, 0, 0, bw, bh);
  fadeEdges(pctx, bw, bh, Math.round(Math.min(bw, bh) * 0.06), {
    left: box.x > 0,
    top: box.y > 0,
    right: box.x + box.w < W,
    bottom: box.y + box.h < H,
  });
  const [out, octx] = newCanvas(Math.round(W * k), Math.round(H * k));
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(src, 0, 0, out.width, out.height);
  octx.drawImage(pc, Math.round(box.x * k), Math.round(box.y * k));
  return { src: out, k, score: measureFace(out, scaleMarkers(markers, k)) };
}

/** Fade the sides that lie inside the photo, so the enhanced part has no visible border. */
function fadeEdges(ctx: CanvasRenderingContext2D, w: number, h: number, f: number, side: { left: boolean; top: boolean; right: boolean; bottom: boolean }) {
  ctx.globalCompositeOperation = 'destination-out';
  const strip = (x0: number, y0: number, x1: number, y1: number, rx: number, ry: number, rw: number, rh: number) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(rx, ry, rw, rh);
  };
  if (side.left) strip(0, 0, f, 0, 0, 0, f, h);
  if (side.right) strip(w, 0, w - f, 0, w - f, 0, f, h);
  if (side.top) strip(0, 0, 0, f, 0, 0, w, f);
  if (side.bottom) strip(0, h, 0, h - f, 0, h - f, w, f);
  ctx.globalCompositeOperation = 'source-over';
}

/** Which message fits an error text from the Space. Hugging Face words its GPU limit errors around "quota". */
export const spaceError = (msg: string): EnhanceError => (/quota|exceeded/i.test(msg) ? 'quota' : /queue is full|no gpu|gpu.*(available|timeout)|starting|building|sleeping/i.test(msg) ? 'waking' : 'failed');

/** Read Gradio's event stream: the result of `event: complete`, or the message of `event: error`. */
export function readEvents(text: string): { data: unknown } | { error: string } | null {
  for (const block of text.split(/\r?\n\r?\n/)) {
    const event = /^event: *(.*)$/m.exec(block)?.[1]?.trim();
    const data = /^data: *(.*)$/m.exec(block)?.[1] ?? '';
    if (event === 'error') return { error: data };
    if (event === 'complete') {
      try {
        return { data: JSON.parse(data) };
      } catch {
        return { error: 'bad reply' };
      }
    }
  }
  return null;
}

/** One call to the Space's `enhance` function. Straight from the browser, so each visitor uses their own free GPU time. */
async function callSpace(data: unknown[], signal: AbortSignal): Promise<string | { error: EnhanceError }> {
  const api = URL_ + '/gradio_api/call/enhance';
  const s = AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]);
  try {
    const post = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data }), signal: s });
    if (!post.ok) {
      const body = await post.text().catch(() => '');
      console.warn('AI enhance refused:', post.status, body.slice(0, 200));
      return { error: post.status >= 502 && post.status <= 504 ? 'waking' : post.status === 429 ? 'quota' : spaceError(body) };
    }
    const { event_id } = (await post.json()) as { event_id: string };
    // The stream ends by itself after the result or an error.
    const got = readEvents(await (await fetch(`${api}/${encodeURIComponent(event_id)}`, { signal: s })).text());
    if (got && 'data' in got && Array.isArray(got.data) && typeof got.data[0] === 'string') return got.data[0];
    const msg = got && 'error' in got ? got.error : 'no result';
    console.warn('AI enhance failed:', msg);
    return { error: spaceError(msg) };
  } catch (e) {
    if (!signal.aborted) console.warn('AI enhance request failed:', e);
    // A sleeping or restarting Space answers without CORS headers, which looks like a network error.
    return { error: navigator.onLine ? 'waking' : 'network' };
  }
}

const scaleMarkers = (m: Markers, k: number): Markers => {
  const p = (q: { x: number; y: number }) => ({ x: q.x * k, y: q.y * k });
  return { ...m, crown: p(m.crown), eyes: p(m.eyes), chin: p(m.chin) };
};
const scaleFraming = (f: Framing, k: number): Framing => ({ ...f, c: { x: f.c.x * k, y: f.c.y * k }, s: f.s / k });

/** Brush edits at another photo size (nearest is enough: dabs are soft). */
export function scaleTouch(t: Float32Array, w: number, h: number, W: number, H: number): Float32Array {
  if (w === W && h === H) return t;
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const sy = Math.min(h - 1, Math.floor(((y + 0.5) * h) / H)) * w;
    for (let x = 0; x < W; x++) out[y * W + x] = t[sy + Math.min(w - 1, Math.floor(((x + 0.5) * w) / W))];
  }
  return out;
}

/** Show the enhanced photo (`on`) or the uploaded one, keeping the framing, markers and brush edits in place. */
export function showEnhanced(s: AppState, on: boolean): Partial<AppState> {
  const a = s.aiEnhance;
  if (!s.photo || !a.result || !a.base || a.on === on) return { aiEnhance: { ...a, on: on && !!a.result } };
  const k = on ? a.result.k : 1 / a.result.k;
  const from = s.photo.src;
  const src = on ? a.result.src : a.base.src;
  return {
    photo: { ...s.photo, src },
    markers: s.markers && scaleMarkers(s.markers, k),
    framing: s.framing && scaleFraming(s.framing, k),
    touch: s.touch && scaleTouch(s.touch, from.width, from.height, src.width, src.height),
    // The classic sharpening is for the soft upload; on top of the enhanced photo it is too much.
    enhance: on ? { ...s.enhance, on: false, score: a.result.score } : { ...s.enhance, on: a.base.sharpen, score: a.base.score },
    aiEnhance: { ...a, on },
  };
}
