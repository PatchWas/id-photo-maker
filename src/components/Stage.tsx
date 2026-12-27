import { useEffect, useMemo, useRef } from 'react';
import { t } from '../i18n';
import { sharpenAmount, type AppState } from '../state';
import { autoFrame, frameStats, nudge, toOutput, zoom, type Framing, type Spec } from '../lib/geometry';
import { renderPhoto } from '../lib/render';
import type { LitImages } from '../lib/useStudioLight';

interface Props {
  state: AppState;
  spec: Spec;
  cut: HTMLCanvasElement | null;
  /** AI outfit layer (working photo size), if one is on. */
  outfitLayer?: HTMLCanvasElement | null;
  /** Studio light: relit photo / cut-out, if on. */
  light?: LitImages | null;
  /** Where the skin is, for the skin tools. */
  skinMap?: HTMLCanvasElement | null;
  guides?: boolean;
  original?: boolean;
  interactive?: boolean;
  onFraming?: (f: Framing) => void;
  label?: string;
  /** Display width in CSS px. Without it the stage fits its container. */
  width?: number;
  /** Rounded corners and shadow (off for the flat editor look). */
  flat?: boolean;
}

/** The photo as uploaded, for the "Original" view. */
const uploadedOf = ({ posed, aiEnhance }: AppState) => (posed ? (posed.before.aiEnhance.base ?? posed.before.photo)?.src : aiEnhance.on ? aiEnhance.base?.src : null);

