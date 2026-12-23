import { toOutput, type Framing, type Markers } from './geometry';
import { padJpeg, setJpegDpi, setPngDpi } from './dpi';
import { MEASURE_HEAD_PX, sharpen } from './enhance';

export interface Adjust {
  enabled: boolean;
  brightness: number; // -50..50
  contrast: number; // -50..50
  smooth: number; // 0..100 light skin smoothing (0 = off)
}

export interface RenderInput {
  src: HTMLCanvasElement; // working copy of the photo
  /** The uploaded photo, for the "Original" view when `src` is the enhanced copy. */
  uploaded?: HTMLCanvasElement | null;
  cut: HTMLCanvasElement | null; // person on transparent background (when replacing), with the AI outfit on, if any
  framing: Framing;
  bg: string | null; // replacement colour, or null to keep the original background
  adjust: Adjust;
  /** Head markers in source pixels: needed for skin smoothing. */
  markers?: Markers | null;
  /** AI outfit layer at the working photo's size (src/lib/aiOutfit.ts), drawn over the photo when the original background is kept. */
  outfitLayer?: HTMLCanvasElement | null;
  /** Sharpening strength 0..100 (0 = off). */
  sharpen?: number;
  /** Studio light (src/lib/useStudioLight.ts): relit copies of `src` / `cut` to draw instead. */
  light?: { src: HTMLCanvasElement | null; cut: HTMLCanvasElement | null } | null;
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
  const lit = original ? null : r.light;
  if (original && r.uploaded) ctx.drawImage(r.uploaded, 0, 0, r.src.width, r.src.height);
  else ctx.drawImage(replace ? (lit?.cut ?? r.cut!) : (lit?.src ?? r.src), 0, 0);
  if (!original && !replace && r.outfitLayer) ctx.drawImage(r.outfitLayer, 0, 0);
  ctx.restore();
  if (original) return;
  const head = r.markers ? { crown: toOutput(f, W, H, r.markers.crown), chin: toOutput(f, W, H, r.markers.chin) } : null;
  if (r.sharpen && r.sharpen > 0) {
    // radius follows the face size in this render, so the preview matches the export
    const u = head ? Math.hypot(head.chin.x - head.crown.x, head.chin.y - head.crown.y) : H * 0.68;
    const img = ctx.getImageData(0, 0, W, H);
    sharpen(img, r.sharpen, u / MEASURE_HEAD_PX);
    ctx.putImageData(img, 0, 0);
  }
  if (head && r.adjust.enabled && r.adjust.smooth > 0) smoothSkin(ctx, W, H, head, r.adjust.smooth);
  if (r.adjust.enabled && (r.adjust.brightness || r.adjust.contrast)) applyAdjust(ctx, W, H, r.adjust);
}

/** True when any retouch or adjustment changes the pixels. */
export const adjustActive = (a: Adjust) => a.enabled && (a.brightness !== 0 || a.contrast !== 0 || a.smooth > 0);

/**
 * Light, edge-preserving smoothing inside the face oval: blend towards a blurred copy
 * only where the blurred pixel is close to the original (so eyes, brows and lips stay sharp).
 */
function smoothSkin(ctx: CanvasRenderingContext2D, W: number, H: number, head: { crown: { x: number; y: number }; chin: { x: number; y: number } }, amount: number) {
  const u = Math.hypot(head.chin.x - head.crown.x, head.chin.y - head.crown.y);
  if (u < 8) return;
  const cx = (head.crown.x + head.chin.x) / 2,
    cy = (head.crown.y + head.chin.y) / 2 + u * 0.04;
  const rx = u * 0.36,
    ry = u * 0.5;
  const x0 = Math.max(0, Math.floor(cx - rx * 1.2)),
    y0 = Math.max(0, Math.floor(cy - ry * 1.2));
  const x1 = Math.min(W, Math.ceil(cx + rx * 1.2)),
    y1 = Math.min(H, Math.ceil(cy + ry * 1.2));
  const bw = x1 - x0,
    bh = y1 - y0;
  if (bw < 4 || bh < 4) return;
  // blur by down- and up-scaling (works everywhere, unlike ctx.filter)
  const k = Math.max(2, Math.round(u / 45));
  const [small, sctx] = newCanvas(Math.max(1, Math.round(bw / k)), Math.max(1, Math.round(bh / k)));
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(ctx.canvas, x0, y0, bw, bh, 0, 0, small.width, small.height);
  const bctx = newCanvas(bw, bh)[1];
  bctx.imageSmoothingQuality = 'high';
  bctx.drawImage(small, 0, 0, bw, bh);
  const blur = bctx.getImageData(0, 0, bw, bh).data;
  const img = ctx.getImageData(x0, y0, bw, bh);
  const d = img.data;
  const s = Math.min(1, amount / 100) * 0.85;
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const ex = (x0 + x - cx) / rx,
        ey = (y0 + y - cy) / ry;
      const m = Math.min(1, Math.max(0, (1.1 - (ex * ex + ey * ey)) / 0.3));
      if (m <= 0) continue;
      const i = (y * bw + x) * 4;
      const diff = Math.abs(blur[i] - d[i]) + Math.abs(blur[i + 1] - d[i + 1]) + Math.abs(blur[i + 2] - d[i + 2]);
      const w = s * m * Math.exp(-(diff * diff) / 1800);
      d[i] += (blur[i] - d[i]) * w;
      d[i + 1] += (blur[i + 1] - d[i + 1]) * w;
      d[i + 2] += (blur[i + 2] - d[i + 2]) * w;
    }
  }
  ctx.putImageData(img, x0, y0);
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
export async function encode(c: HTMLCanvasElement, fmt: Format, dpi: number, maxKb: number | null, minKb?: number | null): Promise<{ bytes: Uint8Array; quality?: number }> {
  if (fmt === 'png') {
    const raw = new Uint8Array(await (await toBlob(c, 'image/png')).arrayBuffer());
    return { bytes: setPngDpi(raw, dpi) };
  }
  let q = 0.95;
  for (;;) {
    const raw = new Uint8Array(await (await toBlob(c, 'image/jpeg', q)).arrayBuffer());
    const bytes = setJpegDpi(raw, dpi);
    if (!maxKb || bytes.length <= maxKb * 1024 || q <= 0.5) {
      // Some upload forms also want a minimum size: pad with a JPEG comment (the picture is unchanged).
      return { bytes: minKb ? padJpeg(bytes, minKb * 1024) : bytes, quality: q };
    }
    q = Math.round((q - 0.05) * 100) / 100;
  }
}
