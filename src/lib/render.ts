import { toOutput, toSource, type Framing, type Markers } from './geometry';
import { padJpeg, setJpegDpi, setPngDpi } from './dpi';
import { MEASURE_HEAD_PX, sharpen } from './enhance';
import { postureMove, turnedFace, type FacePt, type Room } from './posture';
import { MAKEUP_KEYS, POSTURE_KEYS, SHAPE_KEYS, SKIN_KEYS, MESH_POINTS, anyOn, retouchColour, shapeShift, stillEdges, warp, type Retouch } from './retouch';

export interface RenderInput {
  src: HTMLCanvasElement; // working copy of the photo
  /** The uploaded photo, for the "Original" view when `src` is the enhanced copy. */
  uploaded?: HTMLCanvasElement | null;
  cut: HTMLCanvasElement | null; // person on transparent background (when replacing), with the AI outfit on, if any
  framing: Framing;
  bg: string | null; // replacement colour, or null to keep the original background
  retouch: Retouch;
  /** Face mesh, 0..1 of `src`: needed for every retouch tool but brightness and contrast. */
  face?: FacePt[] | null;
  /** Where the skin is (src/lib/useSkinMap.ts), stretched over the whole of `src`. */
  skinMap?: HTMLCanvasElement | null;
  /** Head markers in source pixels: the size of the head sets the sharpening radius. */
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
  const face = !original && r.face && r.face.length >= MESH_POINTS;
  const shaped = face && anyOn(r.retouch, SHAPE_KEYS);
  const posed = face && anyOn(r.retouch, POSTURE_KEYS);
  if (!shaped && !posed) {
    paint(ctx, W, H, r, original);
    if (!original) brightnessContrast(ctx, W, H, r.retouch);
    return;
  }
  // Moving pixels softens them, so small photos are painted at twice the size first.
  // Larger ones have pixels to spare, and twice their size would make the sliders lag.
  const k = W * H <= 300_000 ? 2 : 1;
  const w = W * k,
    h = H * k;
  const { framing: f } = r;
  const scaled = { ...r, framing: { ...f, s: f.s * k } };
  // Levelling the shoulders brings in a little of the photo from outside the frame.
  const pad = posed ? Math.ceil(Math.max(w, h) * 0.15) : 0;
  const [big, bctx] = newCanvas(w + 2 * pad, h + 2 * pad);
  paint(bctx, big.width, big.height, scaled, false);
  let px: Uint8ClampedArray = bctx.getImageData(0, 0, big.width, big.height).data;
  let pts = outputFace(scaled, w, h)!;
  if (posed) {
    const move = postureMove(pts, r.retouch, roomAround(scaled, w, h)) ?? (() => [0, 0] as [number, number]);
    // straight to the final size, unless the face shape still has to change
    px = warp(px, big.width, big.height, shaped ? w : W, shaped ? h : H, move, null, pad);
    pts = turnedFace(pts, r.retouch.turn);
  }
  if (shaped) {
    const slims = r.retouch.slim || r.retouch.jaw;
    const still = slims ? stillEdges(px, w, h, { pts, skin: skinAt(scaled, w, h) }, r.retouch) : null;
    const shift = shapeShift(pts, r.retouch) ?? (() => [0, 0] as [number, number]);
    px = warp(px, w, h, W, H, shift, still);
  }
  ctx.putImageData(new ImageData(new Uint8ClampedArray(px), W, H), 0, 0);
  brightnessContrast(ctx, W, H, r.retouch);
}

/** The face mesh in output pixels. Depth is scaled like the rest. */
const outputFace = (r: RenderInput, W: number, H: number): FacePt[] | null =>
  r.face?.map((p) => ({ ...toOutput(r.framing, W, H, { x: p.x * r.src.width, y: p.y * r.src.height }), z: p.z == null ? undefined : p.z * r.src.width * r.framing.s })) ?? null;

/** How far the photo reaches beyond a point of the output, in output pixels. */
function roomAround(r: RenderInput, W: number, H: number): Room {
  const { framing: f, src } = r;
  const cos = Math.cos(f.rot) / f.s;
  const at = (x: number, y: number) => toSource(f, W, H, { x, y });
  return {
    down: (x, y) => (src.height - 1.5 - at(x, y).y) / cos,
    left: (x, y) => (at(x, y).x - 1.5) / cos,
    right: (x, y) => (src.width - 1.5 - at(x, y).x) / cos,
  };
}

/** From here on, draw in source pixels. */
function place(c: CanvasRenderingContext2D, f: Framing, W: number, H: number) {
  c.translate(W / 2, H / 2);
  c.scale(f.s, f.s);
  c.rotate(-f.rot);
  c.translate(-f.c.x, -f.c.y);
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = 'high';
}

/** The skin map in output pixels (0..1), or null when there is none. */
function skinAt(r: RenderInput, W: number, H: number): Float32Array | null {
  if (!r.skinMap) return null;
  const ctx = newCanvas(W, H)[1];
  place(ctx, r.framing, W, H);
  ctx.drawImage(r.skinMap, 0, 0, r.src.width, r.src.height);
  const a = ctx.getImageData(0, 0, W, H).data;
  return Float32Array.from({ length: W * H }, (_, i) => a[i * 4 + 3] / 255);
}

/** The photo with its background, outfit, light, sharpening, skin and makeup, before any shape change. */
function paint(ctx: CanvasRenderingContext2D, W: number, H: number, r: RenderInput, original: boolean) {
  const { framing: f } = r;
  const replace = !original && r.bg && r.cut;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = replace ? r.bg! : '#ffffff';
  ctx.fillRect(0, 0, W, H);
  place(ctx, f, W, H);
  const lit = original ? null : r.light;
  if (original && r.uploaded) ctx.drawImage(r.uploaded, 0, 0, r.src.width, r.src.height);
  else ctx.drawImage(replace ? (lit?.cut ?? r.cut!) : (lit?.src ?? r.src), 0, 0);
  if (!original && !replace && r.outfitLayer) ctx.drawImage(r.outfitLayer, 0, 0);
  ctx.restore();
  if (original) return;
  if (r.sharpen && r.sharpen > 0) {
    const head = r.markers ? { crown: toOutput(f, W, H, r.markers.crown), chin: toOutput(f, W, H, r.markers.chin) } : null;
    // radius follows the face size in this render, so the preview matches the export
    const u = head ? Math.hypot(head.chin.x - head.crown.x, head.chin.y - head.crown.y) : H * 0.68;
    const img = ctx.getImageData(0, 0, W, H);
    sharpen(img, r.sharpen, u / MEASURE_HEAD_PX);
    ctx.putImageData(img, 0, 0);
  }
  const pts = outputFace(r, W, H);
  if (!pts || !(anyOn(r.retouch, SKIN_KEYS) || anyOn(r.retouch, MAKEUP_KEYS))) return;
  const skin = skinAt(r, W, H);
  const img = ctx.getImageData(0, 0, W, H);
  retouchColour(img.data, W, H, { pts, skin }, r.retouch);
  ctx.putImageData(img, 0, 0);
}

function brightnessContrast(ctx: CanvasRenderingContext2D, W: number, H: number, a: Retouch) {
  if (!a.brightness && !a.contrast) return;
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
