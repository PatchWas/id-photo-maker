// Person masks: building one without AI (plain-wall flood fill), refining edges,
// and cutting the person out of the photo.

export interface Mask {
  w: number;
  h: number;
  /** 1 = person, 0 = background */
  data: Float32Array;
  /** 'ai' = on-device model, 'edge' = plain-wall flood fill, 'local' = local engine on this computer */
  method: 'ai' | 'edge' | 'local';
}

/**
 * Background mask for photos taken against a plain wall, no AI needed.
 * Grows a region from the image border, accepting pixels that look like the wall
 * (close to the wall's average colour AND close to the neighbour they grew from).
 * `tolerance` is 0–100.
 */
export function edgeMask(img: ImageData, tolerance = 40): Mask {
  const { width: w, height: h, data } = img;
  const n = w * h;
  // Wall colour from the top and side borders (the bottom is usually clothing).
  let r = 0,
    g = 0,
    b = 0,
    k = 0;
  const sample = (i: number) => {
    r += data[i * 4];
    g += data[i * 4 + 1];
    b += data[i * 4 + 2];
    k++;
  };
  for (let x = 0; x < w; x++) sample(x);
  for (let y = 0; y < h * 0.6; y++) {
    sample(y * w);
    sample(y * w + w - 1);
  }
  r /= k;
  g /= k;
  b /= k;

  const globalTol = 20 + tolerance * 1.6; // RGB distance
  const localTol = 6 + tolerance * 0.22;
  const dist2 = (i: number, R: number, G: number, B: number) => {
    const dr = data[i * 4] - R,
      dg = data[i * 4 + 1] - G,
      db = data[i * 4 + 2] - B;
    return dr * dr + dg * dg + db * db;
  };
  const bg = new Uint8Array(n);
  const queue = new Int32Array(n);
  let qh = 0,
    qt = 0;
  const seed = (i: number) => {
    if (!bg[i] && dist2(i, r, g, b) < globalTol * globalTol) {
      bg[i] = 1;
      queue[qt++] = i;
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x);
    seed((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + w - 1);
  }
  const g2 = globalTol * globalTol,
    l2 = localTol * localTol;
  while (qh < qt) {
    const i = queue[qh++];
    const x = i % w,
      y = (i / w) | 0;
    const R = data[i * 4],
      G = data[i * 4 + 1],
      B = data[i * 4 + 2];
    const tryN = (j: number) => {
      if (bg[j]) return;
      if (dist2(j, R, G, B) < l2 && dist2(j, r, g, b) < g2) {
        bg[j] = 1;
        queue[qt++] = j;
      }
    };
    if (x > 0) tryN(i - 1);
    if (x < w - 1) tryN(i + 1);
    if (y > 0) tryN(i - w);
    if (y < h - 1) tryN(i + w);
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = bg[i] ? 0 : 1;
  return { w, h, data: out, method: 'edge' };
}

/** Separable box blur, run 3× (close to a Gaussian). In place. */
function boxBlur(a: Float32Array, w: number, h: number, r: number) {
  if (r < 1) return;
  const tmp = new Float32Array(a.length);
  const pass = (src: Float32Array, dst: Float32Array, horiz: boolean) => {
    const len = horiz ? w : h,
      lines = horiz ? h : w;
    const step = horiz ? 1 : w,
      lineStep = horiz ? w : 1;
    const norm = 1 / (2 * r + 1);
    for (let l = 0; l < lines; l++) {
      const base = l * lineStep;
      let acc = 0;
      for (let i = -r; i <= r; i++) acc += src[base + Math.min(len - 1, Math.max(0, i)) * step];
      for (let i = 0; i < len; i++) {
        dst[base + i * step] = acc * norm;
        const add = Math.min(len - 1, i + r + 1),
          rem = Math.max(0, i - r);
        acc += src[base + add * step] - src[base + rem * step];
      }
    }
  };
  for (let k = 0; k < 3; k++) {
    pass(a, tmp, true);
    pass(tmp, a, false);
  }
}

/**
 * Resample a mask to (W, H), then shape its edge.
 * tighten: -1..1 moves the edge inward (positive) or outward.
 * softness: feather radius in output pixels.
 */
export function refineMask(m: Mask, W: number, H: number, softness: number, tighten: number): Float32Array {
  const out = new Float32Array(W * H);
  // bilinear resample
  for (let y = 0; y < H; y++) {
    const sy = Math.min(m.h - 1, Math.max(0, ((y + 0.5) * m.h) / H - 0.5));
    const y0 = Math.floor(sy),
      y1 = Math.min(m.h - 1, y0 + 1),
      fy = sy - y0;
    for (let x = 0; x < W; x++) {
      const sx = Math.min(m.w - 1, Math.max(0, ((x + 0.5) * m.w) / W - 0.5));
      const x0 = Math.floor(sx),
        x1 = Math.min(m.w - 1, x0 + 1),
        fx = sx - x0;
      const a = m.data[y0 * m.w + x0] * (1 - fx) + m.data[y0 * m.w + x1] * fx;
      const b = m.data[y1 * m.w + x0] * (1 - fx) + m.data[y1 * m.w + x1] * fx;
      out[y * W + x] = a * (1 - fy) + b * fy;
    }
  }
  // Harden around a threshold, then feather. Edge masks are binary, so blur them a little first
  // so the threshold has a gradient to move along.
  const pre = Math.max(1, Math.round((Math.max(W, H) / Math.max(m.w, m.h)) * 0.75));
  boxBlur(out, W, H, pre);
  const t = 0.5 + tighten * 0.35;
  for (let i = 0; i < out.length; i++) {
    const v = (out[i] - (t - 0.08)) / 0.16;
    out[i] = v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v);
  }
  boxBlur(out, W, H, Math.round(softness / 1.7));
  return out;
}

const smooth = (e0: number, e1: number, x: number) => {
  const v = (x - e0) / (e1 - e0);
  return v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v);
};

