import { describe, expect, it } from 'vitest';
import { edgeMask, estimateForeground, refineMask } from '../src/lib/mask';

describe('edgeMask', () => {
  it('separates a dark subject from a plain light wall', () => {
    const w = 40, h = 40;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const person = Math.hypot(x - 20, y - 18) < 8 || (y > 28 && x > 8 && x < 32);
        const v = person ? 60 : 235 + ((x + y) % 5);
        data.set([v, v, v, 255], i);
      }
    const m = edgeMask({ width: w, height: h, data, colorSpace: 'srgb' } as ImageData, 40);
    expect(m.data[18 * w + 20]).toBe(1); // face
    expect(m.data[2 * w + 2]).toBe(0); // wall
    expect(m.data[35 * w + 20]).toBe(1); // shoulders touching the bottom edge stay
  });
});

import { cleanEdges } from '../src/lib/mask';

describe('cleanEdges (hair edge cleanup)', () => {
  // Dark hair on a light wall, hair edge at x=300 with a soft 20 px blend (true alpha), and a
  // soft model mask (8 px ramp) that sits a little outside the real edge, like a real segmenter.
  const W = 600, H = 60;
  // Where the head is (its top gives the hair colour); eye line far above, so no top-of-head rule here.
  const head = { cx: 150, top: 0, eyesY: -1000, u: 200 };
  const hair = [40, 35, 30], wall = [235, 236, 238], streak = [190, 165, 140];
  const make = (opts: { streakAt?: number } = {}) => {
    const px = new Uint8ClampedArray(W * H * 4);
    const mask = new Float32Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const a = Math.min(1, Math.max(0, (310 - x) / 20)); // 1 up to x=290, 0 from x=310
        const fg = opts.streakAt !== undefined && Math.abs(x - opts.streakAt) < 15 ? streak : hair;
        for (let c = 0; c < 3; c++) px[i * 4 + c] = Math.round(a * fg[c] + (1 - a) * wall[c]);
        px[i * 4 + 3] = 255;
        mask[i] = Math.min(1, Math.max(0, (318 - x) / 16)); // soft: 1 up to x=302, 0 from x=318
      }
    return { px, mask };
  };
  const at = (x: number, y = 30) => (y * W + x) * 4;

  it('makes wall pixels in the soft mask edge transparent', () => {
    const { px, mask } = make();
    const out = cleanEdges(px, W, H, mask, 1, head);
    expect(mask[30 * W + 310]).toBeGreaterThan(0.4); // the model thinks this wall pixel is half person
    expect(out[at(310) + 3]).toBeLessThan(40);
  });

  it('removes the wall colour from half-transparent hair pixels', () => {
    const { px, mask } = make();
    const out = cleanEdges(px, W, H, mask, 1, head);
    const i = at(302); // 40% hair, 60% wall in the photo
    expect(px[i]).toBeGreaterThan(150);
    expect(out[i]).toBeLessThan(90); // now hair coloured
    expect(out[i + 3]).toBeGreaterThan(60); // and still partly visible
    expect(out[i + 3]).toBeLessThan(200);
  });

  it('never cuts light hair highlights inside the person', () => {
    const { px, mask } = make({ streakAt: 270 });
    const out = cleanEdges(px, W, H, mask, 1, head);
    for (const x of [258, 265, 270, 280]) expect(out[at(x) + 3]).toBe(255);
    expect([...out.slice(at(270), at(270) + 3)]).toEqual(streak);
  });

  it('keeps solid areas untouched', () => {
    const { px, mask } = make();
    const out = cleanEdges(px, W, H, mask, 1, head);
    expect(out[at(100) + 3]).toBe(255);
    expect([...out.slice(at(100), at(100) + 3)]).toEqual(hair);
    expect(out[at(500) + 3]).toBe(0);
  });

  it('is a plain alpha copy when switched off', () => {
    const { px, mask } = make();
    const off = cleanEdges(px, W, H, mask, 0);
    expect(off[at(310) + 3]).toBe(Math.round(mask[30 * W + 310] * 255));
    expect(off[at(302)]).toBe(px[at(302)]);
  });
});

