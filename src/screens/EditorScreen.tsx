import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../i18n';
import { sharpenAmount, type AppState } from '../state';
import { lens } from '../lib/liquidGlass';
import GlassThumb from '../components/GlassThumb';
import type { Patch } from '../App';
import { nudge, zoom, type Spec } from '../lib/geometry';
import { FALLBACK_HEAD_PCT, PRESETS, isDoNotCrop, presetLabel, presetNotes, presetShortLabel, type Preset } from '../lib/presets';
import { newCanvas, renderPhoto } from '../lib/render';
import { PAPERS, drawSheet, layoutSheet } from '../lib/sheet';
import { printSheet } from '../lib/print';
import { checkAccess } from '../lib/exportGate';
import { AI_OUTFITS, OUTFIT_CATALOG, OUTFIT_GROUPS, groupOf, isAiOutfit, onDevice, outfitParts, type OutfitGroup, type OutfitId, cloudConsent, setCloudConsent } from '../lib/outfit';
import { cloudOutfitConfigured } from '../config/cloud';
import { cloudPaused } from '../lib/cloudOutfit';
import { aiOutfitAvailable } from '../lib/aiOutfit';
import { dressedOf, type AiOutfitRun } from '../lib/useAiOutfit';
import type { LitImages, StudioLightRun } from '../lib/useStudioLight';
import { plainWallMask } from '../lib/upload';
import type { AiEnhanceRun } from '../lib/useAiEnhance';
import type { FineMaskRun } from '../lib/useFineMask';
import type { Mask } from '../lib/mask';
import type { EditHistory } from '../lib/useHistory';
import { editJob, type EditKind } from '../lib/editJob';
import Stage, { useStats } from '../components/Stage';
import ScrollRow from '../components/ScrollRow';
import MarkerEditor from '../components/MarkerEditor';
import AreaBrush from '../components/AreaBrush';
import BottomSheet from '../components/BottomSheet';
import type { PostureRun } from '../lib/usePosture';
import EditProgress from '../components/EditProgress';
import ExportSheet from '../components/ExportSheet';
import ResultPreview from '../components/ResultPreview';
import Notice from '../components/Notice';
import RetouchPanel from '../components/RetouchPanel';
import { OptionalTag, Slider } from '../components/Controls';
import { SKIN_KEYS, anyOn } from '../lib/retouch';
import { useSkinMap } from '../lib/useSkinMap';
import { Badges, OfficialLink, specLine } from '../components/PresetMeta';
import { Icon, Photo, ShieldIcon } from '../components/Art';
import { pxLine, sizeLine } from './HomeScreen';
import outfitNavy from '../assets/examples/outfit-navy.webp';
import outfitBlack from '../assets/examples/outfit-black.webp';
import outfitWhite from '../assets/examples/outfit-white.webp';

interface Props {
  state: AppState;
  set: (p: Patch) => void;
  refit: (s: AppState) => Partial<AppState>;
  spec: Spec;
  cut: HTMLCanvasElement | null;
  /** The model's cut-out before the user's brush edits. */
  baseCut: HTMLCanvasElement | null;
  /** The AI outfit run (when an AI outfit is picked). */
  aiOutfit: AiOutfitRun;
  /** The high-quality cut-out for a new background. Cancelling it keeps the standard one. */
  fineMask: FineMaskRun;
  onCancelFineMask: () => void;
  /** How the cut-out in use was made. */
  maskMethod: Mask['method'] | null;
  /** Studio light run and the relit images (when it is on). */
  studioLight: { run: StudioLightRun; lit: LitImages };
  /** AI enhance run (cloud, optional). */
  aiEnhance: AiEnhanceRun;
  posture: PostureRun;
  /** Undo / redo. */
  edits: EditHistory;
  onBack: () => void;
  /** After saving: back to the sizes, with this photo kept. */
  onAnother: () => void;
  onPickPreset: (p: Preset) => void;
  onOpenAll: (custom: boolean) => void;
}

type Tab = 'size' | 'background' | 'retouch' | 'outfit';
const TABS: { id: Tab; label: () => string }[] = [
  { id: 'size', label: () => t.tabSize },
  { id: 'background', label: () => t.tabBackground },
  { id: 'retouch', label: () => t.tabRetouch },
  { id: 'outfit', label: () => t.tabOutfit },
];

// Quick picks under the photo: the 1, 1.5 and 2-inch sizes first, then the other common Thai sizes, then the rest.
// Only one 1-inch size here, so people don't have to choose between near-identical ones; the variants stay in "All sizes".
const SIZE_IDS = [
  'th-1in', 'th-1_5in', 'th-2in', 'th-passport-size', 'th-student-card', 'th-a-level', 'th-exam-application',
  'th-civil-service-digital', 'th-civil-service-paper', 'th-2in-4x6', 'th-resume',
  'generic-35x45', 'th-visa', 'us-passport', 'schengen-visa',
];
/** Tiles that always show the size in cm in their name. */
const INCH_IDS = ['th-1in', 'th-1_5in', 'th-2in'];
/** Names for the preset and quick-pick colours (strings: colorNames). Others show their hex code. */
const COLOR_NAME: Record<string, keyof typeof t.colorNames> = {
  '#FFFFFF': 'white', '#F8F8F2': 'offWhite', '#F3EDDC': 'cream', '#F5F0E1': 'cream', '#F0F0F0': 'lightGrey', '#F2F2F2': 'lightGrey',
  '#EBEBEB': 'grey', '#E6E6E6': 'grey', '#3B7DD8': 'blue', '#438EDB': 'brightBlue', '#9CC3F0': 'lightBlue', '#D9001B': 'red',
};
const SWATCHES = ['#FFFFFF', '#F0F0F0', '#438EDB', '#9CC3F0', '#D9001B'];
/** A shorter press on the Original button is a tap, a longer one a peek. */
const TAP_MS = 350;
const r1 = (n: number) => Math.round(n * 10) / 10;