/** Weighted local average of `vals` (weights `w`), blurred with radius r. Falls back to `fallback` where no weight reaches. */
function localMean(vals: Float32Array[], w: Float32Array, W: number, H: number, r: number): Float32Array[] {
  const n = W * H;
  const ws = Float32Array.from(w);
  boxBlur(ws, W, H, r);
  let tw = 0;
  for (let i = 0; i < n; i++) tw += w[i];
  return vals.map((v) => {
    let tv = 0;
    const s = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      s[i] = v[i] * w[i];
      tv += s[i];
    }
    const fallback = tw > 0 ? tv / tw : 0;
    boxBlur(s, W, H, r);
    for (let i = 0; i < n; i++) s[i] = ws[i] > 1e-4 ? s[i] / ws[i] : fallback;
    return s;
  });
}

/**
 * Hair-edge cleanup. Masks from segmentation models are blurry around hair, so pixels at the
 * edge (and the gaps between strands) still carry the old wall colour. Cutting them out as-is
 * leaves a halo of the old background behind the hair once a new colour is put behind it.
 *
 * In a band around the mask edge this:
 * 1. estimates the local hair/skin colour F and the local wall colour B from confident pixels nearby,
 * 2. re-estimates alpha by projecting each pixel onto the line from B to F (I = αF + (1-α)B),
 *    which mostly lowers alpha where the pixel actually looks like wall (gaps between strands),
 * 3. removes the old wall colour from what's left ("colour decontamination"):
 *    F̂ = F + α·(I − αF − (1−α)B), so a half-transparent hair pixel keeps hair colour, not wall colour.
 *
 * `px` is RGBA (as from getImageData); `alpha` is 0..1 per pixel; `strength` 0..1 (0 = off).
 * Returns new RGBA pixels with the cleaned colours and alpha.
 */
