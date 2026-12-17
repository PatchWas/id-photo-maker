// Print layout sheets: tile copies of the photo on 4×6 in or A4 paper with
// white margins and cut guides. Layout math is pure and unit-tested.

export interface Paper {
  id: string;
  label: string;
  w_mm: number;
  h_mm: number;
}

export const PAPERS: Paper[] = [
  { id: '4x6', label: '4 × 6 in (10 × 15 cm)', w_mm: 101.6, h_mm: 152.4 },
  { id: 'a4', label: 'A4', w_mm: 210, h_mm: 297 },
];

export interface Layout {
  landscape: boolean;
  sheetW: number; // px
  sheetH: number;
  cols: number;
  rows: number;
  cells: { x: number; y: number }[]; // top-left of each photo, px
  photoW: number;
  photoH: number;
}

/** margin and gap in mm. Picks the orientation that fits the most copies. */
export function layoutSheet(paper: Paper, photoWmm: number, photoHmm: number, dpi: number, copies: number | null, marginMm = 4, gapMm = 3): Layout {
  const px = (mm: number) => Math.round((mm * dpi) / 25.4);
  const fit = (pw: number, ph: number) => {
    const cols = Math.max(0, Math.floor((pw - 2 * marginMm + gapMm) / (photoWmm + gapMm)));
    const rows = Math.max(0, Math.floor((ph - 2 * marginMm + gapMm) / (photoHmm + gapMm)));
    return { cols, rows };
  };
  const p = fit(paper.w_mm, paper.h_mm);
  const l = fit(paper.h_mm, paper.w_mm);
  const landscape = l.cols * l.rows > p.cols * p.rows;
  const { cols, rows } = landscape ? l : p;
  const sw = landscape ? paper.h_mm : paper.w_mm;
  const sh = landscape ? paper.w_mm : paper.h_mm;
  const max = cols * rows;
  const n = copies == null ? max : Math.min(max, Math.max(1, copies));
  const gridW = cols * photoWmm + (cols - 1) * gapMm;
  const usedRows = Math.ceil(n / Math.max(1, cols));
  const gridH = rows * photoHmm + (rows - 1) * gapMm;
  const x0 = (sw - gridW) / 2;
  const y0 = (sh - gridH) / 2;
  const cells = [];
  for (let i = 0; i < n; i++) {
    const c = i % cols,
      r = Math.floor(i / cols);
    if (r >= usedRows) break;
    cells.push({ x: px(x0 + c * (photoWmm + gapMm)), y: px(y0 + r * (photoHmm + gapMm)) });
  }
  return { landscape, sheetW: px(sw), sheetH: px(sh), cols, rows, cells, photoW: px(photoWmm), photoH: px(photoHmm) };
}

/** Draw a sheet with copies of `photo` and thin cut guides at each photo's corners. */
export function drawSheet(ctx: CanvasRenderingContext2D, L: Layout, photo: CanvasImageSource, guides: boolean, dpi: number, gapMm = 3) {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, L.sheetW, L.sheetH);
  for (const c of L.cells) ctx.drawImage(photo, c.x, c.y, L.photoW, L.photoH);
  if (!guides) return;
  const mm = (v: number) => Math.round((v * dpi) / 25.4);
  const off = Math.max(1, mm(0.5)); // space between photo and tick
  const mark = Math.max(2, Math.min(mm(2.5), mm(gapMm / 2) - off)); // ticks stay inside half the gap
  ctx.strokeStyle = '#9a9a9a';
  ctx.lineWidth = Math.max(1, Math.round(dpi / 300));
  ctx.beginPath();
  for (const c of L.cells) {
    const x1 = c.x,
      y1 = c.y,
      x2 = c.x + L.photoW,
      y2 = c.y + L.photoH;
    for (const [x, y, dx, dy] of [
      [x1, y1, -1, -1],
      [x2, y1, 1, -1],
      [x1, y2, -1, 1],
      [x2, y2, 1, 1],
    ]) {
      ctx.moveTo(x + dx * off, y);
      ctx.lineTo(x + dx * (off + mark), y);
      ctx.moveTo(x, y + dy * off);
      ctx.lineTo(x, y + dy * (off + mark));
    }
  }
  // Long guides in the outer margin, lined up with every photo edge.
  const xs = new Set<number>(), ys = new Set<number>();
  for (const c of L.cells) {
    xs.add(c.x).add(c.x + L.photoW);
    ys.add(c.y).add(c.y + L.photoH);
  }
  const minX = Math.min(...L.cells.map((c) => c.x)), maxX = Math.max(...L.cells.map((c) => c.x)) + L.photoW;
  const minY = Math.min(...L.cells.map((c) => c.y)), maxY = Math.max(...L.cells.map((c) => c.y)) + L.photoH;
  for (const x of xs) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, Math.max(0, minY - off - mark));
    ctx.moveTo(x, L.sheetH);
    ctx.lineTo(x, Math.min(L.sheetH, maxY + off + mark));
  }
  for (const y of ys) {
    ctx.moveTo(0, y);
    ctx.lineTo(Math.max(0, minX - off - mark), y);
    ctx.moveTo(L.sheetW, y);
    ctx.lineTo(Math.min(L.sheetW, maxX + off + mark), y);
  }
  ctx.stroke();
}
