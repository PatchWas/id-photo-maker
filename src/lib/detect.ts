// On-device face landmarks + person segmentation with MediaPipe Tasks Vision.
// Everything runs in the browser; the photo is never sent anywhere. Detection results
// are used only to guide and validate the photo: they are not stored or uploaded, and
// there is no face recognition of any kind.
//
// The models run in a Web Worker (detect.worker.ts) so the UI does not freeze. If the
// worker cannot start (old browser, strict host), they run on the main thread instead.
//
// Where the library and models come from:
//   local build (Vercel/Netlify/Pages): ./mediapipe/ in the site itself (`npm run fetch-models`)
//   artifact build:                     the jsDelivr CDN and Google's model bucket. If the host blocks
//                                       those, detect() returns null and the app uses manual markers.

import type { Markers, Pt } from './geometry';
import type { FacePt } from './posture';
import { crownFromMask, type Mask } from './mask';
import { assessFace, poseFromMatrix, type FaceQuality } from './faceQuality';
import { createTools, runTools, type RawDetection, type VisionConfig } from './vision';

declare const __AI_MODE__: 'local' | 'cdn';
declare const __MP_CDN__: string;

const LOCAL = './mediapipe';
const WASM_BASE = __AI_MODE__ === 'local' ? `${LOCAL}/wasm` : `${__MP_CDN__}/wasm`;
const FACE_MODEL =
  __AI_MODE__ === 'local'
    ? `${LOCAL}/face_landmarker.task`
    : 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const SEG_MODEL =
  __AI_MODE__ === 'local'
    ? `${LOCAL}/selfie_segmenter.tflite`
    : 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';

/** Absolute URLs, because the worker resolves relative paths against its own script URL. */
function config(useModule: boolean): VisionConfig {
  const abs = (u: string) => new URL(u, document.baseURI).href;
  return { wasmBase: abs(WASM_BASE), faceModel: abs(FACE_MODEL), segModel: abs(SEG_MODEL), useModule };
}

interface Runner {
  where: 'worker' | 'main';
  run(canvas: HTMLCanvasElement): Promise<RawDetection>;
}

let runnerPromise: Promise<Runner | null> | null = null;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}

async function workerRunner(): Promise<Runner> {
  const worker = new Worker(new URL('./detect.worker.ts', import.meta.url), { type: 'module' });
  const pending = new Map<number, { ok: (r: RawDetection) => void; fail: (e: Error) => void }>();
  let next = 1;
  await new Promise<void>((resolve, reject) => {
    worker.onerror = (e) => reject(new Error(e.message || 'worker error'));
    worker.onmessage = (e) => {
      if (e.data?.type === 'ready') (e.data.ok ? resolve() : reject(new Error(e.data.error)));
    };
    worker.postMessage({ type: 'init', cfg: config(true) });
  }).catch((e) => {
    worker.terminate();
    throw e;
  });
  worker.onerror = null;
  worker.onmessage = (e) => {
    const m = e.data;
    if (m?.type !== 'result') return;
    const p = pending.get(m.id);
    pending.delete(m.id);
    if (!p) return;
    if (m.error) p.fail(new Error(m.error));
    else p.ok(m.raw as RawDetection);
  };
  return {
    where: 'worker',
    async run(canvas) {
      const image = await createImageBitmap(canvas);
      const id = next++;
      return new Promise<RawDetection>((ok, fail) => {
        pending.set(id, { ok, fail });
        worker.postMessage({ type: 'detect', id, image }, [image]);
      });
    },
  };
}

async function mainRunner(): Promise<Runner> {
  const tools = await createTools(config(false));
  return { where: 'main', run: async (canvas) => runTools(tools, canvas) };
}

async function create(): Promise<Runner | null> {
  if (typeof Worker !== 'undefined' && typeof createImageBitmap === 'function') {
    try {
      return await withTimeout(workerRunner(), 30000);
    } catch (e) {
      console.warn('Face tools could not start in a Web Worker, using the main thread:', e);
    }
  }
  try {
    return await withTimeout(mainRunner(), 30000);
  } catch (e) {
    console.warn('On-device face tools unavailable:', e);
    return null;
  }
}

/** Start loading early (e.g. when the user reaches the upload step). Resolves to null if the models cannot load. */
export function preloadTools(): Promise<Runner | null> {
  runnerPromise ??= create();
  return runnerPromise;
}