export default function EditorScreen({ state, set, refit, spec, cut, baseCut, aiOutfit, fineMask, onCancelFineMask, maskMethod, studioLight, aiEnhance, posture, edits, onBack, onAnother, onPickPreset, onOpenAll }: Props) {
  const p = state.preset!;
  const photo = state.photo!;
  const doNotCrop = isDoNotCrop(p);
  const [view, setView] = useState<'photo' | 'layout'>('photo');
  const [tab, setTab] = useState<Tab>('size');
  const [area, setArea] = useState(false);
  const [guides, setGuides] = useState(false);
  const [original, setOriginal] = useState(false);
  const [markersOpen, setMarkersOpen] = useState(false);
  const [specOpen, setSpecOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [paperId, setPaperId] = useState('a4');
  const [landscape, setLandscape] = useState(false);
  const [copies, setCopies] = useState<number | null>(null);
  const [cutGuides, setCutGuides] = useState(true);
  const [printBusy, setPrintBusy] = useState(false);
  const [printMsg, setPrintMsg] = useState<string | null>(null);
  // Before / after: hold to peek, or tap to switch it on and off.
  const peek = useRef<{ at: number; wasOn: boolean } | null>(null);
  const compare = {
    press: () => {
      peek.current = { at: performance.now(), wasOn: original };
      setOriginal(true);
    },
    release: () => {
      const p0 = peek.current;
      if (!p0) return;
      peek.current = null;
      setOriginal(performance.now() - p0.at < TAP_MS && !p0.wasOn);
    },
  };
  // An edit always shows its result, also when the original was left on.
  useEffect(() => setOriginal(false), [view, state.bg, state.retouch, state.outfit, state.enhance, state.light, state.preset, state.photo]);
  const stats = useStats(state, spec);
  const bg = state.bg.mode === 'replace' && cut && !doNotCrop ? state.bg.color : null;
  const paper = PAPERS.find((x) => x.id === paperId)!;
  const dressed = doNotCrop ? null : dressedOf(aiOutfit);
  const outfitLayer = dressed?.layer ?? null;
  const light = doNotCrop ? null : studioLight.lit;
  const skinMap = useSkinMap(photo.src, !doNotCrop && !!state.face && anyOn(state.retouch, [...SKIN_KEYS, 'slim', 'jaw']));

  // Progress popup for the slow edits. Not over the marker editor: moving a marker redoes the
  // outfit in the background, and the popup would interrupt the drag.
  const { id: outfitId, cloud: outfitCloud } = state.outfit;
  const outfitBy = outfitCloud && cloudOutfitConfigured() && !cloudPaused() && cloudConsent() === 'yes' ? 'cloud' : isAiOutfit(outfitId) && onDevice(outfitId) ? 'device' : null;
  const job = markersOpen ? null : editJob({ outfit: aiOutfit, outfitBy, background: fineMask, light: studioLight.run, enhance: aiEnhance.status, posture: posture.run });
  const editSucceeded = (k: EditKind) => !markersOpen && (k === 'enhance' ? state.aiEnhance.on : k === 'posture' ? posture.run.status === 'done' : k === 'light' ? studioLight.run.status === 'done' : k === 'background' ? fineMask.status === 'done' : aiOutfit.status === 'done');
  const cancelEdit = (k: EditKind) => {
    if (k === 'enhance') aiEnhance.toggle(false);
    else if (k === 'posture') posture.clear();
    else if (k === 'background') onCancelFineMask();
    else if (k === 'light') edits.amend((s) => ({ light: { ...s.light, on: false } }));
    else edits.amend((s) => ({ outfit: { ...s.outfit, id: 'none' } }));
  };

  // The marker editor is one undo step, however many markers are moved in it.
  const { hold } = edits;
  useEffect(() => {
    if (!markersOpen) return;
    hold(true);
    return () => hold(false);
  }, [markersOpen, hold]);

  // Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z or Ctrl+Y redoes. Dialogs come first (the brush has its own undo).
  const keys = useRef(edits);
  keys.current = edits;
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k !== 'z' && k !== 'y') return;
      if ((e.target as HTMLElement).matches('input[type="number"], input[type="text"], input[type="search"], textarea')) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      if (k === 'y' || e.shiftKey) keys.current.redo();
      else keys.current.undo();
    };
    addEventListener('keydown', down);
    return () => removeEventListener('keydown', down);
  }, []);

  // Open the marker editor straight away when the face could not be found.
  useEffect(() => {
    if (state.markerSource === 'guess' && !doNotCrop) setMarkersOpen(true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The finished photo at its true pixel size (only built when needed).
  const needSingle = view === 'layout' || saveOpen || previewOpen;
  const single = useMemo(() => {
    if (!needSingle || !state.framing) return null;
    if (doNotCrop) return photo.full;
    const [c, ctx] = newCanvas(spec.W, spec.H);
    renderPhoto(ctx, spec.W, spec.H, { src: photo.src, cut, framing: state.framing, bg, retouch: state.retouch, face: state.face, skinMap, markers: state.markers, outfitLayer, sharpen: sharpenAmount(state), light });
    return c;
  }, [needSingle, doNotCrop, photo, spec.W, spec.H, cut, state.framing, bg, state.retouch, state.face, skinMap, state.markers, state.outfit, outfitLayer, state.enhance, light]);

  // Print the sheet straight from the browser at the preset's DPI and the paper's real size.
  const sheetLayout = useMemo(() => layoutSheet(paper, p.width_mm, p.height_mm, p.dpi, copies, landscape), [paper, p, copies, landscape]);
  useEffect(() => setPrintMsg(null), [view, paperId, landscape, copies]);
  async function doPrint() {
    if (!single) return;
    setPrintBusy(true);
    setPrintMsg(null);
    try {
      const access = await checkAccess('sheet');
      if (!access.allowed) return;
      const [c, ctx] = newCanvas(sheetLayout.sheetW, sheetLayout.sheetH);
      drawSheet(ctx, sheetLayout, single, cutGuides, p.dpi);
      const [w, h] = sheetLayout.landscape ? [paper.h_mm, paper.w_mm] : [paper.w_mm, paper.h_mm];
      await printSheet({ canvas: c, pageWmm: w, pageHmm: h, title: `${p.id}-sheet-${paper.id}` });
    } catch {
      setPrintMsg(t.errPrint);
    } finally {
      setPrintBusy(false);
    }
  }

  // Measure the stage area so the photo and its rulers fit.
  const areaRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 320, h: 360 });
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Room for the undo buttons on the left, and the same on the right to stay centred.
  const besideUndo = { w: box.w - 80, h: box.h };

  const head = p.head_height_pct ?? FALLBACK_HEAD_PCT;
  const headOk = stats && stats.headPct >= head[0] && stats.headPct <= head[1];
  const editsNo = p.digital_edits_allowed === 'no';

  return (
    // Phones: fills the screen, and scrolls when large text needs more room than that
    <div className="flex min-h-dvh w-full flex-col wide:grid wide:grid-cols-[minmax(0,1fr)_clamp(320px,32vw,440px)] wide:grid-rows-[auto_1fr] roomy:h-dvh roomy:grid-rows-[auto_minmax(0,1fr)]">
      {/* Top bar */}
      <header className="flex flex-col gap-2 px-3 pt-[max(10px,env(safe-area-inset-top))] wide:col-span-2 wide:flex-row wide:flex-wrap wide:items-center wide:gap-3 wide:pb-1">
        {/* The sides are equally wide, so the switch is centred. With large text, "Original" moves to a line of its own. */}
        <div className="flex flex-wrap items-center gap-2 wide:order-1 wide:gap-3">
          <div className="flex min-w-max flex-[1_1_0px]">
            <button ref={lens} className="glass inline-flex size-11 items-center justify-center rounded-full" onClick={onBack} aria-label={t.back}>
              <Icon.back />
            </button>
          </div>
          <div className="seg" role="radiogroup" aria-label={t.modeLabel}>
            <GlassThumb index={view === 'photo' ? 0 : 1} />
            {(['photo', 'layout'] as const).map((v) => (
              <button
                key={v}
                role="radio"
                aria-checked={view === v}
                disabled={v === 'layout' && doNotCrop}
                className={`min-h-9 whitespace-nowrap rounded-full px-3 text-sm disabled:opacity-40 min-[420px]:px-4 ${view === v ? 'font-semibold text-tint-ink' : 'text-muted hover:text-ink'}`}
                onClick={() => setView(v)}
              >
                {v === 'photo' ? t.modePhoto : t.modeLayout}
              </button>
            ))}
          </div>
          <div className="flex min-w-max flex-[1_1_0px] justify-end">
            <button
              ref={lens}
              className={`min-h-11 rounded-full px-4 text-sm font-medium select-none ${view === 'layout' ? 'hidden' : ''} ${original ? 'bg-brand text-brand-ink' : 'glass'}`}
              aria-pressed={original}
              title={t.compareHint}
              onPointerDown={(e) => e.button === 0 && compare.press()}
              onPointerUp={compare.release}
              onPointerLeave={compare.release}
              onPointerCancel={compare.release}
              onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && !e.repeat && compare.press()}
              onKeyUp={compare.release}
              onContextMenu={(e) => e.preventDefault()}
            >
              {t.compare}
            </button>
          </div>
        </div>
        {/* Spec bar */}
        <button className="flex items-center gap-2 frost rounded-3xl px-4 py-2.5 text-left wide:order-2 wide:min-w-0 wide:flex-1" onClick={() => setSpecOpen(true)}>
          <span className="flex flex-1 flex-col">
            <span className="flex items-center gap-1.5 font-semibold text-tint-ink">
              <ShieldIcon className="size-4 shrink-0" />
              <span className="leading-snug wrap-anywhere">{presetLabel(p)}</span>
            </span>
            <span className="text-sm text-muted">
              {sizeLine(p)} · {pxLine(p)}
            </span>
          </span>
          <span className="shrink-0 text-sm text-muted max-[389px]:sr-only">{t.specOpen}</span>
          <Icon.chevron className="size-5 shrink-0 text-muted" />
        </button>
        {state.note && !doNotCrop && (
          <p className="m-0 flex items-start gap-2 rounded-xl bg-warn/10 px-3 py-2 text-sm text-warn wide:order-3 wide:basis-full" role="status">
            <span className="flex-1">{state.note}</span>
            <button className="rounded font-semibold underline hover:text-ink" onClick={() => set({ note: null })}>
              {t.close}
            </button>
          </p>
        )}
      </header>

      {/* Stage area */}
      <div className="relative flex flex-1 flex-col items-center px-3 py-2 wide:px-6 roomy:min-h-0">
        {/* Beside the photo, so undo is in reach from every tab. The print layout on phones has no edits to undo. */}
        <div role="group" aria-label={t.undoGroup} className={`absolute left-3 top-2 z-10 flex flex-col gap-2 wide:left-6 ${view === 'layout' ? 'phone:hidden' : ''}`}>
          <RoundBtn label={t.undo} show={edits.canUndo} onClick={edits.undo}>
            <Icon.undo />
          </RoundBtn>
          <RoundBtn label={t.redo} show={edits.canRedo} onClick={edits.redo}>
            <Icon.redo />
          </RoundBtn>
        </div>
        {/* The photo is sized to this box, so it is taken out of the flow: it can't hold the box open. */}
        <div ref={areaRef} className="relative min-h-[170px] w-full flex-1 wide:h-55 wide:flex-none roomy:h-auto roomy:min-h-0 roomy:flex-1">
          <div className="absolute inset-0 flex items-center justify-center">
            {view === 'photo' ? (
              <PhotoWithRulers box={besideUndo} spec={spec} p={p}>
                {(w) => (
                  <Stage
                    state={state}
                    spec={spec}
                    cut={cut}
                    outfitLayer={outfitLayer}
                    light={light}
                    skinMap={skinMap}
                    width={w}
                    flat
                    guides={guides && !doNotCrop && !original}
                    original={original}
                    interactive={!doNotCrop}
                    onFraming={(framing) => set({ framing })}
                  />
                )}
              </PhotoWithRulers>
            ) : (
              <SheetPreview single={single} paper={paper} landscape={landscape} p={p} copies={copies} cutGuides={cutGuides} box={box.w > 600 ? besideUndo : box} />
            )}
          </div>
        </div>
        {view === 'photo' ? (
          <div className="flex flex-col items-center gap-1 pt-2">
            <div className="relative z-10 flex flex-wrap justify-center gap-1.5 min-[390px]:gap-2">
              <button ref={lens} className="glass inline-flex min-h-10 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-sm min-[390px]:gap-1.5 min-[390px]:px-3" aria-haspopup="dialog" onClick={() => setPreviewOpen(true)}>
                <Icon.eye />
                {t.resultOpen}
              </button>
              {!doNotCrop && (
                <Pill pressed={guides} onClick={() => setGuides(!guides)} icon={<Icon.guides />}>
                  {t.guides}
                </Pill>
              )}
              {!doNotCrop && bg && baseCut && (
                <Pill pressed={!!state.touch} onClick={() => setArea(true)} icon={<Icon.hand />}>
                  {t.tabArea}
                </Pill>
              )}
            </div>
            {!doNotCrop && stats && (
              <p className={`m-0 flex min-h-6 items-center gap-1.5 text-center text-xs font-medium ${headOk ? 'text-ok' : 'text-warn'}`}>
                <span>
                  <span aria-hidden="true">{headOk ? '✓ ' : '! '}</span>
                  {(headOk ? t.headOk : stats.headPct < head[0] ? t.headSmall : t.headBig)(`${r1(stats.headPct)}%`, `${head[0]}–${head[1]}%${p.head_height_pct ? '' : ` ${t.appDefault}`}`)}
                </span>
                {!headOk && (
                  <button className="min-h-6 rounded-full px-2 font-semibold text-tint-ink underline underline-offset-2 hover:bg-tint" onClick={() => set((s) => refit(s))}>
                    {t.autoFit}
                  </button>
                )}
              </p>
            )}
          </div>
        ) : (
          <LayoutOptions paperId={paperId} setPaperId={setPaperId} landscape={landscape} setLandscape={setLandscape} copies={copies} setCopies={setCopies} cutGuides={cutGuides} setCutGuides={setCutGuides} p={p} />
        )}
      </div>

      {/* Bottom panel. On phones the print layout keeps only print and save: the photo is edited in the single photo view. */}
      <section className={`flex flex-col glass-thick mx-2 mb-2 rounded-[32px] wide:col-start-2 wide:row-start-2 wide:m-3 wide:mt-1 wide:min-h-0 wide:overflow-hidden ${view === 'layout' ? 'phone:wide:self-end' : ''}`} aria-label={t.editorTabs}>
        <div role="tablist" className={`seg mx-3 mt-3 ${view === 'layout' ? 'phone:hidden' : ''}`}>
          <GlassThumb index={TABS.findIndex((x) => x.id === tab)} />
          {TABS.map((x) => (
            <button
              key={x.id}
              role="tab"
              id={`tab-${x.id}`}
              aria-selected={tab === x.id}
              aria-controls="editor-panel"
              className={`min-h-10 whitespace-nowrap rounded-full text-sm ${tab === x.id ? 'font-semibold text-tint-ink' : 'text-muted hover:text-ink'}`}
              onClick={() => setTab(x.id)}
            >
              {x.label()}
            </button>
          ))}
        </div>
        <div id="editor-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className={`h-[190px] overflow-y-auto [@media(max-height:700px)]:h-[150px] px-4 pb-2 pt-2 wide:h-auto wide:min-h-0 wide:flex-1 ${view === 'layout' ? 'phone:hidden' : ''}`}>
          {doNotCrop && tab !== 'size' ? (
            <Notice tone="warn">{t.doNotCrop}</Notice>
          ) : tab === 'size' ? (
            <SizePanel state={state} set={set} refit={refit} onPickPreset={onPickPreset} onOpenAll={onOpenAll} onMarkers={() => setMarkersOpen(true)} doNotCrop={doNotCrop} />
          ) : tab === 'background' ? (
            <BackgroundPanel state={state} set={set} method={maskMethod} />
          ) : tab === 'retouch' ? (
            <RetouchPanel state={state} set={set} editsNo={editsNo} light={studioLight.run} aiEnhance={aiEnhance} posture={posture} />
          ) : (
            <OutfitPanel state={state} set={set} editsNo={editsNo} run={aiOutfit} />
          )}
        </div>
        <div className={`px-4 pt-2 ${view === 'layout' ? 'phone:pt-4' : ''}`} style={{ paddingBottom: '14px' }}>
          {view === 'layout' ? (
            <>
              <p className="m-0 mb-2 text-center text-xs text-muted" role={printMsg ? 'status' : undefined}>
                {printMsg ?? t.printHint}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  className="btn-primary min-h-13 flex-[999_1_9rem] gap-2 rounded-full text-lg"
                  aria-label={t.printSheetLabel}
                  disabled={printBusy || !single || !sheetLayout.cells.length}
                  onClick={doPrint}
                >
                  <Icon.printer />
                  {printBusy ? t.printing : t.printSheet}
                </button>
                <button className="btn-ghost min-h-13 flex-[1_0_auto] rounded-full px-6 text-lg" aria-label={t.saveSheet} onClick={() => setSaveOpen(true)}>
                  {t.saveNow}
                </button>
              </div>
            </>
          ) : (
            <button className="btn-primary min-h-13 w-full rounded-full text-lg" onClick={() => setSaveOpen(true)}>
              {t.saveDigital}
            </button>
          )}
        </div>
      </section>

      {/* Sheets and overlays */}
      <BottomSheet open={specOpen} onClose={() => setSpecOpen(false)} title={t.specDetails}>
        <div className="flex flex-col gap-3">
          <p className="m-0 text-lg font-semibold">{presetLabel(p)}</p>
          <p className="m-0 text-sm text-muted">{specLine(p)}</p>
          <Badges p={p} />
          {editsNo && <Notice tone="danger">{t.bgEditWarning}</Notice>}
          {presetNotes(p) && <p className="m-0 text-sm leading-relaxed text-muted">{presetNotes(p)}</p>}
          {!p.verified && <p className="m-0 text-sm text-warn">{t.presetUnverified}</p>}
          <Notice>{t.disclaimer}</Notice>
          <OfficialLink p={p} />
        </div>
      </BottomSheet>
      <ExportSheet open={saveOpen} onClose={() => setSaveOpen(false)} mode={view === 'layout' ? 'sheet' : 'single'} state={state} single={single} paper={paper} landscape={landscape} copies={copies} cutGuides={cutGuides} stats={stats} bg={bg} onAnother={onAnother} />
      {previewOpen && (
        <ResultPreview
          single={single}
          size={`${sizeLine(p)} · ${pxLine(p)}`}
          onClose={() => setPreviewOpen(false)}
          onSave={() => {
            setPreviewOpen(false);
            setSaveOpen(true);
          }}
        />
      )}
      <EditProgress job={job} succeeded={editSucceeded} onCancel={cancelEdit} />
      {area && bg && baseCut && (
        <AreaBrush
          src={dressed?.photo ?? photo.src}
          base={baseCut}
          touch={state.touch}
          bgColor={bg}
          onCancel={() => setArea(false)}
          onApply={(touch) => {
            set({ touch });
            setArea(false);
          }}
        />
      )}
      {markersOpen && (
        <div role="dialog" aria-modal="true" aria-label={t.markersTitle} className="fixed inset-0 z-50 flex flex-col gap-3 overflow-y-auto ambient p-4">
          <h2 className="m-0 text-xl font-semibold">{t.markersTitle}</h2>
          <p className="m-0 text-muted">{t.markersHelp}</p>
          <div className="mx-auto w-full max-w-xl">
            <MarkerEditor src={photo.src} markers={state.markers!} onChange={(m) => set({ markers: m, markerSource: 'user' })} />
          </div>
          <button
            className="btn-primary self-center rounded-full px-10"
            autoFocus
            onClick={() => {
              set((s) => {
                const next = { ...s, markerSource: 'user' as const };
                return { ...next, ...refit(next) };
              });
              setMarkersOpen(false);
            }}
          >
            {t.markersDone}
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------- stage helpers ---------- */

function PhotoWithRulers({ box, spec, p, children }: { box: { w: number; h: number }; spec: Spec; p: Preset; children: (w: number) => ReactNode }) {
  const ratio = spec.W / spec.H;
  const RULER = 22;
  const h = Math.max(120, Math.min(box.h - RULER - 4, (box.w - RULER * 2 - 8) / ratio));
  const w = h * ratio;
  const mm = (n: number) => +n.toFixed(1);
  return (
    <div className="grid" style={{ gridTemplateColumns: `${RULER}px ${w}px ${RULER}px`, gridTemplateRows: `${h}px ${RULER}px` }}>
      <div className="relative mr-1.5 flex items-center justify-end" aria-hidden="true">
        <span className="absolute inset-y-0 right-1 flex w-px flex-col justify-between">
          <span className="h-[calc(50%-58px)] bg-muted/40" />
          <span className="h-[calc(50%-58px)] bg-muted/40" />
        </span>
        <span className="absolute right-0 top-0 h-px w-2 bg-muted/40" />
        <span className="absolute bottom-0 right-0 h-px w-2 bg-muted/40" />
        <span className="relative shrink-0 whitespace-nowrap py-1 text-[11px] text-muted [writing-mode:vertical-rl] rotate-180">
          {h < 150 ? '' : `${mm(p.height_mm)}mm / `}{spec.H}px
        </span>
      </div>
      <div>{children(w)}</div>
      <span />
      <span />
      <div className="relative mt-1.5 flex justify-center" aria-hidden="true">
        <span className="absolute inset-x-0 top-1 flex h-px justify-between">
          <span className="w-[calc(50%-56px)] bg-muted/40" />
          <span className="w-[calc(50%-56px)] bg-muted/40" />
        </span>
        <span className="absolute left-0 top-0 h-2 w-px bg-muted/40" />
        <span className="absolute right-0 top-0 h-2 w-px bg-muted/40" />
        <span className="relative whitespace-nowrap px-1 text-[11px] leading-none text-muted">
          {w < 115 ? '' : `${mm(p.width_mm)}mm / `}{spec.W}px
        </span>
      </div>
    </div>
  );
}

function SheetPreview({ single, paper, landscape, p, copies, cutGuides, box }: { single: HTMLCanvasElement | null; paper: (typeof PAPERS)[number]; landscape: boolean; p: Preset; copies: number | null; cutGuides: boolean; box: { w: number; h: number } }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const PREVIEW_DPI = 110;
  const layout = useMemo(() => layoutSheet(paper, p.width_mm, p.height_mm, PREVIEW_DPI, copies, landscape), [paper, p, copies, landscape]);
  useEffect(() => {
    const c = ref.current;
    if (!c || !single) return;
    c.width = layout.sheetW;
    c.height = layout.sheetH;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    drawSheet(ctx, layout, single, cutGuides, PREVIEW_DPI);
  }, [single, layout, cutGuides]);
  const ratio = layout.sheetW / layout.sheetH;
  const h = Math.max(100, Math.min(box.h - 8, (box.w - 8) / ratio));
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={t.sheetAlt(layout.cells.length)}
      className="block bg-white shadow-[0_6px_24px_var(--color-shadow-strong)]"
      style={{ height: h, width: h * ratio }}
    />
  );
}

function LayoutOptions(props: { paperId: string; setPaperId: (s: string) => void; landscape: boolean; setLandscape: (b: boolean) => void; copies: number | null; setCopies: (n: number | null) => void; cutGuides: boolean; setCutGuides: (b: boolean) => void; p: Preset }) {
  const paper = PAPERS.find((x) => x.id === props.paperId)!;
  const max = useMemo(() => {
    const l = layoutSheet(paper, props.p.width_mm, props.p.height_mm, 100, null, props.landscape);
    return l.cols * l.rows;
  }, [paper, props.p, props.landscape]);
  // A count picked for a roomier page is capped to what this one holds.
  const n = Math.min(props.copies ?? max, max);
  const setN = (v: number) => props.setCopies(Math.max(1, Math.min(max, v)) === max ? null : Math.max(1, Math.min(max, v)));
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-2 pt-2 min-[420px]:gap-x-3 text-sm">
      {/* Two fixed groups, so the rotate button stays put when its label changes. */}
      <div className="flex items-center gap-2 min-[420px]:gap-3">
        <div className="seg" role="radiogroup" aria-label={t.paper}>
          <GlassThumb index={PAPERS.findIndex((x) => x.id === props.paperId)} />
          {PAPERS.map((x) => (
            <button key={x.id} role="radio" aria-checked={props.paperId === x.id} className={`min-h-9 rounded-full px-2 min-[420px]:px-3 ${props.paperId === x.id ? 'font-semibold text-tint-ink' : 'text-muted hover:text-ink'}`} onClick={() => props.setPaperId(x.id)}>
              {x.label}
            </button>
          ))}
        </div>
        <button
          className="frost inline-flex min-h-9 items-center gap-1.5 rounded-full px-3"
          onClick={() => props.setLandscape(!props.landscape)}
          aria-label={props.landscape ? t.rotateToPortrait : t.rotateToLandscape}
          title={props.landscape ? t.rotateToPortrait : t.rotateToLandscape}
        >
          <Icon.rotatePage className="size-4" />
          {props.landscape ? t.landscape : t.portrait}
        </button>
      </div>
      <div className="flex items-center gap-2 min-[420px]:gap-3">
        <div className="flex items-center gap-1" role="group" aria-label={t.copies}>
          <button className="frost size-9 rounded-full text-lg" disabled={n <= 1} onClick={() => setN(n - 1)} aria-label={`${t.copies} −1`}>
            −
          </button>
          <CopiesInput n={n} max={max} onCommit={setN} />
          <button className="frost size-9 rounded-full text-lg" disabled={n >= max} onClick={() => setN(n + 1)} aria-label={`${t.copies} +1`}>
            +
          </button>
        </div>
        <label className="flex min-h-9 items-center gap-2">
          <input type="checkbox" className="size-4" checked={props.cutGuides} onChange={(e) => props.setCutGuides(e.target.checked)} />
          {t.cutGuides}
        </label>
      </div>
      {!max && <p className="m-0 w-full text-center text-accent">{t.sheetNoFit}</p>}
    </div>
  );
}

/** Typed copy count: free typing while focused, clamped to 1..max on Enter or blur. */
function CopiesInput({ n, max, onCommit }: { n: number; max: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!note) return;
    const id = setTimeout(() => setNote(null), 2500);
    return () => clearTimeout(id);
  }, [note]);
  const commit = () => {
    if (draft === null) return;
    const v = parseInt(draft, 10);
    setDraft(null);
    if (!Number.isFinite(v)) return; // empty or junk: keep the old count
    const c = Math.max(1, Math.min(max, v));
    if (c !== v) setNote(t.copiesRange(max));
    onCommit(c);
  };
  const disabled = max < 1;
  return (
    <span className="relative inline-flex items-center gap-1 tabular-nums">
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={max}
        step={1}
        disabled={disabled}
        value={draft ?? String(n)}
        aria-label={t.copiesInput(max)}
        title={t.copiesRange(max)}
        className="h-9 w-14 rounded-lg border border-line bg-panel text-center text-base [appearance:textfield] focus-visible:outline-2 focus-visible:outline-brand focus:border-brand [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          else if (e.key === 'Escape') {
            setDraft(null);
            e.currentTarget.blur();
          }
        }}
      />
      <span className="text-muted">/ {max}</span>
      <span className="sr-only" aria-live="polite">{note ?? ''}</span>
      {note && (
        <span className="absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-xs text-bg shadow" aria-hidden>
          {note}
        </span>
      )}
    </span>
  );
}

