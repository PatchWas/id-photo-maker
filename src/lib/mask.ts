// Person masks: building one without AI (plain-wall flood fill), refining edges,
// and cutting the person out of the photo.

export interface Mask {
  w: number;
  h: number;
  /** 1 = person, 0 = background */
  data: Float32Array;
  /** 'ai' = on-device model, 'edge' = plain-wall flood fill */
  method: 'ai' | 'edge' | 'birefnet';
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
  // Seed from the top and sides only: the bottom edge is the person's clothes, and a grey
  // shadow on a white shirt can look like the wall.
  for (let x = 0; x < w; x++) seed(x);
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + w - 1);
  }
  // Texture: how much each pixel differs from its neighbours, averaged over a small window.
  // A plain wall is smooth; hair is full of strands. The wall fill must not grow into texture,
  // or hair that happens to be close to the wall colour (highlights, thin ends) is cut away.
  const tex = new Float32Array(n);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let m = 0;
      if (x < w - 1) m = Math.max(m, Math.sqrt(dist2(i, data[i * 4 + 4], data[i * 4 + 5], data[i * 4 + 6])));
      if (y < h - 1) {
        const j = (i + w) * 4;
        m = Math.max(m, Math.sqrt(dist2(i, data[j], data[j + 1], data[j + 2])));
      }
      tex[i] = m;
    }
  boxBlur(tex, w, h, Math.max(1, Math.round(Math.max(w, h) / 240)));
  const texTol = 4 + tolerance * 0.15;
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
      if (dist2(j, R, G, B) < l2 && dist2(j, r, g, b) < g2 && tex[j] < texTol) {
        bg[j] = 1;
        queue[qt++] = j;
      }
    };
    if (x > 0) tryN(i - 1);
    if (x < w - 1) tryN(i + 1);
    if (y > 0) tryN(i - w);
    if (y < h - 1) tryN(i + w);
  }
  dropIslands(bg, w, h);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = bg[i] ? 0 : 1;
  return { w, h, data: out, method: 'edge' };
}

/**
 * Turn stray "person" blobs into background: things on the wall (a door handle, a picture,
 * a shadow) that the wall fill could not reach. A blob is kept if it touches the bottom edge
 * (the person's shoulders always do) or is at least a fifth the size of the biggest blob.
 */
function dropIslands(bg: Uint8Array, w: number, h: number) {
  const n = w * h;
  const label = new Int32Array(n).fill(-1);
  const stack = new Int32Array(n);
  const sizes: number[] = [],
    bottom: boolean[] = [];
  for (let s = 0; s < n; s++) {
    if (bg[s] || label[s] >= 0) continue;
    const id = sizes.length;
    let size = 0,
      touches = false,
      sp = 0;
    stack[sp++] = s;
    label[s] = id;
    while (sp) {
      const i = stack[--sp];
      size++;
      const x = i % w,
        y = (i / w) | 0;
      if (y === h - 1) touches = true;
      const visit = (j: number) => {
        if (!bg[j] && label[j] < 0) {
          label[j] = id;
          stack[sp++] = j;
        }
      };
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (y > 0) visit(i - w);
      if (y < h - 1) visit(i + w);
    }
    sizes.push(size);
    bottom.push(touches);
  }
  if (!sizes.length) return;
  const biggest = Math.max(...sizes);
  const keep = sizes.map((sz, k) => bottom[k] || sz >= biggest * 0.2);
  for (let i = 0; i < n; i++) if (label[i] >= 0 && !keep[label[i]]) bg[i] = 1;
}

