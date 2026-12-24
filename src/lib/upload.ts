// Turning a picked file or camera frame into a working photo, then finding the face
// and the background. Everything runs on the device.
import type { AppState, Photo } from '../state';
import { detect, preloadTools } from './detect';
import { edgeMask, type Mask } from './mask';
import { guessMarkers } from './geometry';
import { insideFrame } from './photoFrame';
import { newCanvas } from './render';
import { t } from '../i18n';
import { measureFace, suggestAmount } from './enhance';
import { matte } from './birefnet';

const MAX_SIDE = 1600;

export function isImageFile(file: File) {
  return file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name);
}

export async function loadImage(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url; // browsers apply EXIF orientation when drawing <img>
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/**
 * Largest full-size copy we keep, in pixels. iPhone Safari can't make a canvas over
 * 16.7 million pixels (a 48 MP photo is 48 million), and big canvases use a lot of memory
 * on phones. 16 MP is still far more than any ID photo or print sheet needs.
 */
const MAX_FULL_PIXELS = 16_000_000;

/** Where the picture sits inside a plain border (screenshot, photo of a screen), in source pixels. */
function findPicture(source: CanvasImageSource, sw: number, sh: number) {
  const k = Math.min(1, 500 / Math.max(sw, sh));
  const [c, ctx] = newCanvas(Math.max(1, Math.round(sw * k)), Math.max(1, Math.round(sh * k)));
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, c.width, c.height);
  const b = insideFrame(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
  return b && { x: Math.round(b.x / k), y: Math.round(b.y / k), w: Math.round(b.w / k), h: Math.round(b.h / k) };
}

/** `trimFrame`: leave out a plain border around the picture (not for "do not crop" presets). */
export function toPhoto(source: CanvasImageSource, fullW: number, fullH: number, name: string, trimFrame = false): Photo {
  const box = trimFrame ? findPicture(source, fullW, fullH) : null;
  const { x, y, w: sw, h: sh } = box ?? { x: 0, y: 0, w: fullW, h: fullH };
  const f = Math.min(1, Math.sqrt(MAX_FULL_PIXELS / (sw * sh)));
  const w = Math.max(1, Math.floor(sw * f));
  const h = Math.max(1, Math.floor(sh * f));
  const [full, fctx] = newCanvas(w, h);
  fctx.imageSmoothingQuality = 'high';
  fctx.drawImage(source, x, y, sw, sh, 0, 0, w, h);
  const k = Math.min(1, MAX_SIDE / Math.max(w, h));
  const [src, sctx] = newCanvas(Math.round(w * k), Math.round(h * k));
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(full, 0, 0, src.width, src.height);
  return { src, full, name, trimmed: !!box };
}

/** Background mask from the plain wall around the person (used when the AI model is unavailable). */
export function plainWallMask(src: HTMLCanvasElement, tolerance: number) {
  const k = Math.min(1, 480 / Math.max(src.width, src.height));
  const [c, ctx] = newCanvas(Math.round(src.width * k), Math.round(src.height * k));
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return edgeMask(ctx.getImageData(0, 0, c.width, c.height), tolerance);
}

/**
 * Person mask for a photo that wears a new outfit, made with the same method as the mask of the
 * photo itself (`like`), so both cut-outs look alike. The new clothes have their own outline, so
 * the first mask doesn't fit them.
 */
export async function personMask(src: HTMLCanvasElement, like: Mask | null, tolerance: number): Promise<Mask> {
  const hq = like?.method === 'birefnet' ? await matte(src) : null;
  if (hq) return hq;
  const soft = like?.method === 'edge' ? null : (await detect(src))?.mask;
  return soft ?? plainWallMask(src, tolerance);
}

/** Find the face and the background. `progress` gets stage targets between 0 and 1. */
export async function analyse(
  photo: Photo,
  tolerance: number,
  progress: (p: number, download?: { loaded: number; total: number }) => void,
): Promise<Partial<AppState>> {
  progress(0.2);
  const tools = await preloadTools();
  progress(0.75);
  // let the progress popup paint before the heavy, blocking model run
  await new Promise((r) => setTimeout(r, 30));
  const det = tools ? await detect(photo.src) : null;
  progress(0.95);
  let note: string | null = null;
  if (!det) note = t.aiUnavailable;
  else if (!det.markers) note = t.noFace;
  else if (det.faces > 1) note = t.multipleFaces;
  else if (det.quality?.issues.some((i) => i === 'turned' || i === 'tilted')) note = t.faceCameraRetake;
  const markers = det?.markers ?? guessMarkers(photo.src.width, photo.src.height);
  // Background: BiRefNet where the device can run it (the model downloads once, the first
  // time), else the MediaPipe person mask, else the plain wall.
  const hq = await matte(photo.src, (loaded, total) => progress(0.95, { loaded, total }));
  const mask = hq ?? det?.mask ?? plainWallMask(photo.src, tolerance);
  // How soft the face looks at the size it will be printed. Only measured on a detected face.
  const score = det?.markers ? measureFace(photo.src, det.markers) : null;
  return {
    photo,
    markers,
    markerSource: det?.markers ? 'auto' : 'guess',
    mask,
    note,
    ai: det ? 'ready' : 'unavailable',
    quality: det?.quality ?? null,
    face: det?.face ?? null,
    // on/off is decided by the caller, which knows whether the preset allows edits
    enhance: { on: false, amount: suggestAmount(score) || 50, score },
  };
}
