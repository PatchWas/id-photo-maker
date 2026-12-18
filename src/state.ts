import type { Preset } from './lib/presets';
import type { Framing, Markers } from './lib/geometry';
import type { Mask } from './lib/mask';
import type { Adjust } from './lib/render';
import type { FaceQuality } from './lib/faceQuality';
import { initialOutfit, type OutfitState } from './lib/outfit';

export type AiStatus = 'idle' | 'loading' | 'ready' | 'unavailable';

export interface Photo {
  /** Working copy, long side ≤ 1600 px. */
  src: HTMLCanvasElement;
  /** Full-resolution original (for "do not crop" exports). */
  full: HTMLCanvasElement;
  name: string;
}

export interface BgState {
  mode: 'keep' | 'replace';
  color: string;
  softness: number; // px
  tighten: number; // -1..1
  hair: number; // 0..100 hair-edge cleanup (removes old background colour from hair edges)
  tolerance: number; // 0..100, plain-wall method only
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
  adjust: Adjust;
  outfit: OutfitState;
  ai: AiStatus;
  note: string | null;
  /** Head pose and expression from on-device detection. Guidance only; never stored or sent. */
  quality: FaceQuality | null;
}

export const initialAdjust: Adjust = { enabled: false, brightness: 0, contrast: 0, smooth: 0 };

export const initialState: AppState = {
  preset: null,
  photo: null,
  markers: null,
  markerSource: 'guess',
  mask: null,
  framing: null,
  bg: { mode: 'keep', color: '#FFFFFF', softness: 3, tighten: 0, hair: 100, tolerance: 40 },
  adjust: initialAdjust,
  outfit: initialOutfit,
  ai: 'idle',
  note: null,
  quality: null,
};
