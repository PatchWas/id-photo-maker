import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n';
import ThemeToggle from '../components/ThemeToggle';
import { DEFAULT_DPI, PRESETS, makeCustomPreset, presetLabel, searchPresets, type Preset } from '../lib/presets';
import { Badges } from '../components/PresetMeta';
import { Icon } from '../components/Art';
import Notice from '../components/Notice';
import { pxLine, sizeLine, type AllFilter } from './HomeScreen';

const FILTERS: { id: AllFilter; label: () => string; test: (p: Preset) => boolean }[] = [
  { id: 'all', label: () => t.allSpecs, test: () => true },
  { id: 'generic', label: () => t.filterSizes, test: (p) => p.document === 'generic' || p.document === 'id_card' },
  { id: 'passport', label: () => t.filterPassport, test: (p) => p.document === 'passport' },
  { id: 'visa', label: () => t.filterVisa, test: (p) => p.document === 'visa' },
];

const UNITS = { mm: 1, cm: 10, in: 25.4 } as const;
type Unit = keyof typeof UNITS;

interface Props {
  initialFilter: AllFilter;
  focusSearch?: boolean;
  openCustom?: boolean;
  onBack: () => void;
  onPick: (p: Preset) => void;
}

export default function AllSpecsScreen({ initialFilter, focusSearch, openCustom, onBack, onPick }: Props) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<AllFilter>(initialFilter);
  const [cw, setCw] = useState('35');
  const [ch, setCh] = useState('45');
  const [unit, setUnit] = useState<Unit>('mm');
  const [dpi, setDpi] = useState(String(DEFAULT_DPI));
  const search = useRef<HTMLInputElement>(null);
  const custom = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (focusSearch) search.current?.focus();
    if (openCustom) custom.current?.scrollIntoView({ block: 'start' });
  }, [focusSearch, openCustom]);

  const list = useMemo(() => searchPresets(q, PRESETS.filter(FILTERS.find((f) => f.id === filter)!.test)), [q, filter]);
  const cwMm = parseFloat(cw) * UNITS[unit];
  const chMm = parseFloat(ch) * UNITS[unit];
  const dpiN = parseInt(dpi, 10);
  const customOk = cwMm >= 10 && chMm >= 10 && cwMm <= 200 && chMm <= 200 && dpiN >= 72 && dpiN <= 1200;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col wide:max-w-6xl">
      <header className="sticky top-0 z-20 flex flex-col gap-3 bg-bg/95 px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))] backdrop-blur">
        <div className="flex items-center gap-2">
          <button className="inline-flex size-11 items-center justify-center rounded-full bg-panel hover:bg-tint" onClick={onBack} aria-label={t.back}>
            <Icon.back />
          </button>
          <h1 className="m-0 flex-1 text-center text-lg font-semibold">{t.allSpecsTitle}</h1>
          <ThemeToggle className="size-11 bg-panel hover:bg-tint" />
        </div>
        <label className="flex min-h-11 items-center gap-2 rounded-full bg-panel px-4">
          <Icon.search />
          <span className="sr-only">{t.presetSearch}</span>
          <input ref={search} id="preset-search" type="search" className="min-h-11 flex-1 bg-transparent outline-none" value={q} placeholder={t.presetSearchPlaceholder} onChange={(e) => setQ(e.target.value)} />
        </label>
        <div className="no-scrollbar flex gap-2 overflow-x-auto" role="group" aria-label={t.filterLabel}>
          {FILTERS.map((f) => (
            <button key={f.id} className="chip shrink-0" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label()}
            </button>
          ))}
        </div>
      </header>

      <main className="flex flex-col gap-4 px-4 pb-10">
        <ul className="m-0 flex list-none flex-col gap-2 p-0 wide:grid wide:grid-cols-2 xl:grid-cols-3" aria-label={t.presetsLabel}>
          {list.map((p) => (
            <li key={p.id}>
              <button className="flex h-full w-full items-center gap-3 rounded-2xl bg-panel px-4 py-3 text-left hover:bg-tint" onClick={() => onPick(p)}>
                <span className="flex flex-1 flex-col gap-0.5">
                  <span className="font-semibold leading-snug">{presetLabel(p)}</span>
                  <span className="text-sm text-muted">
                    {sizeLine(p)} <span className="mx-1 text-line">|</span> {pxLine(p)}
                  </span>
                  <Badges p={p} />
                </span>
                <Icon.chevron className="size-5 shrink-0 text-muted" />
              </button>
            </li>
          ))}
          {!list.length && <li className="text-muted">{t.noResults}</li>}
        </ul>

        <details ref={custom} className="rounded-2xl bg-panel p-4" open={openCustom}>
          <summary className="min-h-11 cursor-pointer content-center font-semibold">{t.customSize}</summary>
          <form
            className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (customOk) onPick(makeCustomPreset(cwMm, chMm, dpiN));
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
            <button className="btn-primary col-span-2 rounded-full sm:col-span-4" disabled={!customOk}>
              {t.useCustom}
            </button>
          </form>
        </details>
        <Notice>{t.disclaimer}</Notice>
      </main>
    </div>
  );
}
