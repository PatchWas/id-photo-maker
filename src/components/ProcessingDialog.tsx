import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { Printer } from './Art';

/**
 * "Printing" popup with a % counter. `target` (0..1) is the real stage reached;
 * the counter eases towards it and creeps slowly while a stage is running.
 */
export default function ProcessingDialog({ target, download = null }: { target: number; download?: { loaded: number; total: number } | null }) {
  const [pct, setPct] = useState(0);
  const tRef = useRef(target);
  tRef.current = target;
  useEffect(() => {
    let raf = 0;
    let v = 0;
    const tick = () => {
      const goal = tRef.current;
      // ease towards the stage target; creep a little past it (never beyond 99 until done)
      const cap = goal >= 1 ? 1 : Math.min(0.99, goal + 0.12);
      v += goal >= 1 ? (1 - v) * 0.25 : v < goal ? (goal - v) * 0.08 : (cap - v) * 0.004;
      setPct(Math.min(100, Math.round(v * 100)));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-6 backdrop-blur-sm">
      <div role="alertdialog" aria-modal="true" aria-labelledby="proc-title" aria-describedby="proc-hint" className="flex w-full max-w-[300px] flex-col items-center gap-2 rounded-3xl bg-bg px-6 pb-7 pt-8 text-center shadow-2xl">
        <Printer />
        <p id="proc-title" className="m-0 mt-2 text-lg font-semibold tabular-nums" aria-live="polite">
          {t.processing(pct)}
        </p>
        <p id="proc-hint" className="m-0 text-sm text-muted">
          {download && download.loaded < download.total ? t.modelDownload(Math.round(download.loaded / 1e6), Math.round(download.total / 1e6)) : t.processingHint}
        </p>
        <progress className="sr-only" max={100} value={pct} />
      </div>
    </div>
  );
}
