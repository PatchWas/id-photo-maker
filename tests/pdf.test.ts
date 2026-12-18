import { describe, expect, it } from 'vitest';
import { jpegToPdf, mmToPt } from '../src/lib/pdf';

const fakeJpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);

describe('pdf', () => {
  it('converts mm to points', () => {
    expect(mmToPt(25.4)).toBe(72);
    expect(mmToPt(101.6)).toBe(288);
  });
  it('writes a page at the paper size with a valid xref', () => {
    const pdf = jpegToPdf({ jpeg: fakeJpeg, pxW: 1200, pxH: 1800, pageWmm: 101.6, pageHmm: 152.4, title: 'Th' });
    const s = new TextDecoder('latin1').decode(pdf);
    expect(s.startsWith('%PDF-1.4')).toBe(true);
    expect(s).toContain('/MediaBox [0 0 288 432]');
    expect(s).toContain('/Width 1200 /Height 1800');
    expect(s).toContain('/Title <FEFF00540068>');
    expect(s.trimEnd().endsWith('%%EOF')).toBe(true);
    // every xref offset points at "N 0 obj"
    const xref = Number(s.match(/startxref\n(\d+)/)![1]);
    const entries = s.slice(xref).split('\n').slice(3, 9);
    entries.forEach((e, i) => expect(s.slice(Number(e.slice(0, 10)))).toMatch(new RegExp(`^${i + 1} 0 obj`)));
  });
});
