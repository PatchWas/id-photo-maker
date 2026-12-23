import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { MagicPhoto, Printer } from './Art';

interface Props {
  /** The animation: the printer after an upload, the magic wand while a photo is edited. */
  art?: 'printer' | 'wand';
  /** The real stage reached, 0..1. */
  target: number;
  /** For a job that reports no stages: about how long it takes. The counter paces itself to that and waits at 95%. */
  seconds?: number;
  /** Line under the counter, when no model is being downloaded. */
  hint?: string;
  download?: { loaded: number; total: number } | null;
  downloadHint?: (mb: number, total: number) => string;
  /** Shows a Cancel button (also the Escape key). */
  onCancel?: () => void;
}

/**
 * Progress popup with a % counter. The counter eases towards `target` and creeps slowly
 * while a stage is running.
 */
export default function ProcessingDialog({ art = 'printer', target, seconds, hint, download = null, downloadHint, onCancel }: Props) {
  const [pct, setPct] = useState(0);
  const downloading = !!download && download.loaded < download.total;
  const live = useRef({ target, seconds, downloading });
  live.current = { target, seconds, downloading };
  useEffect(() => {
    let raf = 0;
    let v = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const { target: goal, seconds: secs, downloading: dl } = live.current;
      const dt = Math.max(0, now - last) / 1000;
      last = now;
      if (goal >= 1) v += (1 - v) * 0.25;
      else if (v < goal) v += (goal - v) * 0.08;
      else if (secs && !dl)
        v += Math.max(0, 0.95 - v) * (1 - Math.exp((-1.8 * dt) / secs)); // about 80% after `secs`
      else v += Math.max(0, Math.min(0.99, goal + 0.12) - v) * 0.004; // creep a little past the stage
      setPct(Math.min(100, Math.round(v * 100)));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // With a Cancel button: keep the keyboard on it while the popup is open, then give focus back.
  const cancelRef = useRef<HTMLButtonElement>(null);
  const cancellable = !!onCancel;
  useEffect(() => {
    if (!cancellable) return;
    const before = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    return () => before?.focus?.({ preventScroll: true });
  }, [cancellable]);
  function onKeyDown(e: React.KeyboardEvent) {
    if (!onCancel) return;
    if (e.key === 'Escape') onCancel();
    else if (e.key === 'Tab') e.preventDefault();
  }

  const mb = (n: number) => Math.round(n / 1e6);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-6 backdrop-blur-sm" onKeyDown={onKeyDown}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="proc-title" aria-describedby="proc-hint" className="flex w-full max-w-[300px] flex-col items-center gap-2 rounded-3xl bg-bg px-6 pb-7 pt-8 text-center shadow-2xl">
        {art === 'wand' ? <MagicPhoto /> : <Printer />}
        <p id="proc-title" className="m-0 mt-2 text-lg font-semibold tabular-nums" aria-live="polite">
          {t.processing(pct)}
        </p>
        <p id="proc-hint" className="m-0 text-sm text-muted">
          {downloading ? (downloadHint ?? t.modelDownload)(mb(download.loaded), mb(download.total)) : (hint ?? t.processingHint)}
        </p>
        <progress className="sr-only" max={100} value={pct} />
        {onCancel && (
          <button ref={cancelRef} className="btn-ghost mt-2 rounded-full px-8" onClick={onCancel}>
            {t.cancel}
          </button>
        )}
      </div>
    </div>
  );
}
