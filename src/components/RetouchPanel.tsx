// The Retouch tab: a row of icon tools. Tapping one opens its options in the same panel, with one
// slider at a time, so the photo stays in view. Every slider starts at 0 (nothing changed).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../i18n';
import type { Patch } from '../App';
import type { AppState } from '../state';
import { turn } from '../lib/geometry';
import { BEAUTY_KEYS, BEAUTY_LEVELS, LIGHT_KEYS, LIP_COLORS, MAKEUP_KEYS, beautyLevel, initialRetouch, type BeautyLevel, type Retouch, type RetouchKey } from '../lib/retouch';
import { correctPosture, type PostureResult } from '../lib/autoPosture';
import { MAX_SHOULDERS, MAX_TURN } from '../lib/posture';
import { BLUR } from '../lib/enhance';
import { studioLightAvailable } from '../lib/studioLight';
import type { StudioLightRun } from '../lib/useStudioLight';
import { aiEnhanceConfigured } from '../config/cloud';
import { enhanceConsent, giveEnhanceConsent } from '../lib/aiEnhance';
import type { AiEnhanceRun } from '../lib/useAiEnhance';
import { Icon } from './Art';
import { OptionalTag, Slider } from './Controls';
import Notice from './Notice';
import ScrollRow from './ScrollRow';

type Tool = 'shape' | 'posture' | 'whiten' | 'beauty' | 'light' | 'makeup' | 'sharpen';
const TOOLS: Tool[] = ['shape', 'posture', 'whiten', 'beauty', 'light', 'makeup', 'sharpen'];

/** One option of a tool: a slider, or something of its own. */
type OptionId = RetouchKey | 'tilt' | 'auto' | 'studio' | 'straighten';
const OPTIONS: Record<Exclude<Tool, 'sharpen'>, OptionId[]> = {
  shape: ['slim', 'jaw', 'eyes', 'nose'],
  posture: ['straighten', 'tilt', 'turn', 'shoulders'],
  whiten: ['whiten', 'tone'],
  beauty: ['auto', ...BEAUTY_KEYS],
  light: ['studio', ...LIGHT_KEYS],
  makeup: [...MAKEUP_KEYS],
};
/** Sliders that go both ways from the middle. */
const TWO_WAY: OptionId[] = ['tone', 'brightness', 'contrast'];
const NEEDS_NO_FACE: OptionId[] = ['tilt', 'studio', 'brightness', 'contrast'];
/** Posture sliders are in degrees, both ways from the middle. */
const DEGREES: Partial<Record<OptionId, number>> = { turn: MAX_TURN, shoulders: MAX_SHOULDERS };
const LEVELS = Object.keys(BEAUTY_LEVELS) as BeautyLevel[];

const DEG = 180 / Math.PI;
/** Most the head can be turned by hand, in degrees. */
const MAX_TILT = 15;

/** The tilt the app picked by itself: level eyes, or the photo as it is where edits are refused. */
const autoRot = (s: AppState) => (s.preset?.digital_edits_allowed === 'no' ? 0 : (s.markers?.roll ?? 0));
/** Clockwise turn added by the user, in degrees (steps of 0.5). */
const tiltOf = (s: AppState) => (s.framing ? Math.round((autoRot(s) - s.framing.rot) * DEG * 2) / 2 || 0 : 0);
const setTilt = (deg: number) => (s: AppState): Partial<AppState> => (s.framing && s.markers ? { framing: turn(s.framing, autoRot(s) - deg / DEG, s.markers.eyes) } : {});

function optionOn(s: AppState, id: OptionId): boolean {
  if (id === 'tilt') return tiltOf(s) !== 0;
  if (id === 'studio') return s.light.on;
  if (id === 'auto' || id === 'straighten') return false; // their sliders have their own dots
  return s.retouch[id] !== 0;
}
const toolOn = (s: AppState, tool: Tool) => (tool === 'sharpen' ? s.enhance.on || s.aiEnhance.on : OPTIONS[tool].some((o) => optionOn(s, o)));

