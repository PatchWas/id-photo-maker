import { describe, expect, it } from 'vitest';
import { checkMask } from '../src/lib/cutCheck';
import { cleanEdges } from '../src/lib/mask';
import type { Parsing } from '../src/lib/parsing';

// A head with dark hair and light ears on a beige wall. The person mask, like the real one, follows the
// head but leaves out the outer half of the ears and a lock of hair.
const W = 240, H = 300;
const hair = [45, 35, 30], skin = [226, 180, 155], wall = [205, 185, 155];
const head = { cx: 120, top: 40, eyesY: 130, u: 180 };
const isHair = (x: number, y: number) => y < 125 && Math.hypot((x - 120) / 72, (y - 115) / 75) < 1;
const isFace = (x: number, y: number) => Math.hypot((x - 120) / 58, (y - 135) / 85) < 1;
const isEar = (x: number, y: number) => Math.hypot((Math.abs(x - 120) - 60) / 14, (y - 150) / 24) < 1;
const isLock = (x: number, y: number) => x >= 188 && x < 198 && y >= 92 && y < 98; // sticks out of the hair
const isSpeck = (x: number, y: number) => x >= 201 && x < 204 && y >= 70 && y < 73; // on the wall

const px = new Uint8ClampedArray(W * H * 4);
const alpha = new Float32Array(W * H);
const map = () => new Float32Array(W * H);
const parts: Parsing = { w: W, h: H, hair: map(), background: map(), clothes: map(), face: map(), skin: map() };
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const h = isHair(x, y), s = !h && (isFace(x, y) || isEar(x, y));
    px.set([...(h || isLock(x, y) || isSpeck(x, y) ? hair : s ? skin : wall), 255], i * 4);
    parts.hair[i] = h ? 1 : 0;
    parts.skin[i] = s ? 1 : 0;
    parts.background[i] = h || s ? 0 : 1;
    alpha[i] = (h || s) && !(isEar(x, y) && Math.abs(x - 120) > 64) ? 1 : 0;
  }
const at = (x: number, y: number) => y * W + x;

describe('checkMask', () => {
  const { alpha: out, skin: known } = checkMask(px, W, H, alpha, parts, head);

  it('puts back the part of the ears that the mask left out', () => {
    for (const x of [50, 190]) {
      expect(alpha[at(x, 150)]).toBe(0);
      expect(out[at(x, 150)]).toBeGreaterThan(0.95);
    }
  });
  it('keeps the ears whole through the hair clean-up, on a wall close to the skin colour', () => {
    const done = cleanEdges(px, W, H, out, 1, head, known);
    for (let y = 135; y < 166; y++) for (const x of [52, 55, 60, 180, 185, 188]) expect(done[at(x, y) * 4 + 3]).toBeGreaterThan(240);
  });
  it('puts back a lock of hair just outside the mask', () => {
    expect(alpha[at(194, 95)]).toBe(0);
    expect(out[at(194, 95)]).toBeGreaterThan(0.6);
  });
  it('leaves the wall, and a dark speck on it, out', () => {
    for (const [x, y] of [[10, 10], [40, 200], [215, 150], [202, 71]]) expect(out[at(x, y)]).toBeLessThan(0.05);
  });
  it('only adds sure skin to the detailed mask of the high-quality model', () => {
    const fine = checkMask(px, W, H, alpha, parts, head, true).alpha;
    expect(fine[at(190, 150)]).toBeGreaterThan(0.95);
    for (let i = 0; i < fine.length; i++) if (!parts.skin[i] && fine[i] !== alpha[i]) throw new Error(`changed at ${i}`);
  });
});
