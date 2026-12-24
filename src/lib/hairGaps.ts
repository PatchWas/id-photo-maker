// Wall seen through a closed loop of hair (a curl by the neck, a gap under a lock of hair).
// Cut-out models often take the whole outline of the hair as "person", so such a patch keeps the
// old wall colour when the background changes. This finds those patches and opens them up.
import { boxBlur, localMean, smooth, type HeadTop } from './mask';
import type { Parsing } from './parsing';

/**
 * Returns `alpha` with the wall patches inside the hair made transparent (a new array), or the
 * same array when there is nothing to do.
 *
 * A patch only counts as wall when all of these hold, because a wrong hole in the hair looks
 * worse than a missed patch:
 * - the wall itself is plain, and the patch has its colour (or is a little darker: hair shades it)
 *   and is just as smooth. Hair has strands, so a highlight of the same colour is not smooth;
 * - it lies beside the face or neck, above the shoulders, and close to the outline. The top of the
 *   head (scalp parting), the face, the ears and the clothes are never touched;
 * - what surrounds it is hair: strands, not skin and not smooth cloth.
 *
 * Colour alone can't tell a white shirt fold from a white wall, so pass `parts` (hair, clothes and
 * background from the segmenter) for the real result. Without it the result only says whether the
 * photo has a patch worth asking the segmenter about.
 */
