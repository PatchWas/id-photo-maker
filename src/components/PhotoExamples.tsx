import { t } from '../i18n';
import { Person, Photo, PHOTOS, Icon, Verdict, type PersonVariant } from './Art';
import { cloudOutfitConfigured } from '../lib/cloudOutfit';
import { aiEnhanceConfigured } from '../lib/aiEnhance';

const BAD: { v: Exclude<PersonVariant, 'good'>; label: () => string }[] = [
  { v: 'covered', label: () => t.exCovered },
  { v: 'shadow', label: () => t.exShadow },
  { v: 'cropped', label: () => t.exCropped },
  { v: 'turned', label: () => t.exTurned },
];

/** Do / don't examples shown before taking or importing a photo. */
export default function PhotoExamples({ warning }: { warning?: string | null }) {
  return (
    <div className="flex flex-col gap-4">
      {warning && <p className="m-0 rounded-2xl border border-accent/50 bg-accent/10 px-4 py-3 text-sm">{warning}</p>}
      <div className="grid grid-cols-[1.25fr_1fr_1fr] gap-x-3 gap-y-2 wide:mx-auto wide:w-3/4">
        <figure className="row-span-2 m-0 flex flex-col items-center gap-2">
          <div className="relative w-full">
            <Photo src={PHOTOS.good} className="block aspect-[5/7] w-full rounded-xl ring-1 ring-line" fallback={<Person className="block aspect-[5/7] w-full rounded-xl ring-1 ring-line" />} />
            <Verdict ok />
          </div>
          <figcaption className="text-center text-sm font-medium">
            <span className="sr-only">{t.exGoodSr}: </span>
            {t.exGood}
          </figcaption>
        </figure>
        {BAD.map((b) => (
          <figure key={b.v} className="m-0 flex flex-col items-center gap-1.5">
            <div className="relative w-full">
              <Photo src={PHOTOS[b.v]} className="block aspect-square w-full rounded-lg ring-1 ring-line" fallback={<Person variant={b.v} className="block aspect-square w-full rounded-lg ring-1 ring-line" />} />
              <Verdict ok={false} />
            </div>
            <figcaption className="text-center text-xs leading-snug text-muted">
              <span className="sr-only">{t.exBadSr}: </span>
              {b.label()}
            </figcaption>
          </figure>
        ))}
      </div>
      <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">
        {t.tips.slice(0, 3).map((tip) => (
          <li key={tip} className="flex gap-2">
            <svg viewBox="0 0 24 24" className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
            {tip}
          </li>
        ))}
      </ul>
      <p className="m-0 flex gap-2 frost rounded-2xl px-4 py-3 text-sm leading-snug text-muted">
        <Icon.lock className="mt-0.5 size-4 shrink-0 text-tint-ink" />
        {cloudOutfitConfigured() || aiEnhanceConfigured() ? t.privacyCloud : t.privacy}
      </p>
    </div>
  );
}
