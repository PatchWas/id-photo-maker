// A sideways-scrolling row with left/right arrow buttons, for mice without a touchpad or a horizontal wheel.
// Each arrow shows only while the row can still scroll that way, so it disappears at that end.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react';
import { t } from '../i18n';
import { Icon } from './Art';

type Props = {
  children: ReactNode;
  /** Classes for the scrolling element itself (gap, role styling…). */
  className?: string;
  /** Classes for the outer wrapper (e.g. flex-1). */
  wrapClassName?: string;
  role?: string;
  'aria-label'?: string;
};

/** Pixels of slack, so rounding on high-DPI screens doesn't leave an arrow showing at the very end. */
const EDGE = 2;

const ScrollRow = forwardRef<HTMLDivElement, Props>(function ScrollRow({ children, className = '', wrapClassName = '', ...rest }, ref) {
  const el = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => el.current!, []);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const update = useCallback(() => {
    const n = el.current;
    if (!n) return;
    const max = n.scrollWidth - n.clientWidth;
    setCanLeft(n.scrollLeft > EDGE);
    setCanRight(n.scrollLeft < max - EDGE);
  }, []);

  useEffect(() => {
    const n = el.current;
    if (!n) return;
    update();
    n.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(n);
    // Tiles added or removed change the scroll width without resizing the row itself.
    const mo = new MutationObserver(update);
    mo.observe(n, { childList: true });
    return () => {
      n.removeEventListener('scroll', update);
      ro.disconnect();
      mo.disconnect();
    };
  }, [update]);

  const go = (dir: -1 | 1) => {
    const n = el.current;
    if (!n) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    n.scrollBy({ left: dir * Math.max(120, n.clientWidth * 0.8), behavior: reduce ? 'auto' : 'smooth' });
  };

  const arrow = 'absolute top-1/2 z-10 grid size-9 -translate-y-1/2 place-items-center rounded-full border border-line bg-bg text-ink shadow-md hover:bg-tint';
  return (
    <div className={`relative min-w-0 ${wrapClassName}`}>
      <div ref={el} className={`no-scrollbar overflow-x-auto ${className}`} {...rest}>
        {children}
      </div>
      {canLeft && (
        <>
          <div className="pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-bg to-transparent" aria-hidden="true" />
          {/* Kept out of the tab order: keyboard users already move through the tiles, which scroll into view. */}
          <button type="button" tabIndex={-1} aria-label={t.scrollLeft} title={t.scrollLeft} className={`${arrow} left-1`} onClick={() => go(-1)}>
            <Icon.back className="size-5" />
          </button>
        </>
      )}
      {canRight && (
        <>
          <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-bg to-transparent" aria-hidden="true" />
          <button type="button" tabIndex={-1} aria-label={t.scrollRight} title={t.scrollRight} className={`${arrow} right-1`} onClick={() => go(1)}>
            <Icon.chevron className="size-5" />
          </button>
        </>
      )}
    </div>
  );
});

export default ScrollRow;
