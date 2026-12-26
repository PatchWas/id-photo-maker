// MediaPipe Tasks Vision setup shared by the detection Web Worker and the
// main-thread fallback. Runs on the device only: the photo is never sent anywhere.
import type { FaceLandmarker, ImageSegmenter } from '@mediapipe/tasks-vision';

export interface VisionConfig {
  wasmBase: string;
  faceModel: string;
  segModel: string;
  /** Use the ES-module build of the WASM loader (needed inside a module Web Worker). */
  useModule: boolean;
}

export interface Tools {
  face: FaceLandmarker;
  seg: ImageSegmenter | null;
}

export interface RawFace {
  /** Normalised 0–1 landmark positions. z is the depth, on the same scale as x (smaller = closer). */
  landmarks: { x: number; y: number; z: number }[];
  /** 4×4 facial transformation matrix, column-major, or null. */
  matrix: number[] | null;
  /** Blendshape scores by name, or null. */
  blend: Record<string, number> | null;
}

export interface RawDetection {
  faceCount: number;
  /** The largest face, or null when none was found. */
  face: RawFace | null;
  mask: { w: number; h: number; data: Float32Array } | null;
}

export type Source = HTMLCanvasElement | ImageBitmap | OffscreenCanvas;

export async function createTools(cfg: VisionConfig): Promise<Tools> {
  const vision = await import('@mediapipe/tasks-vision');
  const fileset = await vision.FilesetResolver.forVisionTasks(cfg.wasmBase, cfg.useModule);
  // In a module Web Worker, MediaPipe loads its WASM loader with import(), which runs only once,
  // and clears self.ModuleFactory after creating a task. Without this, every task after the first
  // fails with "ModuleFactory not set" and the person segmenter silently never loads, so
  // background removal falls back to the plain-wall method. Put the factory back before each task.
  const g = globalThis as { ModuleFactory?: unknown };
  let factory: unknown;
  const prime = async () => {
    if (!cfg.useModule || g.ModuleFactory) return;
    factory ??= (await import(/* @vite-ignore */ fileset.wasmLoaderPath)).default;
    g.ModuleFactory = factory;
  };
  const make = async (delegate: 'GPU' | 'CPU') => {
    await prime();
    return vision.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: cfg.faceModel, delegate },
      runningMode: 'IMAGE',
      numFaces: 3,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    });
  };
  const face = await make('GPU').catch(() => make('CPU'));
  await prime();
  const seg = await vision.ImageSegmenter.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: cfg.segModel, delegate: 'CPU' },
    runningMode: 'IMAGE',
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  }).catch((e) => {
    console.warn('Person segmenter could not load; using the plain-wall method instead.', e);
    return null;
  });
  return { face, seg };
}

function area(f: { x: number; y: number }[]) {
  let x0 = 1,
    x1 = 0,
    y0 = 1,
    y1 = 0;
  for (const p of f) {
    if (p.x < x0) x0 = p.x;
    if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.y > y1) y1 = p.y;
  }
  return (x1 - x0) * (y1 - y0);
}

export function runTools(tools: Tools, image: Source): RawDetection {
  let mask: RawDetection['mask'] = null;
  if (tools.seg) {
    try {
      const res = tools.seg.segment(image as never);
      const mm = res.confidenceMasks?.[0];
      if (mm) mask = { w: mm.width, h: mm.height, data: new Float32Array(mm.getAsFloat32Array()) };
      res.close();
    } catch (e) {
      console.warn('Segmentation failed', e);
    }
  }
  const res = tools.face.detect(image as never);
  const all = res.faceLandmarks ?? [];
  if (!all.length) return { faceCount: 0, face: null, mask };
  let best = 0;
  for (let i = 1; i < all.length; i++) if (area(all[i]) > area(all[best])) best = i;
  const bs = res.faceBlendshapes?.[best]?.categories;
  const mx = res.facialTransformationMatrixes?.[best];
  return {
    faceCount: all.length,
    face: {
      landmarks: all[best].map((p) => ({ x: p.x, y: p.y, z: p.z })),
      matrix: mx ? Array.from(mx.data) : null,
      blend: bs ? Object.fromEntries(bs.map((c) => [c.categoryName, c.score])) : null,
    },
    mask,
  };
}
