// Print a sheet straight from the browser (no PDF viewer in between).
// The sheet image is placed in a print-only box sized to the real paper, and
// an @page rule sets the paper size and zero margins, so at 100% scale each
// photo prints at its true size. Everything else on the page is hidden while
// printing. Works in the main document (not an iframe) because mobile Safari
// prints the whole page when an iframe asks to print.

const ROOT_ID = 'idp-print-root';
const STYLE_ID = 'idp-print-style';

export interface PrintJob {
  canvas: HTMLCanvasElement;
  /** Paper size in the sheet's orientation, mm. */
  pageWmm: number;
  pageHmm: number;
  title?: string;
}

/** Build the print box and style. Exported for tests. */
export function printCss(pageWmm: number, pageHmm: number): string {
  return `
@media screen { #${ROOT_ID} { display: none !important; } }
@media print {
  @page { size: ${pageWmm}mm ${pageHmm}mm; margin: 0; }
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
  body > *:not(#${ROOT_ID}) { display: none !important; }
  #${ROOT_ID} { display: block !important; width: ${pageWmm}mm; height: ${pageHmm}mm; overflow: hidden; page-break-after: avoid; break-after: avoid; }
  #${ROOT_ID} img { display: block; width: ${pageWmm}mm; height: ${pageHmm}mm; margin: 0; }
}`;
}

function cleanup() {
  document.getElementById(ROOT_ID)?.remove();
  document.getElementById(STYLE_ID)?.remove();
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/png'));
}

/** Open the browser's print dialog for the sheet. Resolves once the dialog has been opened. */
export async function printSheet({ canvas, pageWmm, pageHmm, title }: PrintJob): Promise<void> {
  cleanup();
  const url = URL.createObjectURL(await toBlob(canvas));
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = printCss(pageWmm, pageHmm);
  const root = document.createElement('div');
  root.id = ROOT_ID;
  root.setAttribute('aria-hidden', 'true');
  const img = new Image();
  img.alt = '';
  img.src = url;
  root.appendChild(img);
  document.head.appendChild(style);
  document.body.appendChild(root);
  try {
    await img.decode();
  } catch {
    /* draw anyway; the browser will load it before printing */
  }

  const oldTitle = document.title;
  if (title) document.title = title; // becomes the print job / header name
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    window.removeEventListener('afterprint', finish);
    document.title = oldTitle;
    cleanup();
    URL.revokeObjectURL(url);
  };
  window.addEventListener('afterprint', finish);
  try {
    window.print();
  } catch (e) {
    finish();
    throw e;
  }
  // Some mobile browsers return from print() at once and never fire afterprint:
  // keep the box for a while so the print preview can still read it.
  setTimeout(finish, 60_000);
}
