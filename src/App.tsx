import { useCallback, useEffect, useRef, useState } from 'react';
import { t, lang as initialLang, setLang, type Lang } from './i18n';
import { initialAiEnhance, initialState, type AppState, type Photo } from './state';
import { isDoNotCrop, presetLabel, type Preset } from './lib/presets';
import { useFileDrop } from './lib/useFileDrop';
import { isImageFile } from './lib/imageFile';
import { loadEditor, type Editor } from './lib/loadEditor';
import { savesData, slowConnection, weakDevice } from './lib/device';
import HomeScreen, { type AllFilter } from './screens/HomeScreen';
import AllSpecsScreen from './screens/AllSpecsScreen';
import BottomSheet from './components/BottomSheet';
import PhotoExamples from './components/PhotoExamples';
import ProcessingDialog from './components/ProcessingDialog';
import PhotoThumb from './components/PhotoThumb';
import { Icon } from './components/Art';
import { startGlassTouch } from './lib/glassTouch';
import { useThemeSync } from './components/ThemeToggle';

export type Patch = Partial<AppState> | ((s: AppState) => Partial<AppState>);

type Screen = { name: 'home' } | { name: 'all'; filter: AllFilter; search?: boolean; custom?: boolean; from: 'home' | 'editor' } | { name: 'editor' };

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
  // The editor part of the app, downloaded after the home page is up. Always there once a photo is open.
  const [editor, setEditor] = useState<Editor | null>(null);
  useThemeSync();
  useEffect(startGlassTouch, []);

  const toggleLang = () => {
    const next: Lang = lang === 'th' ? 'en' : 'th';
    setLang(next); // swaps the live `t` binding before the re-render
    setLangState(next);
  };
  const set = useCallback((p: Patch) => setState((s) => ({ ...s, ...(typeof p === 'function' ? p(s) : p) })), []);

  const getEditor = useCallback(async () => {
    const e = await loadEditor();
    setEditor(e);
    return e;
  }, []);

  // The on-device models: face tools + background cut-out.
  const modelsStarted = useRef(false);
  const startModels = useCallback(async () => {
    if (modelsStarted.current) return;
    modelsStarted.current = true;
    set((s) => (s.ai === 'idle' ? { ai: 'loading' } : {}));
    try {
      const { preloadTools, preloadMatting } = await getEditor();
      void preloadMatting();
      const tools = await preloadTools();
      set((s) => (s.ai === 'loading' ? { ai: tools ? 'ready' : 'unavailable' } : {}));
    } catch {
      // The connection dropped: try again when a size or a photo is picked
      modelsStarted.current = false;
      set((s) => (s.ai === 'loading' ? { ai: 'idle' } : {}));
    }
  }, [set, getEditor]);
  // Once the page has loaded and gone idle, get the rest of the app. The models follow at once, so they
  // are ready by the time a photo is picked, but not on a slow connection or a weak computer: there up to
  // 100 MB of downloads and the setup would hold up the page, so they wait until a size is picked.
  // With the browser's data saver on, everything waits for that.
  useEffect(() => {
    if (savesData()) return;
    let cancelled = false;
    const go = () => {
      if (cancelled) return;
      if (slowConnection() || weakDevice()) getEditor().catch(() => {});
      else void startModels();
    };
    const idle = () => ('requestIdleCallback' in window ? window.requestIdleCallback(go, { timeout: 3000 }) : setTimeout(go, 500));
    if (document.readyState === 'complete') idle();
    else window.addEventListener('load', idle, { once: true });
    return () => {
      cancelled = true;
      window.removeEventListener('load', idle);
    };
  }, [startModels, getEditor]);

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
  /** Preset picked from home or the size list. */
  function pickPreset(p: Preset) {
    if (screen.name === 'all' && screen.from === 'editor' && state.photo && editor) {
      setState((s) => editor.applyPreset(s, p));
      back();
      return;
    }
    setPicked(p);
    setError(null);
    setSheet('upload');
    // start loading the on-device models while the user picks a photo
    void startModels();
  }

  /** Same photo, new size: keeps the edits, like switching size in the editor. */
  function reusePhoto() {
    if (!picked || !editor) return;
    setState((s) => editor.applyPreset(s, picked));
    setSheet('none');
    go({ name: 'editor' });
  }

  async function process(make: (e: Editor) => Promise<Photo>) {
    const target = picked ?? preset;
    setSheet('none');
    setError(null);
    setProgress(0.05);
    const started = performance.now();
    let e: Editor | null = null;
    try {
      const ed = (e = await getEditor());
      const ph = await make(ed);
      const res = await ed.analyse(ph, state.bg.tolerance, (v, dl) => {
        setProgress(v);
        setDownload(dl ?? null);
      });
      setProgress(1);
      // let the counter reach 100% and keep the popup up long enough to read
      await new Promise((r) => setTimeout(r, Math.max(450, 1300 - (performance.now() - started))));
      setState((s) => {
        const base = target ? ed.applyPreset({ ...s, photo: null, markers: null, mask: null, touch: null, framing: null, note: null, aiEnhance: initialAiEnhance }, target) : s;
        const next = { ...base, ...res, touch: null, aiEnhance: initialAiEnhance } as AppState;
        const done = { ...next, ...ed.autoSharpen(next), ...ed.refit(next) };
        return { ...done, note: done.note ?? (ph.trimmed ? t.frameTrimmed : null) };
      });
      setProgress(null);
      setDownload(null);
      go({ name: 'editor' });
    } catch {
      setProgress(null);
      setDownload(null);
      setError(e ? t.errOpen : t.errLoad);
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
    process(async (e) => {
      const img = await e.loadImage(file);
      return e.toPhoto(img, img.naturalWidth, img.naturalHeight, file.name, !(target && isDoNotCrop(target)));
    });
  }

  function openCamera() {
    setError(null);
    getEditor().then(
      () => setCamera(true),
      () => setError(t.errLoad),
    );
  }

  // A photo can be dropped anywhere on the page while the photo popup is open.
  const dropping = useFileDrop(sheet === 'upload' && !camera && progress == null, onFile);

  const canEdit = editor && preset && photo && state.framing;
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
      {screen.name === 'editor' && !canEdit && home}
      {editor && photo && (
        <editor.EditorHost
          state={state}
          set={set}
          visible={screen.name === 'editor' && !!canEdit}
          onBack={back}
          onAnother={() => go({ name: 'home' })}
          onOpenAll={(custom) => go({ name: 'all', filter: custom ? 'sizes' : 'popular', custom, from: 'editor' })}
        />
      )}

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
                  <button className="btn-ghost min-h-13 flex-[1_0_7rem] min-w-max gap-1.5 whitespace-nowrap rounded-full px-2 text-sm min-[390px]:text-base text-tint-ink" onClick={openCamera}>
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
      {camera && editor && (
        <editor.Camera
          onClose={() => setCamera(false)}
          onCapture={(c) => {
            setCamera(false);
            process(async (e) => e.toPhoto(c, c.width, c.height, 'camera.jpg'));
          }}
          onUnavailable={() => fileRef.current?.click()}
        />
      )}
      {progress != null && <ProcessingDialog target={progress} download={download} />}
    </div>
  );
}
