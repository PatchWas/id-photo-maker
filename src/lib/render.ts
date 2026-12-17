import type { Framing } from './geometry';
import { setJpegDpi, setPngDpi } from './dpi';

export interface Adjust {
  enabled: boolean;
  brightness: number; // -50..50
  contrast: number; // -50..50
}

export interface RenderInput {
  src: HTMLCanvasElement; // working copy of the photo
  cut: HTMLCanvasElement | null; // person on transparent background (when replacing)
  framing: Framing;
  bg: string | null; // replacement colour, or null to keep the original background
  adjust: Adjust;
}

/** Draw the ID photo at W×H output pixels. */
export function renderPhoto(ctx: CanvasRenderingContext2D, W: number, H: number, r: RenderInput, original = false) {
  const { framing: f } = r;
  const replace = !original && r.bg && r.cut;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = replace ? r.bg! : '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.translate(W / 2, H / 2);
  ctx.scale(f.s, f.s);
  ctx.rotate(-f.rot);
  ctx.translate(-f.c.x, -f.c.y);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(replace ? r.cut! : r.src, 0, 0);
  ctx.restore();
  if (!original && r.adjust.enabled && (r.adjust.brightness || r.adjust.contrast)) applyAdjust(ctx, W, H, r.adjust);
}

function applyAdjust(ctx: CanvasRenderingContext2D, W: number, H: number, a: Adjust) {
  const id = ctx.getImageData(0, 0, W, H);
  const b = a.brightness * 2.55 * 0.6;
  const c = 1 + a.contrast / 100;
  const d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    for (let k = 0; k < 3; k++) {
      const v = (d[i + k] - 128) * c + 128 + b;
      d[i + k] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  }
  ctx.putImageData(id, 0, 0);
}

export function newCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

export type Format = 'png' | 'jpeg';

const toBlob = (c: HTMLCanvasElement, type: string, q?: number) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Encoding failed'))), type, q));

/**
 * Encode with DPI metadata. For JPEG with a size limit, lower the quality
 * step by step until the file fits (or quality hits 0.5).
 */
export async function encode(c: HTMLCanvasElement, fmt: Format, dpi: number, maxKb: number | null): Promise<{ bytes: Uint8Array; quality?: number }> {
  if (fmt === 'png') {
    const raw = new Uint8Array(await (await toBlob(c, 'image/png')).arrayBuffer());
    return { bytes: setPngDpi(raw, dpi) };
  }
  let q = 0.95;
  for (;;) {
    const raw = new Uint8Array(await (await toBlob(c, 'image/jpeg', q)).arrayBuffer());
    const bytes = setJpegDpi(raw, dpi);
    if (!maxKb || bytes.length <= maxKb * 1024 || q <= 0.5) return { bytes, quality: q };
    q = Math.round((q - 0.05) * 100) / 100;
  }
}
