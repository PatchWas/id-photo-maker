import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { newCanvas } from '../lib/render';

/** Live camera capture with a head guide. Falls back to the file picker when the camera is unavailable. */
export default function Camera({ onClose, onCapture, onUnavailable }: { onClose: () => void; onCapture: (c: HTMLCanvasElement) => void; onUnavailable: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let live = true;
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false })
      .then((s) => {
        if (!live) return s.getTracks().forEach((tr) => tr.stop());
        stream = s;
        if (video.current) video.current.srcObject = s;
      })
      .catch(() => setFailed(true)) ?? setFailed(true);
    return () => {
      live = false;
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-label={t.takePhoto} className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="flex w-full max-w-lg flex-col gap-3 rounded-3xl bg-bg p-4">
        {failed ? (
          <>
            <p className="m-0">{t.cameraUnavailable}</p>
            <div className="flex gap-3">
              <button
                className="btn-primary"
                onClick={() => {
                  onClose();
                  onUnavailable();
                }}
                autoFocus
              >
                {t.uploadChoose}
              </button>
              <button className="btn-ghost" onClick={onClose}>
                {t.cancel}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="relative overflow-hidden rounded-xl bg-black">
              <video ref={video} autoPlay playsInline muted className="block w-full -scale-x-100" />
              {/* head guide */}
              <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 75" preserveAspectRatio="none" aria-hidden="true">
                <ellipse cx="50" cy="32" rx="14" ry="20" fill="none" stroke="white" strokeWidth="0.6" strokeDasharray="2 1.5" />
              </svg>
            </div>
            <div className="flex gap-3">
              <button
                className="btn-primary flex-1"
                autoFocus
                onClick={() => {
                  const v = video.current;
                  if (!v || !v.videoWidth) return;
                  const [c, ctx] = newCanvas(v.videoWidth, v.videoHeight);
                  ctx.drawImage(v, 0, 0);
                  onCapture(c);
                }}
              >
                {t.capture}
              </button>
              <button className="btn-ghost" onClick={onClose}>
                {t.cancel}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
