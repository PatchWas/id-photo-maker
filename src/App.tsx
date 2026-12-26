import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { t, lang as initialLang, setLang, type Lang } from './i18n';
import { initialAiEnhance, initialState, type AppState, type Photo } from './state';
import { FALLBACK_HEAD_PCT, isDoNotCrop, presetLabel, presetPixels, type Preset } from './lib/presets';
import { autoFrame, fitWhole, type Spec } from './lib/geometry';
import { cutout, refineMask } from './lib/mask';
import { useHairGaps } from './lib/useHairGaps';
import { touchedCutout } from './lib/touchup';
import { dressedOf, useAiOutfit } from './lib/useAiOutfit';
import { showEnhanced } from './lib/aiEnhance';
import { useAiEnhance } from './lib/useAiEnhance';
import { useStudioLight } from './lib/useStudioLight';
import { initialRetouch } from './lib/retouch';
import { useFileDrop } from './lib/useFileDrop';
import { useHistory } from './lib/useHistory';
import { preloadTools } from './lib/detect';
import { preloadMatting } from './lib/birefnet';
import { BLUR } from './lib/enhance';
import { analyse, isImageFile, loadImage, plainWallMask, toPhoto } from './lib/upload';
import HomeScreen, { type AllFilter } from './screens/HomeScreen';
import AllSpecsScreen from './screens/AllSpecsScreen';
import EditorScreen from './screens/EditorScreen';
import BottomSheet from './components/BottomSheet';
import PhotoExamples from './components/PhotoExamples';
import ProcessingDialog from './components/ProcessingDialog';
import Camera from './components/Camera';
import PhotoThumb from './components/PhotoThumb';
import { Icon } from './components/Art';
import { startGlassTouch } from './lib/glassTouch';
import { useThemeSync } from './components/ThemeToggle';

export type Patch = Partial<AppState> | ((s: AppState) => Partial<AppState>);

type Screen = { name: 'home' } | { name: 'all'; filter: AllFilter; search?: boolean; custom?: boolean; from: 'home' | 'editor' } | { name: 'editor' };

/** Re-frame from markers. Level the head only when edits may be allowed. */
function refit(s: AppState): Partial<AppState> {
  if (!s.preset || !s.photo || !s.markers) return {};
  const px = presetPixels(s.preset);
  if (isDoNotCrop(s.preset)) return { framing: fitWhole(s.photo.src.width, s.photo.src.height, px.w, px.h) };
  const m = s.preset.digital_edits_allowed === 'no' ? { ...s.markers, roll: 0 } : s.markers;
  return {
    framing: autoFrame(m, { W: px.w, H: px.h, headPct: s.preset.head_height_pct ?? FALLBACK_HEAD_PCT, eyePct: s.preset.eye_line_from_bottom_pct }, { w: s.photo.src.width, h: s.photo.src.height }),
  };
}