/** Separable box blur, run `passes` times (3 is close to a Gaussian). In place. */
export function boxBlur(a: Float32Array, w: number, h: number, r: number, passes = 3) {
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
  for (let k = 0; k < passes; k++) {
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
  // BiRefNet already gives a clean, soft-edged matte: keep its edge, only shrink or grow it a
  // little ("tighten") and feather it gently.
  if (m.method === 'birefnet') {
    const g = Math.pow(2, tighten * 1.5);
    if (g !== 1) for (let i = 0; i < out.length; i++) out[i] = Math.pow(out[i], g);
    const r = Math.round(softness / 3.4);
    if (r > 0) boxBlur(out, W, H, r);
    return out;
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

export const smooth = (e0: number, e1: number, x: number) => {
  const v = (x - e0) / (e1 - e0);
  return v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v);
};

/** Weighted local average of `vals` (weights `w`), blurred with radius r. Falls back to `fallback` where no weight reaches. */
export function localMean(vals: Float32Array[], w: Float32Array, W: number, H: number, r: number): Float32Array[] {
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
 * Only in the soft edge of the mask (where the model was unsure), this:
 * 1. estimates the local hair/skin colour F and the local wall colour B from confident pixels nearby,
 * 2. lowers alpha for pixels that sit on the B→F colour line close to B (wall showing through).
 *    Alpha is never raised, and never changed inside the person, so light hair, highlights and
 *    white clothes are never cut away,
 * 3. removes the old wall colour from what's left ("colour decontamination"):
 *    F̂ = F + α·(I − αF − (1−α)B), so a half-transparent hair pixel keeps hair colour, not wall colour.
 *
 * `px` is RGBA (as from getImageData); `alpha` is 0..1 per pixel; `strength` 0..1 (0 = off).
 * `skin` 0..1 marks known skin beside the face (ears, neck), where alpha is never changed.
 * Returns new RGBA pixels with the cleaned colours and alpha.
 */
/** Top of the head in image pixels: centre x, crown y, eye-line y, crown-to-chin length. */
export interface HeadTop {
  cx: number;
  top: number;
  eyesY: number;
  u: number;
}

export function cleanEdges(px: Uint8ClampedArray, W: number, H: number, alpha: Float32Array, strength = 1, head: HeadTop | null = null, skin: Float32Array | null = null): Uint8ClampedArray {
  const n = W * H;
  const out = new Uint8ClampedArray(px);
  if (strength <= 0) {
    for (let i = 0; i < n; i++) out[i * 4 + 3] = Math.round(alpha[i] * 255);
    return out;
  }
  const S = Math.max(W, H);
  const rEdge = Math.max(2, Math.round(S * 0.006));
  const rCol = Math.max(3, Math.round(S * 0.015));

  // Edge zone: where the mask itself is soft (0 < alpha < 0.98), widened by a few pixels.
  // Only here may alpha change. Inside the person (alpha ≈ 1) nothing is ever made transparent,
  // so light hair, highlights and white clothes can't be cut away.
  const soft = new Float32Array(n);
  for (let i = 0; i < n; i++) soft[i] = alpha[i] > 0.02 && alpha[i] < 0.98 ? 1 : 0;
  boxBlur(soft, W, H, rEdge);
  // A flat white or black frame along the photo's edge (from a screenshot or a crop) is not the
  // wall: leave it out of the wall colour, or the wall would look white beside the frame.
  const frame = new Uint8Array(n);
  {
    const flat = (i: number) => {
      const r = px[i * 4],
        g = px[i * 4 + 1],
        b = px[i * 4 + 2];
      return alpha[i] < 0.5 && (Math.min(r, g, b) >= 248 || Math.max(r, g, b) <= 8);
    };
    const q: number[] = [];
    for (let x = 0; x < W; x++) for (const i of [x, (H - 1) * W + x]) if (!frame[i] && flat(i)) ((frame[i] = 1), q.push(i));
    for (let y = 0; y < H; y++) for (const i of [y * W, y * W + W - 1]) if (!frame[i] && flat(i)) ((frame[i] = 1), q.push(i));
    while (q.length) {
      const i = q.pop()!;
      const x = i % W;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < n && !frame[j] && flat(j)) ((frame[j] = 1), q.push(j));
    }
  }
  const wF = new Float32Array(n),
    wB = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    wF[i] = soft[i] < 0.01 && alpha[i] >= 0.98 ? 1 : 0;
    wB[i] = soft[i] < 0.01 && alpha[i] <= 0.02 && !frame[i] ? 1 : 0;
  }
  const I = [0, 1, 2].map((k) => {
    const c = new Float32Array(n);
    for (let i = 0; i < n; i++) c[i] = px[i * 4 + k];
    return c;
  });
  const F = localMean(I, wF, W, H, rCol);
  // At the rim of an ear the average colour nearby is mostly hair, and light skin then looks like
  // wall. Next to known skin, use the colour of the skin instead, and leave the alpha alone.
  const bare = skin && Float32Array.from(skin);
  if (skin && bare) {
    const wS = new Float32Array(n);
    for (let i = 0; i < n; i++) wS[i] = skin[i] > 0.9 && alpha[i] >= 0.98 ? 1 : 0;
    const Fs = localMean(I, wS, W, H, rCol);
    boxBlur(bare, W, H, Math.max(1, Math.round(S * 0.003)));
    for (let i = 0; i < n; i++) {
      bare[i] = Math.max(skin[i], smooth(0.02, 0.2, bare[i]));
      for (let c = 0; c < 3; c++) F[c][i] += (Fs[c][i] - F[c][i]) * bare[i];
    }
  }
  const B = localMean(I, wB, W, H, rCol);
  const drop = Math.min(1, strength * 1.5);

  // Gaps between strands: segmentation models often mark the whole hair outline as "person",
  // so bits of wall seen between strands near the outline stay opaque. Near the outline only
  // (a few % of the photo), a pixel whose colour is almost exactly the local wall colour, and far
  // from the local hair colour, is wall. The test is strict (absolute colour distance), so hair
  // highlights and clothes that merely resemble the wall are not touched.
  // Two reaches: thin strands fade (never below 40% alpha) up to ~9% of the photo inside the
  // outline; real gaps may go fully transparent only within ~2%.
  const rGap = Math.max(2, Math.round(S * 0.03));
  const outside = new Float32Array(n);
  for (let i = 0; i < n; i++) outside[i] = alpha[i] < 0.5 ? 1 : 0;
  const outsideNear = Float32Array.from(outside);
  boxBlur(outside, W, H, rGap);
  boxBlur(outsideNear, W, H, Math.max(1, Math.round(S * 0.006)));
  const Bw = localMean(I, wB, W, H, rGap * 3);
  // Hair colour for the gap test, from person pixels that don't look like the wall themselves
  // (otherwise the see-through strands would pull the "hair colour" towards the wall).
  const wH = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!wF[i]) continue;
    const e0 = I[0][i] - Bw[0][i],
      e1 = I[1][i] - Bw[1][i],
      e2 = I[2][i] - Bw[2][i];
    wH[i] = smooth(30, 70, Math.sqrt(e0 * e0 + e1 * e1 + e2 * e2));
  }
  const Fh = localMean(I, wH, W, H, rGap);
  // Local texture (brightness spread). Wall between strands sits in busy, stripy hair; a shirt or
  // skin the same colour as the wall is a smooth patch. Only busy areas get the gap treatment.
  const lum = new Float32Array(n),
    lum2 = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = 0.3 * I[0][i] + 0.59 * I[1][i] + 0.11 * I[2][i];
    lum[i] = v;
    lum2[i] = v * v;
  }
  const rT = Math.max(1, Math.round(S * 0.008));
  boxBlur(lum, W, H, rT);
  boxBlur(lum2, W, H, rT);
  const gapTol = 24;
  // The strand-gap step is only for hair. Take the hair colour from the top of the head (from
  // the head markers) and only treat pixels that have hair of that colour right next to them:
  // a white shirt beside a white door has no hair around it. Without a head position, skip it.
  const hairNear = new Float32Array(n);
  let hairKnown = false;
  if (head) {
    const rs: number[] = [],
      gs: number[] = [],
      bs: number[] = [];
    const y0 = Math.max(0, Math.round(head.top + head.u * 0.03)),
      y1 = Math.min(H - 1, Math.round(head.top + head.u * 0.15));
    const x0 = Math.max(0, Math.round(head.cx - head.u * 0.3)),
      x1 = Math.min(W - 1, Math.round(head.cx + head.u * 0.3));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = y * W + x;
        if (alpha[i] < 0.9) continue;
        rs.push(I[0][i]);
        gs.push(I[1][i]);
        bs.push(I[2][i]);
      }
    if (rs.length > 10) {
      const med = (v: number[]) => v.sort((p, q) => p - q)[v.length >> 1];
      const hr = med(rs),
        hg = med(gs),
        hb = med(bs);
      const tol = 45 * 45;
      for (let i = 0; i < n; i++) {
        const d0 = I[0][i] - hr,
          d1 = I[1][i] - hg,
          d2 = I[2][i] - hb;
        hairNear[i] = alpha[i] > 0.5 && d0 * d0 + d1 * d1 + d2 * d2 < tol ? 1 : 0;
      }
      boxBlur(hairNear, W, H, Math.max(1, Math.round(S * 0.02)));
      hairKnown = true;
    }
  }
  // Things lighter than the wall (away from the hair colour), such as a white shirt, skin or a
  // scalp parting. Wall between strands never sits next to them, but a shaded shirt edge next
  // to the hair can be almost exactly the wall colour, so no gap treatment near them.
  const lighter = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (alpha[i] < 0.5) continue;
    const h0 = Fh[0][i] - Bw[0][i],
      h1 = Fh[1][i] - Bw[1][i],
      h2 = Fh[2][i] - Bw[2][i];
    const L2 = h0 * h0 + h1 * h1 + h2 * h2;
    if (L2 < 1) continue;
    const p = ((I[0][i] - Bw[0][i]) * h0 + (I[1][i] - Bw[1][i]) * h1 + (I[2][i] - Bw[2][i]) * h2) / L2;
    lighter[i] = p < -0.12 ? 1 : 0;
  }
  // Colour of those lighter things (the shirt) nearby, for a sharp shirt outline next to hair.
  const FL = localMean(I, lighter, W, H, Math.max(2, Math.round(S * 0.03)));
  boxBlur(lighter, W, H, Math.max(1, Math.round(S * 0.025)));
  const gapW = new Float32Array(n),
    gapEst = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    // Wall seen through gaps in the hair, or through thin strands, near the outline.
    const a0 = alpha[i];
    gapEst[i] = a0;
    if (a0 <= 0) continue;
    let gap = 0,
      gapA = a0;
    let gz = smooth(0.003, 0.04, outside[i]);
    // The head itself is left alone: the top of the head (above the eyes, over the face width)
    // is dense hair with a scalp parting that can be close to the wall colour, and the face and
    // ears (down to the chin, a little wider than the face) have shadows that can be too.
    // Loose strands beside the neck are still cleaned, down to about the shoulders. Lower down
    // the clothes are behind the hair, not the wall, and a top in the colour of the hair can't be
    // told from hair here: its folds and pattern would be cut out as wall between strands.
    if (head && gz > 0) {
      const x = i % W,
        y = (i / W) | 0;
      const dx = Math.abs(x - head.cx) / (head.u * 0.5);
      const chinY = head.top + head.u;
      const topOfHead = Math.max(smooth(0.8, 1, dx), smooth(head.eyesY - head.u * 0.05, head.eyesY + head.u * 0.05, y));
      const faceAndEars = Math.max(smooth(1.2, 1.4, dx), smooth(chinY - head.u * 0.05, chinY + head.u * 0.05, y));
      const aboveShoulders = smooth(chinY + head.u * 0.4, chinY + head.u * 0.25, y);
      gz *= Math.min(topOfHead, faceAndEars) * aboveShoulders;
    }
    if (bare) gz *= 1 - bare[i];
    if (gz > 0) {
      const h0 = Fh[0][i] - Bw[0][i],
        h1 = Fh[1][i] - Bw[1][i],
        h2 = Fh[2][i] - Bw[2][i];
      const L2 = h0 * h0 + h1 * h1 + h2 * h2;
      const c = smooth(40 * 40, 80 * 80, L2);
      if (c > 0) {
        const e0 = I[0][i] - Bw[0][i],
          e1 = I[1][i] - Bw[1][i],
          e2 = I[2][i] - Bw[2][i];
        const dB2 = e0 * e0 + e1 * e1 + e2 * e2;
        const p = (e0 * h0 + e1 * h1 + e2 * h2) / L2;
        const off2 = Math.max(0, dB2 - p * p * L2);
        // Must lie close to the wall→hair colour line in absolute terms (skin, lips and clothes
        // don't), and between the two colours, not beyond the wall.
        const fit = smooth(20 * 20, 10 * 10, off2) * smooth(-0.12, -0.02, p);
        const sd = Math.sqrt(Math.max(0, lum2[i] - lum[i] * lum[i]));
        gap = gz * c * fit * smooth(0.75, 0.35, p) * smooth(4, 10, sd) * smooth(0.12, 0.02, lighter[i]) * smooth(0.02, 0.12, hairNear[i]) * drop;
        if (gap > 0) {
          // Thin strands over the wall: partly see-through. A pixel that is almost exactly the
          // wall colour is a real gap and may go fully transparent; anything else keeps at least
          // 40% of its alpha, so a light highlight can only fade a little, never become a hole.
          const strict = smooth(gapTol * gapTol, gapTol * gapTol * 0.16, dB2) * smooth(0.003, 0.04, outsideNear[i]);
          const floor = a0 * 0.4 * (1 - strict);
          gapA = Math.max(floor, Math.min(a0, Math.max(0, (p - 0.04) / 0.9)));
        }
      }
    }
    gapW[i] = gap;
    gapEst[i] = gapA;
  }
  // Only wall that connects to the outside through other wall-like pixels may turn transparent.
  // A lone wall-coloured spot surrounded by hair (a scalp parting, a grey strand) just gets hair
  // colour, never a hole.
  const reached = new Uint8Array(n);
  const queue = new Int32Array(n);
  let qh = 0,
    qt = 0;
  for (let i = 0; i < n; i++)
    if (alpha[i] < 0.5) {
      reached[i] = 1;
      queue[qt++] = i;
    }
  while (qh < qt) {
    const i = queue[qh++];
    const x = i % W;
    const visit = (j: number) => {
      if (!reached[j] && gapW[j] > 0.25) {
        reached[j] = 1;
        queue[qt++] = j;
      }
    };
    if (x > 0) visit(i - 1);
    if (x < W - 1) visit(i + 1);
    if (i >= W) visit(i - W);
    if (i < n - W) visit(i + W);
  }

  for (let i = 0; i < n; i++) {
    const a0 = alpha[i];
    const o = i * 4;
    if (a0 <= 0 || frame[i]) {
      out[o + 3] = 0;
      continue;
    }
    const gap = gapW[i],
      gapA = gapEst[i];
    const zone = a0 < 0.98 ? 1 : Math.max(smooth(0, 0.2, soft[i]), gap);
    if (zone <= 0) {
      out[o + 3] = Math.round(a0 * 255);
      continue;
    }
    const d0 = F[0][i] - B[0][i],
      d1 = F[1][i] - B[1][i],
      d2 = F[2][i] - B[2][i];
    const L2 = d0 * d0 + d1 * d1 + d2 * d2;
    // Only trust the colour model where the person and the wall differ clearly.
    const contrast = smooth(30 * 30, 80 * 80, L2);
    let a = a0;
    let pF = 0,
      fitF = 0;
    if (contrast > 0) {
      const e0 = I[0][i] - B[0][i],
        e1 = I[1][i] - B[1][i],
        e2 = I[2][i] - B[2][i];
      const p = (e0 * d0 + e1 * d1 + e2 * d2) / L2;
      // Distance from the wall→person colour line: a pixel off that line (a highlight, another
      // colour) is not explained by "wall showing through", so leave its alpha alone.
      const off2 = Math.max(0, e0 * e0 + e1 * e1 + e2 * e2 - p * p * L2);
      // A pixel beyond the wall colour (away from the person colour, e.g. a light scalp parting
      // against a mid-grey wall) can't be a mix of the two either.
      const fit = smooth(0.25 * L2, 0.08 * L2, off2) * smooth(-0.15, -0.05, p);
      pF = p;
      fitF = fit;
      const ac = Math.min(1, Math.max(0, (p - 0.04) / 0.9));
      const keep = 1 - smooth(0.02, 0.12, hairNear[i]) * smooth(0.02, 0.12, lighter[i]);
      // Only ever lower alpha, and only for pixels that look mostly like the wall.
      // Only next to hair: along a shirt, shoulder or face the mask is trusted as it is (a white
      // shirt against a white door is the same colour, so colour can't tell them apart).
      if (ac < a0) a = a0 + (ac - a0) * zone * contrast * fit * smooth(0.6, 0.3, p) * keep * drop;
      for (let c = 0; c < 3; c++) {
        const f = F[c][i],
          b = B[c][i];
        const fixed = f + a * (I[c][i] - a * f - (1 - a) * b);
        out[o + c] = Math.round(I[c][i] + (fixed - I[c][i]) * strength * contrast * zone * keep);
      }
    }
    // Clean outlines (shirt, shoulders) follow the photo's own edge instead of the model's
    // blurry one, in both directions. Two colour models, the stronger one wins:
    //  - wall → nearby person colour, away from the hair;
    //  - wall → nearby lighter-than-wall colour (a shirt), also next to the hair; pixels darker
    //    than the wall (hair) never fit it, so the hair is left alone.
    // Alpha only goes up where the model already says "mostly person", so wall-coloured things
    // next to the outline (a door, a photo border) are never pulled in.
    if (hairKnown) {
      // And it only goes down where the model is unsure (a0 < 0.75): a shaded shirt edge that is
      // exactly the wall colour, but solid in the mask, stays.
      const up = smooth(0.35, 0.6, a0),
        down = smooth(0.75, 0.5, a0);
      let best = 0,
        target = a;
      const sF = smooth(0.3, 0.7, pF);
      const kF = zone * contrast * fitF * (1 - smooth(0.02, 0.12, hairNear[i])) * (sF > a ? up : down);
      if (kF > best) {
        best = kF;
        target = sF;
      }
      const lightGate = smooth(0.05, 0.2, lighter[i]);
      if (lightGate > 0) {
        const l0 = FL[0][i] - Bw[0][i],
          l1 = FL[1][i] - Bw[1][i],
          l2 = FL[2][i] - Bw[2][i];
        const LL = l0 * l0 + l1 * l1 + l2 * l2;
        if (LL > 25 * 25) {
          const e0 = I[0][i] - Bw[0][i],
            e1 = I[1][i] - Bw[1][i],
            e2 = I[2][i] - Bw[2][i];
          const pl = (e0 * l0 + e1 * l1 + e2 * l2) / LL;
          const offL = Math.max(0, e0 * e0 + e1 * e1 + e2 * e2 - pl * pl * LL);
          const fitL = smooth(0.25 * LL, 0.08 * LL, offL) * smooth(-0.08, -0.02, pl);
          const sL = smooth(0.3, 0.7, pl);
          const kL = zone * smooth(25 * 25, 60 * 60, LL) * fitL * lightGate * (sL > a ? up : down);
          if (kL > best) {
            best = kL;
            target = sL;
          }
        }
      }
      a += (target - a) * best * drop;
    }
    if (gap > 0) {
      const ag = a0 + (gapA - a0) * gap;
      if (reached[i] && ag < a) a = ag;
      // Take the wall colour out of what's left of the strand (using the estimated strand
      // coverage, also where the pixel stays opaque).
      const ac = Math.min(a, ag);
      for (let c = 0; c < 3; c++) {
        const f = Fh[c][i],
          b = Bw[c][i];
        const fixed = f + ac * (I[c][i] - ac * f - (1 - ac) * b);
        out[o + c] = Math.round(out[o + c] + (fixed - out[o + c]) * gap);
      }
    }
    if (bare) a += (a0 - a) * bare[i];
    out[o + 3] = Math.round(a * 255);
  }
  return out;
}

