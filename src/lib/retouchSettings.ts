// The retouch settings and their starting values. Apart from the retouch code itself, because the app's
// starting state needs only these.

/** All sliders. 0 = no change. */
export interface Retouch {
  // face shape
  slim: number; // 0..100
  jaw: number; // 0..100
  eyes: number; // 0..100
  nose: number; // 0..100
  // posture (src/lib/posture.ts), in degrees
  /** Turn the face: + towards the right of the photo. */
  turn: number; // -15..15
  /** Level the shoulders: + lowers the one on the right of the photo and lifts the other. */
  shoulders: number; // -12..12
  // skin
  whiten: number; // 0..100
  tone: number; // -50 (cool) .. 50 (warm)
  smooth: number; // 0..100
  even: number; // 0..100
  darkCircles: number; // 0..100
  brightEyes: number; // 0..100
  // makeup
  lips: number; // 0..100
  lipColor: string;
  blush: number; // 0..100
  brows: number; // 0..100
  // whole photo
  brightness: number; // -50..50
  contrast: number; // -50..50
}

export type RetouchKey = Exclude<keyof Retouch, 'lipColor'>;

export const LIP_COLORS = ['#C9737A', '#D4574E', '#B8324A', '#C8577E', '#A5604F'];

export const initialRetouch: Retouch = {
  slim: 0,
  jaw: 0,
  eyes: 0,
  nose: 0,
  turn: 0,
  shoulders: 0,
  whiten: 0,
  tone: 0,
  smooth: 0,
  even: 0,
  darkCircles: 0,
  brightEyes: 0,
  lips: 0,
  lipColor: LIP_COLORS[0],
  blush: 0,
  brows: 0,
  brightness: 0,
  contrast: 0,
};