function Pill({ pressed, onClick, icon, children }: { pressed: boolean; onClick: () => void; icon: ReactNode; children: ReactNode }) {
  return (
    <button className={`inline-flex min-h-10 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-sm min-[390px]:gap-1.5 min-[390px]:px-3 ${pressed ? 'bg-brand text-brand-ink hover:bg-brand-hover' : 'glass'}`} aria-pressed={pressed} onClick={onClick}>
      {icon}
      {children}
    </button>
  );
}

/* ---------- panels ---------- */

function SizePanel({ state, set, refit, onPickPreset, onOpenAll, onMarkers, doNotCrop }: { state: AppState; set: (p: Patch) => void; refit: (s: AppState) => Partial<AppState>; onPickPreset: (p: Preset) => void; onOpenAll: (custom: boolean) => void; onMarkers: () => void; doNotCrop: boolean }) {
  const cur = state.preset!;
  // Fixed order, so the tiles don't jump around when one is picked; a size from the full list goes first.
  const quick = SIZE_IDS.map((id) => PRESETS.find((p) => p.id === id)).filter((p): p is Preset => !!p);
  const list = quick.some((p) => p.id === cur.id) ? quick : [cur, ...quick];
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Sideways only: scrollIntoView would also scroll the panel and the page, away from the photo
    const box = row.current?.getBoundingClientRect();
    const tile = row.current?.querySelector('[aria-checked="true"]')?.getBoundingClientRect();
    if (!box || !tile) return;
    const by = tile.left < box.left ? tile.left - box.left : Math.max(0, Math.min(tile.right - box.right, tile.left - box.left));
    if (by) row.current!.scrollBy({ left: by, behavior: 'smooth' });
  }, [cur.id]);
  // Short names on the tiles, but keep the size in the name when two tiles would read the same (e.g. two 2-inch sizes).
  const shortCount = new Map<string, number>();
  for (const p of list) shortCount.set(presetShortLabel(p), (shortCount.get(presetShortLabel(p)) ?? 0) + 1);
  const tileLabel = (p: Preset) => (INCH_IDS.includes(p.id) || shortCount.get(presetShortLabel(p))! > 1 ? presetLabel(p) : presetShortLabel(p));
  const f = state.framing!;
  const step = (cur.width_px || 300) / 60;
  const deg = Math.round(((f.rot * 180) / Math.PI) * 10) / 10;
  return (
    <div className="flex flex-col gap-3">
      {/* On desktop, Custom/All sit in one row above the tiles so the tile row gets the panel's full width. */}
      {/* On phones they are stacked beside the tiles. With large text there is no room for that: they go above, side by side. */}
      <div className="flex flex-wrap gap-2 wide:flex-col wide:flex-nowrap">
        <div className="flex min-w-min flex-[1_0_min-content] flex-wrap gap-2 wide:flex-none">
          <button className="flex min-h-11 flex-[1_0_auto] items-center gap-1.5 whitespace-nowrap rounded-2xl frost px-3 text-sm" onClick={() => onOpenAll(true)}>
            <Icon.custom className="size-4" /> {t.quickCustom}
          </button>
          <button className="flex min-h-11 flex-[1_0_auto] items-center gap-1.5 whitespace-nowrap rounded-2xl frost px-3 text-sm" onClick={() => onOpenAll(false)}>
            <Icon.grid className="size-4" /> {t.seeAll}
          </button>
        </div>
        <ScrollRow ref={row} wrapClassName="flex-[999_1_180px] wide:flex-none" className="flex snap-x snap-mandatory gap-2 scroll-px-11" role="radiogroup" aria-label={t.presetsLabel}>
          {list.map((p) => {
            const on = p.id === cur.id;
            return (
              <button
                key={p.id}
                role="radio"
                aria-checked={on}
                className={`flex w-32 min-w-min shrink-0 snap-start flex-col items-center justify-center rounded-2xl border px-2 py-2 text-center ${on ? 'border-brand bg-tint text-tint-ink' : 'border-line bg-panel hover:border-brand/40 hover:bg-tint'}`}
                onClick={() => !on && onPickPreset(p)}
              >
                <span className="line-clamp-3 text-sm font-semibold leading-snug" title={presetLabel(p)}>{tileLabel(p)}</span>
                <span className="text-xs text-muted">{pxLine(p)}</span>
              </button>
            );
          })}
        </ScrollRow>
      </div>
      {!doNotCrop && (
        <>
          <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label={t.position}>
            <span className="text-sm font-semibold">{t.position}</span>
            <MiniBtn label={t.zoomOut} onClick={() => set({ framing: zoom(f, 1 / 1.03) })}>−</MiniBtn>
            <MiniBtn label={t.zoomIn} onClick={() => set({ framing: zoom(f, 1.03) })}>+</MiniBtn>
            <MiniBtn label={t.moveUp} onClick={() => set({ framing: nudge(f, 0, -step) })}>↑</MiniBtn>
            <MiniBtn label={t.moveDown} onClick={() => set({ framing: nudge(f, 0, step) })}>↓</MiniBtn>
            <button className="min-h-9 rounded-full frost px-3 text-sm" onClick={() => set((s) => refit(s))}>
              {t.autoFit}
            </button>
            <button className="min-h-9 rounded-full frost px-3 text-sm" onClick={onMarkers}>
              {t.markersEdit}
            </button>
          </div>
          <Slider id="tilt" label={t.rotate} min={-10} max={10} step={0.5} value={deg} unit="°" onChange={(v) => set({ framing: { ...f, rot: (v * Math.PI) / 180 } })} />
          {state.preset!.digital_edits_allowed === 'no' && <p className="m-0 text-xs text-muted">{t.straightenCamera}</p>}
          {state.markerSource === 'guess' && <p className="m-0 text-sm text-warn">{t.markersUnconfirmed(t.markersEdit)}</p>}
        </>
      )}
    </div>
  );
}

