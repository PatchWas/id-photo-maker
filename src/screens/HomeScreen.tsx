import { useState } from 'react';
import { t } from '../i18n';
import { PRESETS, presetLabel, type Preset } from '../lib/presets';
import { CATEGORIES, type AllFilter } from '../lib/categories';
import { AppMark, Icon, Person, Photo, PHOTOS } from '../components/Art';
import HeroCarousel from '../components/HeroCarousel';
import Notice from '../components/Notice';
import PhotoThumb from '../components/PhotoThumb';
import { lens } from '../lib/liquidGlass';
import ThemeToggle from '../components/ThemeToggle';
import { cloudOutfitConfigured } from '../lib/cloudOutfit';
import { aiEnhanceConfigured } from '../lib/aiEnhance';

export type { AllFilter };

interface Props {
  onPick: (p: Preset) => void;
  onOpenAll: (filter: AllFilter, opts?: { search?: boolean; custom?: boolean }) => void;
  onTips: () => void;
  onToggleLang: () => void;
  /** The photo still open in the editor, so going back here never loses it. */
  resume?: { photo: HTMLCanvasElement; preset: Preset; onOpen: () => void } | null;
}

const byId = (id: string) => PRESETS.find((p) => p.id === id);
const CATS = CATEGORIES.filter((c) => c.id !== 'all' && c.id !== 'sizes');

const r = (n: number) => +n.toFixed(1);
export const sizeLine = (p: Preset) => `${r(p.width_mm)}×${r(p.height_mm)}mm`;
export const pxLine = (p: Preset) => `${p.width_px}×${p.height_px}px`;

