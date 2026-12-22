// Pure maths for "Studio light": the model gives smooth gain/bias maps at low resolution;
// these helpers bring them to the photo's size and apply them. No DOM, so they run in the
// worker and in tests.

/** Bilinear resize of `c` planes (w×h each, planar) to W×H, like PyTorch's align_corners=False. */
export function resizePlanes(src: Float32Array, c: number, w: number, h: number, W: number, H: number): Float32Array {
  const out = new Float32Array(c * W * H);
  const sx = w / W,
    sy = h / H;
  for (let y = 0; y < H; y++) {
    const fy = Math.min(h - 1, Math.max(0, (y + 0.5) * sy - 0.5));
    const y0 = Math.floor(fy),
      y1 = Math.min(h - 1, y0 + 1),
      ty = fy - y0;
    for (let x = 0; x < W; x++) {
      const fx = Math.min(w - 1, Math.max(0, (x + 0.5) * sx - 0.5));
      const x0 = Math.floor(fx),
        x1 = Math.min(w - 1, x0 + 1),
        tx = fx - x0;
      for (let k = 0; k < c; k++) {
        const p = k * w * h;
        const a = src[p + y0 * w + x0] * (1 - tx) + src[p + y0 * w + x1] * tx;
        const b = src[p + y1 * w + x0] * (1 - tx) + src[p + y1 * w + x1] * tx;
        out[k * W * H + y * W + x] = a * (1 - ty) + b * ty;
      }
    }
  }
  return out;
}

/** Mean over a (2r+1)² box, edges clamped (summed-area table). */
export function boxMean(a: Float32Array, w: number, h: number, r: number): Float32Array {
  const S = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += a[y * w + x];
      S[(y + 1) * (w + 1) + x + 1] = S[y * (w + 1) + x + 1] + row;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const ya = Math.max(0, y - r),
      yb = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - r),
        xb = Math.min(w, x + r + 1);
      const s = S[yb * (w + 1) + xb] - S[ya * (w + 1) + xb] - S[yb * (w + 1) + xa] + S[ya * (w + 1) + xa];
      out[y * w + x] = s / ((yb - ya) * (xb - xa));
    }
  }
  return out;
}

/**
 * Guided filter (He et al.): smooths `p` but lets it change where the guide `I` has edges, so a
 * map made at low resolution lines up with hair and shoulder outlines instead of leaving halos.
 */
export function guidedFilter(I: Float32Array, p: Float32Array, w: number, h: number, r: number, eps: number): Float32Array {
  const n = w * h;
  const Ip = new Float32Array(n),
    II = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    Ip[i] = I[i] * p[i];
    II[i] = I[i] * I[i];
  }
  const mI = boxMean(I, w, h, r),
    mp = boxMean(p, w, h, r),
    mIp = boxMean(Ip, w, h, r),
    mII = boxMean(II, w, h, r);
  const A = new Float32Array(n),
    B = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = (mIp[i] - mI[i] * mp[i]) / (mII[i] - mI[i] * mI[i] + eps);
    A[i] = a;
    B[i] = mp[i] - a * mI[i];
  }
  const mA = boxMean(A, w, h, r),
    mB = boxMean(B, w, h, r);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = mA[i] * I[i] + mB[i];
  return out;
}

/** Grey guide (0..1) from RGBA. */
export function grey(rgba: Uint8ClampedArray, w: number, h: number): Float32Array {
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = (0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]) / 255;
  return g;
}

/**
 * Apply 6 planar maps (gain RGB, bias RGB) made at gw×gh to an RGBA image (w×h) in place.
 * strength 0..1 blends towards no change: gain' = 1 + s·(gain − 1), bias' = s·bias. Alpha is kept.
 */
export function applyMaps(rgba: Uint8ClampedArray, w: number, h: number, maps: Float32Array, gw: number, gh: number, strength: number) {
  const s = Math.min(1, Math.max(0, strength));
  const plane = gw * gh;
  const sx = gw / w,
    sy = gh / h;
  for (let y = 0; y < h; y++) {
    const fy = Math.min(gh - 1, Math.max(0, (y + 0.5) * sy - 0.5));
    const y0 = Math.floor(fy),
      y1 = Math.min(gh - 1, y0 + 1),
      ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(gw - 1, Math.max(0, (x + 0.5) * sx - 0.5));
      const x0 = Math.floor(fx),
        x1 = Math.min(gw - 1, x0 + 1),
        tx = fx - x0;
      const i00 = y0 * gw + x0,
        i01 = y0 * gw + x1,
        i10 = y1 * gw + x0,
        i11 = y1 * gw + x1;
      const w00 = (1 - tx) * (1 - ty),
        w01 = tx * (1 - ty),
        w10 = (1 - tx) * ty,
        w11 = tx * ty;
      const o = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) {
        const g = k * plane,
          b = (k + 3) * plane;
        const gain = maps[g + i00] * w00 + maps[g + i01] * w01 + maps[g + i10] * w10 + maps[g + i11] * w11;
        const bias = maps[b + i00] * w00 + maps[b + i01] * w01 + maps[b + i10] * w10 + maps[b + i11] * w11;
        const v = (rgba[o + k] / 255) * (1 + s * (gain - 1)) + s * bias;
        rgba[o + k] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255);
      }
    }
  }
}

/**
 * Scale the relit pixels so the person's average brightness matches the photo before relighting:
 * the light only moves (shadows up, hot spots down) and the photo never gets brighter or darker
 * overall. `weight` (0..1 per pixel) marks the person; without it the alpha of `before` is used.
 */
export function keepBrightness(before: Uint8ClampedArray, after: Uint8ClampedArray, weight?: Float32Array | null) {
  const n = before.length / 4;
  let sb = 0,
    sa = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const wt = weight ? weight[i] : before[o + 3] / 255;
    if (wt <= 0) continue;
    sb += wt * (0.299 * before[o] + 0.587 * before[o + 1] + 0.114 * before[o + 2]);
    sa += wt * (0.299 * after[o] + 0.587 * after[o + 1] + 0.114 * after[o + 2]);
  }
  if (sa <= 0 || sb <= 0) return;
  const k = Math.min(2, Math.max(0.5, sb / sa));
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) after[i * 4 + c] = Math.round(after[i * 4 + c] * k);
}
