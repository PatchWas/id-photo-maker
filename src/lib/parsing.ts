// Hair, background and clothes chances for the AI outfit, from MediaPipe's multi-class selfie
// segmenter (Apache-2.0). They tell the outfit where hair falls over the clothes (it stays on
// top of the new outfit) and where the background is beside the person. Loaded only
// when an AI outfit is picked; runs on this device like the other models.
import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import { addSameColourHair, brighten } from './hairOnClothes';
import { newCanvas } from './render';

declare const __AI_MODE__: 'local' | 'cdn';

const WASM = './mediapipe/wasm';
const MODEL = './mediapipe/selfie_multiclass_256x256.tflite';
// classes: 0 background, 1 hair, 2 body skin, 3 face skin, 4 clothes, 5 others
const BACKGROUND = 0,
  HAIR = 1,
  BODY_SKIN = 2,
  FACE_SKIN = 3,
  CLOTHES = 4;

export interface Parsing {
  w: number;
  h: number;
  hair: Float32Array;
  background: Float32Array;
  clothes: Float32Array;
  /** Face only (not the neck). */
  face: Float32Array;
  /** Face, ears, neck and body skin. */
  skin: Float32Array;
}

let seg: Promise<ImageSegmenter | null> | null = null;

function load(): Promise<ImageSegmenter | null> {
  return (seg ??= (async () => {
    if (__AI_MODE__ !== 'local') return null;
    try {
      const vision = await import('@mediapipe/tasks-vision');
      const abs = (u: string) => new URL(u, document.baseURI).href;
      const fileset = await vision.FilesetResolver.forVisionTasks(abs(WASM));
      return await vision.ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: abs(MODEL), delegate: 'CPU' },
        runningMode: 'IMAGE',
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      });
    } catch (e) {
      console.warn('Hair finder could not load; AI outfits will cover hair over the shoulders.', e);
      return null;
    }
  })());
}

/** Biggest side for the extra looks at hair on clothes. The model itself works at 256×256. */
const LOOK_SIDE = 512;
/** Brightening for the extra looks (gamma; smaller is brighter). */
const LOOKS = [0.4, 0.25];

/**
 * Like `parse`, but also finds hair that lies on clothes of its own colour (black hair on a black
 * top), which the segmenter tends to call clothes. In a brightened copy the shine of the hair
 * and the edge of the cloth stand out, so it looks again at brightened copies of the photo.
 */
export async function parseWithHair(canvas: HTMLCanvasElement): Promise<Parsing | null> {
  const base = await parse(canvas);
  if (!base) return null;
  const k = Math.min(1, LOOK_SIDE / Math.max(canvas.width, canvas.height));
  const w = Math.max(1, Math.round(canvas.width * k)),
    h = Math.max(1, Math.round(canvas.height * k));
  const [c, ctx] = newCanvas(w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h);
  const looks: Parsing[] = [];
  for (const gamma of LOOKS) {
    ctx.putImageData(new ImageData(brighten(px.data, gamma), w, h), 0, 0);
    const p = await parse(c);
    if (p) looks.push(p);
  }
  return { ...base, hair: addSameColourHair(base, looks, { data: px.data, w, h }) };
}

/** Hair, background and clothes chances (0..1) at the segmenter's output size, or null if it can't run. */
export async function parse(canvas: HTMLCanvasElement): Promise<Parsing | null> {
  const s = await load();
  if (!s) return null;
  try {
    const res = s.segment(canvas);
    const m = res.confidenceMasks;
    if (!m || m.length <= CLOTHES) {
      res.close();
      return null;
    }
    const out = { w: m[HAIR].width, h: m[HAIR].height, hair: new Float32Array(m[HAIR].getAsFloat32Array()), background: new Float32Array(m[BACKGROUND].getAsFloat32Array()), clothes: new Float32Array(m[CLOTHES].getAsFloat32Array()), face: new Float32Array(m[FACE_SKIN].getAsFloat32Array()), skin: new Float32Array(m[FACE_SKIN].getAsFloat32Array()) };
    m[BODY_SKIN].getAsFloat32Array().forEach((v, i) => (out.skin[i] = Math.min(1, out.skin[i] + v)));
    res.close();
    return out;
  } catch (e) {
    console.warn('Hair finder failed', e);
    return null;
  }
}