function BackgroundPanel({ state, set, method }: { state: AppState; set: (p: Patch) => void; method: Mask['method'] | null }) {
  const p = state.preset!;
  const bg = state.bg;
  const setBg = (patch: Partial<AppState['bg']>) => set((s) => ({ bg: { ...s.bg, ...patch } }));
  const swatches = [...new Set([...p.background_colors, p.default_background, ...SWATCHES].map((c) => c.toUpperCase()))];
  const choose = (c: string) => setBg({ color: c, mode: 'replace' });
  return (
    <div className="flex flex-col gap-3">
      {p.digital_edits_allowed === 'no' && <Notice tone="danger">{t.bgEditWarning}</Notice>}
      <div className="no-scrollbar -mx-1 flex items-start gap-1 overflow-x-auto px-1 py-1" role="radiogroup" aria-label={t.bgColorLabel}>
        <button
          role="radio"
          aria-checked={bg.mode === 'keep'}
          className="group flex w-16 shrink-0 flex-col items-center gap-1 rounded-xl text-center text-xs leading-tight"
          onClick={() => setBg({ mode: 'keep' })}
        >
          <span className={`lit flex size-12 items-center justify-center rounded-full border-2 border-dashed border-line transition-shadow duration-150 ease-in-out ${bg.mode === 'keep' ? 'ring-4 ring-brand' : 'group-hover:ring-2 group-hover:ring-brand/40'}`}>
            <svg viewBox="0 0 24 24" className="size-5 text-muted" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
              <circle cx="12" cy="12" r="8" />
              <path d="M6.5 17.5l11-11" />
            </svg>
          </span>
          {t.bgKeep}
        </button>
        {swatches.map((c) => {
          const on = bg.mode === 'replace' && bg.color.toUpperCase() === c;
          const suggested = c === p.default_background.toUpperCase();
          const name = COLOR_NAME[c] ? t.colorNames[COLOR_NAME[c]] : c;
          return (
            <button key={c} role="radio" aria-checked={on} aria-label={suggested ? `${name}, ${t.bgSuggested}` : name} title={c} className="group flex w-16 shrink-0 flex-col items-center gap-1 rounded-xl text-center text-xs leading-tight" onClick={() => choose(c)}>
              <span className={`lit block size-12 rounded-full border border-line transition-shadow duration-150 ease-in-out ${on ? 'ring-4 ring-brand' : 'group-hover:ring-2 group-hover:ring-brand/40'}`} style={{ background: c }} />
              <span aria-hidden="true">{name}</span>
              {suggested && (
                <span aria-hidden="true" className="-mt-0.5 font-semibold text-ok">
                  {t.bgSuggested}
                </span>
              )}
            </button>
          );
        })}
        <label className="group flex w-16 shrink-0 cursor-pointer flex-col items-center gap-1 rounded-xl text-center text-xs leading-tight has-[input:focus-visible]:outline-3 has-[input:focus-visible]:outline-offset-3 has-[input:focus-visible]:outline-focus">
          <span className="lit relative block size-12 overflow-hidden rounded-full border border-line transition-shadow duration-150 ease-in-out group-hover:ring-2 group-hover:ring-brand/40" style={{ background: 'conic-gradient(red, yellow, lime, cyan, blue, magenta, red)' }}>
            <input id="bg-custom" type="color" className="absolute inset-0 size-full cursor-pointer opacity-0" value={bg.color.length === 7 ? bg.color : '#ffffff'} onChange={(e) => choose(e.target.value.toUpperCase())} />
          </span>
          {t.bgCustom}
        </label>
      </div>
      {bg.mode === 'replace' && <EdgePanel state={state} set={set} method={method} />}
    </div>
  );
}

