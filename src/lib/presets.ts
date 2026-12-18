import data from '../data/presets.json';
import type { Preset, PresetFile } from '../data/types';
import { t, lang } from '../i18n';

export type { Preset };

const file = data as unknown as PresetFile;
export const DEFAULT_DPI = file.default_dpi;
export const PRESETS: Preset[] = file.presets;

/** Shown when a preset gives no head range. App default, not an official spec. */
export const FALLBACK_HEAD_PCT: [number, number] = [65, 75];

/** Preset name and notes in the current UI language (Thai falls back to English). */
export const presetLabel = (p: Preset) => (lang === 'th' && p.label_th) || p.label;
/** Label without its trailing size in brackets, for small tiles that show the size on their own line. */
export const presetShortLabel = (p: Preset) => presetLabel(p).replace(/\s*\([^()]*\d[^()]*(?:cm|mm|in|ซม\.|มม\.|นิ้ว)\)$/, '') || presetLabel(p);
export const presetNotes = (p: Preset) => (lang === 'th' && p.notes_th) || p.notes || '';

export const mmToPx = (mm: number, dpi: number) => Math.round((mm * dpi) / 25.4);

export function presetPixels(p: Preset): { w: number; h: number } {
  return { w: mmToPx(p.width_mm, p.dpi), h: mmToPx(p.height_mm, p.dpi) };
}

export function isDoNotCrop(p: Preset) {
  return p.digital?.crop === 'do_not_crop';
}

// Thai search words, so Thai users can search the English preset data.
const TH_COUNTRY: Record<string, string> = { US: 'สหรัฐ อเมริกา', GB: 'อังกฤษ สหราชอาณาจักร', EU: 'เชงเก้น ยุโรป', TH: 'ไทย', CN: 'จีน', JP: 'ญี่ปุ่น', KR: 'เกาหลี', AU: 'ออสเตรเลีย', NZ: 'นิวซีแลนด์', AE: 'ดูไบ เอมิเรตส์ อาหรับ', DE: 'เยอรมนี เยอรมัน', CA: 'แคนาดา' };
const TH_DOC: Record<Preset['document'], string> = { passport: 'พาสปอร์ต หนังสือเดินทาง', visa: 'วีซ่า', id_card: 'บัตรประชาชน บัตร', generic: 'รูปทั่วไป สมัครงาน นักเรียน นักศึกษา' };

export function searchPresets(q: string, list = PRESETS): Preset[] {
  const s = q.trim().toLowerCase().replace(/[×x*]/g, 'x').replace(/\s+/g, ' ');
  if (!s) return list;
  const words = s.split(' ');
  return list.filter((p) => {
    const hay = [
      p.label,
      p.label_th ?? '',
      p.country ?? '',
      TH_COUNTRY[p.country ?? ''] ?? '',
      p.document,
      TH_DOC[p.document],
      p.id,
      `${p.width_mm}x${p.height_mm}`,
      p.notes ?? '',
      p.notes_th ?? '',
    ]
      .join(' ')
      .toLowerCase()
      .replace(/[×]/g, 'x');
    return words.every((w) => hay.includes(w));
  });
}

export function makeCustomPreset(widthMm: number, heightMm: number, dpi: number, bg = '#FFFFFF'): Preset {
  return {
    id: 'custom',
    label: t.customLabel(String(+widthMm.toFixed(1)), String(+heightMm.toFixed(1))),
    country: null,
    document: 'generic',
    width_mm: widthMm,
    height_mm: heightMm,
    dpi,
    width_px: mmToPx(widthMm, dpi),
    height_px: mmToPx(heightMm, dpi),
    head_height_pct: null,
    head_height_mm: null,
    eye_line_from_bottom_pct: null,
    eye_line_from_bottom_mm: null,
    background_colors: ['#FFFFFF', '#EBEBEB', '#438EDB', '#D9001B'],
    default_background: bg,
    digital_edits_allowed: 'unknown',
    glasses_allowed: null,
    max_file_kb: null,
    digital: null,
    verified: false,
    source_url: null,
    notes: t.customNotes,
  };
}
