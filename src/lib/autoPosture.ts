// "Posture" in one click. It levels the head by turning the whole photo, turns the eyes to the camera, straightens
// the neck and evens out the shoulders. Only a face or eyes that look far to one side, or a body too tilted to
// even out, need the head redrawn by the AI model (a large download). The wall behind the person is never bent. Everything runs on this device.
import { t } from '../i18n';
import type { AppState } from '../state';
import { detect } from './detect';
import { refit } from './editing';
import { eyeShift, FAR, turnEyes } from './eyes';
import { measureFace } from './enhance';
import { turn as turnPhoto, type Pt } from './geometry';
import { gaze } from './headModel';
import { redrawHead } from './headTurn';
import { offWall } from './outfitModel';
import { parse } from './parsing';
import { ALIKE, closeUp, evenShoulders, posturePlan, shoulderShape, shoulderTilt, type CloseMap, type ShoulderShape } from './posture';
import { newCanvas } from './render';
import { plainWallMask } from './upload';

export interface PostureResult {
  /** What to change in the app's state. */
  patch: (s: AppState) => Partial<AppState>;
  /** Which corrections were made. */
  head: boolean;
  face: boolean;
  /** The eyes look at the camera now. */
  eyes: boolean;
  shoulders: boolean;
  /** The shoulders are hidden or outside the photo, so they were left alone. */
  shouldersUnseen: boolean;
  /** The face is turned too far for a natural result. */
  tooFar: boolean;
  /** The head could not be redrawn here (no connection, or the device can't run the model). */
  failed: boolean;
}

/** Under this (radians, about half a degree) the head counts as upright. */
const LEVEL = 0.008;

/** Level the head by turning the whole photo. */
const level = (s: AppState): Partial<AppState> => (s.framing && s.markers ? { framing: turnPhoto(s.framing, s.markers.roll, s.markers.eyes) } : {});

/** Measure and correct the photo. null when there is no face to go by, or it was cancelled. */
export async function correctPosture(s: AppState, signal: AbortSignal, progress: (loaded: number, total: number) => void): Promise<PostureResult | null> {
  const { photo, face, markers, framing, quality } = s;
  if (!photo || !face || !markers || !framing) return null;
  const { src } = photo;
  const map = await parse(src);
  const pts = face.map((p) => ({ x: p.x * src.width, y: p.y * src.height }));
  const yaw = quality?.pose?.yaw ?? null;
  const tilt = map && shoulderTilt(map, pts, src.width, src.height, markers.roll, yaw ?? 0);
  const plan = posturePlan(yaw, tilt, markers.roll);
  if (signal.aborted) return null;
  const found = { head: Math.abs(framing.rot - markers.roll) > LEVEL, shouldersUnseen: tilt == null, tooFar: plan.tooFar };
  const shape = map && shoulderShape(map, pts, src.width, src.height, markers.roll, yaw ?? 0);
  const aside = Math.abs(eyeShift(pts, yaw ?? 0)) > FAR; // too far to move the irises alone
  const redraw = plan.face || aside || (plan.tip !== 0 && (!shape || shape.tooMuch));
  const drawn = redraw ? await redrawHead(src, pts, { face: plan.face, tip: plan.tip, gaze: gaze(pts) }, signal, progress) : null;
  if (drawn) await keepWall(drawn, src);
  if (signal.aborted) return null;
  let det = drawn && (await detect(drawn));
  const head = drawn && det?.markers && det.face ? { src: drawn, face: det.face, roll: det.markers.roll, yaw: det.quality?.pose?.yaw ?? 0 } : null;
  const redrawn = !!head;
  const now = head ?? { src, face, roll: markers.roll, yaw: yaw ?? 0 };
  // Eyes that look at the camera out of a face that still points elsewhere would only look odd.
  const eyes = redrawn || !plan.face ? lookAtCamera(now.src, now.face, now.yaw) : null;
  const even = await balance({ ...now, src: eyes ?? now.src });
  const done = even ?? eyes ?? head?.src;
  if (eyes || even) det = await detect(done!);
  if (signal.aborted) return null;
  const failed = redraw && !redrawn && !(eyes && !plan.face && !plan.tip);
  if (!done || !det?.markers || !det.face) return { ...found, patch: level, face: false, eyes: false, shoulders: false, failed };
  const { markers: m, face: f, quality: q } = det;
  const mask = s.mask?.method === 'edge' || !det.mask ? plainWallMask(done, s.bg.tolerance) : det.mask;
  return {
    ...found,
    patch: (now) => {
      if (now.photo?.src !== src) return {};
      const next: AppState = {
        ...now,
        posed: { before: now.posed?.before ?? beforeOf(now), head: redrawn },
        photo: { ...photo, src: done },
        markers: m,
        markerSource: 'auto',
        mask,
        face: f,
        quality: q,
        note: redrawn && now.note === t.faceCameraRetake ? null : now.note, // no need to retake it now
        touch: null, // brushed along the old outline
        retouch: { ...now.retouch, shoulders: 0 },
        enhance: { ...now.enhance, score: measureFace(done, m) },
        aiEnhance: { on: false, result: null, base: null },
      };
      const framed = { ...next, ...refit(next) };
      return { ...framed, ...level(framed) };
    },
    face: redrawn && plan.face,
    eyes: !!eyes || (redrawn && aside),
    shoulders: (redrawn && plan.tip !== 0) || !!even,
    failed,
  };
}