function EdgePanel({ state, set, method }: { state: AppState; set: (p: Patch) => void; method: Mask['method'] | null }) {
  const bg = state.bg;
  const setBg = (patch: Partial<AppState['bg']>) => set((s) => ({ bg: { ...s.bg, ...patch } }));
  const edge = method === 'edge';
  useEffect(() => {
    if (!edge || bg.mode !== 'replace') return;
    const id = setTimeout(() => set({ mask: plainWallMask(state.photo!.src, bg.tolerance) }), 150);
    return () => clearTimeout(id);
  }, [bg.tolerance]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    // Most photos need none of this, so it stays folded until asked for.
    <details className="group">
      <summary className="flex min-h-11 list-none items-center justify-between frost rounded-2xl px-4 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        {t.edgeOpen}
        <Icon.chevron className="size-4 rotate-90 text-muted transition-transform group-open:-rotate-90" />
      </summary>
      <div className="flex flex-col gap-3 pb-1 pt-3">
        <p className="m-0 text-xs text-muted">{t.areaIntro}</p>
        {edge && <Slider id="bg-tol" label={t.edgeTolerance} min={0} max={100} step={1} value={bg.tolerance} onChange={(v) => setBg({ tolerance: v })} help={t.edgeToleranceHelp} />}
        <Slider id="bg-soft" label={t.edgeSoftness} min={0} max={12} step={0.5} value={bg.softness} onChange={(v) => setBg({ softness: v })} />
        <Slider id="bg-tight" label={t.edgeTighten} min={-1} max={1} step={0.05} value={bg.tighten} onChange={(v) => setBg({ tighten: v })} />
        {method !== 'birefnet' && <Slider id="bg-hair" label={t.edgeHair} min={0} max={100} step={5} value={bg.hair} onChange={(v) => setBg({ hair: v })} help={t.edgeHairHelp} />}
        <p className="m-0 text-xs text-muted">
          {method === 'birefnet' ? t.maskMethodHq : edge ? t.maskMethodEdge : t.maskMethodAi}
          {state.touch ? ` · ${t.areaEdited}` : ''}
        </p>
      </div>
    </details>
  );
}

