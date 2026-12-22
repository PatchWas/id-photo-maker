import { t } from '../i18n';
import { Person, Photo, PHOTOS, ShieldIcon, Verdict, type PersonVariant } from './Art';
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
      <div className="grid grid-cols-[1.25fr_1fr_1fr] gap-x-3 gap-y-2">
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
      <ul className="m-0 grid gap-1 pl-5 text-sm text-muted">
        {t.tips.slice(0, 3).map((tip) => (
          <li key={tip}>{tip}</li>
        ))}
      </ul>
      {warning && <p className="m-0 rounded-2xl border border-accent/50 bg-accent/10 px-4 py-3 text-sm">{warning}</p>}
      <div className="flex gap-3 rounded-2xl bg-panel p-4">
        <span className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-tint text-brand">
          <ShieldIcon className="size-6" />
        </span>
        <div className="flex flex-col gap-0.5">
          <p className="m-0 font-semibold text-tint-ink">{t.sheetCheckTitle}</p>
          <p className="m-0 text-sm leading-snug text-muted">{t.disclaimer}</p>
          <p className="m-0 mt-1 flex items-center gap-1.5 text-sm text-muted">{cloudOutfitConfigured() || aiEnhanceConfigured() ? t.privacyCloud : t.privacy}</p>
        </div>
      </div>
    </div>
  );
}
