import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../i18n';

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Second line under the title, such as the size that was picked. */
  subtitle?: string;
  /** Hide the visible title (it is still read by screen readers). */
  hideTitle?: boolean;
  children: ReactNode;
  footer?: ReactNode;
}

/** Sheet that slides up from the bottom, with a drag handle (drag down or tap outside to close). */
export default function BottomSheet({ open, onClose, title, subtitle, hideTitle, children, footer }: Props) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  const [drag, setDrag] = useState(0);
  const start = useRef<number | null>(null);
  /** The pointer moved far enough to be a drag, so the click that follows it is not a press of the close button. */
  const dragged = useRef(false);
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    if (open) {
      opener.current = document.activeElement;
      setMounted(true);
      const id = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
      return () => cancelAnimationFrame(id);
    }
    setShown(false);
    const id = setTimeout(() => setMounted(false), 260);
    (opener.current as HTMLElement | null)?.focus?.();
    return () => clearTimeout(id);
  }, [open]);

  useEffect(() => {
    // The panel is still below the screen here: without preventScroll the browser scrolls the overlay to it,
    // and the sheet flies in from the top instead of sliding up.
    if (shown) panel.current?.focus({ preventScroll: true });
  }, [shown]);

  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return onClose();
      if (e.key !== 'Tab' || !panel.current) return;
      // Tab stays inside the sheet: the page behind it can't be seen or used
      const all = [...panel.current.querySelectorAll<HTMLElement>('button, a[href], input, select, summary')].filter((n) => !n.matches(':disabled, [tabindex="-1"]') && n.getClientRects().length);
      const [first, last] = [all[0], all[all.length - 1]];
      const at = document.activeElement;
      // another dialog on top (camera, file check) handles its own keys
      if (!first || (at && at !== document.body && !panel.current.contains(at))) return;
      if (e.shiftKey ? at === first || at === panel.current : at === last) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    addEventListener('keydown', k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      removeEventListener('keydown', k);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!mounted) return null;

  const handle = {
    onPointerDown: (e: React.PointerEvent) => {
      // Captured by what was pressed, not by the whole handle: a mouse click goes to the capturing element,
      // so capturing on the handle would keep the click from the close button inside it.
      (e.target as Element).setPointerCapture(e.pointerId);
      start.current = e.clientY;
      dragged.current = false;
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (start.current == null) return;
      const by = e.clientY - start.current;
      if (Math.abs(by) > 6) dragged.current = true;
      setDrag(Math.max(0, by));
    },
    onPointerUp: () => {
      if (drag > 90) onClose();
      start.current = null;
      setDrag(0);
      // after the click of this same press, so a later key press on the button still closes
      setTimeout(() => (dragged.current = false));
    },
    onPointerCancel: () => {
      start.current = null;
      setDrag(0);
    },
  };

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center overflow-clip p-2">
      <div className={`absolute inset-0 bg-black/30 transition-opacity duration-250 ${shown ? 'opacity-100' : 'opacity-0'}`} onClick={onClose} aria-hidden="true" />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="glass-thick flex max-h-[92dvh] w-full max-w-xl flex-col rounded-[36px] outline-none transition-transform duration-250 ease-out"
        style={{ transform: shown ? `translateY(${drag}px)` : 'translateY(calc(100% + 60px))', transitionDuration: drag ? '0ms' : undefined }}
      >
        <div className="flex cursor-grab touch-none justify-center pb-1 pt-3 active:cursor-grabbing" {...handle}>
          <button className="flex h-8 w-16 items-center justify-center rounded-full hover:bg-panel" onClick={() => !dragged.current && onClose()} aria-label={`${t.close} (${t.dragToClose})`}>
            <svg width="34" height="12" viewBox="0 0 34 12" aria-hidden="true">
              <path d="M3 3l14 6 14-6" fill="none" stroke="var(--color-muted)" opacity="0.6" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
        <h2 className={hideTitle ? 'sr-only' : 'm-0 px-6 text-center text-xl font-semibold'}>{title}</h2>
        <p className="m-0 truncate px-6 pb-3 pt-0.5 text-center text-sm text-muted empty:pt-0">{subtitle}</p>
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 pb-6 pt-1 [mask-image:linear-gradient(black_calc(100%-24px),transparent)]">{children}</div>
        {footer && <div className="px-5 pt-2" style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>{footer}</div>}
      </div>
    </div>
  );
}
