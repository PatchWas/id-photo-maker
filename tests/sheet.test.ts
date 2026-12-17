import { describe, expect, it } from 'vitest';
import { PAPERS, layoutSheet } from '../src/lib/sheet';

const p4x6 = PAPERS.find((p) => p.id === '4x6')!;
const a4 = PAPERS.find((p) => p.id === 'a4')!;

describe('layoutSheet', () => {
  it('fits 2x2 in photos on 4x6 in', () => {
    const l = layoutSheet(p4x6, 50.8, 50.8, 300, null);
    expect(l.cols * l.rows).toBe(2); // 4" short side only fits one column with margins
    expect(l.sheetW * l.sheetH).toBe(1200 * 1800);
  });
  it('fits 35x45 mm photos on 4x6 in landscape', () => {
    const l = layoutSheet(p4x6, 35, 45, 300, null);
    expect(l.cells.length).toBe(l.cols * l.rows);
    expect(l.cols * l.rows).toBeGreaterThanOrEqual(6);
    for (const c of l.cells) {
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.x + l.photoW).toBeLessThanOrEqual(l.sheetW);
      expect(c.y + l.photoH).toBeLessThanOrEqual(l.sheetH);
    }
  });
  it('respects a copy count', () => {
    expect(layoutSheet(a4, 35, 45, 300, 4).cells.length).toBe(4);
  });
});

import { searchPresets } from '../src/lib/presets';
describe('searchPresets (Thai)', () => {
  it('finds presets by Thai names', () => {
    expect(searchPresets('1 นิ้ว').some((p) => p.id === 'th-1in')).toBe(true);
    expect(searchPresets('วีซ่าไทย').map((p) => p.id)).toContain('th-visa');
    expect(searchPresets('พาสปอร์ต').some((p) => p.id === 'us-passport')).toBe(true);
  });
});
