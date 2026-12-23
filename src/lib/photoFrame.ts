// Finds a plain border around an uploaded picture: a screenshot, or a photo of a screen or a
// print, often has one. Left in, it shows as a strip under the clothes once the background is
// replaced. Pure function, unit-tested in tests/photoFrame.test.ts.

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How far (RGB distance) a border pixel may be from the border's colour. */
const TOL = 36;
/** Thinnest and thickest border looked for, as a share of the picture's side. */
const MIN = 0.004,
  MAX = 0.3;
/** Share of the lines across a side that must agree on where the border ends. */
const AGREE = 0.6;

/**
 * The picture inside its border, or null when there is none. The border must be one plain colour
 * with a straight inner edge, at the bottom and on both sides. In a normal portrait the clothes
 * reach the bottom edge and the wall reaches the sides, so that never matches a border.
 */
export function insideFrame(px: Uint8ClampedArray, w: number, h: number): Box | null {
  const median = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1];
  const at = (x: number, y: number) => (y * w + x) * 4;
  const bottom = Array.from({ length: w }, (_, x) => at(x, h - 1));
  const col = [0, 1, 2].map((k) => median(bottom.map((o) => px[o + k])));
  const plain = (o: number) => (px[o] - col[0]) ** 2 + (px[o + 1] - col[1]) ** 2 + (px[o + 2] - col[2]) ** 2 < TOL * TOL;
  if (bottom.filter(plain).length < 0.9 * w) return null;

  // Border width on one side: walk inwards along every line until the colour changes. Lines
  // where something inside has the border's colour (dark hair, a black frame) run on and are
  // outvoted by the rest.
  const side = (lines: number, len: number, offset: (line: number, i: number) => number): number => {
    const runs = Array.from({ length: lines }, (_, l) => {
      let i = 0;
      while (i < len && plain(offset(l, i))) i++;
      return i;
    });
    const m = median([...runs]);
    if (m < Math.max(1, MIN * len) || m > MAX * len) return 0;
    const slack = Math.max(2, 0.02 * len); // a picture that is a little tilted
    const same = runs.filter((r) => Math.abs(r - m) <= slack);
    return same.length >= AGREE * lines ? Math.max(...same) : 0;
  };
  const b = side(w, h, (x, i) => at(x, h - 1 - i));
  const l = side(h, w, (y, i) => at(i, y));
  const r = side(h, w, (y, i) => at(w - 1 - i, y));
  if (!b || !l || !r) return null;
  const t = side(w, h, (x, i) => at(x, i));
  // a little further in, past the soft edge and most of a rounded corner
  const inset = Math.ceil(0.008 * Math.max(w, h));
  const x = l + inset,
    y = t ? t + inset : 0;
  return { x, y, w: w - r - inset - x, h: h - b - inset - y };
}