export default function HomeScreen({ onPick, onOpenAll, onTips, onToggleLang, resume }: Props) {
  const [cat, setCat] = useState('popular');
  const one = byId('th-1in')!;
  const two = byId('th-2in')!;
  const list = CATS.find((c) => c.id === cat)!.list();
  const groups: Preset[][] = [];
  for (let i = 0; i < list.length; i += 3) groups.push(list.slice(i, i + 3));

  return (
    <div className="flex min-h-dvh w-full flex-col">
      {/* Floating bar: the page scrolls under the glass. Below 640px the search and language buttons show only their icons. */}
      <header className="scroll-edge pointer-events-none sticky [@media(max-height:560px)]:relative top-0 z-20 px-4 pt-[max(8px,env(safe-area-inset-top))] wide:px-8">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-2 py-2 max-[259px]:flex-wrap *:pointer-events-auto wide:max-w-7xl 2xl:max-w-[1600px]">
          <h1 ref={lens} className="glass m-0 flex min-h-11 items-center gap-2 rounded-full px-3 text-[15px] font-bold min-[400px]:pl-2.5 min-[400px]:pr-4 min-[400px]:text-[17px]">
            <span className="hidden shrink-0 min-[350px]:flex">
              <AppMark />
            </span>
            <span className="line-clamp-2 leading-snug">{t.appName}</span>
          </h1>
          <div className="flex shrink-0 items-center gap-2">
            <button ref={lens} className="glass inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-3 text-sm text-ink hover:text-tint-ink" onClick={() => onOpenAll('all', { search: true })} aria-label={t.searchOpen} title={t.searchOpen}>
              <Icon.search /> <span className="hidden whitespace-nowrap sm:inline">{t.searchOpen}</span>
            </button>
            <button
              ref={lens}
              className="glass inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold text-ink hover:text-tint-ink"
              onClick={onToggleLang}
              aria-label={t.switchLanguageLabel}
              title={t.switchLanguageLabel}
            >
              <Icon.globe /> <span className="hidden whitespace-nowrap sm:inline">{t.switchLanguage}</span>
            </button>
            <ThemeToggle className="size-11 hover:text-tint-ink" />
          </div>
        </div>
      </header>
      <div className="px-4 wide:px-8">
        <div className="mx-auto w-full max-w-3xl wide:max-w-7xl 2xl:max-w-[1600px]">
          <HeroCarousel slides={heroSlides()} />
        </div>
      </div>

      <main className="flex-1 px-4 pb-10 pt-3 wide:px-8 wide:pt-6">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 wide:grid wide:max-w-7xl 2xl:max-w-[1600px] wide:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] wide:content-start wide:gap-x-10">
          <div className="flex flex-col gap-6">
          {resume && (
            <button className="flex items-center gap-3 frost rounded-3xl p-2.5 text-left" onClick={resume.onOpen}>
              <PhotoThumb src={resume.photo} className="size-14 rounded-2xl" />
              <span className="flex flex-1 flex-col">
                <span className="font-semibold text-tint-ink">{t.resumeTitle}</span>
                <span className="line-clamp-2 text-sm text-muted">{presetLabel(resume.preset)}</span>
              </span>
              <Icon.chevron className="mr-1 size-5 shrink-0 text-muted" />
            </button>
          )}
          <h2 className="m-0 -mb-3 text-xl font-bold">{t.presetTitle}</h2>
          {/* Big tiles */}
          {/* Side by side while the text fits, below each other when it is too large for that */}
          <div className="flex flex-wrap gap-3">
            <button className="group relative flex min-h-44 min-w-38 flex-[1.45_1_0px] flex-wrap content-center items-center justify-center gap-2 overflow-hidden rounded-[28px] frost p-3 text-left" onClick={() => onPick(one)}>
              <span className="w-[42%] shrink-0 rotate-[-4deg] rounded-lg bg-paper p-1 shadow-md transition-transform group-hover:rotate-0">
                <Photo src={PHOTOS.tile1inch} className="block aspect-[5/6] w-full rounded" fallback={<Person shirt="tee" bg="#F3F6FB" className="block aspect-[5/6] w-full rounded" />} />
              </span>
              <span className="flex min-w-max flex-[1_1_0px] flex-col items-center">
                <span className="text-2xl font-bold">{t.tileInch('1')}</span>
                <span className="text-sm text-muted">{sizeLine(one)}</span>
              </span>
            </button>
            <div className="flex min-w-max flex-[1_1_0px] flex-col gap-3">
              <button className="flex min-h-20 flex-1 flex-col items-center justify-center rounded-[28px] frost p-3" onClick={() => onPick(two)}>
                <span className="text-xl font-bold">{t.tileInch('2')}</span>
                <span className="text-sm text-muted">{sizeLine(two)}</span>
              </button>
              <button className="flex min-h-20 flex-1 flex-col items-center justify-center rounded-[28px] frost p-3" onClick={() => onOpenAll('travel')}>
                <span className="text-xl font-bold">{t.tilePassport}</span>
                <span className="text-sm text-muted">{t.tilePassportSub}</span>
              </button>
            </div>
          </div>

          {/* Quick actions */}
          <nav className="grid grid-cols-4 gap-1 max-[239px]:grid-cols-2" aria-label={t.allSpecs}>
            <Quick icon={<Icon.custom />} label={t.quickCustom} onClick={() => onOpenAll('all', { custom: true })} />
            <Quick icon={<Icon.grid />} label={t.quickAll} onClick={() => onOpenAll('popular')} />
            <Quick icon={<Icon.plane />} label={t.quickVisa} onClick={() => onOpenAll('travel')} />
            <Quick icon={<Icon.bulb />} label={t.quickTips} onClick={onTips} />
          </nav>
          </div>

          {/* Category tabs */}
          <section className="flex flex-col gap-3" aria-label={t.catLabel}>
            <div className="flex items-center gap-1">
              <div role="tablist" aria-label={t.catLabel} className="no-scrollbar flex flex-1 gap-1 overflow-x-auto pr-6 [mask-image:linear-gradient(to_right,black_calc(100%-28px),transparent)] wide:pr-0 wide:[mask-image:none]">
                {CATS.map((c) => (
                  <button
                    key={c.id}
                    role="tab"
                    aria-selected={cat === c.id}
                    className={`min-h-11 shrink-0 rounded-full px-3 text-base ${cat === c.id ? 'bg-track font-bold text-ink' : 'text-muted hover:bg-panel hover:text-ink'}`}
                    onClick={() => setCat(c.id)}
                  >
                    {cat === c.id && c.id === 'popular' ? '🔥 ' : ''}
                    {c.label()}
                  </button>
                ))}
              </div>
              <button className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-tint-ink hover:text-ink" onClick={() => onOpenAll(cat as AllFilter)}>
                {t.seeAll} <Icon.chevron className="size-4" />
              </button>
            </div>
            <div role="tabpanel" className="no-scrollbar -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-5 pt-1 wide:mx-0 wide:grid wide:grid-cols-2 wide:overflow-visible wide:px-0 2xl:grid-cols-3">
              {groups.map((g, i) => (
                <ul key={i} className="m-0 flex w-[78%] max-w-sm shrink-0 snap-start list-none flex-col gap-1 rounded-[28px] frost p-2 sm:w-[46%] wide:w-auto wide:max-w-none">
                  {g.map((p) => (
                    <li key={p.id}>
                      <button className="flex w-full flex-col rounded-[20px] px-3 py-2.5 text-left hover:bg-tint active:bg-tint-hover" onClick={() => onPick(p)}>
                        <span className="text-[17px] font-semibold leading-snug">{presetLabel(p)}</span>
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
            <Icon.lock className="size-4 shrink-0" /> {cloudOutfitConfigured() || aiEnhanceConfigured() ? t.privacyCloud : t.privacy}
          </p>
        </div>
      </main>
    </div>
  );
}

function Quick({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button className="group flex min-h-20 flex-col items-center justify-start gap-1.5 rounded-2xl text-center text-sm" onClick={onClick}>
      <span className="lit frost grid size-13 place-items-center rounded-full text-ink transition-colors group-hover:bg-tint-hover">{icon}</span>
      <span className="leading-tight wrap-anywhere">{label}</span>
    </button>
  );
}

/** Banner slides; the privacy one is reworded when this build has optional cloud features. */
const heroSlides = () =>
  cloudOutfitConfigured() || aiEnhanceConfigured() ? t.heroSlides.map((sl, i) => (i === 1 ? { ...sl, sub: t.heroPrivateSubCloud } : sl)) : t.heroSlides;
