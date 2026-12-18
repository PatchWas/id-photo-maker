// Minimal one-page PDF writer: wraps a JPEG so it fills a page of an exact
// paper size (e.g. 4×6 in or A4). No library needed; the JPEG bytes are
// embedded as-is (DCTDecode), so there is no extra quality loss.

const enc = new TextEncoder();

/** mm → PDF points (1 pt = 1/72 in), rounded to 0.01. */
export const mmToPt = (mm: number) => Math.round((mm / 25.4) * 72 * 100) / 100;

export interface PdfPage {
  jpeg: Uint8Array;
  pxW: number; // JPEG pixel size
  pxH: number;
  pageWmm: number; // page size the image fills
  pageHmm: number;
  title?: string;
}

/** Build a single-page PDF whose page is exactly pageWmm × pageHmm, filled by the JPEG. */
export function jpegToPdf({ jpeg, pxW, pxH, pageWmm, pageHmm, title }: PdfPage): Uint8Array {
  const w = mmToPt(pageWmm);
  const h = mmToPt(pageHmm);
  const content = `q\n${w} 0 0 ${h} 0 0 cm\n/Im0 Do\nQ\n`;
  // Text string as UTF-16BE hex so Thai and symbols like × survive.
  const utf16 = (s: string) => {
    let h = '<FEFF';
    for (let i = 0; i < s.length; i++) h += s.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
    return h + '>';
  };

  // Each object is a list of string/byte parts.
  const objs: (string | Uint8Array)[][] = [
    ['<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>'],
    ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`],
    [
      `<< /Type /XObject /Subtype /Image /Width ${pxW} /Height ${pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
      jpeg,
      '\nendstream',
    ],
    [`<< /Length ${enc.encode(content).length} >>\nstream\n${content}endstream`],
    [`<< /Producer (ID Photo Maker)${title ? ` /Title ${utf16(title)}` : ''} >>`],
  ];

  const chunks: Uint8Array[] = [];
  let size = 0;
  const push = (p: string | Uint8Array) => {
    const b = typeof p === 'string' ? enc.encode(p) : p;
    chunks.push(b);
    size += b.length;
  };
  push('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // binary marker comment
  const offsets: number[] = [];
  objs.forEach((parts, i) => {
    offsets.push(size);
    push(`${i + 1} 0 obj\n`);
    parts.forEach(push);
    push('\nendobj\n');
  });
  const xref = size;
  push(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`);
  for (const o of offsets) push(`${String(o).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${objs.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(size);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}
