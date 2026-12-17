import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { t, lang as initialLang, setLang, type Lang } from './i18n';
import { initialState, type AppState } from './state';
import { FALLBACK_HEAD_PCT, isDoNotCrop, presetLabel, presetPixels } from './lib/presets';
import { autoFrame, fitWhole, type Spec } from './lib/geometry';
import { cutout, refineMask } from './lib/mask';
import Header from './components/Header';
import PresetStep from './steps/PresetStep';
import UploadStep from './steps/UploadStep';
import ReviewStep from './steps/ReviewStep';
import AdjustStep from './steps/AdjustStep';
import ExportStep from './steps/ExportStep';

export type Patch = Partial<AppState> | ((s: AppState) => Partial<AppState>);

export default function App() {
  const [state, setState] = useState<AppState>(initialState);
  const [lang, setLangState] = useState<Lang>(initialLang);
  const toggleLang = () => {
    const next: Lang = lang === 'th' ? 'en' : 'th';
    setLang(next); // swaps the live `t` binding before the re-render
    setLangState(next);
  };
  const set = useCallback((p: Patch) => setState((s) => ({ ...s, ...(typeof p === 'function' ? p(s) : p) })), []);

  const { preset, photo } = state;
  const out = preset ? presetPixels(preset) : { w: 0, h: 0 };
  const doNotCrop = !!preset && isDoNotCrop(preset);

  const spec: Spec | null = useMemo(
    () =>
      preset
        ? {
            W: out.w,
            H: out.h,
            headPct: preset.head_height_pct ?? FALLBACK_HEAD_PCT,
            eyePct: preset.eye_line_from_bottom_pct,
          }
        : null,
    [preset, out.w, out.h],
  );

  /** Re-frame from markers. Level the head only when edits may be allowed. */
  const refit = useCallback(
    (s: AppState): Partial<AppState> => {
      if (!s.preset || !s.photo || !s.markers) return {};
      const px = presetPixels(s.preset);
      if (isDoNotCrop(s.preset)) return { framing: fitWhole(s.photo.src.width, s.photo.src.height, px.w, px.h) };
      const m = s.preset.digital_edits_allowed === 'no' ? { ...s.markers, roll: 0 } : s.markers;
      return {
        framing: autoFrame(m, {
          W: px.w,
          H: px.h,
          headPct: s.preset.head_height_pct ?? FALLBACK_HEAD_PCT,
          eyePct: s.preset.eye_line_from_bottom_pct,
        }),
      };
    },
    [],
  );

  // Person cut-out for background replacement (recomputed when edge settings change).
  const bgSettings = useDeferredValue(state.bg);
  const cut = useMemo(() => {
    if (!photo || !state.mask || bgSettings.mode !== 'replace' || doNotCrop) return null;
    const a = refineMask(state.mask, photo.src.width, photo.src.height, bgSettings.softness, bgSettings.tighten);
    return cutout(photo.src, a);
  }, [photo, state.mask, bgSettings.mode, bgSettings.softness, bgSettings.tighten, doNotCrop]);

  const go = (step: number) => set((s) => ({ step, maxStep: Math.max(s.maxStep, step) }));

  const canNext = [!!preset, !!photo && !!state.framing, true, true, false][state.step];

  return (
    <div className="flex min-h-dvh flex-col" data-lang={lang}>
      <Header step={state.step} maxStep={state.maxStep} onStep={go} onToggleLang={toggleLang} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-6 sm:px-6">
        {state.step === 0 && (
          <PresetStep
            selected={preset}
            onSelect={(p) =>
              set((s) => {
                const editsOff = p.digital_edits_allowed === 'no' || isDoNotCrop(p);
                const next: AppState = {
                  ...s,
                  preset: p,
                  bg: { ...s.bg, color: p.default_background, mode: editsOff ? 'keep' : s.bg.mode },
                  adjust: editsOff ? { ...s.adjust, enabled: false } : s.adjust,
                };
                return { ...next, ...refit(next) };
              })
            }
          />
        )}
        {state.step === 1 && preset && <UploadStep state={state} set={set} refit={refit} onDone={() => go(2)} />}
        {state.step === 2 && preset && photo && spec && <ReviewStep state={state} set={set} refit={refit} spec={spec} cut={cut} />}
        {state.step === 3 && preset && photo && spec && <AdjustStep state={state} set={set} spec={spec} cut={cut} />}
        {state.step === 4 && preset && photo && spec && <ExportStep state={state} spec={spec} cut={cut} />}
      </main>
      <nav
        aria-label={t.stepNavLabel}
        className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg/95 backdrop-blur"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:px-6">
          {state.step > 0 ? (
            <button className="btn-ghost" onClick={() => go(state.step - 1)}>
              ← {t.back}
            </button>
          ) : (
            <span />
          )}
          <p className="hidden flex-1 truncate text-center text-sm text-muted sm:block">{preset ? presetLabel(preset) : t.appName}</p>
          <span className="flex-1 sm:hidden" />
          {state.step < 4 ? (
            <button className="btn-primary" disabled={!canNext} onClick={() => go(state.step + 1)}>
              {t.next} →
            </button>
          ) : (
            <button className="btn-ghost" onClick={() => setState({ ...initialState, ai: state.ai })}>
              {t.startOver}
            </button>
          )}
        </div>
      </nav>
    </div>
  );
}
