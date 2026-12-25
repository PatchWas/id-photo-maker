// The home page banner: swipe it on a phone, drag it with a mouse, use the dots or the arrow keys.
// It loops both ways and also moves on by itself.
import { memo, useEffect, useRef, useState, type PointerEvent } from 'react';
import { t } from '../i18n';
import { DRAG_START, swipeStep, wrapIndex } from '../lib/carousel';
import { HeroArt } from './Art';

export interface HeroSlide {
  kicker: string;
  title: string;
  sub: string;
}

const AUTO_MS = 5000;
/** Slides drawn on each side of the current one: 2 covers a jump from the first dot to the last. */
const AROUND = [-2, -1, 0, 1, 2];

interface Drag {
  id: number;
  x: number;
  y: number;
  /** Where the track was, relative to its resting place, when the drag began (it may still have been moving). */
  base: number;
  active: boolean;
  lastX: number;
  lastT: number;
  /** px/ms, smoothed */
  velocity: number;
}

const Slide = memo(function Slide({ slide, at }: { slide: HeroSlide; at: number }) {
  return (
    <div
      className="grid [grid-area:1/1] grid-cols-[1.1fr_1fr] items-center gap-2 px-4 pb-8 wide:grid-cols-[1.4fr_1fr] wide:gap-10 wide:px-8 wide:pb-8"
      style={{ transform: `translateX(${at * 100}%)` }}
    >
      <div className="flex flex-col gap-1.5">
        <span className="font-display text-sm font-semibold text-warn">{slide.kicker}</span>
        <p className="m-0 font-display text-[clamp(20px,7.3vw,26px)] font-bold leading-tight text-tint-ink sm:text-3xl wide:text-5xl [@media(max-height:560px)]:text-3xl">{slide.title}</p>
        <p className="m-0 border-l-2 border-tint-ink/40 pl-2 text-sm text-muted wide:text-base">{slide.sub}</p>
      </div>
      <HeroArt />
    </div>
  );
});

export default function HeroCarousel({ slides }: { slides: readonly HeroSlide[] }) {
  // Position on an endless track (it can go below 0 or past the last slide), so looping never rewinds.
  const [pos, setPos] = useState(0);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const paused = useRef(false);
  const drag = useRef<Drag | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const count = slides.length;
  const current = wrapIndex(pos, count);

  // Restarts after every change, so a slide the user picked always gets its full time.
  useEffect(() => {
    if (dragging || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = setInterval(() => !paused.current && !drag.current && setPos((p) => p + 1), AUTO_MS);
    return () => clearInterval(id);
  }, [pos, dragging]);

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current || !e.isPrimary || e.button !== 0) return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, base: 0, active: false, lastX: e.clientX, lastT: e.timeStamp, velocity: 0 };
  };

  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    // The button was let go outside the banner before the drag began
    if (e.pointerType === 'mouse' && e.buttons === 0) return finish(e, false);
    const width = e.currentTarget.clientWidth;
    if (!d.active) {
      const dx = Math.abs(e.clientX - d.x);
      if (dx < DRAG_START || dx < Math.abs(e.clientY - d.y)) return;
      d.active = true;
      d.x = e.clientX;
      if (track.current) d.base = new DOMMatrix(getComputedStyle(track.current).transform).m41 + pos * width;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragging(true);
    }
    const dt = e.timeStamp - d.lastT;
    if (dt > 0) d.velocity = 0.6 * ((e.clientX - d.lastX) / dt) + 0.4 * d.velocity;
    d.lastX = e.clientX;
    d.lastT = e.timeStamp;
    setOffset(Math.max(-width, Math.min(width, d.base + e.clientX - d.x)));
  };

  const finish = (e: PointerEvent<HTMLDivElement>, commit: boolean) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.active) return;
    setDragging(false);
    setOffset(0);
    if (!commit) return;
    // Held still before letting go: not a flick
    const velocity = e.timeStamp - d.lastT > 80 ? 0 : d.velocity;
    const step = swipeStep(d.base + e.clientX - d.x, velocity, e.currentTarget.clientWidth);
    if (step) setPos((p) => p + step);
  };

  return (
    <div
      className={`relative -mx-4 touch-pan-y select-none overflow-x-clip wide:-mx-8 ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
      role="group"
      aria-roledescription="carousel"
      aria-label={t.heroLabel}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={(e) => finish(e, true)}
      onPointerCancel={(e) => finish(e, false)}
      onPointerEnter={(e) => e.pointerType === 'mouse' && (paused.current = true)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && (paused.current = false)}
      onFocus={(e) => (paused.current = e.target.matches(':focus-visible'))}
      onBlur={() => (paused.current = false)}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!step || e.altKey || e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        setPos((p) => p + step);
      }}
    >
      {/* Screen readers get the current slide's text here; the moving copies below are hidden from them. */}
      <p className="sr-only" aria-live="polite">
        {slides[current].kicker}. {slides[current].title}. {slides[current].sub}
      </p>
      {/* The slides share one grid cell: the banner is as tall as its tallest slide, so large text can't run out of it. */}
      <div
        ref={track}
        aria-hidden="true"
        className={`grid min-h-56 wide:min-h-72 [@media(max-height:560px)]:min-h-52 ${dragging ? '' : 'transition-transform duration-[350ms] ease-out'}`}
        style={{ transform: `translateX(calc(${-pos * 100}% + ${offset}px))` }}
      >
        {AROUND.map((n) => (
          <Slide key={pos + n} at={pos + n} slide={slides[wrapIndex(pos + n, count)]} />
        ))}
      </div>
      <div className="absolute bottom-0 left-1/2 flex -translate-x-1/2 gap-1.5 wide:bottom-2">
        {slides.map((_, n) => (
          <button key={n} className="group flex h-6 items-center rounded-full px-0.5" aria-label={t.heroDot(n + 1)} aria-current={n === current} onClick={() => setPos((p) => p + n - wrapIndex(p, count))}>
            <span className={`block h-1.5 rounded-full transition-all ${n === current ? 'w-5 bg-tint-ink' : 'w-1.5 bg-tint-ink/35 group-hover:bg-tint-ink/70'}`} />
          </button>
        ))}
      </div>
    </div>
  );
}