export function openHairGaps(px: Uint8ClampedArray, W: number, H: number, alpha: Float32Array, head: HeadTop | null, parts: Parsing | null = null): Float32Array {
  if (!head || head.u < 40) return alpha;
  const { cx, top, eyesY, u } = head;
  const chinY = top + u;
  // Work only on the part of the photo where a gap can be, plus room for the wall colour.
  const X0 = Math.max(0, Math.floor(cx - u * 1.3)),
    X1 = Math.min(W, Math.ceil(cx + u * 1.3)),
    Y0 = Math.max(0, Math.floor(eyesY - u * 0.3)),
    Y1 = Math.min(H, Math.ceil(chinY + u * 0.45));
  const w = X1 - X0,
    h = Y1 - Y0,
    n = w * h;
  if (w < 20 || h < 20) return alpha;
  const at = (i: number) => (Y0 + ((i / w) | 0)) * W + X0 + (i % w);

  const I = [0, 1, 2].map(() => new Float32Array(n));
  const a = new Float32Array(n),
    wall = new Float32Array(n);
  let walls = 0;
  for (let i = 0; i < n; i++) {
    const j = at(i);
    for (let k = 0; k < 3; k++) I[k][i] = px[j * 4 + k];
    a[i] = alpha[j];
    if (a[i] <= 0.02) ((wall[i] = 1), walls++);
  }
  if (walls < n * 0.02) return alpha;

  // Wall colour near each pixel, and how much the wall varies around it.
  const B = localMean(I, wall, w, h, Math.max(3, Math.round(u * 0.12)));
  let varWall = 0;
  for (let i = 0; i < n; i++) if (wall[i]) for (let k = 0; k < 3; k++) varWall += (I[k][i] - B[k][i]) ** 2;
  if (Math.sqrt(varWall / walls / 3) > 12) return alpha; // a busy background: colour says nothing

  // A wall as dark as shaded hair: colour can't tell them apart either.
  let lumWall = 0;
  for (let i = 0; i < n; i++) if (wall[i]) lumWall += 0.3 * I[0][i] + 0.59 * I[1][i] + 0.11 * I[2][i];
  if (lumWall / walls < 70) return alpha;

  // Smoothness: brightness spread in a small window, compared with that of the wall.
  const lum = new Float32Array(n),
    sd = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    lum[i] = 0.3 * I[0][i] + 0.59 * I[1][i] + 0.11 * I[2][i];
    sd[i] = lum[i] * lum[i];
  }
  const rT = Math.max(1, Math.round(u * 0.006));
  boxBlur(lum, w, h, rT, 1);
  boxBlur(sd, w, h, rT, 1);
  let sdWall = 0;
  for (let i = 0; i < n; i++) {
    sd[i] = Math.sqrt(Math.max(0, sd[i] - lum[i] * lum[i]));
    if (wall[i]) sdWall += sd[i];
  }
  const flat = Math.min(9, 4 + 1.5 * (sdWall / walls));

  // Distance to the wall colour, allowing for a light shadow on it.
  const dist = (i: number) => {
    const b0 = B[0][i],
      b1 = B[1][i],
      b2 = B[2][i];
    const s = Math.min(1.06, Math.max(0.8, (I[0][i] * b0 + I[1][i] * b1 + I[2][i] * b2) / (b0 * b0 + b1 * b1 + b2 * b2 + 1)));
    return Math.hypot(I[0][i] - s * b0, I[1][i] - s * b1, I[2][i] - s * b2);
  };

  // Skin colour from the cheeks.
  const cheeks: number[][] = [[], [], []];
  for (let y = Math.round(eyesY + u * 0.12); y < eyesY + u * 0.28; y += 2)
    for (let x = Math.round(cx - u * 0.22); x < cx + u * 0.22; x += 2)
      if (x >= 0 && x < W && y >= 0 && y < H) for (let k = 0; k < 3; k++) cheeks[k].push(px[(y * W + x) * 4 + k]);
  const skin = cheeks.map((v) => v.sort((p, q) => p - q)[v.length >> 1] ?? -999);

  // How far each pixel is from the outside along its row.
  const toWall = new Float32Array(n).fill(1e9);
  for (let y = 0; y < h; y++) {
    let d = 1e9;
    for (let x = 0; x < w; x++) toWall[y * w + x] = d = a[y * w + x] < 0.1 ? 0 : d + 1;
    d = 1e9;
    for (let x = w - 1; x >= 0; x--) {
      d = a[y * w + x] < 0.1 ? 0 : d + 1;
      if (d < toWall[y * w + x]) toWall[y * w + x] = d;
    }
  }

  const part = (m: Float32Array, i: number) => {
    const y = Math.min(parts!.h - 1, Math.floor(((Y0 + ((i / w) | 0) + 0.5) * parts!.h) / H)),
      x = Math.min(parts!.w - 1, Math.floor(((X0 + (i % w) + 0.5) * parts!.w) / W));
    return m[y * parts!.w + x];
  };

  const core = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (a[i] < 0.5 || toWall[i] > u * 0.3 || sd[i] > flat) continue;
    const y = Y0 + ((i / w) | 0),
      dx = Math.abs(X0 + (i % w) - cx) / (u * 0.5);
    if (y < eyesY || y > chinY + u * 0.3 || dx < (y < chinY ? 1.2 : 0.6)) continue;
    if (dist(i) < 18) core[i] = 1;
  }

  const minArea = Math.max(9, (u * 0.03) ** 2);
  const reach = Math.max(2, Math.round(u * 0.03));
  const seen = new Uint8Array(n);
  let out: Float32Array | null = null;
  for (let s = 0; s < n; s++) {
    if (!core[s] || seen[s]) continue;
    const patch = [s];
    seen[s] = 1;
    let x0 = w,
      x1 = 0,
      y0 = h,
      y1 = 0;
    for (let q = 0; q < patch.length; q++) {
      const i = patch[q],
        x = i % w,
        y = (i / w) | 0;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && core[j] && !seen[j]) ((seen[j] = 1), patch.push(j));
    }
    if (patch.length < minArea) continue;
    if (parts && patch.reduce((t, i) => t + part(parts.hair, i) + part(parts.background, i), 0) < patch.length * 0.7) continue;

    // Everything within `reach` of the patch, by steps from it.
    x0 = Math.max(0, x0 - reach);
    y0 = Math.max(0, y0 - reach);
    x1 = Math.min(w - 1, x1 + reach);
    y1 = Math.min(h - 1, y1 + reach);
    const bw = x1 - x0 + 1,
      step = new Int16Array(bw * (y1 - y0 + 1)).fill(-1);
    const key = (i: number) => (((i / w) | 0) - y0) * bw + (i % w) - x0;
    const near = patch.slice();
    for (const i of patch) step[key(i)] = 0;
    for (let q = 0; q < near.length; q++) {
      const i = near[q],
        x = i % w,
        y = (i / w) | 0,
        d = step[key(i)];
      if (d >= reach) continue;
      for (const j of [x > x0 ? i - 1 : -1, x < x1 ? i + 1 : -1, y > y0 ? i - w : -1, y < y1 ? i + w : -1])
        if (j >= 0 && step[key(j)] < 0) ((step[key(j)] = d + 1), near.push(j));
    }

    // Is it hair all around? Skip the first steps, where the edge of the patch is blurred.
    let ring = 0,
      hair = 0,
      sure = 0,
      beside = 0,
      other = 0;
    for (const i of near) {
      if (step[key(i)] < Math.max(2, reach * 0.4) || a[i] < 0.5) continue;
      ring++;
      if (parts) ((sure += part(parts.hair, i)), (beside += part(parts.background, i)));
      const isSkin = Math.hypot(I[0][i] - skin[0], I[1][i] - skin[1], I[2][i] - skin[2]) < 35;
      if (!isSkin && dist(i) < 25) continue; // thin strands with the wall shining through
      if (isSkin || sd[i] < flat) {
        other++;
        continue;
      }
      hair++;
    }
    if (ring < 8) continue;
    if (parts) {
      if (hair < ring * 0.25 || other > ring * 0.5 || sure < ring * 0.35 || sure + beside < ring * 0.7) continue;
    } else if (hair < ring * 0.25) continue;

    // Colour of the wall in this patch (it may be in shadow).
    const P = [0, 1, 2].map((k) => patch.reduce((t, i) => t + I[k][i], 0) / patch.length);
    // Open the patch and what still looks like it, going outward from the patch. Strands over it
    // stay: the less a pixel looks like this wall, the more it stays.
    const bh = y1 - y0 + 1;
    const cover = new Float32Array(bw * bh).fill(1);
    const looked = new Uint8Array(bw * bh);
    const open = patch.slice();
    for (const i of patch) ((cover[key(i)] = 0), (looked[key(i)] = 1));
    for (let q = 0; q < open.length; q++) {
      const i = open[q],
        x = i % w,
        y = (i / w) | 0;
      for (const j of [x > x0 ? i - 1 : -1, x < x1 ? i + 1 : -1, y > y0 ? i - w : -1, y < y1 ? i + w : -1]) {
        if (j < 0 || looked[key(j)]) continue;
        looked[key(j)] = 1;
        const off = Math.hypot(I[0][j] - P[0], I[1][j] - P[1], I[2][j] - P[2]);
        const c = Math.max(smooth(10, 36, off), smooth(0.4, 1, step[key(j)] / reach));
        if (c < 1) ((cover[key(j)] = c), open.push(j));
      }
    }
    boxBlur(cover, bw, bh, Math.max(1, Math.round(u * 0.005)), 2);
    out ??= Float32Array.from(alpha);
    for (let y = 0; y < bh; y++)
      for (let x = 0; x < bw; x++) {
        const j = at((y + y0) * w + x + x0);
        out[j] = Math.min(out[j], alpha[j] * smooth(0.05, 0.95, cover[y * bw + x]));
      }
  }
  return out ?? alpha;
}
