// "Posture" in one click: finds how far the head and shoulders are off and sets the posture tools to
// match. Everything runs on this device. The person map loads the first time it is needed.
import type { AppState } from '../state';
import { turn as turnPhoto } from './geometry';
import { parse } from './parsing';
import { MAX_TURN, shoulderTilt, straighten } from './posture';

export interface PostureResult {
  /** What to change in the app's state. */
  patch: (s: AppState) => Partial<AppState>;
  /** Which corrections were needed. */
  head: boolean;
  face: boolean;
  shoulders: boolean;
  /** The shoulders are hidden or outside the photo, so they were left alone. */
  shouldersUnseen: boolean;
  /** The face is turned further than can be corrected well. */
  tooFar: boolean;
}

/** Under this (radians, about half a degree) the head counts as upright. */
const LEVEL = 0.008;

/** Measure the photo and work out the correction. null when there is no face to go by. */
export async function correctPosture(s: AppState): Promise<PostureResult | null> {
  const { photo, face, markers, framing, quality } = s;
  if (!photo || !face || !markers || !framing) return null;
  const { width: W, height: H } = photo.src;
  const map = await parse(photo.src);
  const pts = face.map((p) => ({ x: p.x * W, y: p.y * H }));
  const tilt = map && shoulderTilt(map, pts, W, H, markers.roll);
  const yaw = quality?.pose?.yaw ?? null;
  const fix = straighten(yaw, tilt, markers.roll);
  return {
    patch: (now) => ({
      retouch: { ...now.retouch, ...fix },
      ...(now.framing ? { framing: turnPhoto(now.framing, markers.roll, markers.eyes) } : {}),
    }),
    head: Math.abs(framing.rot - markers.roll) > LEVEL,
    face: fix.turn !== 0,
    shoulders: fix.shoulders !== 0,
    shouldersUnseen: tilt == null,
    tooFar: yaw != null && Math.abs(yaw) > MAX_TURN + 4,
  };
}
