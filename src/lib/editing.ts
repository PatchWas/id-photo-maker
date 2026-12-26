// What happens to the open photo when a size is picked, a photo is loaded or the head markers move.
import { t } from '../i18n';
import type { AppState } from '../state';
import { showEnhanced } from './aiEnhance';
import { BLUR } from './enhance';
import { autoFrame, fitWhole } from './geometry';
import { FALLBACK_HEAD_PCT, isDoNotCrop, presetPixels, type Preset } from './presets';
import { initialRetouch } from './retouchSettings';

/** Re-frame from markers. Level the head only when edits may be allowed. */
export function refit(s: AppState): Partial<AppState> {
  if (!s.preset || !s.photo || !s.markers) return {};
  const px = presetPixels(s.preset);
  if (isDoNotCrop(s.preset)) return { framing: fitWhole(s.photo.src.width, s.photo.src.height, px.w, px.h) };
  const m = s.preset.digital_edits_allowed === 'no' ? { ...s.markers, roll: 0 } : s.markers;
  return {
    framing: autoFrame(m, { W: px.w, H: px.h, headPct: s.preset.head_height_pct ?? FALLBACK_HEAD_PCT, eyePct: s.preset.eye_line_from_bottom_pct }, { w: s.photo.src.width, h: s.photo.src.height }),
  };
}

/** The head as it is in the photo, before the posture correction. */
export const unpose = (s: AppState): Partial<AppState> => (s.posed ? { ...s.posed.before, posed: null } : {});

/** Switch preset: edits start off for presets whose authority refuses edited photos. */
export function applyPreset(prev: AppState, p: Preset): AppState {
  const editsOff = p.digital_edits_allowed === 'no' || isDoNotCrop(p);
  // back to the uploaded photo first, so everything below works on its size
  const own = editsOff ? { ...prev, ...unpose(prev) } : prev;
  const s = editsOff ? { ...own, ...showEnhanced(own, false) } : own;
  const next: AppState = {
    ...s,
    preset: p,
    bg: { ...s.bg, color: p.default_background, mode: editsOff ? 'keep' : s.bg.mode },
    retouch: editsOff ? initialRetouch : s.retouch,
    outfit: editsOff ? { ...s.outfit, id: 'none' } : s.outfit,
    enhance: editsOff ? { ...s.enhance, on: false } : s.enhance,
    light: editsOff ? { ...s.light, on: false } : s.light,
  };
  return { ...next, ...refit(next) };
}

/** After an upload: sharpen a blurry photo by itself, unless the preset's authority refuses edited photos. */
export function autoSharpen(s: AppState): Partial<AppState> {
  const score = s.enhance.score;
  if (score == null || score < BLUR.soft || !s.preset) return { enhance: { ...s.enhance, on: false } };
  const editsOff = s.preset.digital_edits_allowed === 'no' || isDoNotCrop(s.preset);
  const veryBlurry = score >= BLUR.retake;
  const note = s.note ?? (editsOff ? t.blurRetakeNoEdits : veryBlurry ? t.blurVery : t.blurSharpened);
  return { enhance: { ...s.enhance, on: !editsOff }, note };
}
