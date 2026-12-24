import { describe, expect, it } from 'vitest';
import { openHairGaps } from '../src/lib/hairGaps';
import type { Parsing } from '../src/lib/parsing';

// A person with long striped hair in front of a plain wall; beside the neck the hair has a closed
// gap with the wall behind it, which the cut-out model took for hair.
const W = 300,
  H = 380;
const head = { cx: 150, top: 40, eyesY: 130, u: 200 };
const chinY = head.top + head.u;
const inHair = (x: number, y: number) => y > head.top && Math.abs(x - head.cx) < 110;
const inGap = (x: number, y: number) => Math.hypot(x - 232, y - (chinY + 15)) < 11;
const inFace = (x: number, y: number) => ((x - head.cx) / 65) ** 2 + ((y - 150) / 90) ** 2 < 1;

function scene(gap: boolean, wall: number[], smoothHair = false) {
  const px = new Uint8ClampedArray(W * H * 4);
  const alpha = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const noise = ((x * 7 + y * 13) % 5) - 2;
      const strand = smoothHair ? 0 : x % 6 < 3 ? 25 : -25;
      const c = inFace(x, y) ? [230, 190, 175] : inHair(x, y) && !(gap && inGap(x, y)) ? [130 + strand, 60 + strand, 50 + strand] : wall.map((v) => v + noise);
      px.set([...c, 255], i * 4);
      alpha[i] = inHair(x, y) ? 1 : 0;
    }
  return { px, alpha };
}
const parts = (cloth: boolean): Parsing => {
  const make = (f: (x: number, y: number) => boolean) => Float32Array.from({ length: W * H }, (_, i) => (f(i % W, (i / W) | 0) ? 1 : 0));
  return { w: W, h: H, hair: make((x, y) => inHair(x, y) && !cloth), clothes: make((x, y) => inHair(x, y) && cloth), background: make((x, y) => !inHair(x, y)), face: make(inFace), skin: make(inFace) };
};
const mid = (chinY + 15) * W + 232;

describe('openHairGaps', () => {
  it('opens a patch of wall enclosed by hair and leaves the rest alone', () => {
    const { px, alpha } = scene(true, [190, 185, 175]);
    const out = openHairGaps(px, W, H, alpha, head, parts(false));
    expect(out[mid]).toBeLessThan(0.05);
    for (let i = 0; i < out.length; i++) {
      const x = i % W,
        y = (i / W) | 0;
      if (Math.hypot(x - 232, y - (chinY + 15)) > 20) expect(out[i]).toBe(alpha[i]);
    }
    expect(alpha[mid]).toBe(1); // the input is not changed
  });

  it('allows for a light shadow on the wall behind the hair', () => {
    const { px, alpha } = scene(true, [190, 185, 175]);
    for (let i = 0; i < W * H; i++) if (inGap(i % W, (i / W) | 0)) for (let k = 0; k < 3; k++) px[i * 4 + k] *= 0.88;
    expect(openHairGaps(px, W, H, alpha, head, parts(false))[mid]).toBeLessThan(0.05);
  });

  it('finishes when strands beside the patch are only just different from the wall', () => {
    // Colours a hair's breadth below the "keep it" limit (36 from the wall) round to "keep" when
    // stored, and used to be looked at again without end.
    const wall = [190, 185, 175];
    const { px, alpha } = scene(true, wall);
    const f = new Float32Array(px) as unknown as Uint8ClampedArray;
    for (let i = 0; i < W * H; i++) {
      const r = Math.hypot((i % W) - 232, ((i / W) | 0) - (chinY + 15));
      if (r < 13) for (let c = 0; c < 3; c++) f[i * 4 + c] = wall[c] - (r < 10 ? 0 : 35.999 / Math.sqrt(3));
    }
    expect(openHairGaps(f, W, H, alpha, head, parts(false))[mid]).toBeLessThan(0.05);
  });

  it('returns the same alpha when the hair has no gap', () => {
    const { px, alpha } = scene(false, [190, 185, 175]);
    expect(openHairGaps(px, W, H, alpha, head, parts(false))).toBe(alpha);
  });

  it('never opens clothes in the colour of the wall', () => {
    const { px, alpha } = scene(true, [190, 185, 175]);
    expect(openHairGaps(px, W, H, alpha, head, parts(true))).toBe(alpha);
  });

  it('does nothing against a wall as dark as the hair, or without a head position', () => {
    const dark = scene(true, [45, 40, 38]);
    expect(openHairGaps(dark.px, W, H, dark.alpha, head, parts(false))).toBe(dark.alpha);
    const s = scene(true, [190, 185, 175]);
    expect(openHairGaps(s.px, W, H, s.alpha, null, parts(false))).toBe(s.alpha);
  });
});