/** Put one tool back to "nothing changed". */
const resetTool = (tool: Exclude<Tool, 'sharpen'>) => (s: AppState): Partial<AppState> => {
  const retouch: Retouch = { ...s.retouch };
  for (const o of OPTIONS[tool]) if (o !== 'tilt' && o !== 'studio' && o !== 'auto' && o !== 'straighten') retouch[o] = 0;
  if (tool === 'makeup') retouch.lipColor = initialRetouch.lipColor;
  return {
    retouch,
    ...(tool === 'posture' ? setTilt(0)(s) : {}),
    ...(tool === 'light' ? { light: { ...s.light, on: false } } : {}),
  };
};

interface Props {
  state: AppState;
  set: (p: Patch) => void;
  editsNo: boolean;
  light: StudioLightRun;
  aiEnhance: AiEnhanceRun;
}

export default function RetouchPanel({ state, set, editsNo, light, aiEnhance }: Props) {
  const [tool, setTool] = useState<Tool | null>(null);
  const [picked, setPicked] = useState<Partial<Record<Tool, OptionId>>>({});
  // Keyboard and screen reader users: focus goes into the tool, and back to its icon on closing.
  const backRef = useRef<HTMLButtonElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const last = useRef<Tool | null>(null);
  const posture = useStraighten(state, set);
  useEffect(() => {
    if (tool) backRef.current?.focus({ preventScroll: true });
    else if (last.current) rowRef.current?.querySelector<HTMLElement>(`[data-tool="${last.current}"]`)?.focus();
    last.current = tool;
  }, [tool]);

  /** Tapping Posture corrects it straight away, unless it is corrected already or this document refuses edits. */
  const open = (id: Tool) => {
    setTool(id);
    if (id !== 'posture' || editsNo || !state.face) return;
    setPicked((p) => ({ ...p, posture: 'straighten' }));
    if (!state.retouch.turn && !state.retouch.shoulders) void posture.run();
  };

  if (!tool)
    return (
      <div className="flex flex-col gap-2">
        <OptionalTag />
        <ScrollRow ref={rowRef} className="flex gap-1 scroll-px-11 wide:grid wide:grid-cols-4 wide:gap-y-3" role="group" aria-label={t.tabRetouch}>
          {TOOLS.map((id) => {
            const on = toolOn(state, id);
            const G = GLYPHS[id];
            return (
              <button key={id} data-tool={id} className="flex w-[76px] shrink-0 flex-col items-center gap-1 rounded-2xl px-1 py-1.5 text-center hover:bg-tint wide:w-auto" onClick={() => open(id)}>
                <span className={`relative ${on ? 'text-tint-ink' : ''}`}>
                  <G />
                  {on && <span className="absolute -right-1.5 -top-0.5 size-2 rounded-full bg-brand" />}
                </span>
                <span className="text-xs leading-tight">{t.retouchTools[id]}</span>
                {on && <span className="sr-only">({t.retouchInUse})</span>}
              </button>
            );
          })}
        </ScrollRow>
        {editsNo ? <Notice tone="danger">{t.bgEditWarning}</Notice> : <p className="m-0 text-xs text-muted">{t.retouchIntro}</p>}
      </div>
    );

  const option = tool === 'sharpen' ? null : (picked[tool] ?? OPTIONS[tool][0]);
  return (
    <div className="flex flex-col gap-2" onKeyDown={(e) => e.key === 'Escape' && !e.defaultPrevented && setTool(null)}>
      <div className="-my-1 flex min-h-10 items-center gap-1">
        <button ref={backRef} className="-ml-2 inline-flex size-10 shrink-0 items-center justify-center rounded-full hover:bg-tint" aria-label={t.retouchBack} title={t.retouchBack} onClick={() => setTool(null)}>
          <Icon.back className="size-5" />
        </button>
        <h3 className="m-0 flex-1 text-base font-semibold">{t.retouchTools[tool]}</h3>
        {tool !== 'sharpen' && toolOn(state, tool) && (
          <button className="min-h-10 rounded-full px-3 text-sm font-semibold text-tint-ink hover:bg-tint" onClick={() => {
              if (tool === 'posture') posture.clear();
              set(resetTool(tool));
            }}>
            {t.reset}
          </button>
        )}
      </div>
      {tool === 'sharpen' ? (
        <>
          <SharpenBlock state={state} set={set} editsNo={editsNo} />
          {aiEnhanceConfigured() && (
            <>
              <hr className="m-0 border-line" />
              <OptionalTag />
              <AiEnhanceBlock state={state} editsNo={editsNo} run={aiEnhance} />
            </>
          )}
        </>
      ) : (
        <>
          <ScrollRow key={tool} className="flex gap-1.5 scroll-px-11" role="radiogroup" aria-label={t.retouchTools[tool]}>
            {OPTIONS[tool].map((o) => (
              <button
                key={o}
                role="radio"
                aria-checked={option === o}
                className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-sm ${option === o ? 'bg-brand font-semibold text-brand-ink' : 'frost'}`}
                onClick={() => setPicked((p) => ({ ...p, [tool]: o }))}
              >
                {t.retouchOptions[o]}
                {optionOn(state, o) && <span className={`size-1.5 rounded-full ${option === o ? 'bg-brand-ink' : 'bg-brand'}`} />}
              </button>
            ))}
          </ScrollRow>
          <OptionBody id={option!} state={state} set={set} light={light} posture={posture} />
          {editsNo ? <Notice tone="danger">{t.bgEditWarning}</Notice> : <OptionalTag />}
        </>
      )}
    </div>
  );
}

function OptionBody({ id, state, set, light, posture }: { id: OptionId; state: AppState; set: (p: Patch) => void; light: StudioLightRun; posture: StraightenRun }) {
  const r = state.retouch;
  const setR = (patch: Partial<Retouch>) => set((s) => ({ retouch: { ...s.retouch, ...patch } }));
  if (!state.face && !NEEDS_NO_FACE.includes(id)) return <p className="m-0 text-sm text-warn">{t.retouchNoFace}</p>;
  if (id === 'straighten') return <StraightenBlock run={posture} retouch={r} />;
  if (id === 'studio') return <StudioLightBlock state={state} set={set} run={light} />;
  if (id === 'tilt') return <Slider id="rt-tilt" label={t.retouchOptions.tilt} min={-MAX_TILT} max={MAX_TILT} step={0.5} unit="°" value={tiltOf(state)} onChange={(v) => set(setTilt(v))} />;
  if (id === 'auto') {
    const level = beautyLevel(r);
    return (
      <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label={t.retouchOptions.auto}>
        {LEVELS.map((l) => (
          <button
            key={l}
            role="radio"
            aria-checked={level === l}
            className={`min-h-11 rounded-2xl px-1 text-sm wrap-anywhere leading-tight ${level === l ? 'bg-tint font-semibold text-tint-ink ring-2 ring-brand' : 'frost'}`}
            onClick={() => setR(BEAUTY_LEVELS[l])}
          >
            {t.beautyLevels[l]}
          </button>
        ))}
      </div>
    );
  }
  const most = DEGREES[id];
  if (most) return <Slider id={`rt-${id}`} label={t.retouchOptions[id]} min={-most} max={most} step={0.5} unit="°" value={r[id]} onChange={(v) => setR({ [id]: v })} help={id === 'shoulders' ? t.shouldersHelp : t.turnHelp} />;
  const twoWay = TWO_WAY.includes(id);
  return (
    <>
      {id === 'lips' && (
        <div className="flex gap-3 px-1 pt-0.5" role="radiogroup" aria-label={t.lipColour}>
          {LIP_COLORS.map((c, i) => (
            <button
              key={c}
              role="radio"
              aria-checked={r.lips > 0 && r.lipColor === c}
              aria-label={t.lipNames[i]}
              title={t.lipNames[i]}
              className={`size-7 rounded-full ${r.lips > 0 && r.lipColor === c ? 'ring-3 ring-brand' : 'ring-1 ring-line'}`}
              style={{ background: c }}
              // the first tap on a colour shows it straight away
              onClick={() => setR({ lipColor: c, lips: r.lips || 50 })}
            />
          ))}
        </div>
      )}
      <Slider id={`rt-${id}`} label={t.retouchOptions[id]} min={twoWay ? -50 : 0} max={twoWay ? 50 : 100} step={1} value={r[id]} onChange={(v) => setR({ [id]: v })} />
    </>
  );
}

/* ---------- posture in one click ---------- */

interface StraightenRun {
  status: 'idle' | 'working' | PostureResult;
  run: () => Promise<void>;
  clear: () => void;
}

function useStraighten(state: AppState, set: (p: Patch) => void): StraightenRun {
  const src = state.photo?.src;
  const [found, setFound] = useState<{ src: typeof src; status: 'working' | PostureResult } | null>(null);
  const job = useRef(0);
  // closing the panel or opening another photo drops an answer that is still on its way
  useEffect(() => () => void job.current++, [src, state.preset]);
  return {
    status: found && found.src === src ? found.status : 'idle',
    run: async () => {
      const id = ++job.current;
      setFound({ src, status: 'working' });
      const result = await correctPosture(state).catch((e) => {
        console.warn('Posture correction failed:', e);
        return null;
      });
      if (id !== job.current) return setFound((f) => (f?.status === 'working' ? null : f));
      setFound(result && { src, status: result });
      if (result) set(result.patch);
    },
    clear: () => {
      job.current++;
      setFound(null);
    },
  };
}

function StraightenBlock({ run, retouch }: { run: StraightenRun; retouch: Retouch }) {
  // after an undo, what was corrected no longer holds
  const undone = typeof run.status === 'object' && (run.status.face || run.status.shoulders) && !retouch.turn && !retouch.shoulders;
  const status = undone ? 'idle' : run.status;
  const done = typeof status === 'object' ? status : null;
  const fixed = done ? [done.head && t.postureHead, done.face && t.postureFace, done.shoulders && t.postureShoulders].filter((x) => x !== false) : [];
  return (
    <div className="flex flex-col gap-2">
      <button className="min-h-11 rounded-full frost px-4 text-sm font-semibold text-tint-ink disabled:opacity-60" disabled={status === 'working'} onClick={() => void run.run()}>
        {status === 'working' ? t.postureWorking : t.postureCorrect}
      </button>
      <p className="m-0 text-sm text-muted" role="status">
        {!done ? (status === 'idle' ? t.postureIntro : '') : fixed.length ? t.postureDone(fixed) : done.shouldersUnseen ? t.postureFaceStraight : t.postureStraight}
        {done?.shouldersUnseen && ` ${t.postureUnseen}`}
      </p>
      {done?.tooFar && <p className="m-0 text-sm text-warn">{t.postureTooFar}</p>}
    </div>
  );
}

/* ---------- icons: 28 px line drawings ---------- */

const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const glyph = (children: ReactNode) =>
  function Glyph() {
    return (
      <svg viewBox="0 0 28 28" className="size-8" aria-hidden="true" {...line}>
        {children}
      </svg>
    );
  };
const SPARK = 'M0-3.2C.4-1 1-.4 3.2 0 1 .4.4 1 0 3.2-.4 1-1 .4-3.2 0-1-.4-.4-1 0-3.2z';

const GLYPHS: Record<Tool, () => ReactNode> = {
  // a face with arrows pushing the cheeks in
  shape: glyph(
    <>
      <path d="M14 4.5c4.2 0 6.8 3 6.8 7.4 0 5.4-3.4 11.1-6.8 11.1s-6.8-5.7-6.8-11.1c0-4.4 2.6-7.4 6.8-7.4z" />
      <path d="M1.8 16h3.4M3.8 14.2L5.6 16l-1.8 1.8M26.2 16h-3.4M24.2 14.2L22.4 16l1.8 1.8" />
    </>,
  ),
  // head and shoulders on a level line
  posture: glyph(
    <>
      <circle cx="14" cy="9.5" r="4.2" />
      <path d="M5.5 21.5c.4-4 3.8-5.8 8.5-5.8s8.1 1.8 8.5 5.8" />
      <path d="M4 25h20" strokeDasharray="2.6 2.6" />
      <path d="M14 2v1.2M21.6 5.4a10 10 0 0 1 2 3.2M23.9 5.6l-.3 3-2.8-.8" />
    </>,
  ),
  whiten: glyph(
    <>
      <circle cx="14" cy="14" r="8.6" />
      <path d="M10 12.6q1.2-1.3 2.4 0M15.6 12.6q1.2-1.3 2.4 0M10.8 17q3.2 2.6 6.4 0" />
      <path d="M14 1.8v1.4M14 24.8v1.4M1.8 14h1.4M24.8 14h1.4M5.4 5.4l1 1M21.6 21.6l1 1M5.4 22.6l1-1M21.6 6.4l1-1" />
    </>,
  ),
  beauty: glyph(
    <>
      <path d="M20.8 12.2c.1 6-3.4 10.8-7 10.8S7 18.2 7 12.4C7 8 9.6 5 13.6 5c1 0 2 .2 2.8.6" />
      <path d="M7.2 11.4c3.2-.2 5.4-1.5 6.6-3.7 1 2.1 2.6 3.3 4.8 3.8M11.2 17.6q2.6 2 5.2 0" />
      <path d={SPARK} transform="translate(21.8 6)" fill="currentColor" strokeWidth="0.8" />
      <path d={SPARK} transform="translate(24.6 12) scale(.55)" fill="currentColor" strokeWidth="0.8" />
    </>,
  ),
  // a studio lamp
  light: glyph(
    <>
      <path d="M5 8.5l8.5-4.2 5.2 10.4L10.2 19z" />
      <path d="M9.3 6.4L4.6 5.2M12 18v6M8.5 24.5h7" />
      <path d="M21.5 7.5l3-1.5M22.8 11.5h3M21.8 15.2l2.6 1.6" />
    </>,
  ),
  // a lipstick
  makeup: glyph(
    <>
      <path d="M8 14.5h8v9.2a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1z" />
      <path d="M9.4 14.5V8.2l5.2-3.7v10M8 18h8" />
      <path d={SPARK} transform="translate(21.5 8.5)" fill="currentColor" strokeWidth="0.8" />
      <path d={SPARK} transform="translate(21.5 17.5) scale(.6)" fill="currentColor" strokeWidth="0.8" />
    </>,
  ),
  sharpen: glyph(
    <>
      <path d="M14 4.5L23 22.5H5z" />
      <path d="M14 4.5v18M17 13h1M17 16.3h2.7M17 19.6h4.3" />
    </>,
  ),
};

/* ---------- tools with a switch ---------- */

/** AI enhance: a clearer copy of the photo from the Hugging Face Space. Off by default; asks before the first upload. */
function AiEnhanceBlock({ state, editsNo, run }: { state: AppState; editsNo: boolean; run: AiEnhanceRun }) {
  const [asking, setAsking] = useState(false);
  const { on } = state.aiEnhance;
  const working = run.status === 'working';
  const failed = typeof run.status === 'object' ? run.status.error : null;
  const change = (next: boolean) => (next && !state.aiEnhance.result && !enhanceConsent() ? setAsking(true) : run.toggle(next));
  const status = editsNo ? t.aiEnhanceNoEdits : working ? t.aiEnhanceWorking : failed ? t.aiEnhanceErrors[failed] : on ? t.aiEnhanceCheck : null;
  return (
    <div className="flex flex-col gap-3">
      <label className="flex min-h-11 items-center justify-between gap-3 font-semibold">
        <span className="flex flex-col">
          {t.aiEnhanceEnable}
          <span className="text-xs font-normal text-muted">{t.aiEnhanceIntro}</span>
        </span>
        <input id="ai-enhance-on" type="checkbox" role="switch" checked={on || working} disabled={editsNo} onChange={(e) => change(e.target.checked)} />
      </label>
      {status && (
        <p className={`m-0 text-sm ${failed && !editsNo ? 'text-warn' : 'text-muted'}`} role="status">
          {status}
        </p>
      )}
      {/* On <body>: inside the glass panel it would open under the buttons on the photo */}
      {asking &&
        createPortal(
          <div className="fixed inset-0 z-50 flex overflow-y-auto bg-black/30 p-4" onKeyDown={(e) => e.key === 'Escape' && setAsking(false)}>
            <div role="alertdialog" aria-modal="true" aria-labelledby="enhance-title" aria-describedby="enhance-body" className="m-auto flex w-full max-w-sm flex-col gap-3 glass-thick rounded-[36px] p-6">
              <h2 id="enhance-title" className="m-0 text-lg font-bold">
                {t.outfitCloudConsentTitle}
              </h2>
              <p id="enhance-body" className="m-0 text-sm text-muted">
                {t.aiEnhanceConsentBody}
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <button className="btn-ghost rounded-full text-sm" onClick={() => setAsking(false)} autoFocus>
                  {t.aiEnhanceCancel}
                </button>
                <button
                  className="btn-primary rounded-full text-sm"
                  onClick={() => {
                    giveEnhanceConsent();
                    setAsking(false);
                    run.toggle(true);
                  }}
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

/** Studio light: evens out the light on the person with a small on-device model. Off by default. */
function StudioLightBlock({ state, set, run }: { state: AppState; set: (p: Patch) => void; run: StudioLightRun }) {
  const l = state.light;
  const setL = (patch: Partial<AppState['light']>) => set((s) => ({ light: { ...s.light, ...patch } }));
  // listed only where this site serves the model (not in the artifact build)
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    studioLightAvailable().then((v) => live && setOk(v));
    return () => {
      live = false;
    };
  }, []);
  if (ok === null) return null;
  if (!ok)
    return (
      <p className="m-0 text-sm text-muted">
        <span className="font-semibold text-ink">{t.lightEnable}</span> · {t.lightUnavailable}
      </p>
    );
  const status = !l.on
    ? null
    : run.status === 'loading'
      ? t.lightLoading(Math.round(run.loaded / 1e5) / 10, Math.round(run.total / 1e5) / 10)
      : run.status === 'working'
        ? t.lightWorking
        : run.status === 'failed'
          ? t.lightFailed
          : t.lightCheck;
  return (
    <div className="flex flex-col gap-3">
      <label className="flex min-h-11 items-center justify-between gap-3 font-semibold">
        <span className="flex flex-col">
          {t.lightEnable}
          <span className="text-xs font-normal text-muted">{t.lightIntro}</span>
        </span>
        <input id="light-on" type="checkbox" role="switch" checked={l.on} onChange={(e) => setL({ on: e.target.checked })} />
      </label>
      {status && (
        <p className={`m-0 text-sm ${run.status === 'failed' ? 'text-warn' : 'text-muted'}`} role="status">
          {status}
        </p>
      )}
      <Slider id="light-s" label={t.lightStrength} min={0} max={100} step={5} value={l.strength} disabled={!l.on || run.status === 'failed'} onChange={(v) => setL({ strength: v })} />
    </div>
  );
}

/** Sharpening for blurry uploads: on by itself when the photo looks soft and the preset allows edits. */
function SharpenBlock({ state, set, editsNo }: { state: AppState; set: (p: Patch) => void; editsNo: boolean }) {
  const e = state.enhance;
  const setE = (patch: Partial<AppState['enhance']>) => set((s) => ({ enhance: { ...s.enhance, ...patch } }));
  const b = e.score;
  const status = b == null ? t.sharpUnknown : b >= BLUR.retake ? t.sharpVery : b >= BLUR.soft ? (e.on ? t.sharpFixed : t.sharpSoft) : t.sharpOk;
  return (
    <div className="flex flex-col gap-3">
      <label className="flex min-h-11 items-center justify-between gap-3 font-semibold">
        <span className="flex flex-col">
          {t.sharpenEnable}
          <span className="text-xs font-normal text-muted">{t.sharpenIntro}</span>
        </span>
        <input id="sharpen-on" type="checkbox" role="switch" checked={e.on} onChange={(ev) => setE({ on: ev.target.checked })} />
      </label>
      <p className={`m-0 text-sm ${b != null && b >= BLUR.soft ? 'text-warn' : 'text-muted'}`} role="status">
        {status}
      </p>
      {editsNo && e.on && <Notice tone="danger">{t.bgEditWarning}</Notice>}
      <Slider id="sharpen-amt" label={t.sharpenAmount} min={0} max={100} step={5} value={e.amount} disabled={!e.on} onChange={(v) => setE({ amount: v })} />
    </div>
  );
}

