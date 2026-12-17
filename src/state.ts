import type { Preset } from './lib/presets';
import type { Framing, Markers } from './lib/geometry';
import type { Mask } from './lib/mask';
import type { Adjust } from './lib/render';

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
  tolerance: number; // 0..100, plain-wall method only
}

export interface AppState {
  step: number; // 0..4
  maxStep: number;
  preset: Preset | null;
  photo: Photo | null;
  markers: Markers | null;
  /** 'auto' = from face detection, 'user' = placed or confirmed by the user, 'guess' = default positions */
  markerSource: 'auto' | 'user' | 'guess';
  mask: Mask | null;
  framing: Framing | null;
  bg: BgState;
  adjust: Adjust;
  ai: AiStatus;
  note: string | null;
}

export const initialAdjust: Adjust = { enabled: false, brightness: 0, contrast: 0 };

export const initialState: AppState = {
  step: 0,
  maxStep: 0,
  preset: null,
  photo: null,
  markers: null,
  markerSource: 'guess',
  mask: null,
  framing: null,
  bg: { mode: 'keep', color: '#FFFFFF', softness: 3, tighten: 0, tolerance: 40 },
  adjust: initialAdjust,
  ai: 'idle',
  note: null,
};
