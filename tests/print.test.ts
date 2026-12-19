import { describe, expect, it } from 'vitest';
import { printCss } from '../src/lib/print';

describe('printCss', () => {
  it('sets the real paper size with no margins', () => {
    const css = printCss(101.6, 152.4);
    expect(css).toContain('@page { size: 101.6mm 152.4mm; margin: 0; }');
    expect(css).toContain('width: 101.6mm; height: 152.4mm;');
  });
  it('hides everything else while printing and hides the print box on screen', () => {
    const css = printCss(297, 210);
    expect(css).toMatch(/@media print[\s\S]*body > \*:not\(#idp-print-root\) \{ display: none !important; \}/);
    expect(css).toMatch(/@media screen \{ #idp-print-root \{ display: none !important; \} \}/);
  });
});
