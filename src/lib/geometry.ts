// Framing math. Pure functions, unit-tested in geometry.test.ts.
//
// A Framing maps output pixels to source pixels:
//   src = c + R(rot) · (out - O) / s        where O = (W/2, H/2)
// and the other way round:
//   out = O + s · R(-rot) · (src - c)

export interface Pt {
  x: number;
  y: number;
}

/** Head markers in source-image pixels. */
export interface Markers {
  crown: Pt; // top of the head
  eyes: Pt; // midpoint between the eyes
  chin: Pt; // bottom of the chin
  /** Head tilt in radians (angle of the line between the eyes). 0 = level. */
  roll: number;
  /**
   * Jaw corners from face detection, relative to the chin in head units: x along the eye
   * line, y down from it, 1 = eyes-to-chin distance. Kept relative so they follow the
   * markers when the user moves them. Used by the AI outfit. Absent = typical face.
   */
  jaw?: { l: Pt; r: Pt };
}

export interface Framing {
  c: Pt; // source point at the centre of the output
  s: number; // output px per source px
  rot: number; // radians
}

export interface Spec {
  W: number; // output width px
  H: number; // output height px
  headPct: [number, number]; // chin-to-crown, % of H
  eyePct: [number, number] | null; // eye line from bottom, % of H
}

const rotate = (p: Pt, a: number): Pt => ({
  x: p.x * Math.cos(a) - p.y * Math.sin(a),
  y: p.x * Math.sin(a) + p.y * Math.cos(a),
});
const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
const mul = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k });
const mid = (r: [number, number]) => (r[0] + r[1]) / 2;

export function toOutput(f: Framing, W: number, H: number, p: Pt): Pt {
  return add({ x: W / 2, y: H / 2 }, mul(rotate(sub(p, f.c), -f.rot), f.s));
}

export function toSource(f: Framing, W: number, H: number, o: Pt): Pt {
  return add(f.c, rotate(mul(sub(o, { x: W / 2, y: H / 2 }), 1 / f.s), f.rot));
}

/**
 * Place the head so its size and eye line sit in the middle of the preset's ranges. When that
 * would leave an empty strip beside or below the person (a tightly cropped photo; give its size
 * as `src`), the head is made larger, up to the top of the preset's range.
 */
export function autoFrame(m: Markers, spec: Spec, src?: { w: number; h: number }): Framing {
  const [lo, hi] = spec.headPct;
  const middle = place(m, spec, mid(spec.headPct));
  if (!src) return middle;
  const top = Math.max(mid([lo, hi]), hi - 0.02 * (hi - lo)); // just inside the range
  const filled = (f: Framing) =>
    [0, spec.W].every((x) =>
      [0.7, 1].every((y) => {
        const p = toSource(f, spec.W, spec.H, { x, y: spec.H * y });
        return p.x >= -0.5 && p.x <= src.w + 0.5 && p.y <= src.h + 0.5;
      }),
    );
  for (let k = 0; k < 20; k++) {
    const f = place(m, spec, mid([lo, hi]) + ((top - mid([lo, hi])) * k) / 20);
    if (filled(f)) return f;
  }
  return place(m, spec, top);
}

/** Framing with the head at `headPct` percent of the photo's height. */
function place(m: Markers, spec: Spec, headPct: number): Framing {
  const rot = m.roll;
  const q = (p: Pt) => rotate(sub(p, m.eyes), -rot); // levelled, relative to the eyes
  const qc = q(m.crown);
  const qn = q(m.chin);
  const headSrc = Math.max(1, qn.y - qc.y);
  const headOut = (headPct / 100) * spec.H;
  const s = headOut / headSrc;

  // Eye line target: from the preset if it has one, otherwise put the head
  // slightly above centre (40% of the spare height above the crown).
  let eyeOutY: number;
  if (spec.eyePct) {
    eyeOutY = spec.H * (1 - mid(spec.eyePct) / 100);
    // never push the crown out of the frame
    const crownOut = eyeOutY + qc.y * s;
    if (crownOut < spec.H * 0.03) eyeOutY += spec.H * 0.03 - crownOut;
  } else {
    const top = (spec.H - headOut) * 0.4;
    eyeOutY = top - qc.y * s;
  }

  // Horizontal anchor: the face axis (between crown and chin) at eye height.
  const anchorQ: Pt = { x: (qc.x + qn.x) / 2, y: 0 };
  const anchor = add(m.eyes, rotate(anchorQ, rot));
  const target: Pt = { x: spec.W / 2, y: eyeOutY };
  const c = sub(anchor, rotate(mul(sub(target, { x: spec.W / 2, y: spec.H / 2 }), 1 / s), rot));
  return { c, s, rot };
}

/** Move the photo by (dx, dy) output pixels. */
export function nudge(f: Framing, dx: number, dy: number): Framing {
  return { ...f, c: sub(f.c, rotate({ x: dx / f.s, y: dy / f.s }, f.rot)) };
}

/** Turn the photo to `rot` radians around source point `p`, which stays where it is in the output. */
export function turn(f: Framing, rot: number, p: Pt): Framing {
  return { ...f, rot, c: sub(p, rotate(rotate(sub(p, f.c), -f.rot), rot)) };
}

/** Zoom around the output centre. */
export function zoom(f: Framing, k: number): Framing {
  return { ...f, s: f.s * k };
}

export interface FrameStats {
  headPct: number; // chin-to-crown as % of H
  eyePct: number; // eye line from bottom, % of H
  crownY: number; // output px
  chinY: number;
  covers: boolean; // the source image covers the whole output frame
}

export function frameStats(f: Framing, m: Markers, W: number, H: number, srcW: number, srcH: number): FrameStats {
  const cr = toOutput(f, W, H, m.crown);
  const ch = toOutput(f, W, H, m.chin);
  const ey = toOutput(f, W, H, m.eyes);
  const corners = [
    { x: 0, y: 0 },
    { x: W, y: 0 },
    { x: 0, y: H },
    { x: W, y: H },
  ].map((o) => toSource(f, W, H, o));
  const tol = 0.5;
  const covers = corners.every((p) => p.x >= -tol && p.y >= -tol && p.x <= srcW + tol && p.y <= srcH + tol);
  return {
    headPct: ((ch.y - cr.y) / H) * 100,
    eyePct: ((H - ey.y) / H) * 100,
    crownY: cr.y,
    chinY: ch.y,
    covers,
  };
}

/** Default markers for a photo with no detection: a rough guess the user then drags into place. */
export function guessMarkers(w: number, h: number): Markers {
  return {
    crown: { x: w / 2, y: h * 0.12 },
    eyes: { x: w / 2, y: h * 0.32 },
    chin: { x: w / 2, y: h * 0.52 },
    roll: 0,
  };
}

/** Frame that shows the whole source photo (used for "do not crop" presets). */
export function fitWhole(srcW: number, srcH: number, W: number, H: number): Framing {
  const s = Math.max(W / srcW, H / srcH);
  return { c: { x: srcW / 2, y: srcH / 2 }, s, rot: 0 };
}
