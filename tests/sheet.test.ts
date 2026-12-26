import { describe, expect, it } from 'vitest';
import { PAPERS, layoutSheet, marginGuides } from '../src/lib/sheet';

const a5 = PAPERS.find((p) => p.id === 'a5')!;
const a4 = PAPERS.find((p) => p.id === 'a4')!;

describe('layoutSheet', () => {
  it('offers A5 and A4', () => {
    expect(PAPERS.map((p) => p.label)).toEqual(['A5', 'A4']);
  });
  it('fits 2x2 in photos on A5', () => {
    const l = layoutSheet(a5, 50.8, 50.8, 300, null);
    expect(l.cols * l.rows).toBe(6);
    expect(l.sheetW * l.sheetH).toBe(1748 * 2480);
  });
  it('fits 35x45 mm photos on A5 inside the 0.5 in margins', () => {
    const l = layoutSheet(a5, 35, 45, 300, null);
    expect(l.cells.length).toBe(l.cols * l.rows);
    expect(l.cols * l.rows).toBe(9);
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

describe('paper margins', () => {
  it('keeps Word Narrow 0.5 in margins on A4', () => {
    const l = layoutSheet(a4, 25.4, 32.5, 300, null);
    const margin = 150; // 0.5 in at 300 dpi
    for (const c of l.cells) {
      expect(c.x).toBeGreaterThanOrEqual(margin - 1);
      expect(c.y).toBeGreaterThanOrEqual(margin - 1);
      expect(c.x + l.photoW).toBeLessThanOrEqual(l.sheetW - margin + 1);
      expect(c.y + l.photoH).toBeLessThanOrEqual(l.sheetH - margin + 1);
    }
  });
  it('still fits a photo that fills the space inside the margins exactly', () => {
    expect(layoutSheet(a5, 122.6, 184.6, 300, null).cells.length).toBe(1);
  });
});

describe('marginGuides', () => {
  it('leaves no margin guides beside the empty cells of a part-filled row', () => {
    const full = layoutSheet(a4, 25.4, 32.5, 300, null);
    const n = full.cols * (full.rows - 1) + 2; // last row holds only two photos
    const l = layoutSheet(a4, 25.4, 32.5, 300, n);
    const g = marginGuides(l);
    const last = l.cells.slice(-2);
    // Bottom margin: only the two photos in the last row.
    expect(g.bottom.at).toEqual([last[0].x, last[0].x + l.photoW, last[1].x, last[1].x + l.photoW]);
    expect(g.bottom.edge).toBe(last[0].y + l.photoH);
    // Right margin: the last row has no photo in the right column, so no guide at its height.
    expect(g.right.at).not.toContain(last[0].y);
    expect(g.right.at).not.toContain(last[0].y + l.photoH);
    // Top and left margins still cover every column and row.
    expect(g.top.at.length).toBe(2 * l.cols);
    expect(g.left.at).toContain(last[0].y + l.photoH);
  });
});
