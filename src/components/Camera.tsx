import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { cameraIds, isRear, openCamera, otherCamera, stopStream, trackInfo } from '../lib/camera';
import { newCanvas } from '../lib/render';

/** Live camera capture with a head guide and a front/rear switch. Falls back to the file picker when the camera is unavailable. */
export default function Camera({ onClose, onCapture, onUnavailable }: { onClose: () => void; onCapture: (c: HTMLCanvasElement) => void; onUnavailable: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  /** Goes up when the dialog closes, so a camera that opens too late is switched off again. */
  const session = useRef(0);
  const [failed, setFailed] = useState(false);
  const [canSwitch, setCanSwitch] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [rear, setRear] = useState(false);
  const [note, setNote] = useState('');

  const show = async (which: MediaTrackConstraints) => {
    const id = session.current;
    const s = await openCamera(which);
    if (id !== session.current) return stopStream(s);
    stream.current = s;
    if (video.current) video.current.srcObject = s;
    setRear(isRear(trackInfo(s.getVideoTracks()[0])));
  };

  useEffect(() => {
    const id = ++session.current;
    (async () => {
      try {
        await show({ facingMode: 'user' });
      } catch {
        if (id === session.current) setFailed(true);
        return;
      }
      const ids = await cameraIds().catch(() => []);
      if (id === session.current) setCanSwitch(ids.length > 1);
    })();
    return () => {
      session.current++;
      stopStream(stream.current);
      stream.current = null;
    };
  }, []);

  const switchCamera = async () => {
    const track = stream.current?.getVideoTracks()[0];
    if (!track || switching) return;
    const id = session.current;
    const from = trackInfo(track);
    setSwitching(true);
    setNote('');
    try {
      const next = otherCamera(from, await cameraIds());
      if (id !== session.current) return;
      // Phones only run one camera at a time, so the current one has to stop first.
      stopStream(stream.current);
      try {
        await show(next);
      } catch {
        if (id !== session.current) return;
        await show(from.deviceId ? { deviceId: { exact: from.deviceId } } : { facingMode: from.facing ?? 'user' });
        if (id === session.current) setNote(t.switchCameraFailed);
      }
    } catch {
      if (id === session.current) setFailed(true);
    } finally {
      if (id === session.current) setSwitching(false);
    }
  };

  useEffect(() => {
    // Runs before the sheet underneath, so Escape closes only the camera.
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      onClose();
    };
    addEventListener('keydown', k, true);
    return () => removeEventListener('keydown', k, true);
  }, [onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-label={t.takePhoto} className="fixed inset-0 z-50 flex overflow-y-auto bg-black/70 p-4">
      <div className="m-auto flex w-full max-w-lg flex-col gap-3 glass-thick rounded-[36px] p-4">
        {failed ? (
          <>
            <p className="m-0">{t.cameraUnavailable}</p>
            <div className="flex flex-wrap gap-3">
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
            <div className="relative overflow-hidden rounded-3xl bg-black">
              <video ref={video} autoPlay playsInline muted className={`block w-full ${rear ? '' : '-scale-x-100'}`} />
              {/* head guide */}
              <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 75" preserveAspectRatio="none" aria-hidden="true">
                <ellipse cx="50" cy="32" rx="14" ry="20" fill="none" stroke="white" strokeWidth="0.6" strokeDasharray="2 1.5" />
              </svg>
              {canSwitch && (
                <button
                  type="button"
                  className="absolute right-3 bottom-3 grid size-12 place-items-center rounded-full bg-black/60 text-white ring-1 ring-white/30 backdrop-blur hover:bg-black/80 aria-disabled:opacity-60"
                  aria-label={t.switchCamera}
                  title={t.switchCamera}
                  aria-disabled={switching}
                  onClick={switchCamera}
                >
                  <svg viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 8.5A1.5 1.5 0 0 1 5.5 7H8l1.5-2h5L16 7h2.5A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" />
                    <path d="M8.7 12.3a3.4 3.4 0 0 1 6.200-1.200M15.3 13.7a3.4 3.4 0 0 1-6.200 1.200M15.100 9.300v1.900h-1.900M8.900 16.700v-1.900h1.900" />
                  </svg>
                </button>
              )}
            </div>
            <p role="status" className={note ? 'm-0 text-sm text-muted' : 'sr-only'}>
              {note}
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                className="btn-primary flex-[1_0_auto]"
                autoFocus
                disabled={switching}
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
