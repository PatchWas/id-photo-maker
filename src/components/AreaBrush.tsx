import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { lens } from '../lib/liquidGlass';
import { rangeFill } from '../lib/rangeFill';
import GlassThumb from './GlassThumb';
import { strokeLine, touchAlpha, union, hasEdits, type Rect } from '../lib/touchup';

interface Props {
  /** Working copy of the photo. */
  src: HTMLCanvasElement;
  /** The model's cut-out (person on transparent background), before any brush edits. */
  base: HTMLCanvasElement;
  /** Brush edits made earlier, or null. */
  touch: Float32Array | null;
  /** New background colour, for the "result" view. */
  bgColor: string;
  onCancel: () => void;
  onApply: (touch: Float32Array | null) => void;
}

type Mode = 'erase' | 'keep';
type View = 'mask' | 'result';
interface Patch {
  rect: Rect;
  data: Float32Array;
}

// Red tint over the parts that stay (the person), as in common photo apps.
const TINT = [255, 45, 60];
const TINT_A = 0.5;
const MAX_UNDO = 30;

const hex = (c: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(c);
  const n = m ? parseInt(m[1], 16) : 0xffffff;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** Brush radius on screen (CSS px) for the size slider (1..100). Zoom in for finer work. */
const screenRadius = (size: number) => 4 + size * 0.56;

export default function AreaBrush({ src, base, touch, bgColor, onCancel, onApply }: Props) {
  const W = src.width,
    H = src.height;
  const [mode, setMode] = useState<Mode>('erase');
  const [view, setView] = useState<View>('mask');
  const [size, setSize] = useState(35);
  const [hardness, setHardness] = useState(60);
  const [zoom, setZoom] = useState({ s: 1, x: 0, y: 0 }); // on top of the fit-to-screen scale
  const [fit, setFit] = useState(1);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [hint, setHint] = useState(true);
  const [undoN, setUndoN] = useState(0);
  const [redoN, setRedoN] = useState(0);
  const [edited, setEdited] = useState(() => hasEdits(touch));

  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const data = useRef<{
    layer: Float32Array;
    before: Float32Array;
    alpha: Uint8ClampedArray;
    px: Uint8ClampedArray;
    out: ImageData;
    undo: Patch[];
    redo: Patch[];
  } | null>(null);

  // One-time setup: pixels of the photo, the model's alpha and the edit layer.
  if (!data.current) {
    const px = src.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, W, H).data;
    const cut = base.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, W, H).data;
    const alpha = new Uint8ClampedArray(W * H);
    for (let i = 0; i < alpha.length; i++) alpha[i] = cut[i * 4 + 3];
    const layer = touch ? Float32Array.from(touch) : new Float32Array(W * H);
    data.current = { layer, before: new Float32Array(W * H), alpha, px, out: new ImageData(W, H), undo: [], redo: [] };
  }

  const viewRef = useRef(view);
  viewRef.current = view;
  const bgRef = useRef(hex(bgColor));

  /** Redraw part of the preview (or all of it). */
  const draw = (r: Rect = { x0: 0, y0: 0, x1: W, y1: H }) => {
    const d = data.current!;
    const c = canvasRef.current;
    if (!c) return;
    const o = d.out.data;
    const result = viewRef.current === 'result';
    const bg = bgRef.current;
    for (let y = r.y0; y < r.y1; y++) {
      for (let x = r.x0; x < r.x1; x++) {
        const i = y * W + x,
          k = i * 4;
        const a = touchAlpha(d.alpha[i] / 255, d.layer[i]);
        if (result) {
          for (let ch = 0; ch < 3; ch++) o[k + ch] = d.px[k + ch] * a + bg[ch] * (1 - a);
        } else {
          const ta = a * TINT_A;
          for (let ch = 0; ch < 3; ch++) o[k + ch] = d.px[k + ch] * (1 - ta) + TINT[ch] * ta;
        }
        o[k + 3] = 255;
      }
    }
    c.getContext('2d')!.putImageData(d.out, 0, 0, r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
  };

  useEffect(() => draw(), [view]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fit the photo to the space above the panel.
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setFit(Math.min(e.contentRect.width / W, e.contentRect.height / H)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [W, H]);

  const scale = fit * zoom.s; // CSS px per image px
  const radius = screenRadius(size) / scale; // image px

  /* ---------- painting ---------- */

  const stroke = useRef<{ id: number; last: { x: number; y: number }; rect: Rect | null } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; mx: number; my: number; z: typeof zoom } | null>(null);
  const pan = useRef<{ x: number; y: number; z: typeof zoom } | null>(null);
  const space = useRef(false);

  const toImage = (cx: number, cy: number) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: ((cx - r.left) / r.width) * W, y: ((cy - r.top) / r.height) * H };
  };

  const paintTo = (p: { x: number; y: number }) => {
    const s = stroke.current!;
    const d = data.current!;
    const rect = strokeLine(d.layer, W, H, s.last.x, s.last.y, p.x, p.y, radius, hardness / 100, mode === 'keep' ? 1 : -1);
    s.last = p;
    if (rect) {
      s.rect = union(s.rect, rect);
      draw(rect);
    }
  };

  const startStroke = (id: number, cx: number, cy: number) => {
    const d = data.current!;
    d.before.set(d.layer);
    const p = toImage(cx, cy);
    stroke.current = { id, last: p, rect: null };
    paintTo(p);
    setHint(false);
  };

  const endStroke = (keep: boolean) => {
    const s = stroke.current;
    stroke.current = null;
    if (!s?.rect) return;
    const d = data.current!;
    const patch = cutPatch(d.before, W, s.rect);
    if (!keep) {
      // A second finger arrived: this was the start of a pinch, not a stroke.
      pastePatch(d.layer, W, patch);
      draw(s.rect);
      return;
    }
    d.undo.push(patch);
    if (d.undo.length > MAX_UNDO) d.undo.shift();
    d.redo = [];
    setUndoN(d.undo.length);
    setRedoN(0);
    setEdited(true);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      endStroke(false);
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, z: zoom };
      return;
    }
    if (pointers.current.size > 2) return;
    if (e.button === 1 || space.current) {
      pan.current = { x: e.clientX, y: e.clientY, z: zoom };
      return;
    }
    startStroke(e.pointerId, e.clientX, e.clientY);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch') setCursor({ x: e.clientX, y: e.clientY });
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const p = pinch.current;
      const s = clampZoom((p.z.s * Math.hypot(a.x - b.x, a.y - b.y)) / Math.max(1, p.d));
      const mx = (a.x + b.x) / 2,
        my = (a.y + b.y) / 2;
      setZoom(zoomAround(p.z, s, p.mx, p.my, boxCentre(), mx - p.mx, my - p.my));
      return;
    }
    if (pan.current) {
      const p = pan.current;
      setZoom({ ...p.z, x: p.z.x + e.clientX - p.x, y: p.z.y + e.clientY - p.y });
      return;
    }
    if (stroke.current?.id === e.pointerId) {
      if (e.pointerType === 'touch') setCursor({ x: e.clientX, y: e.clientY });
      paintTo(toImage(e.clientX, e.clientY));
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (stroke.current?.id === e.pointerId) endStroke(true);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) pan.current = null;
    if (e.pointerType === 'touch') setCursor(null);
  };

  /* ---------- zoom ---------- */

  const boxCentre = () => {
    const r = boxRef.current!.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  const zoomBy = (f: number, cx?: number, cy?: number) =>
    setZoom((z) => {
      const c = boxCentre();
      return zoomAround(z, clampZoom(z.s * f), cx ?? c.x, cy ?? c.y, c, 0, 0);
    });
  const onWheel = (e: React.WheelEvent) => zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);

  /* ---------- undo / reset ---------- */

  const undo = () => {
    const d = data.current!;
    const p = d.undo.pop();
    if (!p) return;
    d.redo.push(cutPatch(d.layer, W, p.rect));
    pastePatch(d.layer, W, p);
    draw(p.rect);
    setUndoN(d.undo.length);
    setRedoN(d.redo.length);
    setEdited(hasEdits(d.layer));
  };
  const redo = () => {
    const d = data.current!;
    const p = d.redo.pop();
    if (!p) return;
    d.undo.push(cutPatch(d.layer, W, p.rect));
    pastePatch(d.layer, W, p);
    draw(p.rect);
    setUndoN(d.undo.length);
    setRedoN(d.redo.length);
    setEdited(hasEdits(d.layer));
  };
  const reset = () => {
    const d = data.current!;
    const all = { x0: 0, y0: 0, x1: W, y1: H };
    d.undo.push(cutPatch(d.layer, W, all));
    if (d.undo.length > MAX_UNDO) d.undo.shift();
    d.redo = [];
    d.layer.fill(0);
    draw();
    setUndoN(d.undo.length);
    setRedoN(0);
    setEdited(false);
  };
  const apply = () => {
    const d = data.current!;
    onApply(hasEdits(d.layer) ? Float32Array.from(d.layer) : null);
  };

  // Keyboard: Esc cancels, Ctrl/Cmd+Z undoes, [ and ] change the brush size, space + drag moves the photo.
  const keys = useRef({ undo, redo, onCancel });
  keys.current = { undo, redo, onCancel };
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (e.key === 'Escape') keys.current.onCancel();
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) keys.current.redo();
        else keys.current.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        keys.current.redo();
      } else if (e.key === '[') setSize((v) => Math.max(1, v - 5));
      else if (e.key === ']') setSize((v) => Math.min(100, v + 5));
      else if (e.key === ' ' && tag !== 'BUTTON' && tag !== 'INPUT') {
        e.preventDefault();
        space.current = true;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === ' ') space.current = false;
    };
    addEventListener('keydown', down);
    addEventListener('keyup', up);
    return () => {
      removeEventListener('keydown', down);
      removeEventListener('keyup', up);
    };
  }, []);

  const cursorR = screenRadius(size);
  return (
    <div role="dialog" aria-modal="true" aria-label={t.tabArea} className="ambient fixed inset-0 z-50 flex flex-col overflow-y-auto wide:flex-row wide:overflow-hidden">
      {/* Photo. When large text makes the controls tall it keeps half the screen, and the page scrolls. */}
      <div className="relative flex min-h-[50dvh] flex-1 flex-col wide:min-h-0">
        <div
          ref={boxRef}
          className="relative min-h-0 flex-1 touch-none overflow-hidden select-none"
          style={{ cursor: 'none' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={(e) => e.pointerType !== 'touch' && setCursor(null)}
          onWheel={onWheel}
          onContextMenu={(e) => e.preventDefault()}
        >
          <canvas
            ref={canvasRef}
            width={W}
            height={H}
            role="img"
            aria-label={view === 'mask' ? t.areaMaskAlt : t.areaResultAlt}
            className="absolute left-1/2 top-1/2 block max-w-none shadow-[0_6px_24px_var(--color-shadow-strong)]"
            style={{ width: W * scale, height: H * scale, transform: `translate(calc(-50% + ${zoom.x}px), calc(-50% + ${zoom.y}px))` }}
          />
          {hint && (
            <p className="pointer-events-none absolute left-1/2 top-1/2 m-0 -translate-x-1/2 -translate-y-1/2 rounded-xl bg-black/75 px-4 py-2 text-center text-[15px] font-medium text-white">
              {mode === 'erase' ? t.areaHintErase : t.areaHintKeep}
            </p>
          )}
          {cursor && (
            <span
              aria-hidden="true"
              className="pointer-events-none fixed rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.6)]"
              style={{ left: cursor.x - cursorR, top: cursor.y - cursorR, width: cursorR * 2, height: cursorR * 2 }}
            />
          )}
        </div>
        {/* Floating tools over the photo */}
        <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap justify-between gap-2 p-3 pt-[max(12px,env(safe-area-inset-top))]">
          <div className="pointer-events-auto flex gap-2">
            <ToolBtn label={t.undo} disabled={!undoN} onClick={undo}>
              <path d="M9 14L4 9l5-5" />
              <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
            </ToolBtn>
            <ToolBtn label={t.redo} disabled={!redoN} onClick={redo}>
              <path d="M15 14l5-5-5-5" />
              <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
            </ToolBtn>
            <button ref={lens} className="glass min-h-11 rounded-full px-4 text-sm font-medium" disabled={!edited} onClick={reset}>
              {t.areaReset}
            </button>
          </div>
          <div className="pointer-events-auto flex gap-2">
            <ToolBtn label={t.zoomOut} disabled={zoom.s <= 1} onClick={() => zoomBy(1 / 1.5)}>
              <path d="M6 12h12" />
            </ToolBtn>
            <ToolBtn label={t.zoomIn} disabled={zoom.s >= MAX_ZOOM} onClick={() => zoomBy(1.5)}>
              <path d="M6 12h12M12 6v12" />
            </ToolBtn>
          </div>
        </div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center p-3">
          <div ref={lens} className="glass pointer-events-auto flex rounded-full p-1" role="radiogroup" aria-label={t.areaView}>
            <GlassThumb index={view === 'mask' ? 0 : 1} />
            {(['mask', 'result'] as const).map((v) => (
              <button key={v} role="radio" aria-checked={view === v} className={`min-h-9 rounded-full px-4 text-sm text-ink ${view === v ? 'font-semibold' : ''}`} onClick={() => setView(v)}>
                {v === 'mask' ? t.areaViewMask : t.areaViewResult}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Controls */}
      <section
        className="flex flex-col gap-3 glass-thick m-2 mt-0 shrink-0 rounded-[32px] px-5 pt-5 wide:overflow-y-auto wide:m-3 wide:w-[clamp(300px,30vw,400px)] wide:justify-end"
        style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom))' }}
        aria-label={t.areaTools}
      >
        <Row label={t.areaHardness} htmlFor="brush-hard">
          <input id="brush-hard" type="range" min={0} max={100} step={1} value={hardness} onChange={(e) => setHardness(+e.target.value)} className="w-full" style={rangeFill(hardness, 0, 100)} />
        </Row>
        <Row label={t.areaSize} htmlFor="brush-size">
          <input id="brush-size" type="range" min={1} max={100} step={1} value={size} onChange={(e) => setSize(+e.target.value)} className="w-full" style={rangeFill(size, 1, 100)} />
        </Row>
        <Row label={t.areaMode}>
          <div className="seg" role="radiogroup" aria-label={t.areaMode}>
            <GlassThumb index={mode === 'erase' ? 0 : 1} />
            {(['erase', 'keep'] as const).map((m) => (
              <button
                key={m}
                role="radio"
                aria-checked={mode === m}
                className={`min-h-9 rounded-full px-5 text-sm ${mode === m ? 'font-semibold text-tint-ink' : 'text-muted hover:text-ink'}`}
                onClick={() => {
                  setMode(m);
                  if (!edited) setHint(true);
                }}
              >
                {m === 'erase' ? t.areaErase : t.areaKeep}
              </button>
            ))}
          </div>
        </Row>
        <p className="m-0 text-xs text-muted">{t.areaTip}</p>
        <div className="grid grid-cols-[auto_1fr_auto] items-center border-t border-line pt-2">
          <button className="inline-flex size-11 items-center justify-center rounded-full hover:bg-panel" onClick={onCancel} aria-label={t.cancel}>
            <svg viewBox="0 0 24 24" className="size-6" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
          <h2 className="m-0 text-center text-lg font-semibold">{t.tabArea}</h2>
          <button className="inline-flex size-11 items-center justify-center rounded-full text-brand hover:bg-tint" onClick={apply} aria-label={t.areaApply}>
            <svg viewBox="0 0 24 24" className="size-6" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12.5l4.5 4.5L19 7" />
            </svg>
          </button>
        </div>
      </section>
    </div>
  );
}

const MAX_ZOOM = 8;
const clampZoom = (s: number) => Math.min(MAX_ZOOM, Math.max(1, s));

/** New zoom/pan that keeps the point (px, py) on screen fixed while scaling to s, then moves by (dx, dy). */
function zoomAround(z: { s: number; x: number; y: number }, s: number, px: number, py: number, c: { x: number; y: number }, dx: number, dy: number) {
  const k = s / z.s;
  // Photo centre sits at box centre + (x, y); scale about (px, py).
  let x = (c.x + z.x - px) * k + px - c.x + dx;
  let y = (c.y + z.y - py) * k + py - c.y + dy;
  if (s <= 1) x = y = 0;
  return { s, x, y };
}

function cutPatch(layer: Float32Array, W: number, r: Rect): Patch {
  const w = r.x1 - r.x0;
  const data = new Float32Array(w * (r.y1 - r.y0));
  for (let y = r.y0; y < r.y1; y++) data.set(layer.subarray(y * W + r.x0, y * W + r.x1), (y - r.y0) * w);
  return { rect: r, data };
}

function pastePatch(layer: Float32Array, W: number, p: Patch) {
  const w = p.rect.x1 - p.rect.x0;
  for (let y = p.rect.y0; y < p.rect.y1; y++) layer.set(p.data.subarray((y - p.rect.y0) * w, (y - p.rect.y0 + 1) * w), y * W + p.rect.x0);
}

function Row({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 *:first:w-22 *:first:min-w-max">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="text-sm text-muted">
          {label}
        </label>
      ) : (
        <span className="text-sm text-muted">{label}</span>
      )}
      <div className="flex flex-[1_1_9rem]">{children}</div>
    </div>
  );
}

function ToolBtn({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button ref={lens} className="glass inline-flex size-11 items-center justify-center rounded-full" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {children}
      </svg>
    </button>
  );
}

