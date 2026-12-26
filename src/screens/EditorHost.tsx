// The editor screen with the image work behind it: cut-out, outfit, light, AI enhance and undo history.
// It stays mounted, drawing nothing, while another screen shows, so finished work and undo steps are kept.
import { useDeferredValue, useMemo } from 'react';
import type { Patch } from '../App';
import type { AppState } from '../state';
import { FALLBACK_HEAD_PCT, isDoNotCrop, presetPixels, type Preset } from '../lib/presets';
import type { Spec } from '../lib/geometry';
import { applyPreset, refit } from '../lib/editing';
import { cutout, refineMask } from '../lib/mask';
import { useFineMask } from '../lib/useFineMask';
import { useCutCheck } from '../lib/useCutCheck';
import { touchedCutout } from '../lib/touchup';
import { dressedOf, useAiOutfit } from '../lib/useAiOutfit';
import { useAiEnhance } from '../lib/useAiEnhance';
import { usePosture } from '../lib/usePosture';
import { useStudioLight } from '../lib/useStudioLight';
import { useHistory } from '../lib/useHistory';
import { plainWallMask } from '../lib/upload';
import EditorScreen from './EditorScreen';

interface Props {
  state: AppState;
  set: (p: Patch) => void;
  visible: boolean;
  onBack: () => void;
  onAnother: () => void;
  onOpenAll: (custom: boolean) => void;
}

export default function EditorHost({ state, set, visible, onBack, onAnother, onOpenAll }: Props) {
  const { preset, photo } = state;
  const edits = useHistory(state, set);
  const out = preset ? presetPixels(preset) : { w: 0, h: 0 };
  const doNotCrop = !!preset && isDoNotCrop(preset);
  const spec: Spec | null = useMemo(
    () => (preset ? { W: out.w, H: out.h, headPct: preset.head_height_pct ?? FALLBACK_HEAD_PCT, eyePct: preset.eye_line_from_bottom_pct } : null),
    [preset, out.w, out.h],
  );

  // AI outfit (optional): repaints the clothes of the photo when one is picked.
  const aiOutfit = useAiOutfit(state);
  const dressed = dressedOf(aiOutfit);

  // Person cut-out for background replacement (recomputed when edge settings change).
  const bgSettings = useDeferredValue(state.bg);
  // Top of the head (from the head markers), rounded so dragging a marker a little doesn't
  // redo the cut-out. The hair-strand cleanup leaves this area alone (partings, dense hair).
  const headKey = (() => {
    const m = state.markers;
    if (!photo || !m) return '';
    const q = Math.max(photo.src.width, photo.src.height) / 40;
    const r = (v: number) => Math.round(v / q) * q;
    return [r(m.crown.x), r(m.crown.y), r(m.eyes.y), r(Math.hypot(m.chin.x - m.crown.x, m.chin.y - m.crown.y))].join(',');
  })();
  // With an outfit on, the photo wearing it is cut out, along the outline of the new clothes.
  const cutSrc = dressed?.photo ?? photo?.src ?? null;
  const baseMask = useMemo(
    () => (dressed?.mask.method === 'edge' ? plainWallMask(dressed.photo, bgSettings.tolerance) : (dressed?.mask ?? state.mask)),
    [dressed, state.mask, bgSettings.tolerance],
  );
  // The high-quality cut-out, made when a new background is picked. Its large model downloads only then.
  const fineMask = useFineMask(cutSrc, baseMask, bgSettings.mode === 'replace' && !doNotCrop);
  const cutMask = fineMask.mask;
  // BiRefNet's matte is detailed already: it only needs the wall colour taken out of its
  // see-through hair. The colour-based hair cleanup is for the other methods.
  const hq = cutMask?.method === 'birefnet';
  const head = useMemo(() => {
    const [cx, top, eyesY, u] = headKey ? headKey.split(',').map(Number) : [];
    return headKey ? { cx, top, eyesY, u } : null;
  }, [headKey]);
  const alpha = useMemo(
    () => (cutSrc && cutMask && bgSettings.mode === 'replace' && !doNotCrop ? refineMask(cutMask, cutSrc.width, cutSrc.height, bgSettings.softness, bgSettings.tighten) : null),
    [cutSrc, cutMask, bgSettings.mode, bgSettings.softness, bgSettings.tighten, doNotCrop],
  );
  // Ears and hair that the cut-out left out are found and put back before the result is shown.
  const { result: checked, checking, skip: skipCheck } = useCutCheck(cutSrc, alpha, hq || bgSettings.hair > 0 ? head : null, hq);
  const baseCut = useMemo(
    () => (cutSrc && checked ? cutout(cutSrc, checked.alpha, hq ? 0 : bgSettings.hair / 100, head, hq, checked.skin) : null),
    [cutSrc, checked, hq, bgSettings.hair, head],
  );
  // The user's brush edits ("Edit area") go on top of the model's cut-out.
  const cut = useMemo(() => (baseCut && cutSrc && state.touch ? touchedCutout(baseCut, cutSrc, state.touch) : baseCut), [baseCut, cutSrc, state.touch]);
  // AI enhance (optional, cloud): a clearer copy of the photo, when the user asks for it.
  const aiEnhance = useAiEnhance(state, set, !!preset && preset.digital_edits_allowed !== 'no' && !doNotCrop);
  // Posture correction (optional): straightens the head and shoulders, on this device.
  const posture = usePosture(state, set);
  // Studio light (optional): evens out the light on the person, on this device.
  const studioLight = useStudioLight(state, cut, dressed?.layer ?? null);

  if (!visible || !spec) return null;
  return (
    <EditorScreen
      state={state}
      set={set}
      refit={refit}
      spec={spec}
      cut={cut}
      baseCut={baseCut}
      aiOutfit={aiOutfit}
      fineMask={checking ? { status: 'working' } : checked && fineMask.run.status === 'off' ? { status: 'done' } : fineMask.run}
      onCancelFineMask={checking ? skipCheck : fineMask.cancel}
      maskMethod={cutMask?.method ?? null}
      studioLight={studioLight}
      aiEnhance={aiEnhance}
      posture={posture}
      edits={edits}
      onBack={onBack}
      onAnother={onAnother}
      onPickPreset={(p: Preset) => set((s) => applyPreset(s, p))}
      onOpenAll={onOpenAll}
    />
  );
}