describe('edgeMask on harder photos', () => {
  const W = 120, H = 150;
  const wall = [150, 146, 138];
  const img = (paint: (x: number, y: number) => number[]) => {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) data.set([...paint(x, y), 255], (y * W + x) * 4);
    return { width: W, height: H, data, colorSpace: 'srgb' } as ImageData;
  };
  const person = (x: number, y: number) => (Math.hypot(x - 60, y - 55) < 25) || (y > 110 && x > 15 && x < 105);

  it('keeps hair that is close to the wall colour when it has strand texture', () => {
    // A lock of hair left of the head, in a colour near the wall but striped like strands.
    const lock = (x: number, y: number) => x >= 25 && x < 36 && y >= 50 && y <= 110;
    const m = edgeMask(img((x, y) => (person(x, y) ? [60, 50, 45] : lock(x, y) ? (x % 3 ? [120, 110, 100] : [95, 85, 75]) : wall)), 40);
    expect(m.data[80 * W + 30]).toBe(1);
    expect(m.data[80 * W + 5]).toBe(0);
  });

  it('drops a dark object on the wall that is not attached to the person', () => {
    const handle = (x: number, y: number) => x >= 4 && x < 9 && y >= 60 && y < 68;
    const m = edgeMask(img((x, y) => (person(x, y) || handle(x, y) ? [50, 45, 40] : wall)), 40);
    expect(m.data[64 * W + 6]).toBe(0);
    expect(m.data[55 * W + 60]).toBe(1);
  });

  it('keeps grey shadows on a white shirt at the bottom edge', () => {
    const m = edgeMask(img((x, y) => (person(x, y) ? (y > 130 && x > 40 && x < 50 ? [150, 146, 138] : [235, 235, 235]) : wall)), 40);
    expect(m.data[(H - 1) * W + 45]).toBe(1);
  });
});

describe('cleanEdges: thin strands inside a blurry mask', () => {
  // Like the MediaPipe selfie mask: the whole hair outline is solid "person" up to x=300, but
  // the hair from x=270 to 300 is thin strands with the light wall showing between them.
  const W = 600, H = 60;
  const hair = [57, 40, 28], wall = [172, 173, 168], skin = [222, 182, 160];
  const px = new Uint8ClampedArray(W * H * 4);
  const mask = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let c = x < 300 ? hair : wall;
      if (x >= 270 && x < 300 && y % 4 < 2) c = wall.map((v, k) => Math.round(0.7 * v + 0.3 * hair[k])); // see-through
      if (x < 120) c = skin; // a face further in
      if (x >= 276 && x < 282 && y >= 40) c = skin; // an ear near the outline
      if (x >= 255 && x < 258 && y >= 20 && y < 23) c = wall; // a wall-coloured spot inside solid hair
      if (x >= 282 && x < 300 && y >= 54) c = [235, 235, 235]; // a white shirt by the hair
      if (x >= 282 && x < 300 && y >= 52 && y < 54) c = wall.map((v) => v + 4); // its shaded top edge
      px.set([...c, 255], i * 4);
      mask[i] = Math.min(1, Math.max(0, (316 - x) / 16));
    }
  // Head position: hair on top (sampled for the hair colour), eye line far above (no top-of-head
  // protection over this strip).
  const out = cleanEdges(px, W, H, mask, 1, { cx: 200, top: 0, eyesY: -1000, u: 40 });
  const at = (x: number, y: number) => (y * W + x) * 4;

  it('takes the wall colour out of thin strands near the outline', () => {
    const i = at(285, 0);
    expect(px[i]).toBeGreaterThan(130);
    expect(out[i]).toBeLessThan(100); // hair coloured now
    expect(out[i + 3]).toBeLessThan(200); // and partly see-through
    expect(out[i + 3]).toBeGreaterThan(80); // but not a hole
  });

  it('leaves skin near the outline alone', () => {
    const i = at(279, 50);
    expect(out[i + 3]).toBe(255);
    expect([...out.slice(i, i + 3)]).toEqual(skin);
  });

  it('never punches a hole for a wall-coloured spot surrounded by hair', () => {
    const i = at(256, 21);
    expect(out[i + 3]).toBe(255);
  });

  it('keeps the shaded top edge of a white shirt that is almost the wall colour', () => {
    for (const x of [284, 290, 296]) expect(out[at(x, 52) + 3]).toBeGreaterThan(200);
  });
});