const outfitLabel = (id: OutfitId) => (id === 'none' ? t.outfitNone : t.outfitNames[id]);

function OutfitPanel({ state, set, editsNo, run }: { state: AppState; set: (p: Patch) => void; editsNo: boolean; run: AiOutfitRun }) {
  const o = state.outfit;
  const setO = (patch: Partial<AppState['outfit']>) => set((s) => ({ outfit: { ...s.outfit, ...patch } }));
  // AI outfits are listed only where this site serves the model (not in the artifact build).
  const [aiOk, setAiOk] = useState(false);
  useEffect(() => {
    let live = true;
    aiOutfitAvailable().then((ok) => live && setAiOk(ok));
    return () => {
      live = false;
    };
  }, []);
  const ai = isAiOutfit(o.id);
  const cloudOk = cloudOutfitConfigured();
  const paused = cloudOk && cloudPaused();
  const cloudOn = cloudOk && o.cloud && !paused;
  const status =
    !ai || run.status === 'off'
      ? null
      : run.status === 'loading'
        ? t.outfitAiLoading(Math.round(run.loaded / 1e6), Math.round(run.total / 1e6))
        : run.status === 'working'
          ? cloudOn && cloudConsent() === 'yes'
            ? t.outfitCloudWorking
            : t.outfitAiWorking
          : run.status === 'failed'
            ? run.fellBack === 'needsCloud'
              ? paused
                ? t.outfitNeedsCloudPaused
                : t.outfitNeedsCloud
              : run.fellBack === 'quota'
                ? t.outfitNeedsCloudPaused
                : run.fellBack
                  ? t.outfitCloudNoAnswer
                  : t.outfitAiFailed
            : null;
  // made on this device because the cloud couldn't answer: say why, quietly
  const fellBack = run.status === 'done' || run.status === 'failed' ? run.fellBack : undefined;
  // Cloud is the first choice, but the photo is sent only after the user agrees once.
  // `asking` holds the outfit to switch to once they answer.
  const [asking, setAsking] = useState<OutfitId | null>(null);
  const pick = (id: OutfitId) => (cloudOn && isAiOutfit(id) && cloudConsent() !== 'yes' ? setAsking(id) : setO({ id }));
  const setCloud = (on: boolean) => {
    if (on && cloudConsent() !== 'yes') setAsking(o.id);
    else {
      if (!on) setCloudConsent(false);
      setO({ cloud: on });
    }
  };
  const answer = (yes: boolean) => {
    setCloudConsent(yes);
    setO({ id: asking ?? o.id, cloud: yes });
    setAsking(null);
  };
  // Groups of outfits (women, men, kids, Thai) where the cloud model can make them; without it,
  // only the outfits the on-device model knows.
  const [group, setGroup] = useState<OutfitGroup>(isAiOutfit(o.id) ? groupOf(o.id) : 'women');
  const shown: OutfitId[] = cloudOk ? ['none', ...OUTFIT_CATALOG[group]] : ['none', ...AI_OUTFITS];
  const usable = (id: OutfitId) => !isAiOutfit(id) || cloudOn || (onDevice(id) && aiOk);
  const option = (id: OutfitId) => (
    <button key={id} role="radio" aria-checked={o.id === id} className={`group relative flex w-20 shrink-0 flex-col items-center gap-1 rounded-xl text-xs ${usable(id) ? '' : 'opacity-45'}`} onClick={() => pick(id)}>
      <span className={`lit block size-16 overflow-hidden rounded-xl bg-panel transition-shadow duration-150 ease-in-out ${o.id === id ? 'ring-3 ring-brand' : 'ring-1 ring-line group-hover:ring-2 group-hover:ring-brand/40'}`}>
        <OutfitThumb id={id} />
      </span>
      {isAiOutfit(id) && <span className="absolute top-1 right-2 rounded-md bg-brand px-1 text-[10px] font-bold text-brand-ink">AI</span>}
      <span className="leading-tight">{outfitLabel(id)}</span>
    </button>
  );
  return (
    <div className="flex flex-col gap-2">
      <OptionalTag />
      {editsNo && o.id !== 'none' && <Notice tone="danger">{t.outfitNoEdits}</Notice>}
      {status && (
        <p className={`m-0 text-sm font-semibold ${run.status === 'failed' ? 'text-accent' : 'text-brand'}`} role="status" aria-live="polite">
          {status}
        </p>
      )}
      {fellBack && run.status === 'done' && (
        <p className="m-0 text-xs text-muted" role="status">
          {fellBack === 'quota' ? t.outfitCloudQuota : t.outfitCloudFellBack}
        </p>
      )}
      {cloudOk && (
        <div className="no-scrollbar -m-1 flex gap-1 overflow-x-auto p-1" role="tablist" aria-label={t.tabOutfit}>
          {OUTFIT_GROUPS.map((g) => (
            <button
              key={g}
              role="tab"
              aria-selected={group === g}
              className={`min-h-9 shrink-0 rounded-full px-3 text-sm font-semibold transition-colors ${group === g ? 'bg-brand text-brand-ink' : 'text-muted ring-1 ring-line hover:text-ink'}`}
              onClick={() => setGroup(g)}
            >
              {t.outfitGroups[g]}
            </button>
          ))}
        </div>
      )}
      {aiOk || cloudOk ? (
        // keyed by group, so switching groups starts again from the first outfit
        <ScrollRow key={group} className="flex gap-2 scroll-px-11" role="radiogroup" aria-label={cloudOk ? t.outfitGroups[group] : t.tabOutfit}>
          {shown.map(option)}
        </ScrollRow>
      ) : (
        <p className="m-0 text-sm text-muted">{t.outfitAiUnavailable}</p>
      )}
      {cloudOk && (
        <div className="flex flex-col gap-1">
          <label htmlFor="outfit-cloud" className="flex items-center justify-between gap-3 text-sm font-semibold">
            {t.outfitCloud}
            <input id="outfit-cloud" type="checkbox" role="switch" checked={o.cloud} onChange={(e) => setCloud(e.target.checked)} />
          </label>
          <p className="m-0 text-xs text-muted">{paused && o.cloud ? t.outfitCloudPaused : t.outfitCloudHint}</p>
        </div>
      )}
      {aiOk && !cloudOn && <p className="m-0 text-xs text-muted">{t.outfitAiIntro}</p>}
      {/* On <body>: inside the glass panel it would open under the buttons on the photo */}
      {asking !== null &&
        createPortal(
          <div className="fixed inset-0 z-50 flex overflow-y-auto bg-black/30 p-4" onKeyDown={(e) => e.key === 'Escape' && setAsking(null)}>
            <div role="alertdialog" aria-modal="true" aria-labelledby="cloud-title" aria-describedby="cloud-body" className="m-auto flex w-full max-w-sm flex-col gap-3 glass-thick rounded-[36px] p-6">
              {/* a mistaken tap: close without answering, so the outfit and the cloud choice stay as they were */}
              <button className="-mt-2 -ml-2 inline-flex min-h-11 items-center gap-1 self-start rounded-full pr-4 pl-2 text-sm font-semibold hover:bg-tint" onClick={() => setAsking(null)} autoFocus>
                <Icon.back className="size-5" />
                {t.back}
              </button>
              <h2 id="cloud-title" className="m-0 text-lg font-bold">
                {t.outfitCloudConsentTitle}
              </h2>
              <p id="cloud-body" className="m-0 text-sm text-muted">
                {t.outfitCloudConsentBody}
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <button className="btn-ghost rounded-full text-sm" onClick={() => answer(false)}>
                  {t.outfitCloudCancel}
                </button>
                <button
                  className="btn-primary rounded-full text-sm"
                  onClick={() => answer(true)}
                >
                  {t.outfitCloudAgree}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

// Tile pictures: clothes alone, made with FLUX.2 [klein] 4B (see THIRD_PARTY_NOTICES.md).
const TILES = import.meta.glob('../assets/outfits/*.webp', { eager: true, import: 'default' }) as Record<string, string>;
const OUTFIT_PHOTO = (id: Exclude<OutfitId, 'none'>): string | undefined =>
  id === 'ai_navy' ? outfitNavy : id === 'ai_black' ? outfitBlack : id === 'ai_white' ? outfitWhite : TILES[`../assets/outfits/${id}.webp`];

/** Tile picture for an outfit: the clothes alone (no head or neck). "None" is a dashed outline. */
function OutfitThumb({ id }: { id: OutfitId }) {
  const drawn = (
    <svg viewBox="-1.6 -1.18 3.2 3.2" className="size-full" aria-hidden="true">
      {id === 'none' ? (
        <path d="M-1.6 2L-1.6 0.5C-1.25 0.22-0.8 0.12-0.42 0L0.42 0C0.8 0.12 1.25 0.22 1.6 0.5L1.6 2Z" fill="none" stroke="var(--color-line)" strokeWidth="0.06" strokeDasharray="0.12 0.1" />
      ) : (
        outfitParts(id).map((pt, i) => <path key={i} d={pt.d} fill={pt.fill} stroke={pt.stroke} strokeWidth={pt.width} />)
      )}
    </svg>
  );
  const src = id === 'none' ? undefined : OUTFIT_PHOTO(id);
  if (!src) return drawn;
  return <Photo src={src} className="block size-full" position="center bottom" fallback={drawn} />;
}

/** Shown only while it can do something. It keeps its place when hidden, so redo never slides under a finger tapping undo. */
function RoundBtn({ label, show, onClick, children }: { label: string; show: boolean; onClick: () => void; children: ReactNode }) {
  const ref = useRef<HTMLButtonElement>(null);
  // Keyboard users: when the focused button goes away, move to the other one.
  useLayoutEffect(() => {
    const el = ref.current;
    if (show || !el || document.activeElement !== el) return;
    ((el.nextElementSibling ?? el.previousElementSibling) as HTMLElement | null)?.focus();
  }, [show]);
  return (
    <button ref={ref} className={`glass inline-flex size-10 items-center justify-center rounded-full ${show ? '' : 'invisible'}`} aria-label={label} title={label} onClick={onClick}>
      {children}
    </button>
  );
}

function MiniBtn({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button className="frost size-9 rounded-full text-base" aria-label={label} title={label} onClick={onClick}>
      {children}
    </button>
  );
}