/** Live preview of the ID photo at its true output pixels, scaled to fit, with optional guides. */
export default function Stage({ state, spec, cut, outfitLayer, light, skinMap, guides, original, interactive, onFraming, label, width, flat }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const { W, H } = spec;
  const { photo, framing, markers } = state;
  const bg = state.bg.mode === 'replace' && cut ? state.bg.color : null;

  useEffect(() => {
    const c = canvas.current;
    if (!c || !photo || !framing) return;
    const id = requestAnimationFrame(() => {
      renderPhoto(c.getContext('2d')!, W, H, { src: photo.src, uploaded: uploadedOf(state), cut, framing, bg, retouch: state.retouch, face: state.face, skinMap, markers, outfitLayer, sharpen: sharpenAmount(state), light }, original);
    });
    return () => cancelAnimationFrame(id);
  }, [photo, framing, cut, bg, state.retouch, state.face, skinMap, outfitLayer, light, state.enhance, markers, original, W, H]); // eslint-disable-line react-hooks/exhaustive-deps

  // Interaction: drag to move, wheel / pinch to zoom, arrow keys to nudge.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const fRef = useRef(framing);
  fRef.current = framing;
  const scale = () => W / (box.current?.clientWidth || W);

  function onPointerDown(e: React.PointerEvent) {
    if (!interactive) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }
  function onPointerMove(e: React.PointerEvent) {
    const prev = pointers.current.get(e.pointerId);
    if (!prev || !fRef.current || !onFraming) return;
    const pts = [...pointers.current.entries()];
    if (pts.length === 2) {
      const other = pts.find(([id]) => id !== e.pointerId)![1];
      const d0 = Math.hypot(prev.x - other.x, prev.y - other.y);
      const d1 = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (d0 > 10) onFraming(zoom(fRef.current, d1 / d0));
    } else {
      const k = scale();
      onFraming(nudge(fRef.current, (e.clientX - prev.x) * k, (e.clientY - prev.y) * k));
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }
  function onPointerUp(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
  }
  useEffect(() => {
    const el = box.current;
    if (!el || !interactive) return;
    const wheel = (e: WheelEvent) => {
      if (!fRef.current || !onFraming) return;
      e.preventDefault();
      onFraming(zoom(fRef.current, Math.exp(-e.deltaY * 0.0015)));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [interactive, onFraming]);

  function onKey(e: React.KeyboardEvent) {
    if (!interactive || !framing || !onFraming) return;
    const step = (e.shiftKey ? 10 : 2) * (W / 300);
    const moves: Record<string, [number, number]> = { ArrowUp: [0, -step], ArrowDown: [0, step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] };
    if (moves[e.key]) {
      e.preventDefault();
      onFraming(nudge(framing, ...moves[e.key]));
    } else if (e.key === '+' || e.key === '=') onFraming(zoom(framing, 1.02));
    else if (e.key === '-') onFraming(zoom(framing, 1 / 1.02));
  }

  // Guide geometry
  const g = useMemo(() => {
    if (!framing || !markers || !photo) return null;
    const m = state.preset?.digital_edits_allowed === 'no' ? { ...markers, roll: 0 } : markers;
    const target = autoFrame(m, spec, { w: photo.src.width, h: photo.src.height });
    const tc = toOutput(target, W, H, markers.crown).y;
    const tn = toOutput(target, W, H, markers.chin).y;
    const st = frameStats(framing, markers, W, H, photo.src.width, photo.src.height);
    const eye = toOutput(framing, W, H, markers.eyes).y;
    return { tc, tn, st, eye };
  }, [framing, markers, photo, spec, W, H, state.preset]);

  const sw = W / 300; // stroke unit
  const fs = Math.max(11, W / 26);

  return (
    <div className={width ? 'flex' : 'flex w-full flex-col items-center gap-2'}>
      <div
        ref={box}
        className={`relative w-full overflow-hidden ${flat ? 'ring-1 ring-line' : 'rounded-lg shadow-[0_8px_30px_var(--color-shadow-strong)] ring-1 ring-line'} ${interactive ? 'cursor-grab touch-none active:cursor-grabbing' : ''}`}
        style={width ? { aspectRatio: `${W} / ${H}`, width } : { aspectRatio: `${W} / ${H}`, maxWidth: `min(100%, calc(62dvh * ${W / H}))` }}
        tabIndex={interactive ? 0 : undefined}
        role={interactive ? 'application' : 'img'}
        aria-label={label ?? (interactive ? `${t.reviewTitle}. ${t.nudgeHint}` : t.previewAlt)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKey}
      >
        <canvas ref={canvas} width={W} height={H} className="block h-full w-full" />
        {guides && g && (
          <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
            {spec.eyePct && (
              <rect
                x="0"
                width={W}
                y={H * (1 - spec.eyePct[1] / 100)}
                height={(H * (spec.eyePct[1] - spec.eyePct[0])) / 100}
                fill="#2563c9"
                opacity="0.16"
              />
            )}
            <line x1={W / 2} x2={W / 2} y1="0" y2={H} stroke="#ffffff" strokeOpacity="0.8" strokeWidth={sw} strokeDasharray={`${4 * sw} ${4 * sw}`} />
            <ellipse cx={W / 2} cy={(g.tc + g.tn) / 2} rx={(g.tn - g.tc) * 0.36} ry={(g.tn - g.tc) / 2} fill="none" stroke="#ffffff" strokeOpacity="0.85" strokeWidth={sw * 1.2} strokeDasharray={`${5 * sw} ${4 * sw}`} />
            {[
              { y: g.st.crownY, label: t.crown, color: '#ff5a4e' },
              { y: g.eye, label: t.eyeLine, color: '#2f7bf0' },
              { y: g.st.chinY, label: t.chin, color: '#ff5a4e' },
            ].map((l) => (
              <g key={l.label}>
                <line x1="0" x2={W} y1={l.y} y2={l.y} stroke={l.color} strokeWidth={sw * 1.4} />
                <rect x={W - fs * 4.2} y={l.y - fs * 1.35} width={fs * 4} height={fs * 1.25} rx={fs * 0.3} fill={l.color} />
                <text x={W - fs * 2.2} y={l.y - fs * 0.42} fontSize={fs * 0.8} textAnchor="middle" fill="#fff" fontFamily="Inter, system-ui" fontWeight="600">
                  {l.label}
                </text>
              </g>
            ))}
          </svg>
        )}
      </div>
    </div>
  );
}

export function useStats(state: AppState, spec: Spec) {
  const { framing, markers, photo } = state;
  return useMemo(
    () => (framing && markers && photo ? frameStats(framing, markers, spec.W, spec.H, photo.src.width, photo.src.height) : null),
    [framing, markers, photo, spec.W, spec.H],
  );
}