/** Person cut out of `src` as a canvas with transparent background. `hair` 0..1 = hair-edge cleanup strength. */
/**
 * Colours of the person where the matte is see-through (hair strands, soft outline), with the
 * wall's colour taken out, so a white or grey wall doesn't show as a light fringe on the new
 * background. Blur-fusion foreground estimation (Forte & Pitié 2021, "Approximate fast foreground
 * colour estimation"), the same method BiRefNet's own refine_foreground uses: a wide pass for
 * the rough person and wall colours, then a narrow pass. Radii follow BiRefNet's 90 and 6 px at
 * 1024 px. Returns RGBA with the matte as alpha.
 */
export function estimateForeground(px: Uint8ClampedArray, W: number, H: number, alpha: Float32Array): Uint8ClampedArray {
  const n = W * H;
  const S = Math.max(W, H);
  const img = [0, 1, 2].map((k) => {
    const c = new Float32Array(n);
    for (let i = 0; i < n; i++) c[i] = px[i * 4 + k] / 255;
    return c;
  });
  // One blur-fusion step: smooth person colour (F weighted by alpha^p) and wall colour (B weighted
  // by (1 - alpha)^p), then put back the detail of the photo that the matte says is the person's.
  // p = 4 in the wide pass keeps half see-through strands out of both averages (BiRefNet uses
  // p = 1); on test composites this lowers the edge colour error further (white wall 5.6 → 3.4).
  const step = (F: Float32Array[], B: Float32Array[], r: number, p: number) => {
    const wf = new Float32Array(n),
      wb = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      wf[i] = Math.pow(alpha[i], p);
      wb[i] = Math.pow(1 - alpha[i], p);
    }
    const sf = new Float32Array(wf),
      sb = new Float32Array(wb);
    boxBlur(sf, W, H, r, 1);
    boxBlur(sb, W, H, r, 1);
    const outF: Float32Array[] = [],
      outB: Float32Array[] = [];
    for (let k = 0; k < 3; k++) {
      const fa = new Float32Array(n),
        bb = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        fa[i] = F[k][i] * wf[i];
        bb[i] = B[k][i] * wb[i];
      }
      boxBlur(fa, W, H, r, 1);
      boxBlur(bb, W, H, r, 1);
      const f = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const a = alpha[i];
        const bF = fa[i] / (sf[i] + 1e-5);
        const bB = bb[i] / (sb[i] + 1e-5);
        f[i] = Math.min(1, Math.max(0, bF + a * (img[k][i] - a * bF - (1 - a) * bB)));
        bb[i] = bB;
      }
      outF.push(f);
      outB.push(bb);
    }
    return [outF, outB];
  };
  const [F1, B1] = step(img, img, Math.max(2, Math.round((45 * S) / 1024)), 4);
  const [F2] = step(F1, B1, Math.max(1, Math.round((3 * S) / 1024)), 1);
  const out = new Uint8ClampedArray(px.length);
  for (let i = 0; i < n; i++) {
    const a = alpha[i];
    // Inside the person keep the photo exactly; only the see-through edge gets new colours.
    for (let k = 0; k < 3; k++) out[i * 4 + k] = a >= 0.995 ? px[i * 4 + k] : Math.round(F2[k][i] * 255);
    out[i * 4 + 3] = Math.round(a * 255);
  }
  return out;
}

/**
 * The person on a transparent background. `hair` is the colour-based hair cleanup for the coarse
 * masks; `foreground` instead estimates the person's own colours at see-through edges (for
 * BiRefNet's detailed matte). `skin`: where skin is known to be (cutCheck.ts).
 */
export function cutout(src: HTMLCanvasElement, alpha: Float32Array, hair = 1, head: HeadTop | null = null, foreground = false, skin: Float32Array | null = null): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(src, 0, 0);
  const id = ctx.getImageData(0, 0, c.width, c.height);
  id.data.set(foreground ? estimateForeground(id.data, c.width, c.height, alpha) : cleanEdges(id.data, c.width, c.height, alpha, hair, head, skin));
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
