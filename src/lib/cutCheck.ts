// Checks the cut-out against a second opinion before it is shown, and repairs what is missing (no
// DOM, unit-tested in tests/cutCheck.test.ts).
//
// The person mask is coarse: it can leave out the rim of an ear, and the outer strands of the hair.
// The hair finder (parsing.ts) knows skin from hair from background, so together with the colours in
// the photo it shows where a part of the person was cut away.
import { boxBlur, localMean, smooth, type HeadTop } from './mask';
import type { Parsing } from './parsing';

export interface CheckedMask {
  alpha: Float32Array;
  /** 0..1: skin beside the face (ears, jaw, neck). The colour clean-up of the hair must leave it alone. */
  skin: Float32Array;
}

/** The part of the photo that is checked: the head with some room around it. */
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Bilinear resize of a chance map to the photo's size (W×H), only the part in `box`. */
function toPhoto(a: Float32Array, w: number, h: number, W: number, H: number, box: Box): Float32Array {
  const out = new Float32Array(box.w * box.h);
  for (let y = 0; y < box.h; y++) {
    const v = Math.min(h - 1, Math.max(0, ((y + box.y + 0.5) * h) / H - 0.5));
    const y0 = Math.floor(v),
      y1 = Math.min(h - 1, y0 + 1),
      fy = v - y0;
    for (let x = 0; x < box.w; x++) {
      const u = Math.min(w - 1, Math.max(0, ((x + box.x + 0.5) * w) / W - 0.5));
      const x0 = Math.floor(u),
        x1 = Math.min(w - 1, x0 + 1),
        fx = u - x0;
      out[y * box.w + x] = (a[y0 * w + x0] * (1 - fx) + a[y0 * w + x1] * fx) * (1 - fy) + (a[y1 * w + x0] * (1 - fx) + a[y1 * w + x1] * fx) * fy;
    }
  }
  return out;
}

/**
 * `alpha` with missing parts of the head put back:
 * - ears, jaw and neck: next to skin the outline of the hair finder is used, which follows the ear
 *   closely where the person mask only follows the head;
 * - hair: just outside the mask, pixels with the colour of the hair beside them are strands. How much
 *   a pixel moved from the wall's colour to the hair's colour says how solid it is. Only where the
 *   wall is plain there and clearly differs from the hair, else colour says nothing.
 * `detailed`: the mask is from the high-quality model. Its outline is better than the hair finder's,
 * so only sure skin that it left out is put back.
 */
export function checkMask(px: Uint8ClampedArray, W: number, H: number, alpha: Float32Array, parts: Parsing, head: HeadTop, detailed = false): CheckedMask {
  const { cx, top, u } = head;
  const x = Math.max(0, Math.floor(cx - u * 1.1)),
    y = Math.max(0, Math.floor(top - u * 0.25));
  const box = { x, y, w: Math.min(W, Math.ceil(cx + u * 1.1)) - x, h: Math.min(H, Math.ceil(top + u * 1.3)) - y };
  const out = { alpha: Float32Array.from(alpha), skin: new Float32Array(W * H) };
  if (box.w < 20 || box.h < 20) return out;
  const cpx = new Uint8ClampedArray(box.w * box.h * 4),
    ca = new Float32Array(box.w * box.h);
  for (let r = 0; r < box.h; r++) {
    const from = (y + r) * W + x;
    cpx.set(px.subarray(from * 4, (from + box.w) * 4), r * box.w * 4);
    ca.set(alpha.subarray(from, from + box.w), r * box.w);
  }
  const map = (a: Float32Array) => toPhoto(a, parts.w, parts.h, W, H, box);
  const done = checkHead(cpx, box.w, box.h, ca, map(parts.skin), map(parts.hair), map(parts.background), { ...head, cx: cx - x, top: top - y, eyesY: head.eyesY - y }, detailed);
  for (let r = 0; r < box.h; r++) {
    const to = (y + r) * W + x;
    out.alpha.set(done.alpha.subarray(r * box.w, (r + 1) * box.w), to);
    out.skin.set(done.skin.subarray(r * box.w, (r + 1) * box.w), to);
  }
  return out;
}

