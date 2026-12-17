import { useEffect, useState } from 'react';
import { t } from '../i18n';
import type { AppState } from '../state';
import type { Patch } from '../App';
import { nudge, zoom, type Spec } from '../lib/geometry';
import { FALLBACK_HEAD_PCT, isDoNotCrop } from '../lib/presets';
import Stage, { useStats } from '../components/Stage';
import MarkerEditor from '../components/MarkerEditor';
import Notice from '../components/Notice';
import { OfficialLink } from '../components/PresetMeta';
import { plainWallMask } from './UploadStep';

interface Props {
  state: AppState;
  set: (p: Patch) => void;
  refit: (s: AppState) => Partial<AppState>;
  spec: Spec;
  cut: HTMLCanvasElement | null;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export default function ReviewStep({ state, set, refit, spec, cut }: Props) {
  const preset = state.preset!;
  const photo = state.photo!;
  const doNotCrop = isDoNotCrop(preset);
  const [editing, setEditing] = useState(state.markerSource === 'guess' && !doNotCrop);
  const [guides, setGuides] = useState(true);
  const [before, setBefore] = useState(false);
  const stats = useStats(state, spec);
  const f = state.framing!;
  const step = spec.W / 60;

  const head = preset.head_height_pct ?? FALLBACK_HEAD_PCT;
  const headOk = stats && stats.headPct >= head[0] && stats.headPct <= head[1];
  const eye = preset.eye_line_from_bottom_pct;
  const eyeOk = stats && eye && stats.eyePct >= eye[0] && stats.eyePct <= eye[1];

  return (
    <section aria-labelledby="review-title" className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="flex flex-col gap-3">
        <h2 id="review-title" className="m-0 text-3xl font-bold sm:text-4xl">
          {t.reviewTitle}
        </h2>
        {state.note && !doNotCrop && <Notice tone="warn">{state.note}</Notice>}
        {doNotCrop && <Notice tone="warn">{t.doNotCrop}</Notice>}

        {editing ? (
          <div className="flex flex-col gap-3">
            <p className="m-0 text-muted">{t.markersHelp}</p>
            <MarkerEditor src={photo.src} markers={state.markers!} onChange={(m) => set({ markers: m, markerSource: 'user' })} />
            <button
              className="btn-primary self-center"
              onClick={() => {
                set((s) => {
                  const next = { ...s, markerSource: 'user' as const };
                  return { ...next, ...refit(next) };
                });
                setEditing(false);
              }}
            >
              {t.markersDone}
            </button>
          </div>
        ) : (
          <>
            <Stage
              state={state}
              spec={spec}
              cut={cut}
              guides={guides && !doNotCrop && !before}
              original={before}
              interactive={!doNotCrop}
              onFraming={(framing) => set({ framing })}
            />
            {!doNotCrop && (
              <>
                <p className="m-0 text-center text-sm text-muted">{t.nudgeHint}</p>
                <div className="flex flex-wrap items-center justify-center gap-2" role="toolbar" aria-label={t.positionLabel}>
                  <IconBtn label={t.zoomOut} onClick={() => set({ framing: zoom(f, 1 / 1.03) })}>−</IconBtn>
                  <IconBtn label={t.zoomIn} onClick={() => set({ framing: zoom(f, 1.03) })}>+</IconBtn>
                  <IconBtn label={t.moveUp} onClick={() => set({ framing: nudge(f, 0, -step) })}>↑</IconBtn>
                  <IconBtn label={t.moveDown} onClick={() => set({ framing: nudge(f, 0, step) })}>↓</IconBtn>
                  <IconBtn label={t.moveLeft} onClick={() => set({ framing: nudge(f, -step, 0) })}>←</IconBtn>
                  <IconBtn label={t.moveRight} onClick={() => set({ framing: nudge(f, step, 0) })}>→</IconBtn>
                  <button className="btn-ghost" onClick={() => set((s) => refit(s))}>
                    {t.autoFit}
                  </button>
                  <button className="btn-ghost" onClick={() => setEditing(true)}>
                    {t.markersEdit}
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>

      <aside className="flex flex-col gap-4 lg:sticky lg:top-4 lg:self-start">
        {!doNotCrop && stats && !editing && (
          <div className="card grid grid-cols-2 gap-3 bg-panel p-4">
            <Stat label={t.headSize} value={`${r1(stats.headPct)}%`} target={`${head[0]}–${head[1]}%`} ok={!!headOk} guess={!preset.head_height_pct} />
            {eye ? (
              <Stat label={t.eyePosition} value={`${r1(stats.eyePct)}%`} target={`${eye[0]}–${eye[1]}% ${t.fromBottom}`} ok={!!eyeOk} />
            ) : (
              <Stat label={t.eyePosition} value={`${r1(stats.eyePct)}%`} target={t.notSpecified} ok />
            )}
            <label className="col-span-2 flex min-h-11 items-center gap-2">
              <input id="show-guides" type="checkbox" className="size-5" checked={guides} onChange={(e) => setGuides(e.target.checked)} />
              {t.showGuides}
            </label>
            {state.markerSource === 'guess' && <p className="col-span-2 m-0 text-sm text-warn">{t.markersUnconfirmed(t.markersEdit)}</p>}
          </div>
        )}

        {!doNotCrop && !editing && (
          <>
            <Tilt state={state} set={set} />
            <Background state={state} set={set} before={before} setBefore={setBefore} />
          </>
        )}
        <OfficialLink p={preset} />
      </aside>
    </section>
  );
}

function Tilt({ state, set }: { state: AppState; set: (p: Patch) => void }) {
  const f = state.framing!;
  const deg = Math.round(((f.rot * 180) / Math.PI) * 10) / 10;
  return (
    <div className="card flex flex-col gap-1 p-4">
      <label htmlFor="tilt" className="flex justify-between font-semibold">
        {t.rotate} <span className="font-normal text-muted">{deg}°</span>
      </label>
      <input id="tilt" type="range" min={-10} max={10} step={0.5} value={deg} onChange={(e) => set({ framing: { ...f, rot: (+e.target.value * Math.PI) / 180 } })} />
      {state.preset!.digital_edits_allowed === 'no' && <p className="m-0 text-sm text-muted">{t.straightenCamera}</p>}
    </div>
  );
}

function Background({ state, set, before, setBefore }: { state: AppState; set: (p: Patch) => void; before: boolean; setBefore: (b: boolean) => void }) {
  const p = state.preset!;
  const bg = state.bg;
  const setBg = (patch: Partial<AppState['bg']>) => set((s) => ({ bg: { ...s.bg, ...patch } }));
  const edge = state.mask?.method === 'edge';

  // Re-run the plain-wall method when its tolerance changes.
  useEffect(() => {
    if (!edge || bg.mode !== 'replace') return;
    const id = setTimeout(() => set({ mask: plainWallMask(state.photo!.src, bg.tolerance) }), 150);
    return () => clearTimeout(id);
  }, [bg.tolerance]); // eslint-disable-line react-hooks/exhaustive-deps

  const swatches = [...new Set([...p.background_colors, p.default_background].map((c) => c.toUpperCase()))];

  return (
    <fieldset className="card m-0 flex flex-col gap-3 p-4">
      <legend className="sr-only">{t.background}</legend>
      <p className="m-0 font-display text-xl font-bold" aria-hidden="true">
        {t.background}
      </p>
      {p.digital_edits_allowed === 'no' && <Notice tone="danger">{t.bgEditWarning}</Notice>}
      {p.digital_edits_allowed === 'unknown' && bg.mode === 'replace' && <Notice tone="warn">{t.bgUnknownWarning}</Notice>}
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t.background}>
        {(['keep', 'replace'] as const).map((m) => (
          <button key={m} role="radio" aria-checked={bg.mode === m} className="chip justify-center aria-checked:border-brand aria-checked:bg-brand aria-checked:text-brand-ink" onClick={() => setBg({ mode: m })}>
            {m === 'keep' ? t.bgKeep : t.bgReplace}
          </button>
        ))}
      </div>
      {bg.mode === 'replace' && (
        <>
          <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label={t.bgColorLabel}>
            {swatches.map((c) => (
              <button
                key={c}
                role="radio"
                aria-checked={bg.color.toUpperCase() === c}
                aria-label={c}
                title={c}
                className="size-11 rounded-full border-2 border-line aria-checked:ring-4 aria-checked:ring-brand"
                style={{ background: c }}
                onClick={() => setBg({ color: c })}
              />
            ))}
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input id="bg-custom" type="color" className="size-11 cursor-pointer rounded-full border-0 bg-transparent p-0" value={bg.color.length === 7 ? bg.color : '#ffffff'} onChange={(e) => setBg({ color: e.target.value.toUpperCase() })} />
              {t.bgCustom}
            </label>
          </div>
          <p className="m-0 text-sm text-muted">{edge ? t.maskMethodEdge : t.maskMethodAi}</p>
          {edge && (
            <Slider id="bg-tol" label={t.edgeTolerance} min={0} max={100} step={1} value={bg.tolerance} onChange={(v) => setBg({ tolerance: v })} help={t.edgeToleranceHelp} />
          )}
          <Slider id="bg-soft" label={t.edgeSoftness} min={0} max={12} step={0.5} value={bg.softness} onChange={(v) => setBg({ softness: v })} />
          <Slider id="bg-tight" label={t.edgeTighten} min={-1} max={1} step={0.05} value={bg.tighten} onChange={(v) => setBg({ tighten: v })} />
          <button className="btn-ghost" aria-pressed={before} onClick={() => setBefore(!before)}>
            {t.holdToCompare}: {before ? t.before : t.after}
          </button>
        </>
      )}
    </fieldset>
  );
}

export function Slider(props: { id: string; label: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void; help?: string; disabled?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <label htmlFor={props.id} className="flex justify-between text-sm font-semibold">
        {props.label} <span className="font-normal text-muted">{props.value}</span>
      </label>
      <input id={props.id} type="range" min={props.min} max={props.max} step={props.step} value={props.value} disabled={props.disabled} onChange={(e) => props.onChange(+e.target.value)} />
      {props.help && <p className="m-0 text-xs text-muted">{props.help}</p>}
    </div>
  );
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button className="btn-ghost size-11 px-0 text-lg" aria-label={label} title={label} onClick={onClick}>
      {children}
    </button>
  );
}

function Stat({ label, value, target, ok, guess }: { label: string; value: string; target: string; ok: boolean; guess?: boolean }) {
  return (
    <div className="flex flex-col">
      <span className="label">{label}</span>
      <span className={`font-display text-3xl font-bold ${ok ? 'text-ok' : 'text-warn'}`}>{value}</span>
      <span className="text-xs text-muted">
        {t.target} {target}
        {guess ? ` ${t.appDefault}` : ''}
      </span>
    </div>
  );
}
