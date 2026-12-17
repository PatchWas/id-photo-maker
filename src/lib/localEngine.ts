// Optional "local engine": the HivisionIDPhotos API running on the user's OWN computer
// (see backend/README.md). Off by default. When the user turns it on, the photo is sent
// only to 127.0.0.1 / localhost, never to the internet: other addresses are refused here.
import type { Mask } from './mask';

export interface EngineSettings {
  enabled: boolean;
  /** Use BiRefNet (birefnet-v1-lite) for finer hair edges. Slower, needs ~8 GB RAM. */
  hq: boolean;
  url: string;
}

const KEY = 'idp.localEngine';
export const DEFAULT_ENGINE_URL = 'http://127.0.0.1:8080';
export const ENGINE_SETUP_URL = 'https://github.com/PatchWas/id-photo-maker/blob/main/backend/README.md';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** Only addresses on this computer are allowed, so the "no upload" promise holds. */
export function isLoopbackUrl(u: string): boolean {
  try {
    const url = new URL(u);
    return (url.protocol === 'http:' || url.protocol === 'https:') && LOOPBACK.has(url.hostname);
  } catch {
    return false;
  }
}

export function loadEngineSettings(): EngineSettings {
  const off: EngineSettings = { enabled: false, hq: false, url: DEFAULT_ENGINE_URL };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (s && typeof s === 'object') {
      const url = typeof s.url === 'string' && isLoopbackUrl(s.url) ? s.url : DEFAULT_ENGINE_URL;
      return { enabled: s.enabled === true, hq: s.hq === true, url };
    }
  } catch {
    /* storage unavailable */
  }
  return off;
}

export function saveEngineSettings(s: EngineSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

export interface EngineHealth {
  ok: boolean;
  /** Matting models whose weights are installed. */
  models: string[];
}

function base(url: string) {
  if (!isLoopbackUrl(url)) throw new Error('The local engine must run on this computer (127.0.0.1 or localhost).');
  return url.replace(/\/+$/, '');
}

export async function engineHealth(url: string, timeoutMs = 3000): Promise<EngineHealth> {
  try {
    const res = await fetch(`${base(url)}/health`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return { ok: false, models: [] };
    const j = await res.json();
    return { ok: j?.ok === true, models: Array.isArray(j?.models) ? j.models : [] };
  } catch {
    return { ok: false, models: [] };
  }
}

export const MODEL_STANDARD = 'hivision_modnet';
export const MODEL_HQ = 'birefnet-v1-lite';

/** Ask the local engine for a person cut-out and turn its alpha channel into a mask. */
export async function engineCutOut(url: string, photo: HTMLCanvasElement, hq: boolean): Promise<Mask> {
  const blob = await new Promise<Blob>((ok, fail) => photo.toBlob((b) => (b ? ok(b) : fail(new Error('encode failed'))), 'image/png'));
  const form = new FormData();
  form.append('input_image', blob, 'photo.png');
  form.append('human_matting_model', hq ? MODEL_HQ : MODEL_STANDARD);
  const res = await fetch(`${base(url)}/human_matting`, { method: 'POST', body: form, signal: AbortSignal.timeout(hq ? 120000 : 30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  if (!j?.status || typeof j.image_base64 !== 'string') throw new Error('no result');
  const src = j.image_base64.startsWith('data:') ? j.image_base64 : `data:image/png;base64,${j.image_base64}`;
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, c.width, c.height).data;
  const data = new Float32Array(c.width * c.height);
  for (let i = 0; i < data.length; i++) data[i] = px[i * 4 + 3] / 255;
  return { w: c.width, h: c.height, data, method: 'local' };
}
