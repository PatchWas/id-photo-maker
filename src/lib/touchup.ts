// Manual "edit area" brush: the user paints over the cut-out to remove leftover background
// or bring back parts of the person the model missed.
//
// The edits live in one layer at the working photo's size, separate from the model's mask,
// so changing the edge sliders or the background colour later keeps them.
// Each value is -1..1: negative = remove (background), positive = keep (person), 0 = no edit.

export interface Rect {
  x0: number;
  y0: number;
  x1: number; // exclusive
  y1: number; // exclusive
}

/** Alpha (0..1) after the user's edit `e` (-1..1) is applied to the model's alpha `a`. */
export const touchAlpha = (a: number, e: number) => (e > 0 ? a + e * (1 - a) : e < 0 ? a * (1 + e) : a);

/**
 * Paint one round dab into the layer. `target` is -1 (remove) or 1 (keep).
 * `hardness` 0..1: 1 = hard edge, 0 = soft edge that fades from the centre.
 * Returns the changed area, or null when the dab misses the image.
 */
export function dab(layer: Float32Array, W: number, H: number, x: number, y: number, r: number, hardness: number, target: number): Rect | null {
  const x0 = Math.max(0, Math.floor(x - r)),
    y0 = Math.max(0, Math.floor(y - r));
  const x1 = Math.min(W, Math.ceil(x + r) + 1),
    y1 = Math.min(H, Math.ceil(y + r) + 1);
  if (x0 >= x1 || y0 >= y1) return null;
  const inner = r * Math.min(0.98, Math.max(0, hardness));
  const fade = Math.max(1e-3, r - inner);
  for (let yy = y0; yy < y1; yy++) {
    const dy = yy + 0.5 - y;
    for (let xx = x0; xx < x1; xx++) {
      const dx = xx + 0.5 - x;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d >= r) continue;
      let w = d <= inner ? 1 : 1 - (d - inner) / fade;
      w = w * w * (3 - 2 * w);
      const i = yy * W + xx;
      const v = layer[i] + (target - layer[i]) * w;
      // A dab never weakens an edit it has already made stronger in the same direction.
      layer[i] = target > 0 ? Math.max(layer[i], v) : Math.min(layer[i], v);
    }
  }
  return { x0, y0, x1, y1 };
}

/** Dabs along a line from (ax, ay) to (bx, by), spaced so the stroke looks continuous. */
export function strokeLine(layer: Float32Array, W: number, H: number, ax: number, ay: number, bx: number, by: number, r: number, hardness: number, target: number): Rect | null {
  const len = Math.hypot(bx - ax, by - ay);
  const step = Math.max(0.75, r * 0.2);
  const n = Math.max(1, Math.ceil(len / step));
  let out: Rect | null = null;
  for (let k = 1; k <= n; k++) {
    const t = k / n;
    out = union(out, dab(layer, W, H, ax + (bx - ax) * t, ay + (by - ay) * t, r, hardness, target));
  }
  return out;
}

export function union(a: Rect | null, b: Rect | null): Rect | null {
  if (!a) return b;
  if (!b) return a;
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}

/** True when the layer holds any edit. */
export const hasEdits = (layer: Float32Array | null) => !!layer && layer.some((v) => v !== 0);

/**
 * Apply the edits to a cut-out's RGBA pixels in place. Where the user brought the person back,
 * the colour is moved back towards the untouched photo, since the hair cleanup may have
 * tinted it or the alpha may have been 0.
 */
export function applyTouch(cut: Uint8ClampedArray, src: Uint8ClampedArray, layer: Float32Array) {
  for (let i = 0; i < layer.length; i++) {
    const e = layer[i];
    if (e === 0) continue;
    const o = i * 4;
    const a = cut[o + 3] / 255;
    if (e > 0) {
      for (let c = 0; c < 3; c++) cut[o + c] = Math.round(cut[o + c] + (src[o + c] - cut[o + c]) * e);
    }
    cut[o + 3] = Math.round(touchAlpha(a, e) * 255);
  }
}

/** A canvas copy of `cut` with the user's edits applied. */
export function touchedCutout(cut: HTMLCanvasElement, src: HTMLCanvasElement, layer: Float32Array): HTMLCanvasElement {
  const W = cut.width,
    H = cut.height;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(cut, 0, 0);
  const img = ctx.getImageData(0, 0, W, H);
  const s = src.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, W, H).data;
  applyTouch(img.data, s, layer);
  ctx.putImageData(img, 0, 0);
  return c;
}
