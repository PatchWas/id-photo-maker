// Print layout sheets: tile copies of the photo on A5 or A4 paper with
// white margins and cut guides. Layout math is pure and unit-tested.

export interface Paper {
  id: string;
  label: string;
  w_mm: number;
  h_mm: number;
  /** White margin on every side, mm. Word's "Narrow" setting (0.5 in = 1.27 cm) on both papers. */
  margin_mm: number;
}

export const PAPERS: Paper[] = [
  { id: 'a5', label: 'A5', w_mm: 148, h_mm: 210, margin_mm: 12.7 },
  { id: 'a4', label: 'A4', w_mm: 210, h_mm: 297, margin_mm: 12.7 },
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
  /** White space between columns and between rows, mm (the page margin when there is only one). */
  gapX: number;
  gapY: number;
  /** Box of the full grid (every row and column, used or not), px. */
  grid: { x: number; y: number; w: number; h: number };
}

/** Least space between two photos, mm: enough to cut between them. */
const MIN_GAP = 1;

/**
 * Fits as many photos as the space inside the margins holds, then spreads them so the outer
 * photos sit exactly on the margins: leftover space goes between the photos, not into a wider
 * white border. A single row or column is centred. Sizes in mm; portrait unless `landscape`.
 */
export function layoutSheet(paper: Paper, photoWmm: number, photoHmm: number, dpi: number, copies: number | null, landscape = false, marginMm = paper.margin_mm): Layout {
  const px = (mm: number) => Math.round((mm * dpi) / 25.4);
  const sw = landscape ? paper.h_mm : paper.w_mm;
  const sh = landscape ? paper.w_mm : paper.h_mm;
  const fit = (room: number, size: number) => Math.max(0, Math.floor((room + MIN_GAP) / (size + MIN_GAP) + 1e-9));
  const cols = fit(sw - 2 * marginMm, photoWmm);
  const rows = fit(sh - 2 * marginMm, photoHmm);
  const gapX = cols > 1 ? (sw - 2 * marginMm - cols * photoWmm) / (cols - 1) : marginMm;
  const gapY = rows > 1 ? (sh - 2 * marginMm - rows * photoHmm) / (rows - 1) : marginMm;
  const max = cols * rows;
  const n = copies == null ? max : Math.min(max, Math.max(1, copies));
  const gridW = cols * photoWmm + (cols - 1) * gapX;
  const usedRows = Math.ceil(n / Math.max(1, cols));
  const gridH = rows * photoHmm + (rows - 1) * gapY;
  const x0 = (sw - gridW) / 2;
  const y0 = (sh - gridH) / 2;
  const cells = [];
  for (let i = 0; i < n; i++) {
    const c = i % cols,
      r = Math.floor(i / cols);
    if (r >= usedRows) break;
    cells.push({ x: px(x0 + c * (photoWmm + gapX)), y: px(y0 + r * (photoHmm + gapY)) });
  }
  return { landscape, sheetW: px(sw), sheetH: px(sh), cols, rows, cells, photoW: px(photoWmm), photoH: px(photoHmm), gapX, gapY, grid: { x: px(x0), y: px(y0), w: px(gridW), h: px(gridH) } };
}

/** Draw a sheet with copies of `photo` and thin cut guides at each photo's corners. */
export function drawSheet(ctx: CanvasRenderingContext2D, L: Layout, photo: CanvasImageSource, guides: boolean, dpi: number) {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, L.sheetW, L.sheetH);
  for (const c of L.cells) ctx.drawImage(photo, c.x, c.y, L.photoW, L.photoH);
  if (!guides) return;
  const mm = (v: number) => Math.round((v * dpi) / 25.4);
  const gap = Math.min(L.gapX, L.gapY);
  const off = Math.max(1, mm(Math.min(0.5, gap / 4))); // space between photo and tick
  const mark = Math.max(2, Math.min(mm(2.5), mm(gap / 2) - off)); // ticks stay inside half the gap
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
  // Long guides in the outer margin, lined up with the edges of the photos that face
  // that margin. On a part-filled last row the empty cells get no guides, so nothing
  // points into blank paper.
  // Rows or columns of the grid left empty are blank paper, not margin: the corner
  // ticks mark the cut there and no long line runs across the blank space.
  const g = marginGuides(L);
  if (g.bottom.edge < L.grid.y + L.grid.h - 2) g.bottom.at = [];
  if (g.right.edge < L.grid.x + L.grid.w - 2) g.right.at = [];
  for (const x of g.top.at) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, Math.max(0, g.top.edge - off - mark));
  }
  for (const x of g.bottom.at) {
    ctx.moveTo(x, L.sheetH);
    ctx.lineTo(x, Math.min(L.sheetH, g.bottom.edge + off + mark));
  }
  for (const y of g.left.at) {
    ctx.moveTo(0, y);
    ctx.lineTo(Math.max(0, g.left.edge - off - mark), y);
  }
  for (const y of g.right.at) {
    ctx.moveTo(L.sheetW, y);
    ctx.lineTo(Math.min(L.sheetW, g.right.edge + off + mark), y);
  }
  ctx.stroke();
}

export interface MarginGuide {
  at: number[]; // px positions of the guide lines (x for top/bottom, y for left/right)
  edge: number; // px of the photo edge the guides stop short of
}

/**
 * Where the long margin guides go. Each margin only gets guides for the photos that
 * border it, so a part-filled last row leaves no guides beside or below its empty cells.
 */
export function marginGuides(L: Layout): { top: MarginGuide; bottom: MarginGuide; left: MarginGuide; right: MarginGuide } {
  if (!L.cells.length) {
    const none = { at: [], edge: 0 };
    return { top: none, bottom: none, left: none, right: none };
  }
  const minY = Math.min(...L.cells.map((c) => c.y));
  const maxY = Math.max(...L.cells.map((c) => c.y));
  const minX = Math.min(...L.cells.map((c) => c.x));
  const maxX = Math.max(...L.cells.map((c) => c.x));
  const xs = (y: number) => uniq(L.cells.filter((c) => c.y === y).flatMap((c) => [c.x, c.x + L.photoW]));
  const ys = (x: number) => uniq(L.cells.filter((c) => c.x === x).flatMap((c) => [c.y, c.y + L.photoH]));
  return {
    top: { at: xs(minY), edge: minY },
    bottom: { at: xs(maxY), edge: maxY + L.photoH },
    left: { at: ys(minX), edge: minX },
    right: { at: ys(maxX), edge: maxX + L.photoW },
  };
}

const uniq = (v: number[]) => [...new Set(v)].sort((a, b) => a - b);