export interface Detection {
  markers: Markers | null;
  faces: number;
  mask: Mask | null;
  quality: FaceQuality | null;
  /** Face mesh of the largest face, 0..1 of the photo's width and height (z: of its width). */
  face: FacePt[] | null;
}

// Face mesh indices
const FOREHEAD = 10,
  CHIN = 152,
  EYE_R_OUT = 33,
  EYE_L_OUT = 263,
  IRIS_R = 468,
  IRIS_L = 473,
  CHEEK_R = 234,
  CHEEK_L = 454,
  JAW_R = 172, // image left
  JAW_L = 397;

/** Returns null when the tools could not load at all. */
export async function detect(canvas: HTMLCanvasElement): Promise<Detection | null> {
  const runner = await preloadTools();
  if (!runner) return null;
  const W = canvas.width,
    H = canvas.height;

  let raw: RawDetection;
  try {
    raw = await runner.run(canvas);
  } catch (e) {
    console.warn('Detection failed', e);
    return null;
  }
  let mask: Mask | null = raw.mask ? { ...raw.mask, method: 'ai' } : null;
  if (!raw.face) return { markers: null, faces: 0, mask: orient(mask, null), quality: null, face: null };

  const lm = raw.face.landmarks;
  const P = (i: number): Pt => ({ x: lm[i].x * W, y: lm[i].y * H });

  const er = lm.length > IRIS_L ? P(IRIS_R) : P(EYE_R_OUT);
  const el = lm.length > IRIS_L ? P(IRIS_L) : P(EYE_L_OUT);
  const eyes = { x: (er.x + el.x) / 2, y: (er.y + el.y) / 2 };
  // er is the subject's right eye (image left), so el - er points left-to-right in the image.
  const roll = Math.atan2(el.y - er.y, el.x - er.x);
  const chin = P(CHIN);
  const forehead = P(FOREHEAD);
  const faceW = Math.hypot(P(CHEEK_L).x - P(CHEEK_R).x, P(CHEEK_L).y - P(CHEEK_R).y);

  mask = orient(mask, eyes, W, H);

  // Crown: top of the head from the person mask; else estimate above the forehead landmark.
  const faceLen = chin.y - forehead.y;
  let crownY = forehead.y - faceLen * 0.32; // estimate (TODO: tune on real photos)
  if (mask) {
    const y = crownFromMask(mask, W, H, forehead.x, faceW * 0.2, forehead.y);
    if (y !== null && y < forehead.y && y > forehead.y - faceLen) crownY = y;
  }
  const crown = { x: forehead.x + (crownY - forehead.y) * Math.tan(-roll), y: crownY };
  const pose = raw.face.matrix ? poseFromMatrix(raw.face.matrix) : null;
  const quality = assessFace(pose, raw.face.blend);
  // Jaw corners in head units relative to the chin (see Markers.jaw)
  const ex = { x: Math.cos(roll), y: Math.sin(roll) },
    ey = { x: -Math.sin(roll), y: Math.cos(roll) };
  const d = (chin.x - eyes.x) * ey.x + (chin.y - eyes.y) * ey.y;
  const rel = (p: Pt): Pt => ({ x: ((p.x - chin.x) * ex.x + (p.y - chin.y) * ex.y) / d, y: ((p.x - chin.x) * ey.x + (p.y - chin.y) * ey.y) / d });
  const jaw = d > 4 ? { l: rel(P(JAW_R)), r: rel(P(JAW_L)) } : undefined;
  return { markers: { crown, eyes, chin, roll, jaw }, faces: raw.faceCount, mask, quality, face: lm.map(({ x, y, z }) => ({ x, y, z })) };
}

/** Make sure 1 = person: if the face centre reads as background, flip the mask. */
function orient(mask: Mask | null, face: Pt | null, W = 1, H = 1): Mask | null {
  if (!mask) return null;
  const at = (x: number, y: number) =>
    mask.data[Math.min(mask.h - 1, Math.floor(y * mask.h)) * mask.w + Math.min(mask.w - 1, Math.floor(x * mask.w))];
  const inside = face ? at(face.x / W, face.y / H) : at(0.5, 0.45);
  const corner = (at(0.02, 0.02) + at(0.98, 0.02)) / 2;
  if (inside < corner) for (let i = 0; i < mask.data.length; i++) mask.data[i] = 1 - mask.data[i];
  return mask;
}
