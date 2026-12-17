// src/presets/types.ts — shape of presets.json
export type EditsAllowed = 'no' | 'yes' | 'unknown';

export interface DigitalSpec {
  format: 'jpeg' | 'png';
  min_px: [number, number] | null;
  max_px: [number, number] | null;
  aspect?: string | null;
  color?: string;
  max_compression?: string;
  /** 'do_not_crop' = authority crops it; export original framing, no edits */
  crop?: 'do_not_crop';
}

export interface Preset {
  id: string;
  label: string;
  /** Thai display name (UI default language) */
  label_th?: string;
  country: string | null; // ISO 3166-1 alpha-2, 'EU', or null for generic
  document: 'passport' | 'visa' | 'id_card' | 'generic';
  width_mm: number;
  height_mm: number;
  dpi: number;
  width_px: number;  // round(width_mm * dpi / 25.4)
  height_px: number;
  head_height_pct: [number, number] | null; // chin to crown, % of photo height
  head_height_mm: [number, number] | null;
  head_width_mm?: [number, number];
  eye_line_from_bottom_pct: [number, number] | null;
  eye_line_from_bottom_mm: [number, number] | null;
  eye_to_chin_min_mm?: number;
  background_colors: string[];
  default_background: string;
  digital_edits_allowed: EditsAllowed;
  glasses_allowed: boolean | null;
  max_file_kb: number | null;
  min_file_kb?: number;
  digital: DigitalSpec | null;
  verified: boolean;
  source_url: string | null;
  extra_sources?: string[];
  notes?: string;
  /** Thai translation of notes */
  notes_th?: string;
}

export interface PresetFile {
  version: number;
  generated: string;
  default_dpi: number;
  unverified_reminder: string;
  presets: Preset[];
}