/** A copy of the photo with the eyes on the camera, or null when they already are or can't be seen well. */
export function lookAtCamera(src: HTMLCanvasElement, face: Pt[], yaw: number): HTMLCanvasElement | null {
  const { width: W, height: H } = src;
  const pts = face.map((p) => ({ x: p.x * W, y: p.y * H }));
  const shift = eyeShift(pts, yaw);
  if (!shift) return null;
  const [out, ctx] = newCanvas(W, H);
  ctx.drawImage(src, 0, 0);
  const px = turnEyes(ctx.getImageData(0, 0, W, H).data, W, H, pts, shift);
  if (!px) return null;
  ctx.putImageData(new ImageData(px, W, H), 0, 0);
  return out;
}

/** A copy of the photo with both shoulders alike, or null when they already are or can't be seen. */
export async function balance({ src, face, roll, yaw }: { src: HTMLCanvasElement; face: Pt[]; roll: number; yaw: number }): Promise<HTMLCanvasElement | null> {
  const { width: W, height: H } = src;
  const pts = face.map((p) => ({ x: p.x * W, y: p.y * H }));
  let done: HTMLCanvasElement | null = null;
  let twisted = false;
  // The second look catches what the first one could only guess, such as columns that hair or the arm had covered.
  // It also straightens the neck: a crooked collar cuts the neck off to one side, so that has to be level first.
  for (let pass = 0; pass < 2; pass++) {
    const now: HTMLCanvasElement = done ?? src;
    const map = await parse(now);
    const shape: ShoulderShape | null = map && shoulderShape(map, pts, W, H, roll, yaw, pass && !twisted ? await lookClose(now, pts) : null);
    if (!shape) break;
    twisted ||= shape.twisted;
    if (shape.uneven < ALIKE) continue;
    const [out, ctx] = newCanvas(W, H);
    ctx.drawImage(done ?? src, 0, 0);
    const px = ctx.getImageData(0, 0, W, H);
    ctx.putImageData(new ImageData(evenShoulders(px.data, W, H, shape), W, H), 0, 0);
    done = out;
  }
  return done;
}

/** The person map of head and neck alone. */
async function lookClose(src: HTMLCanvasElement, pts: Pt[]): Promise<CloseMap | null> {
  const { x, y, size } = closeUp(pts);
  const side = Math.min(MAP_SIDE, Math.max(1, Math.round(size)));
  const [c, ctx] = newCanvas(side, side);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, (-x * side) / size, (-y * side) / size, (src.width * side) / size, (src.height * side) / size);
  const map = await parse(c);
  return map && { map, x, y, size };
}

/** Side of the pictures the person is looked for in. */
const MAP_SIDE = 512;

/** The model tilts the wall behind the head too. Put the photo's own wall back wherever both pictures show wall. */
async function keepWall(drawn: HTMLCanvasElement, src: HTMLCanvasElement) {
  const k = Math.min(1, MAP_SIDE / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * k)),
    h = Math.max(1, Math.round(src.height * k));
  const look = async (c: HTMLCanvasElement) => {
    const [small, ctx] = newCanvas(w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(c, 0, 0, w, h);
    return parse(small);
  };
  const a = await look(src),
    b = await look(drawn);
  if (!a || !b || a.w !== b.w || a.h !== b.h) return;
  const person = offWall(a.background.map((v, i) => Math.min(v, b.background[i])), a.w, a.h);
  const [mask, mctx] = newCanvas(a.w, a.h);
  const px = mctx.createImageData(a.w, a.h);
  person.forEach((v, i) => (px.data[i * 4 + 3] = 255 * (1 - v)));
  mctx.putImageData(px, 0, 0);
  const [wall, wctx] = newCanvas(src.width, src.height);
  wctx.imageSmoothingQuality = 'high';
  wctx.drawImage(mask, 0, 0, src.width, src.height);
  wctx.globalCompositeOperation = 'source-in';
  wctx.drawImage(src, 0, 0);
  drawn.getContext('2d')!.drawImage(wall, 0, 0);
}

const beforeOf = ({ photo, markers, markerSource, mask, face, quality, framing, touch, enhance, aiEnhance }: AppState) => ({ photo, markers, markerSource, mask, face, quality, framing, touch, enhance, aiEnhance });
