import { useEffect, useLayoutEffect, useRef } from 'react';
import { t } from '../i18n';
import { lens } from '../lib/liquidGlass';
import { Icon } from './Art';

interface Props {
  /** The finished photo, exactly as it will be saved. Null while it is being drawn. */
  single: HTMLCanvasElement | null;
  /** Size line under the title. */
  size: string;
  onClose: () => void;
  onSave: () => void;
}

/** Full-screen look at the finished photo, without rulers, guides or tools. Mount it to open it. */
export default function ResultPreview({ single, size, onClose, onSave }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  // showModal() keeps keyboard focus inside, closes on Escape and hands focus back on close (before React removes the dialog).
  useLayoutEffect(() => {
    const d = dialog.current;
    d?.showModal();
    return () => d?.close();
  }, []);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !single) return;
    c.width = single.width;
    c.height = single.height;
    c.getContext('2d')!.drawImage(single, 0, 0);
  }, [single]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="result-preview-title"
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none ambient border-0 p-0 text-ink"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="flex h-full flex-col gap-3 px-4 pb-[max(14px,env(safe-area-inset-bottom))] pt-[max(10px,env(safe-area-inset-top))]">
        <div className="grid grid-cols-[44px_1fr_44px] items-center gap-2">
          <button ref={lens} className="glass inline-flex size-11 items-center justify-center rounded-full" onClick={onClose} aria-label={t.back}>
            <Icon.back />
          </button>
          <div className="text-center">
            <h2 id="result-preview-title" className="m-0 text-lg font-semibold">
              {t.resultTitle}
            </h2>
            <p className="m-0 text-sm text-muted">{size}</p>
          </div>
        </div>
        <div className="min-h-0 flex-1">
          <canvas ref={canvas} role="img" aria-label={t.finalAlt} className="block h-full w-full object-contain drop-shadow-lg" />
        </div>
        <div className="mx-auto flex w-full max-w-xl gap-2">
          <button className="btn-ghost min-h-13 flex-1 rounded-full" onClick={onClose}>
            {t.resultKeepEditing}
          </button>
          <button className="btn-primary min-h-13 flex-1 rounded-full" onClick={onSave}>
            {t.saveDigital}
          </button>
        </div>
      </div>
    </dialog>
  );
}