function checkHead(px: Uint8ClampedArray, W: number, H: number, alpha: Float32Array, skinMap: Float32Array, hairMap: Float32Array, wallMap: Float32Array, head: HeadTop, detailed: boolean): CheckedMask {
  const n = W * H;
  const { cx, top, eyesY, u } = head;
  const chinY = top + u;
  const out = Float32Array.from(alpha);
  const skin = new Float32Array(n);

  // Ears, jaw and neck
  for (let i = 0; i < n; i++) {
    const x = i % W,
      y = (i / W) | 0;
    const zone = smooth(eyesY - u * 0.25, eyesY - u * 0.15, y) * smooth(chinY + u * 0.15, chinY + u * 0.05, y) * smooth(0.75, 0.65, Math.abs(x - cx) / u);
    if (zone > 0) skin[i] = smooth(0.3, 0.6, skinMap[i]) * zone;
  }
  const near = Float32Array.from(skin);
  boxBlur(near, W, H, Math.max(1, Math.round(u * 0.012)));
  for (let i = 0; i < n; i++) {
    if (detailed) {
      out[i] = Math.max(out[i], smooth(0.7, 0.95, skin[i] * skinMap[i]));
      continue;
    }
    const k = smooth(0.05, 0.25, near[i]);
    if (k <= 0) continue;
    const solid = Math.max(skin[i], smooth(0.75, 0.45, wallMap[i]));
    out[i] += (solid - out[i]) * k;
  }
  if (detailed) return { alpha: out, skin };

  // Hair
  const I = [0, 1, 2].map((k) => {
    const c = new Float32Array(n);
    for (let i = 0; i < n; i++) c[i] = px[i * 4 + k];
    return c;
  });
  const isHair = new Float32Array(n),
    isWall = new Float32Array(n),
    edge = new Float32Array(n);
  for (let i = 0; i < n; i++) edge[i] = alpha[i] > 0.5 ? 1 : 0;
  // a few pixels away from the mask, so missing strands don't count as wall
  const reach = Math.max(2, Math.round(u * 0.035));
  const wide = Float32Array.from(edge);
  boxBlur(wide, W, H, reach);
  for (let i = 0; i < n; i++) {
    isHair[i] = hairMap[i] > 0.8 && alpha[i] > 0.9 ? 1 : 0;
    isWall[i] = wide[i] < 0.002 && wallMap[i] > 0.8 ? 1 : 0;
  }
  const rCol = Math.max(3, Math.round(u * 0.05));
  const F = localMean(I, isHair, W, H, rCol),
    B = localMean(I, isWall, W, H, rCol);
  // How much the wall varies near each pixel
  const d2 = new Float32Array(n);
  for (let i = 0; i < n; i++) if (isWall[i]) for (let k = 0; k < 3; k++) d2[i] += (I[k][i] - B[k][i]) ** 2;
  const [V] = localMean([d2], isWall, W, H, rCol);
  const hairBeside = Float32Array.from(isHair),
    wallBeside = Float32Array.from(isWall);
  boxBlur(hairBeside, W, H, reach);
  boxBlur(wallBeside, W, H, rCol);
  // The outline beside skin is a few pixels generous: in that thin rim only, take away what clearly
  // has the wall's colour and not the skin's. Deeper inside nothing is ever taken away.
  const isSkin = new Float32Array(n),
    rim = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    isSkin[i] = skin[i] > 0.9 && skinMap[i] > 0.9 ? 1 : 0;
    rim[i] = out[i] < 0.5 ? 1 : 0;
  }
  const S = localMean(I, isSkin, W, H, Math.max(2, Math.round(u * 0.02)));
  boxBlur(rim, W, H, Math.max(1, Math.round(u * 0.007)));
  for (let i = 0; i < n; i++) {
    const k = smooth(0.05, 0.25, near[i]) * smooth(0.03, 0.15, rim[i]) * smooth(0.85, 0.6, skinMap[i]);
    if (k <= 0 || out[i] <= 0) continue;
    const s0 = S[0][i] - B[0][i],
      s1 = S[1][i] - B[1][i],
      s2 = S[2][i] - B[2][i];
    const L2 = s0 * s0 + s1 * s1 + s2 * s2;
    const clear = smooth(30, 60, Math.sqrt(L2)) * smooth(0.35, 0.2, Math.sqrt(V[i] / (L2 + 1)));
    const p = ((I[0][i] - B[0][i]) * s0 + (I[1][i] - B[1][i]) * s1 + (I[2][i] - B[2][i]) * s2) / (L2 + 1);
    const e2 = (I[0][i] - B[0][i]) ** 2 + (I[1][i] - B[1][i]) ** 2 + (I[2][i] - B[2][i]) ** 2;
    const wallLike = smooth(0.6, 0.25, p) * smooth(0.3 * L2, 0.1 * L2, e2 - p * p * L2);
    out[i] *= 1 - k * clear * wallLike;
  }
  const strand = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (out[i] >= 0.98 || wide[i] <= 0.002 || skin[i] > 0.3) continue;
    const y = (i / W) | 0;
    if (y > chinY) continue;
    const beside = smooth(0.005, 0.05, hairBeside[i]) * smooth(0.001, 0.01, wallBeside[i]);
    if (beside <= 0) continue;
    const h0 = F[0][i] - B[0][i],
      h1 = F[1][i] - B[1][i],
      h2 = F[2][i] - B[2][i];
    const L2 = h0 * h0 + h1 * h1 + h2 * h2;
    const spread = Math.sqrt(V[i]);
    const clear = smooth(60, 100, Math.sqrt(L2)) * smooth(0.25, 0.12, spread / Math.sqrt(L2));
    if (clear <= 0) continue;
    const e0 = I[0][i] - B[0][i],
      e1 = I[1][i] - B[1][i],
      e2 = I[2][i] - B[2][i];
    const p = (e0 * h0 + e1 * h1 + e2 * h2) / L2;
    const off2 = Math.max(0, e0 * e0 + e1 * e1 + e2 * e2 - p * p * L2);
    const fit = smooth(0.12 * L2, 0.04 * L2, off2);
    const a = smooth(0.15, 0.85, p) * fit * clear * beside * smooth(0.002, 0.03, wide[i]);
    if (a > out[i]) strand[i] = a;
  }
  // Only what hangs together with the face: a dark speck on the wall is not hair, and a bit of
  // blurry outline cut off beside an ear is not the person.
  const start = Math.min(H - 1, Math.max(0, Math.round(eyesY))) * W + Math.min(W - 1, Math.max(0, Math.round(cx)));
  if (out[start] < 0.5) return { alpha: out, skin };
  const seen = new Uint8Array(n);
  const queue = new Int32Array(n);
  let qh = 0,
    qt = 0;
  seen[start] = 1;
  queue[qt++] = start;
  // or with the body, which goes on outside this part of the photo (a raised arm, long hair)
  for (let i = 0; i < n; i++) if ((i >= n - W || i % W === 0 || i % W === W - 1) && out[i] >= 0.5 && !seen[i]) ((seen[i] = 1), (queue[qt++] = i));
  while (qh < qt) {
    const i = queue[qh++];
    const x = i % W;
    for (let dy = -W; dy <= W; dy += W)
      for (let dx = -1; dx <= 1; dx++) {
        const j = i + dy + dx;
        if (j < 0 || j >= n || x + dx < 0 || x + dx >= W || seen[j] || Math.max(out[j], strand[j]) < 0.04) continue;
        seen[j] = 1;
        queue[qt++] = j;
        out[j] = Math.max(out[j], strand[j]);
      }
  }
  const headEnd = Math.min(n, Math.max(0, Math.round(chinY)) * W);
  for (let i = 0; i < headEnd; i++) if (!seen[i]) out[i] = 0;
  return { alpha: out, skin };
}
