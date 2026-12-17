import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import type { AppState, Photo } from '../state';
import type { Patch } from '../App';
import { detect, preloadTools } from '../lib/detect';
import { edgeMask } from '../lib/mask';
import { guessMarkers } from '../lib/geometry';
import { newCanvas } from '../lib/render';
import { isDoNotCrop } from '../lib/presets';

interface Props {
  state: AppState;
  set: (p: Patch) => void;
  refit: (s: AppState) => Partial<AppState>;
  onDone: () => void;
}

const MAX_SIDE = 1600;

async function loadImage(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url; // browsers apply EXIF orientation when drawing <img>
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function toPhoto(source: CanvasImageSource, w: number, h: number, name: string): Photo {
  const [full, fctx] = newCanvas(w, h);
  fctx.drawImage(source, 0, 0, w, h);
  const k = Math.min(1, MAX_SIDE / Math.max(w, h));
  const [src, sctx] = newCanvas(Math.round(w * k), Math.round(h * k));
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(full, 0, 0, src.width, src.height);
  return { src, full, name };
}

export function plainWallMask(src: HTMLCanvasElement, tolerance: number) {
  const k = Math.min(1, 480 / Math.max(src.width, src.height));
  const [c, ctx] = newCanvas(Math.round(src.width * k), Math.round(src.height * k));
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return edgeMask(ctx.getImageData(0, 0, c.width, c.height), tolerance);
}

export default function UploadStep({ state, set, refit, onDone }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [camera, setCamera] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (state.ai === 'idle') {
      set({ ai: 'loading' });
      preloadTools().then((tools) => set({ ai: tools ? 'ready' : 'unavailable' }));
    }
  }, [state.ai, set]);

  async function process(photo: Photo) {
    setError(null);
    setBusy(t.detecting);
    const doNotCrop = state.preset ? isDoNotCrop(state.preset) : false;
    const det = doNotCrop ? null : await detect(photo.src);
    let note: string | null = null;
    let markers = det?.markers ?? null;
    let source: AppState['markerSource'] = 'auto';
    if (!det) note = doNotCrop ? null : t.aiUnavailable;
    else if (!det.markers) note = t.noFace;
    else if (det.faces > 1) note = t.multipleFaces;
    if (!markers) {
      markers = guessMarkers(photo.src.width, photo.src.height);
      source = 'guess';
    }
    const mask = doNotCrop ? null : det?.mask ?? plainWallMask(photo.src, state.bg.tolerance);
    setBusy(null);
    set((s) => {
      const next: AppState = { ...s, photo, markers, markerSource: source, mask, note, ai: det ? 'ready' : s.ai === 'loading' ? 'unavailable' : s.ai };
      return { ...next, ...refit(next) };
    });
    onDone();
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) {
      setError(t.errNotImage);
      return;
    }
    try {
      const img = await loadImage(file);
      await process(toPhoto(img, img.naturalWidth, img.naturalHeight, file.name));
    } catch {
      setBusy(null);
      setError(t.errOpen);
    }
  }

  return (
    <section aria-labelledby="upload-title" className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex flex-col gap-4">
        <h2 id="upload-title" className="m-0 text-3xl font-bold sm:text-4xl">
          {t.uploadTitle}
        </h2>
        <div
          className={`card relative flex min-h-[320px] flex-col items-center justify-center gap-4 border-2 border-dashed p-6 text-center ${drag ? 'border-brand bg-brand/5' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            onFile(e.dataTransfer.files[0]);
          }}
        >
          <Portrait />
          {busy ? (
            <p className="m-0 flex items-center gap-2 font-semibold" role="status" aria-live="polite">
              <Spinner /> {busy}
            </p>
          ) : (
            <>
              <p className="m-0 text-muted">{t.uploadDrop}</p>
              <div className="flex flex-wrap justify-center gap-3">
                <button className="btn-primary" onClick={() => fileRef.current?.click()}>
                  {t.uploadChoose}
                </button>
                <button className="btn-ghost" onClick={() => setCamera(true)}>
                  {t.takePhoto}
                </button>
              </div>
            </>
          )}
          <input
            ref={fileRef}
            id="photo-file"
            type="file"
            accept="image/*"
            className="sr-only"
            aria-label={t.uploadChoose}
            onChange={(e) => {
              onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {error && (
            <p className="m-0 font-semibold text-accent" role="alert">
              {error}
            </p>
          )}
        </div>
        <AiStatusLine ai={state.ai} />
      </div>
      <aside className="card flex flex-col gap-2 self-start bg-panel p-4">
        <h3 className="m-0 text-xl font-bold">{t.tipsTitle}</h3>
        <ul className="m-0 flex flex-col gap-2 pl-5">
          {t.tips.map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
      </aside>
      {camera && (
        <Camera
          onClose={() => setCamera(false)}
          onCapture={(c) => {
            setCamera(false);
            process(toPhoto(c, c.width, c.height, 'camera.jpg'));
          }}
          onUnavailable={() => fileRef.current?.click()}
        />
      )}
    </section>
  );
}

function AiStatusLine({ ai }: { ai: AppState['ai'] }) {
  if (ai === 'loading')
    return (
      <p className="m-0 flex items-center gap-2 text-sm text-muted" role="status">
        <Spinner /> {t.loadingModels}
      </p>
    );
  if (ai === 'ready') return <p className="m-0 text-sm text-ok">✓ {t.aiReady}</p>;
  if (ai === 'unavailable') return <p className="m-0 text-sm text-muted">{t.aiUnavailable}</p>;
  return null;
}

function Camera({ onClose, onCapture, onUnavailable }: { onClose: () => void; onCapture: (c: HTMLCanvasElement) => void; onUnavailable: () => void }) {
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
      <div className="card flex w-full max-w-lg flex-col gap-3 p-4">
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

export function Spinner() {
  return <span className="inline-block size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />;
}

function Portrait() {
  return (
    <svg width="120" height="140" viewBox="0 0 120 140" aria-hidden="true">
      <rect x="1" y="1" width="118" height="138" rx="8" fill="var(--color-panel)" stroke="var(--color-line)" />
      <line x1="10" x2="110" y1="22" y2="22" stroke="var(--color-accent)" strokeDasharray="4 3" />
      <line x1="10" x2="110" y1="62" y2="62" stroke="var(--color-brand)" strokeDasharray="4 3" />
      <line x1="10" x2="110" y1="96" y2="96" stroke="var(--color-accent)" strokeDasharray="4 3" />
      <ellipse cx="60" cy="59" rx="25" ry="36" fill="var(--color-muted)" opacity="0.45" />
      <path d="M14 139c4-26 22-36 46-36s42 10 46 36z" fill="var(--color-muted)" opacity="0.45" />
    </svg>
  );
}
