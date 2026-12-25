import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** The pill's place in the row, in px. Options can wrap to a second line, so it also moves up and down. */
type Box = { x: number; y: number; w: number; h: number };

/** How far a finger moves before it drags the pill instead of tapping an option, in px. */
const DRAG_START = 6;

/**
 * The glass pill that slides to the chosen option of a segmented control. Swiping along the control
 * drags the pill; letting go chooses the option under it.
 * Put it first inside a `.seg` (or any positioned row), before the option buttons.
 */
export default function GlassThumb({ index }: { index: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState<Box | null>(null);
  const [drag, setDrag] = useState<Box | null>(null);
  useLayoutEffect(() => {
    const option = ref.current?.parentElement?.children[index + 1] as HTMLElement | undefined;
    if (!option) return;
    const measure = () => {
      const b: Box = { x: option.offsetLeft, y: option.offsetTop, w: option.offsetWidth, h: option.offsetHeight };
      setAt((o) => (o && o.x === b.x && o.y === b.y && o.w === b.w && o.h === b.h ? o : b));
    };
    measure();
    // Another language, a loaded font or a resized panel moves the options
    const ro = new ResizeObserver(measure);
    ro.observe(option);
    ro.observe(option.parentElement!);
    return () => ro.disconnect();
  }, [index]);

  useEffect(() => {
    const row = ref.current!.parentElement!;
    let from: { id: number; x: number; y: number } | null = null;
    let over: HTMLButtonElement | null = null;
    const options = () => [...row.querySelectorAll<HTMLButtonElement>(':scope > button')];
    const down = (e: PointerEvent) => {
      if (e.isPrimary && e.button === 0) from = { id: e.pointerId, x: e.clientX, y: e.clientY };
    };
    const move = (e: PointerEvent) => {
      if (!from || e.pointerId !== from.id) return;
      if (!over && Math.abs(e.clientX - from.x) < DRAG_START) return;
      const r = row.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const gapY = (b: HTMLElement) => Math.max(0, b.offsetTop - y, y - b.offsetTop - b.offsetHeight);
      // the nearest line first, then the nearest option on it
      const gap = (b: HTMLElement) => gapY(b) * 1000 + Math.max(b.offsetLeft - x, x - b.offsetLeft - b.offsetWidth);
      over = options().filter((b) => !b.disabled).reduce((a, b) => (gap(b) < gap(a) ? b : a));
      const { offsetWidth: w, offsetHeight: h, offsetTop } = over;
      const line = options().filter((b) => b.offsetTop === offsetTop);
      const last = line[line.length - 1];
      setDrag({ w, h, y: offsetTop, x: Math.max(line[0].offsetLeft, Math.min(last.offsetLeft + last.offsetWidth - w, x - w / 2)) });
    };
    const end = (e: PointerEvent) => {
      if (!from || e.pointerId !== from.id) return;
      const chosen = over;
      from = over = null;
      setDrag(null);
      if (!chosen || e.type !== 'pointerup') return;
      // The browser may still send its own click, to the button where the swipe began: ignore that one
      const ignore = (c: MouseEvent) => c.isTrusted && c.stopPropagation();
      row.addEventListener('click', ignore, { capture: true, once: true });
      setTimeout(() => row.removeEventListener('click', ignore, { capture: true }), 50);
      if (![chosen.ariaChecked, chosen.ariaSelected].includes('true')) setTimeout(() => chosen.click(), 60);
    };
    row.style.touchAction = 'pan-y';
    row.addEventListener('pointerdown', down);
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    return () => {
      row.removeEventListener('pointerdown', down);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
    };
  }, []);

  const place = drag ?? at;
  return <span ref={ref} aria-hidden="true" data-drag={drag ? '' : undefined} className="seg-thumb" style={place ? { width: place.w, height: place.h, transform: `translate(${place.x}px, ${place.y}px)` } : { visibility: 'hidden' }} />;
}
