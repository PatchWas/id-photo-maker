import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n';
import { lens } from '../lib/liquidGlass';
import ThemeToggle from '../components/ThemeToggle';
import { DEFAULT_DPI, makeCustomPreset, presetLabel, searchPresets, type Preset } from '../lib/presets';
import { Badges } from '../components/PresetMeta';
import { Icon } from '../components/Art';
import Notice from '../components/Notice';
import { pxLine, sizeLine } from './HomeScreen';
import { CATEGORIES, type AllFilter } from '../lib/categories';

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

  // A search looks through every size, whichever tab is open.
  const list = useMemo(() => (q.trim() ? searchPresets(q) : CATEGORIES.find((c) => c.id === filter)!.list()), [q, filter]);
  const cwMm = parseFloat(cw) * UNITS[unit];
  const chMm = parseFloat(ch) * UNITS[unit];
  const dpiN = parseInt(dpi, 10);
  const customOk = cwMm >= 10 && chMm >= 10 && cwMm <= 200 && chMm <= 200 && dpiN >= 72 && dpiN <= 1200;

  return (
    <div className="flex min-h-dvh w-full flex-col">
      {/* Not sticky on a short screen (large text, phone on its side): it would hide half the list */}
      <header className="scroll-edge sticky [@media(max-height:560px)]:relative top-0 z-20 px-4 pt-[max(12px,env(safe-area-inset-top))]">
        <div className="mx-auto flex max-w-3xl flex-col gap-3 wide:max-w-[70rem]">
          <div className="flex items-center gap-2">
            <button ref={lens} className="glass inline-flex size-11 items-center justify-center rounded-full" onClick={onBack} aria-label={t.back}>
              <Icon.back />
            </button>
            <h1 className="m-0 flex-1 text-center text-lg font-semibold">{t.allSpecsTitle}</h1>
            <ThemeToggle className="size-11" />
          </div>
          <label ref={lens} className="glass flex min-h-12 items-center gap-2 rounded-full px-4 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus">
            <Icon.search />
            <span className="sr-only">{t.presetSearch}</span>
            <input ref={search} id="preset-search" type="search" className="min-h-11 flex-1 bg-transparent text-base outline-none! placeholder:text-ellipsis placeholder:text-muted" value={q} placeholder={t.presetSearchPlaceholder} onChange={(e) => setQ(e.target.value)} />
          </label>
          <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-3 pt-1" role="group" aria-label={t.filterLabel}>
            {CATEGORIES.map((f) => (
              <button key={f.id} className="chip shrink-0" aria-pressed={!q.trim() && filter === f.id} onClick={() => {
                  setQ(''); // a search covers every size, so picking a group ends it
                  setFilter(f.id);
                }}>
                {f.label()}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 pb-10 wide:max-w-6xl">
        <ul className="m-0 flex list-none flex-col gap-2 p-0 wide:grid wide:grid-cols-2 xl:grid-cols-3" aria-label={t.presetsLabel}>
          {list.map((p) => (
            <li key={p.id}>
              <button className="flex h-full w-full items-center gap-3 frost rounded-3xl px-4 py-3 text-left" onClick={() => onPick(p)}>
                <span className="flex flex-1 flex-col gap-0.5">
                  <span className="font-semibold leading-snug">{presetLabel(p)}</span>
                  <span className="text-sm text-muted">
                    {sizeLine(p)} <span className="mx-1 text-line">|</span> {pxLine(p)}
                    {p.max_file_kb && (
                      <>
                        {' '}
                        <span className="mx-1 text-line">|</span> {p.min_file_kb ? `${p.min_file_kb}–` : '≤'}{p.max_file_kb} KB
                      </>
                    )}
                  </span>
                  <Badges p={p} />
                </span>
                <Icon.chevron className="size-5 shrink-0 text-muted" />
              </button>
            </li>
          ))}
          {!list.length && (
            <li className="flex flex-col items-center gap-3 px-4 py-8 text-center wide:col-span-full">
              <p className="m-0 text-muted">{t.noResults}</p>
              <button
                className="btn-primary"
                onClick={() => {
                  custom.current!.open = true;
                  custom.current!.scrollIntoView({ block: 'start' });
                  document.getElementById('custom-w')?.focus({ preventScroll: true });
                }}
              >
                {t.customSize}
              </button>
            </li>
          )}
        </ul>

        <details ref={custom} className="frost scroll-mt-52 [@media(max-height:560px)]:scroll-mt-4 rounded-3xl p-4" open={openCustom}>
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
            {!customOk && (
              <p className="col-span-2 m-0 text-sm text-warn sm:col-span-4" role="status">
                {t.customRange}
              </p>
            )}
          </form>
        </details>
        <Notice>{t.disclaimer}</Notice>
      </main>
    </div>
  );
}
