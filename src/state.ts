import type { Preset } from './lib/presets';
import type { Framing, Markers, Pt } from './lib/geometry';
import type { Mask } from './lib/mask';
import { initialRetouch, type Retouch } from './lib/retouchSettings';
import type { FaceQuality } from './lib/faceQuality';
import type { Enhanced } from './lib/aiEnhance';
import { initialOutfit, type OutfitState } from './lib/outfit';

export type AiStatus = 'idle' | 'loading' | 'ready' | 'unavailable';

export interface Photo {
  /** Working copy, long side ≤ 1600 px. */
  src: HTMLCanvasElement;
  /** Full-resolution original (for "do not crop" exports). */
  full: HTMLCanvasElement;
  name: string;
  /** A plain border around the uploaded picture was left out. */
  trimmed?: boolean;
}

export interface BgState {
  mode: 'keep' | 'replace';
  color: string;
  softness: number; // px
  tighten: number; // -1..1
  hair: number; // 0..100 hair-edge cleanup (removes old background colour from hair edges)
  tolerance: number; // 0..100, plain-wall method only
}

export interface EnhanceState {
  /** Sharpening for soft or blurry uploads. Switched on by itself when the photo looks blurry and the preset allows edits. */
  on: boolean;
  amount: number; // 0..100
  /** Blur score of the face (0 sharp .. 1 very soft); null when not measured. */
  score: number | null;
}

export interface LightState {
  on: boolean;
  strength: number; // 0..100
}

export interface AiEnhanceState {
  /** The enhanced photo is shown (it is then `photo.src`). */
  on: boolean;
  result: Enhanced | null;
  /** The uploaded working photo and its sharpening, to go back to. */
  base: { src: HTMLCanvasElement; score: number | null; sharpen: boolean } | null;
}

/** Posture was corrected: `photo.src` is a copy with the head redrawn, the shoulders evened out, or both. */
export interface PosedState {
  /** What to go back to. */
  before: Pick<AppState, 'photo' | 'markers' | 'markerSource' | 'mask' | 'face' | 'quality' | 'framing' | 'touch' | 'enhance' | 'aiEnhance'>;
  /** AI redrew the head. */
  head: boolean;
}

export interface AppState {
  preset: Preset | null;
  photo: Photo | null;
  markers: Markers | null;
  /** 'auto' = from face detection, 'user' = placed or confirmed by the user, 'guess' = default positions */
  markerSource: 'auto' | 'user' | 'guess';
  mask: Mask | null;
  framing: Framing | null;
  bg: BgState;
  /** Manual brush edits to the cut-out ("Edit area"), at the working photo's size. -1 remove .. 1 keep. */
  touch: Float32Array | null;
  /** Retouch sliders (optional, not for official documents). All 0 = nothing changed. */
  retouch: Retouch;
  enhance: EnhanceState;
  /** AI enhance (optional, cloud, not for official documents). */
  aiEnhance: AiEnhanceState;
  /** Posture correction (optional, not for official documents). null = the head is the photo's own. */
  posed: PosedState | null;
  outfit: OutfitState;
  /** Studio light (optional, not for official documents): evens out the light on the person. */
  light: LightState;
  ai: AiStatus;
  note: string | null;
  /** Head pose and expression from on-device detection. Guidance only; never stored or sent. */
  quality: FaceQuality | null;
  /** Face mesh for the retouch tools, 0..1 of the photo's width and height. On this device only. */
  face: Pt[] | null;
}

export const initialAiEnhance: AiEnhanceState = { on: false, result: null, base: null };

export const initialState: AppState = {
  preset: null,
  photo: null,
  markers: null,
  markerSource: 'guess',
  mask: null,
  framing: null,
  bg: { mode: 'keep', color: '#FFFFFF', softness: 3, tighten: 0, hair: 100, tolerance: 40 },
  touch: null,
  retouch: initialRetouch,
  enhance: { on: false, amount: 0, score: null },
  aiEnhance: initialAiEnhance,
  posed: null,
  outfit: initialOutfit,
  light: { on: false, strength: 60 },
  ai: 'idle',
  note: null,
  quality: null,
  face: null,
};

/** Sharpening strength to render with (0 = off). */
export const sharpenAmount = (s: Pick<AppState, 'enhance'>) => (s.enhance.on ? s.enhance.amount : 0);
