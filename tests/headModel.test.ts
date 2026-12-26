import { describe, expect, it } from 'vitest';
import type { Pt } from '../src/lib/geometry';
import { HEAD_SIZE, KEY_POINTS, degrees, gaze, headCrop, headInput, headPatch, keyPoints, stitched, type HeadPose } from '../src/lib/headModel';
import { apply } from '../src/lib/outfitModel';

/** A plain face around (300, 400), turned by `deg` in the photo, looking `look` eye widths to the side. */
function face(deg = 0, look = 0): Pt[] {
  const p: Pt[] = Array.from({ length: 478 }, () => ({ x: 300, y: 400 }));
  const put = (i: number, x: number, y: number) => (p[i] = { x, y });
  put(33, 250, 380), put(133, 280, 380), put(362, 320, 380), put(263, 350, 380);
  put(468, 265 + 30 * look, 380), put(473, 335 + 30 * look, 380);
  put(105, 260, 360), put(334, 340, 360), put(66, 270, 360), put(296, 330, 360);
  put(152, 300, 500), put(148, 290, 498), put(377, 310, 498);
  put(234, 230, 400), put(454, 370, 400), put(132, 232, 430), put(361, 368, 430), put(58, 240, 460), put(288, 360, 460);
  const a = (deg * Math.PI) / 180;
  return p.map(({ x, y }) => ({ x: 300 + (x - 300) * Math.cos(a) - (y - 400) * Math.sin(a), y: 400 + (x - 300) * Math.sin(a) + (y - 400) * Math.cos(a) }));
}

describe('headCrop', () => {
  it('puts the face just below the middle, with room for hair', () => {
    const T = headCrop(face())!;
    const chin = apply(T, { x: 300, y: 500 }),
      brows = apply(T, { x: 300, y: 360 });
    expect(chin.x).toBeCloseTo(HEAD_SIZE / 2);
    expect(chin.y - brows.y).toBeCloseTo(HEAD_SIZE / 2.3);
    expect((chin.y + brows.y) / 2).toBeCloseTo(HEAD_SIZE * 0.625);
  });
  it('levels the eyes', () => {
    const p = face(17);
    const T = headCrop(p)!;
    expect(apply(T, p[33]).y).toBeCloseTo(apply(T, p[263]).y);
    expect(apply(T, p[33]).x).toBeLessThan(apply(T, p[263]).x);
  });
  it('needs a face mesh', () => expect(headCrop([])).toBeNull());
});

it('gaze measures where the irises are, on a tilted head too', () => {
  expect(gaze(face())).toBeCloseTo(0);
  expect(gaze(face(12, 0.2))).toBeCloseTo(0.2);
  expect(gaze(face(0, -0.1))).toBeCloseTo(-0.1);
  expect(gaze(face().slice(0, 468))).toBe(0); // no irises
});

/** 66 chances that all point at one angle. */
const bins = (deg: number) => Float32Array.from({ length: 66 }, (_, i) => -((i - (deg + 97.5) / 3) ** 2) / 2);
const pose = (pitch: number, yaw: number, roll: number): HeadPose => ({
  pitch: bins(pitch),
  yaw: bins(yaw),
  roll: bins(roll),
  t: Float32Array.of(0.1, -0.2, 9),
  exp: new Float32Array(KEY_POINTS * 3),
  scale: Float32Array.of(1.5),
  kp: Float32Array.from({ length: KEY_POINTS * 3 }, (_, i) => Math.sin(i * 1.7) * 0.3),
});

describe('keyPoints', () => {
  it('reads angles from the network answer', () => expect(degrees(bins(-13.5))).toBeCloseTo(-13.5, 1));
  it('changes nothing when nothing is asked', () => {
    const { from, to } = keyPoints(pose(5, -12, 3), { face: false, tip: 0, gaze: 0 });
    expect([...to]).toEqual([...from]);
  });
  it('turns the face to the camera but keeps the chin where it was', () => {
    const { to } = keyPoints(pose(5, -12, 3), { face: true, tip: 0, gaze: 0 });
    const { from: straight } = keyPoints(pose(5, 0, 3), { face: false, tip: 0, gaze: 0 });
    to.forEach((v, i) => expect(v).toBeCloseTo(straight[i], 3));
  });
  it('tips the head clockwise for a positive angle', () => {
    const p = pose(0, 0, 0);
    p.kp.fill(0);
    p.kp.set([0.3, 0, 0]); // a point on the right of the photo
    const { from, to } = keyPoints(p, { face: false, tip: 10, gaze: 0 });
    expect(to[1]).toBeGreaterThan(from[1]);
  });
  it('moves only the eye points, against the way they look', () => {
    const { from, to } = keyPoints(pose(0, 0, 0), { face: false, tip: 0, gaze: 0.1 });
    to.forEach((v, i) => (i === 33 || i === 45 ? expect(v).toBeLessThan(from[i]) : expect(v).toBe(from[i])));
  });
  it('adds the neck correction to every point', () => {
    const delta = new Float32Array(KEY_POINTS * 3 + 2);
    delta.set([0.5, 1], KEY_POINTS * 3);
    expect([...stitched(new Float32Array(KEY_POINTS * 3), delta).slice(0, 6)]).toEqual([0.5, 1, 0, 0.5, 1, 0]);
  });
});

describe('headPatch', () => {
  const S = HEAD_SIZE;
  const input = headInput(new Uint8ClampedArray((S / 2) ** 2 * 4).fill(128));
  it('is solid in the middle and gone at the sides', () => {
    const p = headPatch(new Float32Array(3 * S * S).fill(0.5), input)!;
    expect(p[((S / 2) * S + S / 2) * 4 + 3]).toBe(255);
    expect(p[(S / 2) * S * 4 + 3]).toBe(0);
    expect(p[(S / 2) * 4 + 3]).toBe(0);
  });
  it('refuses broken pictures', () => {
    expect(headPatch(new Float32Array(3 * S * S).fill(NaN), input)).toBeNull();
    expect(headPatch(new Float32Array(3 * S * S), input)).toBeNull();
  });
});
