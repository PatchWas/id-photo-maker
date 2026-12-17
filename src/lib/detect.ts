// On-device face landmarks + person segmentation with MediaPipe Tasks Vision.
// Everything runs in the browser; the photo is never sent anywhere.
//
// Where the library and models come from:
//   local build (Vercel/Netlify): ./mediapipe/ in the site itself (run `npm run fetch-models`)
//   artifact build:               the jsDelivr CDN and Google's model bucket. If the host blocks
//                                 those, detect() returns null and the app uses manual markers.

import type { Markers, Pt } from './geometry';
import { crownFromMask, type Mask } from './mask';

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

type Vision = typeof import('@mediapipe/tasks-vision');
interface Tools {
  face: import('@mediapipe/tasks-vision').FaceLandmarker;
  seg: import('@mediapipe/tasks-vision').ImageSegmenter | null;
}

let toolsPromise: Promise<Tools | null> | null = null;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}

async function create(): Promise<Tools | null> {
  try {
    const vision: Vision = await import('@mediapipe/tasks-vision');
    const fileset = await vision.FilesetResolver.forVisionTasks(WASM_BASE);
    const make = (delegate: 'GPU' | 'CPU') =>
      vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: FACE_MODEL, delegate },
        runningMode: 'IMAGE',
        numFaces: 3,
      });
    const face = await make('GPU').catch(() => make('CPU'));
    const seg = await vision.ImageSegmenter.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: SEG_MODEL, delegate: 'CPU' },
      runningMode: 'IMAGE',
      outputConfidenceMasks: true,
      outputCategoryMask: false,
    }).catch(() => null);
    return { face, seg };
  } catch (e) {
    console.warn('On-device face tools unavailable:', e);
    return null;
  }
}

/** Start loading early (e.g. when the user reaches the upload step). */
export function preloadTools(): Promise<Tools | null> {
  toolsPromise ??= withTimeout(create(), 30000).catch(() => null);
  return toolsPromise;
}

export interface Detection {
  markers: Markers | null;
  faces: number;
  mask: Mask | null;
}

// Face mesh indices
const FOREHEAD = 10,
  CHIN = 152,
  EYE_R_OUT = 33,
  EYE_L_OUT = 263,
  IRIS_R = 468,
  IRIS_L = 473,
  CHEEK_R = 234,
  CHEEK_L = 454;

/** Returns null when the tools could not load at all. */
export async function detect(canvas: HTMLCanvasElement): Promise<Detection | null> {
  const tools = await preloadTools();
  if (!tools) return null;
  const W = canvas.width,
    H = canvas.height;

  let mask: Mask | null = null;
  if (tools.seg) {
    try {
      const res = tools.seg.segment(canvas);
      const mm = res.confidenceMasks?.[0];
      if (mm) {
        const data = new Float32Array(mm.getAsFloat32Array());
        mask = { w: mm.width, h: mm.height, data, method: 'ai' };
        res.close();
      }
    } catch (e) {
      console.warn('Segmentation failed', e);
    }
  }

  const res = tools.face.detect(canvas);
  const faces = res.faceLandmarks ?? [];
  if (!faces.length) return { markers: null, faces: 0, mask: orient(mask, null) };

  // largest face
  const size = (f: { x: number; y: number }[]) => {
    const xs = f.map((p) => p.x),
      ys = f.map((p) => p.y);
    return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
  };
  const lm = faces.reduce((a, b) => (size(b) > size(a) ? b : a));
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
  return { markers: { crown, eyes, chin, roll }, faces: faces.length, mask };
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
