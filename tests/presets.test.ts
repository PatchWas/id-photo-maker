import { describe, expect, it } from 'vitest';
import { CATEGORIES } from '../src/lib/categories';
import { PRESETS, mmToPx } from '../src/lib/presets';

describe('presets', () => {
  it('have unique ids, Thai labels and matching pixel sizes', () => {
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length);
    for (const p of PRESETS) {
      expect(p.label_th, p.id).toBeTruthy();
      expect(Math.abs(p.width_px - mmToPx(p.width_mm, p.dpi)), p.id).toBeLessThanOrEqual(1);
      expect(Math.abs(p.height_px - mmToPx(p.height_mm, p.dpi)), p.id).toBeLessThanOrEqual(1);
      if (p.min_file_kb && p.max_file_kb) expect(p.min_file_kb).toBeLessThan(p.max_file_kb);
    }
  });
  it('every category id points at a real preset, and every preset is in a tab besides "All"', () => {
    const listed = new Set<string>();
    for (const c of CATEGORIES.filter((c) => c.id !== 'all')) {
      for (const p of c.list()) listed.add(p.id);
    }
    expect(PRESETS.filter((p) => !listed.has(p.id)).map((p) => p.id)).toEqual([]);
  });
});