describe('cleanEdges: scalp parting at the top of the head', () => {
  // Head seen from the front: dark hair dome on a mid-grey wall, with a light parting line
  // running from the top outline down into the hair (close to the wall colour).
  const W = 200, H = 240;
  const hair = [45, 37, 28], wall = [122, 116, 97], parting = [112, 104, 92];
  const px = new Uint8ClampedArray(W * H * 4);
  const mask = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const r = Math.hypot((x - 100) / 70, (y - 110) / 90);
      let c = r < 1 ? hair : wall;
      if (r < 1 && Math.abs(x - 100) < 2 && y < 60) c = parting;
      if (r < 1 && x % 5 === 0) c = c.map((v) => v + 12); // strand texture
      px.set([...c, 255], i * 4);
      mask[i] = Math.min(1, Math.max(0, (1.04 - r) / 0.08));
    }
  const head = { cx: 100, top: 20, eyesY: 110, u: 180 };

  it('never cuts the parting when the head position is known', () => {
    const out = cleanEdges(px, W, H, mask, 1, head);
    for (let y = 30; y < 60; y += 2) expect(out[(y * W + 100) * 4 + 3]).toBe(255);
  });

  it('(the strand step only runs where the hair colour is known: no head, no change)', () => {
    const out = cleanEdges(px, W, H, mask, 1);
    for (let y = 30; y < 60; y += 2) expect(out[(y * W + 100) * 4 + 3]).toBe(255);
  });
});

describe('cleanEdges: white shirt next to a white door', () => {
  // Dark hair column, a white shirt sleeve, and a white door behind the sleeve.
  const W = 300, H = 200;
  const hair = [45, 37, 28], wall = [190, 188, 182], door = [236, 236, 234], shirt = [240, 240, 240];
  const px = new Uint8ClampedArray(W * H * 4);
  const mask = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const inHead = Math.hypot((x - 150) / 50, (y - 60) / 60) < 1;
      const inSleeve = y > 130 && x > 40;
      let c = x < 60 ? door : wall;
      if (inHead) c = hair;
      if (inSleeve) c = (x + y) % 6 === 0 ? [225, 225, 225] : shirt; // folds
      px.set([...c, 255], i * 4);
      mask[i] = inHead || inSleeve ? 1 : x > 34 && y > 126 && (x < 44 || y < 134) ? 0.6 : 0;
    }
  const out = cleanEdges(px, W, H, mask, 1, { cx: 150, top: 0, eyesY: 70, u: 120 });

  it('keeps the sleeve that touches the door', () => {
    for (const [x, y] of [[50, 150], [46, 170], [60, 140], [80, 190]]) expect(out[(y * W + x) * 4 + 3]).toBe(255);
  });
});

describe('cleanEdges: clean outlines away from the hair', () => {
  // White shirt (x < 100) on a grey wall with a sharp edge in the photo, but a blurry model mask
  // (ramp from x=90 to x=110). Hair (dark) only at the top-left, far from the shirt edge.
  const W = 200, H = 120;
  const px = new Uint8ClampedArray(W * H * 4);
  const mask = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const hairHere = y < 20 && x < 60;
      const c = hairHere ? [40, 35, 30] : x < 100 ? [240, 240, 242] : [150, 150, 148];
      px.set([...c, 255], i * 4);
      mask[i] = hairHere ? 1 : Math.min(1, Math.max(0, (110 - x) / 20));
    }
  const out = cleanEdges(px, W, H, mask, 1, { cx: 30, top: 0, eyesY: -1000, u: 100 });
  const a = (x: number) => out[(80 * W + x) * 4 + 3];

  it('follows the sharp edge in the photo instead of the blurry mask', () => {
    expect(mask[80 * W + 96]).toBeLessThan(0.8);
    expect(a(96)).toBeGreaterThan(240); // shirt: opaque
    expect(a(104)).toBeLessThan(20); // wall: gone
  });
});