/** Switch preset: edits start off for presets whose authority refuses edited photos. */
function applyPreset(prev: AppState, p: Preset): AppState {
  const editsOff = p.digital_edits_allowed === 'no' || isDoNotCrop(p);
  // back to the uploaded photo first, so everything below works on its size
  const s = editsOff ? { ...prev, ...showEnhanced(prev, false) } : prev;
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
function autoSharpen(s: AppState): Partial<AppState> {
  const score = s.enhance.score;
  if (score == null || score < BLUR.soft || !s.preset) return { enhance: { ...s.enhance, on: false } };
  const editsOff = s.preset.digital_edits_allowed === 'no' || isDoNotCrop(s.preset);
  const veryBlurry = score >= BLUR.retake;
  const note = s.note ?? (editsOff ? t.blurRetakeNoEdits : veryBlurry ? t.blurVery : t.blurSharpened);
  return { enhance: { ...s.enhance, on: !editsOff }, note };
}

export default function App() {
  const [state, setState] = useState<AppState>(initialState);
  const [lang, setLangState] = useState<Lang>(initialLang);
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [sheet, setSheet] = useState<'none' | 'upload' | 'tips'>('none');
  const [camera, setCamera] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  // Download of the background model (first time only), shown in the progress popup.
  const [download, setDownload] = useState<{ loaded: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The size picked for the next photo. The open photo and its edits stay until a new photo has loaded.
  const [picked, setPicked] = useState<Preset | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useThemeSync();
  useEffect(startGlassTouch, []);

  const toggleLang = () => {
    const next: Lang = lang === 'th' ? 'en' : 'th';
    setLang(next); // swaps the live `t` binding before the re-render
    setLangState(next);
  };
  const set = useCallback((p: Patch) => setState((s) => ({ ...s, ...(typeof p === 'function' ? p(s) : p) })), []);

  const edits = useHistory(state, set);

  // Start loading the on-device models (face tools + background cut-out) as soon as the site
  // opens, so they are ready by the time a photo is picked. Waits for the page to finish
  // loading and go idle so the first screen stays fast. Skipped when the browser asks to
  // save data: then they load when a size is picked / a photo is uploaded, as before.
  const toolsStarted = useRef(false);
  const startTools = useCallback(() => {
    if (toolsStarted.current) return;
    toolsStarted.current = true;
    set((s) => (s.ai === 'idle' ? { ai: 'loading' } : {}));
    preloadTools().then((tools) => set((s) => (s.ai === 'loading' ? { ai: tools ? 'ready' : 'unavailable' } : {})));
  }, [set]);
  useEffect(() => {
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (conn?.saveData) return;
    let cancelled = false;
    const go = () => {
      if (cancelled) return;
      startTools();
      void preloadMatting();
    };
    const idle = () => ('requestIdleCallback' in window ? window.requestIdleCallback(go, { timeout: 3000 }) : setTimeout(go, 500));
    if (document.readyState === 'complete') idle();
    else window.addEventListener('load', idle, { once: true });
    return () => {
      cancelled = true;
      window.removeEventListener('load', idle);
    };
  }, [startTools]);

  // Browser back button moves between screens.
  const go = useCallback((s: Screen) => {
    setScreen(s);
    history.pushState({ screen: s }, '');
    scrollTo(0, 0);
  }, []);
  useEffect(() => {
    history.replaceState({ screen: { name: 'home' } }, '');
    const pop = (e: PopStateEvent) => setScreen((e.state?.screen as Screen) ?? { name: 'home' });
    addEventListener('popstate', pop);
    return () => removeEventListener('popstate', pop);
  }, []);
  const back = () => history.back();

  const { preset, photo } = state;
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
  const cutMask = useMemo(
    () => (dressed?.mask.method === 'edge' ? plainWallMask(dressed.photo, bgSettings.tolerance) : (dressed?.mask ?? state.mask)),
    [dressed, state.mask, bgSettings.tolerance],
  );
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
  const openAlpha = useHairGaps(cutSrc ?? null, alpha, hq || bgSettings.hair > 0 ? head : null);
  const baseCut = useMemo(
    () => (cutSrc && openAlpha ? cutout(cutSrc, openAlpha, hq ? 0 : bgSettings.hair / 100, head, hq) : null),
    [cutSrc, openAlpha, hq, bgSettings.hair, head],
  );
  // The user's brush edits ("Edit area") go on top of the model's cut-out.
  const cut = useMemo(() => (baseCut && cutSrc && state.touch ? touchedCutout(baseCut, cutSrc, state.touch) : baseCut), [baseCut, cutSrc, state.touch]);
  // AI enhance (optional, cloud): a clearer copy of the photo, when the user asks for it.
  const aiEnhance = useAiEnhance(state, set, !!preset && preset.digital_edits_allowed !== 'no' && !doNotCrop);
  // Studio light (optional): evens out the light on the person, on this device.
  const studioLight = useStudioLight(state, cut, dressed?.layer ?? null);

  /** Preset picked from home or the size list. */
  function pickPreset(p: Preset) {
    if (screen.name === 'all' && screen.from === 'editor' && state.photo) {
      setState((s) => applyPreset(s, p));
      back();
      return;
    }
    setPicked(p);
    setError(null);
    setSheet('upload');
    // start loading the on-device face tools while the user picks a photo
    startTools();
    void preloadMatting();
  }

  /** Same photo, new size: keeps the edits, like switching size in the editor. */
  function reusePhoto() {
    if (!picked) return;
    setState((s) => applyPreset(s, picked));
    setSheet('none');
    go({ name: 'editor' });
  }

  async function process(make: () => Promise<Photo>) {
    const target = picked ?? preset;
    setSheet('none');
    setError(null);
    setProgress(0.05);
    const started = performance.now();
    try {
      const ph = await make();
      const res = await analyse(ph, state.bg.tolerance, (v, dl) => {
        setProgress(v);
        setDownload(dl ?? null);
      });
      setProgress(1);
      // let the counter reach 100% and keep the popup up long enough to read
      await new Promise((r) => setTimeout(r, Math.max(450, 1300 - (performance.now() - started))));
      setState((s) => {
        const base = target ? applyPreset({ ...s, photo: null, markers: null, mask: null, touch: null, framing: null, note: null, aiEnhance: initialAiEnhance }, target) : s;
        const next = { ...base, ...res, touch: null, aiEnhance: initialAiEnhance } as AppState;
        const done = { ...next, ...autoSharpen(next), ...refit(next) };
        return { ...done, note: done.note ?? (ph.trimmed ? t.frameTrimmed : null) };
      });
      setProgress(null);
      setDownload(null);
      go({ name: 'editor' });
    } catch {
      setProgress(null);
      setDownload(null);
      setError(t.errOpen);
      setSheet('upload');
    }
  }

  function onFile(file: File | undefined) {
    if (!file) return;
    if (!isImageFile(file)) {
      setError(t.errNotImage);
      return;
    }
    const target = picked ?? preset;
    process(async () => {
      const img = await loadImage(file);
      return toPhoto(img, img.naturalWidth, img.naturalHeight, file.name, !(target && isDoNotCrop(target)));
    });
  }

  // A photo can be dropped anywhere on the page while the photo popup is open.
  const dropping = useFileDrop(sheet === 'upload' && !camera && progress == null, onFile);

  const canEdit = preset && photo && spec && state.framing;
  const editorReady = screen.name === 'editor' && canEdit;
  const home = (
    <HomeScreen
      onPick={pickPreset}
      onOpenAll={(filter, o) => go({ name: 'all', filter, ...o, from: 'home' })}
      onTips={() => setSheet('tips')}
      onToggleLang={toggleLang}
      resume={canEdit ? { photo: photo.src, preset, onOpen: () => go({ name: 'editor' }) } : null}
    />
  );

  return (
    <div className="min-h-dvh" data-lang={lang}>
      {screen.name === 'home' && home}
      {screen.name === 'all' && (
        <AllSpecsScreen key={`${screen.filter}-${screen.search}-${screen.custom}`} initialFilter={screen.filter} focusSearch={screen.search} openCustom={screen.custom} onBack={back} onPick={pickPreset} />
      )}
      {screen.name === 'editor' &&
        (editorReady ? (
          <EditorScreen
            state={state}
            set={set}
            refit={refit}
            spec={spec}
            cut={cut}
            baseCut={baseCut}
            aiOutfit={aiOutfit}
            studioLight={studioLight}
            aiEnhance={aiEnhance}
            edits={edits}
            onBack={back}
            onAnother={() => go({ name: 'home' })}
            onPickPreset={(p) => setState((s) => applyPreset(s, p))}
            onOpenAll={(custom) => go({ name: 'all', filter: custom ? 'sizes' : 'popular', custom, from: 'editor' })}
          />
        ) : (
          home
        ))}

      {/* Photo examples + take / import */}
      <BottomSheet
        open={sheet === 'upload' || sheet === 'tips'}
        onClose={() => setSheet('none')}
        title={sheet === 'upload' ? t.uploadTitle : t.sheetExampleTitle}
        subtitle={sheet === 'upload' && picked ? presetLabel(picked) : undefined}
        footer={
          sheet === 'upload' ? (
            <div className="flex flex-col gap-2">
              {error && (
                <p className="m-0 text-center text-sm font-semibold text-accent" role="alert">
                  {error}
                </p>
              )}
              {photo && (
                <button className="btn-ghost justify-start rounded-2xl px-2 text-left" onClick={reusePhoto}>
                  <PhotoThumb src={photo.src} className="size-10 rounded-xl" />
                  <span className="flex-1 text-sm">{t.reusePhoto}</span>
                  <Icon.chevron className="size-5 shrink-0 text-muted" />
                </button>
              )}
              {/* The drop area: outlined where there is a mouse, and on any device while a file is held over the page */}
              <div
                className={`flex flex-col gap-2 rounded-[28px] border-2 border-dashed transition-colors [@media(hover:hover)_and_(pointer:fine)]:p-3 ${
                  dropping ? 'border-brand bg-tint-hover' : 'border-transparent [@media(hover:hover)_and_(pointer:fine)]:border-muted/50'
                }`}
              >
                <p className={`m-0 items-center justify-center gap-2 py-1 text-center text-sm font-semibold ${dropping ? 'flex text-tint-ink' : 'hidden text-ink [@media(hover:hover)_and_(pointer:fine)]:flex'}`}>
                  <Icon.image className="size-5 shrink-0 text-tint-ink" />
                  {dropping ? t.dropNow : t.dropHint}
                </p>
                <div className="flex flex-wrap gap-x-3 gap-y-2">
                  <button className="btn-ghost min-h-13 flex-[1_0_7rem] min-w-max gap-1.5 whitespace-nowrap rounded-full px-2 text-sm min-[390px]:text-base text-tint-ink" onClick={() => setCamera(true)}>
                    <Icon.camera className="size-5 shrink-0" />
                    {t.takePhoto}
                  </button>
                  <button className="btn-primary min-h-13 flex-[1_0_7rem] min-w-max gap-1.5 whitespace-nowrap rounded-full px-2 text-sm min-[390px]:text-base" onClick={() => fileRef.current?.click()}>
                    <Icon.image className="size-5 shrink-0" />
                    {t.importPhoto}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <button className="btn-ghost min-h-12 w-full rounded-full" onClick={() => setSheet('none')}>
              {t.close}
            </button>
          )
        }
      >
        <PhotoExamples warning={sheet === 'upload' && picked?.digital_edits_allowed === 'no' ? t.bgEditWarning : null} />
      </BottomSheet>

      <input
        ref={fileRef}
        id="photo-file"
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-label={t.uploadChoose}
        onChange={(e) => {
          onFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {camera && (
        <Camera
          onClose={() => setCamera(false)}
          onCapture={(c) => {
            setCamera(false);
            process(async () => toPhoto(c, c.width, c.height, 'camera.jpg'));
          }}
          onUnavailable={() => fileRef.current?.click()}
        />
      )}
      {progress != null && <ProcessingDialog target={progress} download={download} />}
    </div>
  );
}
