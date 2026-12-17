// Tunable limits for the on-device face checks (head pose and expression).
//
// These are NOT official limits. No authority publishes degrees or blendshape scores.
// They are starting values to tune on sample photos: change them here only.
// The checks guide the user ("face the camera"); they never block an export.
// First pass (17 Dec 2026) on 4 sample portraits only, so expect to retune.

export const FACE_CHECKS = {
  /** Head turned left/right more than this (degrees) asks the user to retake. TODO: tune on sample photos. */
  maxYawDeg: 10,
  /** Chin up/down more than this (degrees) asks the user to retake. TODO: tune on sample photos. */
  maxPitchDeg: 10,
  /**
   * The model's "facing the camera" pose is not exactly 0° pitch for every face.
   * Subtracted from the measured pitch before the check. TODO: tune on sample photos.
   */
  // 5° from 4 frontal sample photos (measured 3–8° after the viewing-angle correction, one at -4°).
  pitchOffsetDeg: 5,
  /** Eye blink score (0–1) above this on either eye counts as "eyes closed". TODO: tune. */
  maxEyeBlink: 0.45,
  /** Jaw open score above this counts as "mouth open". TODO: tune. */
  maxJawOpen: 0.2,
  /** Smile score (average of both sides) above this counts as "not a neutral expression". TODO: tune. */
  maxSmile: 0.45,
  /** Brow raise / frown scores above this count as "not a neutral expression". TODO: tune. */
  maxBrow: 0.6,
} as const;
