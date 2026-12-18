import { t } from '../i18n';
import type { Preset } from '../lib/presets';
import { isDoNotCrop } from '../lib/presets';

export function Badges({ p }: { p: Preset }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {p.digital_edits_allowed === 'no' && (
        <span className="rounded-full bg-accent/12 px-2 py-0.5 text-xs font-semibold text-accent">{t.editsNo}</span>
      )}
      {p.digital_edits_allowed === 'unknown' && (
        <span className="rounded-full bg-warn/12 px-2 py-0.5 text-xs font-semibold text-warn">{t.editsUnknown}</span>
      )}
      {!p.verified && <span className="rounded-full bg-panel px-2 py-0.5 text-xs font-semibold text-muted">{t.unverified}</span>}
    </span>
  );
}

const r = (n: number) => +n.toFixed(1);

export function specLine(p: Preset): string {
  if (isDoNotCrop(p) && p.digital?.min_px) return `${t.minPx} ${p.digital.min_px[0]} × ${p.digital.min_px[1]} px · ${t.uncropped}`;
  const parts = [`${r(p.width_mm)} × ${r(p.height_mm)} ${t.mm}`, `${p.width_px} × ${p.height_px} px`];
  if (p.head_height_pct) parts.push(`${t.head} ${r(p.head_height_pct[0])}–${r(p.head_height_pct[1])}%`);
  const kb = (n: number) => (n >= 1024 ? `${n / 1024} MB` : `${n} KB`);
  if (p.max_file_kb && p.min_file_kb) parts.push(`${t.fileRange} ${p.min_file_kb}–${kb(p.max_file_kb)}`);
  else if (p.max_file_kb) parts.push(`${t.maxSize} ${kb(p.max_file_kb)}`);
  return parts.join(' · ');
}

export function OfficialLink({ p }: { p: Preset }) {
  if (!p.source_url) return null;
  return (
    <a className="inline-flex min-h-11 items-center text-sm font-semibold text-brand underline underline-offset-2" href={p.source_url} target="_blank" rel="noreferrer">
      {t.officialGuidelines} ↗
    </a>
  );
}
