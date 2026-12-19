// Hair, background and clothes chances for the AI outfit, from MediaPipe's multi-class selfie
// segmenter (Apache-2.0). They tell the outfit where long hair falls in front of the body (it
// is tucked behind the new clothes) and where the background is beside the person. Loaded only
// when an AI outfit is picked; runs on this device like the other models.
import type { ImageSegmenter } from '@mediapipe/tasks-vision';

declare const __AI_MODE__: 'local' | 'cdn';

const WASM = './mediapipe/wasm';
const MODEL = './mediapipe/selfie_multiclass_256x256.tflite';
// classes: 0 background, 1 hair, 2 body skin, 3 face skin, 4 clothes, 5 others
const BACKGROUND = 0,
  HAIR = 1,
  CLOTHES = 4;

export interface Parsing {
  w: number;
  h: number;
  hair: Float32Array;
  background: Float32Array;
  clothes: Float32Array;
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
    const out = { w: m[HAIR].width, h: m[HAIR].height, hair: new Float32Array(m[HAIR].getAsFloat32Array()), background: new Float32Array(m[BACKGROUND].getAsFloat32Array()), clothes: new Float32Array(m[CLOTHES].getAsFloat32Array()) };
    res.close();
    return out;
  } catch (e) {
    console.warn('Hair finder failed', e);
    return null;
  }
}
