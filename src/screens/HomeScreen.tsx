import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { PRESETS, presetLabel, type Preset } from '../lib/presets';
import { AppMark, HeroArt, Icon, Person } from '../components/Art';
import Notice from '../components/Notice';
import ThemeToggle from '../components/ThemeToggle';

export type AllFilter = 'all' | 'passport' | 'visa' | 'generic';

interface Props {
  onPick: (p: Preset) => void;
  onOpenAll: (filter: AllFilter, opts?: { search?: boolean; custom?: boolean }) => void;
  onTips: () => void;
  onToggleLang: () => void;
}

const byId = (id: string) => PRESETS.find((p) => p.id === id);
const pick = (ids: string[]) => ids.map(byId).filter((p): p is Preset => !!p);

const CATS: { id: string; label: () => string; list: () => Preset[] }[] = [
  { id: 'popular', label: () => t.catPopular, list: () => pick(['th-1in', 'th-1in-25x35', 'th-passport-size', 'th-student-card', 'th-a-level', 'th-exam-application', 'th-civil-service-digital', 'th-civil-service-paper', 'th-2in-4x6', 'th-resume', 'th-2in', 'th-1_5in']) },
  { id: 'work', label: () => t.catWorkStudy, list: () => pick(['th-student-card', 'th-a-level', 'th-exam-application', 'th-civil-service-digital', 'th-civil-service-paper', 'th-resume', 'th-1in', 'th-1in-25x35', 'th-1in-kmitl', 'th-1in-25x30', 'th-1_5in', 'th-2in', 'th-2in-4x6', 'generic-35x45']) },
  { id: 'travel', label: () => t.catTravel, list: () => PRESETS.filter((p) => p.document === 'passport' || p.document === 'visa') },
];

const r = (n: number) => +n.toFixed(1);
export const sizeLine = (p: Preset) => `${r(p.width_mm)}×${r(p.height_mm)}mm`;
export const pxLine = (p: Preset) => `${p.width_px}×${p.height_px}px`;