describe('cleanEdges: white frame along the photo edge', () => {
  // Shirt (x < 100) on a grey wall, then a flat white frame (x >= 122) from a screenshot crop.
  const W = 140, H = 120;
  const px = new Uint8ClampedArray(W * H * 4);
  const mask = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const hairHere = y < 20 && x < 40;
      const c = hairHere ? [40, 35, 30] : x < 100 ? [200, 200, 205] : x < 122 ? [125, 125, 122] : [255, 255, 255];
      px.set([...c, 255], i * 4);
      mask[i] = hairHere ? 1 : Math.min(1, Math.max(0, (110 - x) / 20));
    }
  const out = cleanEdges(px, W, H, mask, 1, { cx: 20, top: 0, eyesY: -1000, u: 100 });
  const a = (x: number) => out[(80 * W + x) * 4 + 3];

  it('still finds the sharp shirt edge and drops the frame', () => {
    expect(a(97)).toBeGreaterThan(240);
    expect(a(103)).toBeLessThan(20);
    expect(a(124)).toBe(0);
  });
});

describe('refineMask: BiRefNet matte', () => {
  // A soft 0..1 ramp from the model (like hair) must keep its in-between values: no hard threshold.
  const w = 100, h = 4;
  const data = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = x / (w - 1);
  it('keeps soft edges as they are at the default settings', () => {
    const a = refineMask({ w, h, data, method: 'birefnet' }, w, h, 0, 0);
    expect(a[2 * w + 25]).toBeCloseTo(25 / 99, 1);
    expect(a[2 * w + 75]).toBeCloseTo(75 / 99, 1);
  });
  it('tighten shrinks the matte, negative tighten grows it', () => {
    const tight = refineMask({ w, h, data, method: 'birefnet' }, w, h, 0, 1);
    const loose = refineMask({ w, h, data, method: 'birefnet' }, w, h, 0, -1);
    expect(tight[2 * w + 50]).toBeLessThan(0.3);
    expect(loose[2 * w + 50]).toBeGreaterThan(0.7);
  });
});

describe('estimateForeground: see-through hair on a white wall', () => {
  // Dark-brown person on the left, white wall on the right, and a band of half see-through
  // strands (a few pixels wide, as hair is) whose photo colour is half brown, half wall.
  const W = 120, H = 60;
  const brown = [70, 45, 30], wall = [245, 245, 240];
  const px = new Uint8ClampedArray(W * H * 4);
  const alpha = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const a = x < 50 ? 1 : x < 56 ? 0.5 : 0;
      alpha[i] = a;
      for (let k = 0; k < 3; k++) px[i * 4 + k] = Math.round(a * brown[k] + (1 - a) * wall[k]);
      px[i * 4 + 3] = 255;
    }
  const out = estimateForeground(px, W, H, alpha);

  it('gives the strands the person colour, not the wall colour', () => {
    const i = (30 * W + 53) * 4; // middle of the see-through band
    for (let k = 0; k < 3; k++) expect(Math.abs(out[i + k] - brown[k])).toBeLessThan(25);
  });
  it('keeps the photo inside the person and sets the matte as alpha', () => {
    const i = (30 * W + 20) * 4;
    expect([out[i], out[i + 1], out[i + 2], out[i + 3]]).toEqual([...brown, 255]);
    expect(out[(30 * W + 53) * 4 + 3]).toBe(128);
    expect(out[(30 * W + 100) * 4 + 3]).toBe(0);
  });
});

describe('cleanEdges: a patterned top in the colour of the hair', () => {
  // Dark hair and a dark top with light dots, on a light wall. The dots are almost the colour of
  // the wall and the top is the colour of the hair, so it looks like wall seen between strands.
  const W = 300, H = 400;
  const head = { cx: 150, top: 20, eyesY: 80, u: 120 }; // chin at y = 140
  const px = new Uint8ClampedArray(W * H * 4);
  const mask = new Float32Array(W * H);
  const top = (x: number, y: number) => y > 210 && x > 40 && x < 260;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const hair = Math.abs(x - 150) < 50 && y >= 20 && y <= 210;
      const dot = top(x, y) && x % 6 < 3 && y % 6 < 5;
      const c = dot ? [205, 206, 208] : hair || top(x, y) ? [35, 32, 30] : [215, 216, 218];
      px.set([...c, 255], i * 4);
      mask[i] = hair || top(x, y) ? 1 : 0;
    }

  it('keeps the top solid', () => {
    const out = cleanEdges(px, W, H, mask, 1, head);
    let low = 255;
    for (let y = 230; y < 390; y++) for (let x = 48; x < 252; x++) low = Math.min(low, out[(y * W + x) * 4 + 3]);
    expect(low).toBeGreaterThan(250);
  });
});