export function cleanEdges(px: Uint8ClampedArray, W: number, H: number, alpha: Float32Array, strength = 1): Uint8ClampedArray {
  const n = W * H;
  const out = new Uint8ClampedArray(px);
  if (strength <= 0) {
    for (let i = 0; i < n; i++) out[i * 4 + 3] = Math.round(alpha[i] * 255);
    return out;
  }
  const S = Math.max(W, H);
  const rBand = Math.max(2, Math.round(S * 0.025));
  const rCol = Math.max(3, Math.round(S * 0.03));

  // Band around the edge: where a blurred copy of the mask is neither fully in nor fully out.
  const near = Float32Array.from(alpha);
  boxBlur(near, W, H, rBand);
  const wF = new Float32Array(n),
    wB = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    wF[i] = near[i] > 0.995 && alpha[i] > 0.98 ? 1 : 0;
    wB[i] = near[i] < 0.005 && alpha[i] < 0.02 ? 1 : 0;
  }
  const I = [0, 1, 2].map((k) => {
    const c = new Float32Array(n);
    for (let i = 0; i < n; i++) c[i] = px[i * 4 + k];
    return c;
  });
  const F = localMean(I, wF, W, H, rCol);
  const B = localMean(I, wB, W, H, rCol);

  for (let i = 0; i < n; i++) {
    const a0 = alpha[i];
    const band = smooth(0, 0.03, near[i]) * smooth(1, 0.97, near[i]);
    let a = a0;
    if (band > 0 && a0 > 0) {
      const d0 = F[0][i] - B[0][i],
        d1 = F[1][i] - B[1][i],
        d2 = F[2][i] - B[2][i];
      const L2 = d0 * d0 + d1 * d1 + d2 * d2;
      // Only trust the colour model where hair and wall differ clearly.
      const contrast = smooth(25 * 25, 70 * 70, L2);
      if (contrast > 0) {
        const p = ((I[0][i] - B[0][i]) * d0 + (I[1][i] - B[1][i]) * d1 + (I[2][i] - B[2][i]) * d2) / L2;
        const ac = Math.min(1, Math.max(0, (p - 0.04) / 0.9));
        const k = band * contrast * Math.min(1, strength * 1.5);
        // Lowering alpha (wall showing through) is trusted fully; raising it only where the mask
        // already says "mostly person", so wall shadows don't turn into ghost hair.
        a = ac < a0 ? a0 + (ac - a0) * k : a0 + (ac - a0) * k * smooth(0.3, 0.7, a0);
      }
    }
    const o = i * 4;
    if (a < 1) {
      for (let c = 0; c < 3; c++) {
        const f = F[c][i],
          b = B[c][i];
        const fixed = f + a * (I[c][i] - a * f - (1 - a) * b);
        out[o + c] = Math.round(I[c][i] + (fixed - I[c][i]) * strength);
      }
    }
    out[o + 3] = Math.round(a * 255);
  }
  return out;
}

/** Person cut out of `src` as a canvas with transparent background. `hair` 0..1 = hair-edge cleanup strength. */
export function cutout(src: HTMLCanvasElement, alpha: Float32Array, hair = 1): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(src, 0, 0);
  const id = ctx.getImageData(0, 0, c.width, c.height);
  id.data.set(cleanEdges(id.data, c.width, c.height, alpha, hair));
  ctx.putImageData(id, 0, 0);
  return c;
}

/** Topmost row (in mask coordinates scaled to `srcH`) where the person starts, scanning a band around x. */
export function crownFromMask(m: Mask, srcW: number, srcH: number, x: number, halfWidth: number, belowY: number): number | null {
  const mx0 = Math.max(0, Math.floor(((x - halfWidth) / srcW) * m.w));
  const mx1 = Math.min(m.w - 1, Math.ceil(((x + halfWidth) / srcW) * m.w));
  const maxRow = Math.min(m.h - 1, Math.floor((belowY / srcH) * m.h));
  for (let y = 0; y <= maxRow; y++) {
    let s = 0;
    for (let xx = mx0; xx <= mx1; xx++) s += m.data[y * m.w + xx];
    if (s / (mx1 - mx0 + 1) > 0.5) return ((y + 0.5) / m.h) * srcH;
  }
  return null;
}
