import { useMemo, useState } from 'react';
import { t } from '../i18n';
import { DEFAULT_DPI, PRESETS, makeCustomPreset, presetLabel, presetNotes, searchPresets, type Preset } from '../lib/presets';
import Notice from '../components/Notice';
import { Badges, OfficialLink, specLine } from '../components/PresetMeta';

// labels are read at render time so they follow the language switch
const FILTERS: { id: string; label: () => string; test: (p: Preset) => boolean }[] = [
  { id: 'all', label: () => t.allSpecs, test: () => true },
  { id: 'passport', label: () => t.filterPassport, test: (p) => p.document === 'passport' },
  { id: 'visa', label: () => t.filterVisa, test: (p) => p.document === 'visa' },
  { id: 'generic', label: () => t.filterSizes, test: (p) => p.document === 'generic' || p.document === 'id_card' },
];

const UNITS = { mm: 1, cm: 10, in: 25.4 } as const;
type Unit = keyof typeof UNITS;

export default function PresetStep({ selected, onSelect }: { selected: Preset | null; onSelect: (p: Preset) => void }) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [cw, setCw] = useState('35');
  const [ch, setCh] = useState('45');
  const [unit, setUnit] = useState<Unit>('mm');
  const [dpi, setDpi] = useState(String(DEFAULT_DPI));

  const list = useMemo(() => searchPresets(q, PRESETS.filter(FILTERS.find((f) => f.id === filter)!.test)), [q, filter]);
  const cwMm = parseFloat(cw) * UNITS[unit];
  const chMm = parseFloat(ch) * UNITS[unit];
  const dpiN = parseInt(dpi, 10);
  const customOk = cwMm >= 10 && chMm >= 10 && cwMm <= 200 && chMm <= 200 && dpiN >= 72 && dpiN <= 1200;

  return (
    <section aria-labelledby="preset-title" className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="flex flex-col gap-4">
        <h2 id="preset-title" className="m-0 text-3xl font-bold sm:text-4xl">
          {t.presetTitle}
        </h2>
        <label className="flex flex-col gap-1">
          <span className="label">{t.presetSearch}</span>
          <input id="preset-search" className="field" type="search" value={q} placeholder={t.presetSearchPlaceholder} onChange={(e) => setQ(e.target.value)} />
        </label>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t.filterLabel}>
          {FILTERS.map((f) => (
            <button key={f.id} className="chip" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label()}
            </button>
          ))}
        </div>
        <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2" aria-label={t.presetsLabel}>
          {list.map((p) => {
            const on = selected?.id === p.id;
            return (
              <li key={p.id}>
                <button
                  className={`card flex h-full w-full items-start gap-3 p-3 text-left hover:border-brand ${on ? 'border-brand ring-2 ring-brand' : ''}`}
                  aria-pressed={on}
                  onClick={() => onSelect(p)}
                >
                  <Thumb p={p} />
                  <span className="flex flex-col gap-1">
                    <span className="font-semibold leading-tight">{presetLabel(p)}</span>
                    <span className="text-sm text-muted">{specLine(p)}</span>
                    <Badges p={p} />
                  </span>
                </button>
              </li>
            );
          })}
          {!list.length && <li className="text-muted">{t.noResults}</li>}
        </ul>

        <details className="card p-4" open={selected?.id === 'custom'}>
          <summary className="min-h-11 cursor-pointer content-center font-semibold">{t.customSize}</summary>
          <form
            className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (customOk) onSelect(makeCustomPreset(cwMm, chMm, dpiN));
            }}
          >
            <label className="flex flex-col gap-1">
              <span className="label">{t.customWidth}</span>
              <input id="custom-w" className="field" inputMode="decimal" value={cw} onChange={(e) => setCw(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="label">{t.customHeight}</span>
              <input id="custom-h" className="field" inputMode="decimal" value={ch} onChange={(e) => setCh(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="label">{t.customUnit}</span>
              <select id="custom-unit" className="field" value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
                <option value="mm">mm</option>
                <option value="cm">cm</option>
                <option value="in">{t.inch}</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="label">{t.customDpi}</span>
              <input id="custom-dpi" className="field" inputMode="numeric" value={dpi} onChange={(e) => setDpi(e.target.value)} />
            </label>
            <button className="btn-primary col-span-2 sm:col-span-4" disabled={!customOk}>
              {t.useCustom}
            </button>
          </form>
        </details>
      </div>

      <aside className="flex flex-col gap-4 lg:sticky lg:top-4 lg:self-start">
        {selected ? <Selected p={selected} /> : null}
        <Notice>{t.disclaimer}</Notice>
      </aside>
    </section>
  );
}

function Selected({ p }: { p: Preset }) {
  return (
    <div className="card flex flex-col gap-3 bg-panel p-4">
      <div className="flex items-start gap-3">
        <Thumb p={p} big />
        <div className="flex flex-col gap-1">
          <h3 className="m-0 text-xl font-bold">{presetLabel(p)}</h3>
          <p className="m-0 text-sm text-muted">{specLine(p)}</p>
          <Badges p={p} />
        </div>
      </div>
      {p.digital_edits_allowed === 'no' && <Notice tone="danger">{t.bgEditWarning}</Notice>}
      {presetNotes(p) && <p className="m-0 text-sm leading-relaxed text-muted">{presetNotes(p)}</p>}
      {!p.verified && <p className="m-0 text-sm text-warn">{t.presetUnverified}</p>}
      <OfficialLink p={p} />
    </div>
  );
}

/** Little to-scale card of the photo shape with the head band drawn in. */
function Thumb({ p, big }: { p: Preset; big?: boolean }) {
  const box = big ? 64 : 48;
  const k = box / Math.max(p.width_mm, p.height_mm);
  const w = p.width_mm * k,
    h = p.height_mm * k;
  const head = ((p.head_height_pct?.[0] ?? 60) + (p.head_height_pct?.[1] ?? 75)) / 200;
  const hh = h * head;
  const top = (h - hh) * 0.4;
  return (
    <svg width={box} height={box} viewBox={`0 0 ${box} ${box}`} aria-hidden="true" className="shrink-0">
      <g transform={`translate(${(box - w) / 2} ${(box - h) / 2})`}>
        <rect width={w} height={h} rx="2" fill={p.default_background} stroke="var(--color-line)" />
        <ellipse cx={w / 2} cy={top + hh * 0.5} rx={hh * 0.36} ry={hh * 0.5} fill="var(--color-muted)" opacity="0.55" />
        <path d={`M${w * 0.08} ${h} C ${w * 0.12} ${top + hh * 1.05}, ${w * 0.88} ${top + hh * 1.05}, ${w * 0.92} ${h} Z`} fill="var(--color-muted)" opacity="0.55" />
      </g>
    </svg>
  );
}