export default function HomeScreen({ onPick, onOpenAll, onTips, onToggleLang }: Props) {
  const [cat, setCat] = useState('popular');
  const one = byId('th-1in')!;
  const two = byId('th-2in')!;
  const list = CATS.find((c) => c.id === cat)!.list();
  const groups: Preset[][] = [];
  for (let i = 0; i < list.length; i += 3) groups.push(list.slice(i, i + 3));

  return (
    <div className="flex min-h-dvh w-full flex-col">
      {/* Hero */}
      <header className="hero-bg relative px-4 pt-[max(12px,env(safe-area-inset-top))] wide:px-8">
        <div className="mx-auto w-full max-w-3xl wide:max-w-7xl 2xl:max-w-[1600px]">
        <div className="relative z-10 flex items-center justify-between gap-2 py-2">
          <h1 className="m-0 flex items-center gap-2 whitespace-nowrap text-lg font-bold">
            <AppMark />
            {t.appName}
          </h1>
          <div className="flex items-center gap-2">
            <button className="inline-flex min-h-10 min-w-10 items-center justify-center gap-1.5 rounded-full bg-bg/70 px-3 text-sm text-muted backdrop-blur hover:bg-tint-hover hover:text-tint-ink" onClick={() => onOpenAll('all', { search: true })}>
              <Icon.search /> <span className="sr-only whitespace-nowrap min-[440px]:not-sr-only">{t.searchOpen}</span>
            </button>
            <button
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-bg/70 px-3 text-sm font-semibold text-ink backdrop-blur hover:bg-tint-hover hover:text-tint-ink"
              onClick={onToggleLang}
              aria-label={t.switchLanguageLabel}
              title={t.switchLanguageLabel}
            >
              <Icon.globe /> <span className="hidden min-[400px]:inline">{t.switchLanguage}</span>
            </button>
            <ThemeToggle className="size-10 bg-bg/70 backdrop-blur hover:bg-tint-hover hover:text-tint-ink" />
          </div>
        </div>
        <Hero />
        </div>
      </header>

      {/* White card that overlaps the hero */}
      <main className="relative z-10 -mt-6 mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 rounded-t-[28px] bg-bg px-4 pb-10 pt-5 wide:grid wide:max-w-7xl 2xl:max-w-[1600px] wide:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] wide:content-start wide:gap-x-10 wide:px-8 wide:pt-7">
        <div className="flex flex-col gap-6">
        {/* Big tiles */}
        <div className="grid grid-cols-[1.45fr_1fr] gap-3">
          <button className="group relative row-span-2 flex min-h-44 items-center gap-3 overflow-hidden rounded-3xl bg-tint p-3 text-left hover:bg-tint-hover" onClick={() => onPick(one)}>
            <span className="w-[46%] shrink-0 rotate-[-4deg] rounded-lg bg-paper p-1 shadow-md transition-transform group-hover:rotate-0">
              <Person shirt="tee" bg="#F3F6FB" className="block aspect-[5/6] w-full rounded" />
            </span>
            <span className="flex flex-1 flex-col items-center">
              <span className="text-2xl font-bold">{t.tileInch('1')}</span>
              <span className="text-sm text-muted">{sizeLine(one)}</span>
            </span>
          </button>
          <button className="flex min-h-20 flex-col items-center justify-center rounded-3xl bg-tint p-3 hover:bg-tint-hover" onClick={() => onPick(two)}>
            <span className="text-xl font-bold">{t.tileInch('2')}</span>
            <span className="text-sm text-muted">{sizeLine(two)}</span>
          </button>
          <button className="flex min-h-20 flex-col items-center justify-center rounded-3xl bg-tint p-3 hover:bg-tint-hover" onClick={() => onOpenAll('passport')}>
            <span className="text-xl font-bold">{t.tilePassport}</span>
          </button>
        </div>

        {/* Quick actions */}
        <nav className="grid grid-cols-4 gap-1" aria-label={t.allSpecs}>
          <Quick icon={<Icon.custom />} label={t.quickCustom} onClick={() => onOpenAll('all', { custom: true })} />
          <Quick icon={<Icon.grid />} label={t.quickAll} onClick={() => onOpenAll('all')} />
          <Quick icon={<Icon.plane />} label={t.quickVisa} onClick={() => onOpenAll('visa')} />
          <Quick icon={<Icon.bulb />} label={t.quickTips} onClick={onTips} />
        </nav>
        </div>

        {/* Category tabs */}
        <section className="flex flex-col gap-3" aria-label={t.catLabel}>
          <div className="flex items-center gap-1">
            <div role="tablist" aria-label={t.catLabel} className="no-scrollbar flex flex-1 gap-1 overflow-x-auto">
              {CATS.map((c) => (
                <button
                  key={c.id}
                  role="tab"
                  aria-selected={cat === c.id}
                  className={`min-h-11 shrink-0 rounded-full px-3 text-[17px] hover:bg-panel ${cat === c.id ? 'font-bold text-ink' : 'text-muted hover:text-ink'}`}
                  onClick={() => setCat(c.id)}
                >
                  {cat === c.id && c.id === 'popular' ? '🔥' : ''}
                  {c.label()}
                </button>
              ))}
            </div>
            <button className="inline-flex min-h-11 shrink-0 items-center text-sm text-muted hover:text-ink" onClick={() => onOpenAll('all')}>
              {t.seeAll} <Icon.chevron className="size-4" />
            </button>
          </div>
          <div role="tabpanel" className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 wide:mx-0 wide:grid wide:grid-cols-2 wide:overflow-visible wide:px-0 2xl:grid-cols-3">
            {groups.map((g, i) => (
              <ul key={i} className="m-0 flex w-[78%] max-w-sm shrink-0 snap-start list-none flex-col gap-1 rounded-3xl bg-panel p-2 sm:w-[46%] wide:w-auto wide:max-w-none">
                {g.map((p) => (
                  <li key={p.id}>
                    <button className="flex w-full flex-col rounded-2xl px-3 py-2.5 text-left hover:bg-bg active:bg-tint" onClick={() => onPick(p)}>
                      <span className="truncate text-[17px] font-semibold">{presetLabel(p)}</span>
                      <span className="text-sm text-muted">
                        {sizeLine(p)} <span className="mx-1 text-line">|</span> {pxLine(p)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ))}
          </div>
        </section>

        <div className="wide:col-span-2">
          <Notice>{t.disclaimer}</Notice>
        </div>
        <p className="m-0 flex items-center justify-center gap-2 text-center text-sm text-muted wide:col-span-2">
          <Icon.lock /> {t.privacy}
        </p>
      </main>
    </div>
  );
}

function Quick({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button className="flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-2xl px-1 text-center text-sm hover:bg-panel active:bg-tint" onClick={onClick}>
      <span className="text-ink">{icon}</span>
      <span className="leading-tight">{label}</span>
    </button>
  );
}

/** Auto-advancing banner with dots (pauses for reduced motion and on hover/focus). */
function Hero() {
  const [i, setI] = useState(0);
  const paused = useRef(false);
  const slides = t.heroSlides;
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = setInterval(() => !paused.current && setI((n) => (n + 1) % slides.length), 5000);
    return () => clearInterval(id);
  }, [slides.length]);
  const s = slides[i];
  return (
    <div
      className="relative grid h-52 grid-cols-[1.1fr_1fr] items-center gap-2 pb-8 sm:h-60 wide:h-72 [@media(max-height:560px)]:h-52 wide:grid-cols-[1.4fr_1fr] wide:gap-10"
      aria-roledescription="carousel"
      aria-label={t.heroLabel}
      onMouseEnter={() => (paused.current = true)}
      onMouseLeave={() => (paused.current = false)}
      onFocus={() => (paused.current = true)}
      onBlur={() => (paused.current = false)}
    >
      <div className="flex flex-col gap-1.5" aria-live="polite">
        <span className="font-display text-sm font-semibold italic text-warn">{s.kicker}</span>
        <p className="m-0 font-display text-[26px] font-bold leading-tight text-tint-ink sm:text-3xl wide:text-5xl [@media(max-height:560px)]:text-3xl">{s.title}</p>
        <p className="m-0 border-l-2 border-tint-ink/40 pl-2 text-sm text-muted wide:text-base">{s.sub}</p>
      </div>
      <HeroArt />
      <div className="absolute bottom-9 left-1/2 flex -translate-x-1/2 gap-1.5">
        {slides.map((_, n) => (
          <button key={n} className="group flex h-6 items-center rounded-full px-0.5" aria-label={t.heroDot(n + 1)} aria-current={n === i} onClick={() => setI(n)}>
            <span className={`block h-1.5 rounded-full transition-all ${n === i ? 'w-5 bg-tint-ink' : 'w-1.5 bg-tint-ink/35 group-hover:bg-tint-ink/70'}`} />
          </button>
        ))}
      </div>
    </div>
  );
}
