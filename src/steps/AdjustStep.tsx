import { useState } from 'react';
import { t } from '../i18n';
import type { AppState } from '../state';
import type { Patch } from '../App';
import type { Spec } from '../lib/geometry';
import { initialAdjust } from '../state';
import Stage from '../components/Stage';
import Notice from '../components/Notice';
import { Slider } from './ReviewStep';
import { isDoNotCrop } from '../lib/presets';

export default function AdjustStep({ state, set, spec, cut }: { state: AppState; set: (p: Patch) => void; spec: Spec; cut: HTMLCanvasElement | null }) {
  const a = state.adjust;
  const p = state.preset!;
  const locked = isDoNotCrop(p);
  const [before, setBefore] = useState(false);
  const setA = (patch: Partial<AppState['adjust']>) => set((s) => ({ adjust: { ...s.adjust, ...patch } }));

  return (
    <section aria-labelledby="adjust-title" className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="flex flex-col gap-3">
        <h2 id="adjust-title" className="m-0 text-3xl font-bold sm:text-4xl">
          {t.adjustTitle}
        </h2>
        <Stage state={state} spec={spec} cut={cut} original={before} />
        <button className="btn-ghost self-center" aria-pressed={before} onClick={() => setBefore(!before)}>
          {t.holdToCompare}: {before ? t.before : t.after}
        </button>
      </div>
      <aside className="flex flex-col gap-4 lg:sticky lg:top-4 lg:self-start">
        <p className="m-0 text-muted">{t.adjustIntro}</p>
        {p.digital_edits_allowed === 'no' && <Notice tone="danger">{t.bgEditWarning}</Notice>}
        <div className="card flex flex-col gap-3 p-4">
          <label className="flex min-h-11 items-center gap-3 font-semibold">
            <input id="adjust-on" type="checkbox" className="size-5" checked={a.enabled} disabled={locked} onChange={(e) => setA({ enabled: e.target.checked })} />
            {t.adjustEnable}
          </label>
          <Slider id="adj-b" label={t.brightness} min={-50} max={50} step={1} value={a.brightness} disabled={!a.enabled} onChange={(v) => setA({ brightness: v })} />
          <Slider id="adj-c" label={t.contrast} min={-50} max={50} step={1} value={a.contrast} disabled={!a.enabled} onChange={(v) => setA({ contrast: v })} />
          <button className="btn-ghost" onClick={() => set({ adjust: initialAdjust })}>
            {t.reset}
          </button>
        </div>
        <p className="m-0 text-sm text-muted">{t.retouchNote}</p>
      </aside>
    </section>
  );
}
