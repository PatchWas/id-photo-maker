// "Posture" in one click. It measures how far the head and shoulders are off, has the head redrawn so it
// faces the camera and sits straight on the shoulders, and turns the whole photo until all is level.
// Nothing is bent, so the wall and the clothes keep their shape. Everything runs on this device.
import { t } from '../i18n';
import type { AppState } from '../state';
import { detect } from './detect';
import { refit } from './editing';
import { measureFace } from './enhance';
import { turn as turnPhoto } from './geometry';
import { gaze } from './headModel';
import { redrawHead } from './headTurn';
import { offWall } from './outfitModel';
import { parse } from './parsing';
import { posturePlan, shoulderTilt } from './posture';
import { newCanvas } from './render';
import { plainWallMask } from './upload';

export interface PostureResult {
  /** What to change in the app's state. */
  patch: (s: AppState) => Partial<AppState>;
  /** Which corrections were made. */
  head: boolean;
  face: boolean;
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
  if (!plan.face && !plan.tip) return { ...found, patch: level, face: false, shoulders: false, failed: false };

  const drawn = await redrawHead(src, pts, { face: plan.face, tip: plan.tip, gaze: gaze(pts) }, signal, progress);
  if (drawn) await keepWall(drawn, src);
  const det = drawn && (await detect(drawn));
  if (signal.aborted) return null;
  if (!drawn || !det?.markers || !det.face)
    // without the model the shoulders can still be levelled, by bending the photo below the neck
    return {
      ...found,
      patch: (now) => ({ ...level(now), retouch: { ...now.retouch, shoulders: Math.round(-plan.tip * 2) / 2 || 0 } }),
      face: false,
      shoulders: plan.tip !== 0,
      failed: true,
    };
  const { markers: m, face: f, quality: q } = det;
  const mask = s.mask?.method === 'edge' || !det.mask ? plainWallMask(drawn, s.bg.tolerance) : det.mask;
  return {
    ...found,
    patch: (now) => {
      if (now.photo?.src !== src) return {};
      const next: AppState = {
        ...now,
        posed: { before: beforeOf(now) },
        photo: { ...photo, src: drawn },
        markers: m,
        markerSource: 'auto',
        mask,
        face: f,
        quality: q,
        note: now.note === t.faceCameraRetake ? null : now.note, // no need to retake it now
        touch: null, // brushed along the old outline of the head
        retouch: { ...now.retouch, shoulders: 0 },
        enhance: { ...now.enhance, score: measureFace(drawn, m) },
        aiEnhance: { on: false, result: null, base: null },
      };
      const framed = { ...next, ...refit(next) };
      return { ...framed, ...level(framed) };
    },
    face: plan.face,
    shoulders: plan.tip !== 0,
    failed: false,
  };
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
