// Head pose and expression from MediaPipe Face Landmarker output.
// Used only to guide and validate the photo: nothing is stored or sent anywhere,
// and nothing here identifies a person.
import { FACE_CHECKS } from '../config/faceChecks';

export interface Pose {
  /** Degrees. Sign follows the model's axes; checks use the size only. */
  yaw: number;
  pitch: number;
  roll: number;
}

export type FaceIssue = 'turned' | 'tilted' | 'eyesClosed' | 'mouthOpen' | 'notNeutral';

export interface FaceQuality {
  pose: Pose | null;
  /** Blendshape scores we use, 0–1. */
  scores: { blink: number; jawOpen: number; smile: number; brow: number } | null;
  issues: FaceIssue[];
}

const DEG = 180 / Math.PI;

/**
 * Euler angles from MediaPipe's 4×4 facial transformation matrix.
 * The matrix data is column-major: element (row r, col c) is data[c * 4 + r].
 */
export function poseFromMatrix(data: ArrayLike<number>): Pose {
  const R = (r: number, c: number) => data[c * 4 + r];
  // Normalise away any scale in the upper-left 3×3 block.
  const sx = Math.hypot(R(0, 0), R(1, 0), R(2, 0)) || 1;
  const sy = Math.hypot(R(0, 1), R(1, 1), R(2, 1)) || 1;
  const sz = Math.hypot(R(0, 2), R(1, 2), R(2, 2)) || 1;
  const r00 = R(0, 0) / sx,
    r10 = R(1, 0) / sx,
    r20 = R(2, 0) / sx,
    r21 = R(2, 1) / sy,
    r22 = R(2, 2) / sz;
  const yaw = Math.asin(Math.max(-1, Math.min(1, -r20))) * DEG;
  // A face above or below the camera's axis looks tilted even when the person faces the lens.
  // Remove that viewing angle (translation is data[12..14], camera looks down -z).
  // Checked on 4 sample photos only: it reduced the spread of "facing the camera" pitch. TODO: verify on more photos.
  const ty = data[13] ?? 0,
    tz = data[14] ?? 0;
  const view = tz < 0 ? Math.atan2(ty, -tz) * DEG : 0;
  const pitch = Math.atan2(r21, r22) * DEG - view;
  const roll = Math.atan2(r10, r00) * DEG;
  return { yaw, pitch, roll };
}

type Scores = Record<string, number>;

export function assessFace(pose: Pose | null, blend: Scores | null, cfg = FACE_CHECKS): FaceQuality {
  const issues: FaceIssue[] = [];
  if (pose) {
    if (Math.abs(pose.yaw) > cfg.maxYawDeg) issues.push('turned');
    if (Math.abs(pose.pitch - cfg.pitchOffsetDeg) > cfg.maxPitchDeg) issues.push('tilted');
  }
  let scores: FaceQuality['scores'] = null;
  if (blend) {
    const g = (k: string) => blend[k] ?? 0;
    scores = {
      blink: Math.max(g('eyeBlinkLeft'), g('eyeBlinkRight')),
      jawOpen: g('jawOpen'),
      smile: (g('mouthSmileLeft') + g('mouthSmileRight')) / 2,
      brow: Math.max(g('browInnerUp'), g('browDownLeft'), g('browDownRight')),
    };
    if (scores.blink > cfg.maxEyeBlink) issues.push('eyesClosed');
    if (scores.jawOpen > cfg.maxJawOpen) issues.push('mouthOpen');
    if (scores.smile > cfg.maxSmile || scores.brow > cfg.maxBrow) issues.push('notNeutral');
  }
  return { pose, scores, issues };
}
