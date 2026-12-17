import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n';
import type { AppState } from '../state';
import type { Spec } from '../lib/geometry';
import { isDoNotCrop } from '../lib/presets';
import { encode, newCanvas, renderPhoto, type Format } from '../lib/render';
import { PAPERS, drawSheet, layoutSheet } from '../lib/sheet';
import { runChecks, type Status } from '../lib/checks';
import { checkAccess } from '../lib/exportGate';
import { downloadsApi, inArtifact, saveFile } from '../lib/save';
import Stage, { useStats } from '../components/Stage';
import Notice from '../components/Notice';
import { Spinner } from './UploadStep';

type Mode = 'single' | 'sheet';

export default function ExportStep({ state, spec, cut }: { state: AppState; spec: Spec; cut: HTMLCanvasElement | null }) {
  const p = state.preset!;
  const photo = state.photo!;
  const doNotCrop = isDoNotCrop(p);
  const [mode, setMode] = useState<Mode>('single');
  const [fmt, setFmt] = useState<Format>(p.digital?.format === 'png' ? 'png' : 'jpeg');
  const [paperId, setPaperId] = useState('4x6');
  const [copies, setCopies] = useState('');
  const [guides, setGuides] = useState(true);
  const [kb, setKb] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const [canSave, setCanSave] = useState(true);
  const stats = useStats(state, spec);
  const bg = state.bg.mode === 'replace' && cut ? state.bg.color : null;

  useEffect(() => {
    if (inArtifact()) downloadsApi().then((d) => setCanSave(!!d));
  }, []);

  /** The single photo at its true pixel size. */
  const single = useMemo(() => {
    if (doNotCrop) return photo.full;
    const [c, ctx] = newCanvas(spec.W, spec.H);
    renderPhoto(ctx, spec.W, spec.H, { src: photo.src, cut, framing: state.framing!, bg, adjust: state.adjust });
    return c;
  }, [doNotCrop, photo, spec.W, spec.H, cut, state.framing, bg, state.adjust]);

  const paper = PAPERS.find((x) => x.id === paperId)!;
  const layout = useMemo(() => layoutSheet(paper, p.width_mm, p.height_mm, p.dpi, copies ? +copies : null), [paper, p, copies]);
  const sheet = useMemo(() => {
    if (mode !== 'sheet' || !layout.cells.length) return null;
    const [c, ctx] = newCanvas(layout.sheetW, layout.sheetH);
    drawSheet(ctx, layout, single, guides, p.dpi);
    return c;
  }, [mode, layout, single, guides, p.dpi]);

  // Live file size of the single photo (for the checklist).
  useEffect(() => {
    let live = true;
    setKb(null);
    const id = setTimeout(() => {
      encode(single, fmt, p.dpi, p.max_file_kb).then((r) => live && setKb(r.bytes.length / 1024));
    }, 250);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [single, fmt, p.dpi, p.max_file_kb]);

  const checks = runChecks({
    preset: p,
    W: doNotCrop ? photo.full.width : spec.W,
    H: doNotCrop ? photo.full.height : spec.H,
    stats: doNotCrop ? null : stats,
    markersFromUser: state.markerSource === 'guess',
    bg: doNotCrop ? null : bg,
    adjustOn: !doNotCrop && state.adjust.enabled && (state.adjust.brightness !== 0 || state.adjust.contrast !== 0),
    rotated: !doNotCrop && Math.abs(state.framing?.rot ?? 0) > 0.002,
    srcPx: { w: photo.full.width, h: photo.full.height },
    fileKb: kb,
  });

  async function download() {
    setBusy(true);
    setMsg(null);
    try {
      const access = await checkAccess(mode);
      if (!access.allowed) return;
      const canvas = mode === 'sheet' && sheet ? sheet : single;
      const { bytes } = await encode(canvas, fmt, p.dpi, mode === 'single' ? p.max_file_kb : null);
      const ext = fmt === 'png' ? 'png' : 'jpg';
      const name = mode === 'sheet' ? `${p.id}-sheet-${paper.id}.${ext}` : `${p.id}-${canvas.width}x${canvas.height}.${ext}`;
      const res = await saveFile(name, bytes, fmt === 'png' ? 'image/png' : 'image/jpeg');
      setMsg(res === 'saved' ? t.saved : res === 'declined' ? t.saveDeclined : t.saveUnavailable);
    } catch {
      setMsg(t.errSave);
    } finally {
      setBusy(false);
    }
  }

  const fullUrl = useObjectUrl(doNotCrop ? single : null);
  const sheetPreview = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = sheetPreview.current;
    if (!c || !sheet) return;
    c.width = Math.round(sheet.width / 3);
    c.height = Math.round(sheet.height / 3);
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sheet, 0, 0, c.width, c.height);
  }, [sheet]);

  const outW = mode === 'sheet' ? layout.sheetW : single.width;
  const outH = mode === 'sheet' ? layout.sheetH : single.height;

  return (
    <section aria-labelledby="export-title" className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
      <div className="flex flex-col gap-4">
        <h2 id="export-title" className="m-0 text-3xl font-bold sm:text-4xl">
          {t.exportTitle}
        </h2>
        <div className="grid grid-cols-2 gap-2 sm:max-w-sm" role="radiogroup" aria-label={t.exportTypeLabel}>
          {(['single', 'sheet'] as const).map((m) => (
            <button
              key={m}
              role="radio"
              aria-checked={mode === m}
              disabled={m === 'sheet' && doNotCrop}
              className="chip justify-center aria-checked:border-brand aria-checked:bg-brand aria-checked:text-brand-ink disabled:opacity-40"
              onClick={() => setMode(m)}
            >
              {m === 'single' ? t.single : t.sheet}
            </button>
          ))}
        </div>
        {mode === 'single' ? (
          doNotCrop ? (
            <img src={fullUrl} alt={t.uncroppedAlt} className="mx-auto max-h-[62dvh] rounded-lg ring-1 ring-line" />
          ) : (
            <Stage state={state} spec={spec} cut={cut} label={t.finalAlt} />
          )
        ) : (
          <div className="flex justify-center rounded-xl bg-panel p-4">
            <canvas ref={sheetPreview} className="block max-h-[62dvh] w-auto max-w-full bg-white shadow-lg" aria-label={t.sheetAlt(layout.cells.length)} role="img" />
          </div>
        )}
        <p className="m-0 text-center text-sm text-muted">
          {t.fileInfo}: {outW} × {outH} px · {p.dpi} DPI{mode === 'single' && kb != null ? ` · ${Math.round(kb)} KB` : ''}
        </p>
      </div>

      <aside className="flex flex-col gap-4 lg:sticky lg:top-4 lg:self-start">
        <div className="card flex flex-col gap-3 p-4">
          <div className="flex flex-col gap-1">
            <span className="label" id="fmt-label">
              {t.format}
            </span>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-labelledby="fmt-label">
              {(['jpeg', 'png'] as const).map((f) => (
                <button key={f} role="radio" aria-checked={fmt === f} className="chip justify-center aria-checked:border-brand aria-checked:bg-brand aria-checked:text-brand-ink" onClick={() => setFmt(f)}>
                  {f === 'jpeg' ? 'JPG' : 'PNG'}
                </button>
              ))}
            </div>
            {p.digital?.format === 'jpeg' && fmt === 'png' && <p className="m-0 text-sm text-warn">{t.wantsJpeg}</p>}
          </div>
          {mode === 'sheet' && (
            <>
              <label className="flex flex-col gap-1">
                <span className="label">{t.sheetSize}</span>
                <select id="paper" className="field" value={paperId} onChange={(e) => setPaperId(e.target.value)}>
                  {PAPERS.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="label">
                  {t.copies} ({t.maxFit} {layout.cols * layout.rows})
                </span>
                <input id="copies" className="field" inputMode="numeric" placeholder={String(layout.cols * layout.rows)} value={copies} onChange={(e) => setCopies(e.target.value.replace(/\D/g, ''))} />
              </label>
              <label className="flex min-h-11 items-center gap-2">
                <input id="cut-guides" type="checkbox" className="size-5" checked={guides} onChange={(e) => setGuides(e.target.checked)} />
                {t.cutGuides}
              </label>
              {!layout.cells.length && <p className="m-0 text-sm text-accent">{t.sheetNoFit}</p>}
            </>
          )}
          <button className="btn-primary" disabled={busy || !canSave || (mode === 'sheet' && !sheet)} onClick={download}>
            {busy ? (
              <>
                <Spinner /> {t.downloading}
              </>
            ) : (
              `${t.download} ${fmt === 'png' ? 'PNG' : 'JPG'}`
            )}
          </button>
          {!canSave && <p className="m-0 text-sm text-muted">{t.saveUnavailable}</p>}
          {msg && (
            <p className="m-0 text-sm font-semibold" role="status">
              {msg}
            </p>
          )}
        </div>

        <div className="card flex flex-col gap-2 p-4">
          <h3 className="m-0 text-xl font-bold">{t.checklistTitle}</h3>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {checks.map((c) => (
              <li key={c.id} className="flex gap-3">
                <StatusIcon s={c.status === 'manual' && confirmed[c.id] ? 'pass' : c.status} />
                <div className="flex flex-col">
                  <span className="font-medium">{c.label}</span>
                  {c.detail && <span className="text-sm text-muted">{c.detail}</span>}
                  {c.status === 'manual' && (
                    <label className="flex min-h-11 items-center gap-2 text-sm">
                      <input
                        id={`confirm-${c.id}`}
                        type="checkbox"
                        className="size-5"
                        checked={!!confirmed[c.id]}
                        onChange={(e) => setConfirmed({ ...confirmed, [c.id]: e.target.checked })}
                      />
                      {t.confirmManual}
                    </label>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
        <Notice>{t.disclaimer}</Notice>
        {p.source_url && (
          <a className="text-sm font-semibold text-brand underline" href={p.source_url} target="_blank" rel="noreferrer">
            {t.officialGuidelines} ↗
          </a>
        )}
      </aside>
    </section>
  );
}

function useObjectUrl(c: HTMLCanvasElement | null) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let u = '';
    if (!c) return;
    c.toBlob((b) => b && setUrl((u = URL.createObjectURL(b))), 'image/jpeg', 0.9);
    return () => {
      if (u) URL.revokeObjectURL(u);
    };
  }, [c]);
  return url;
}

const ICON: Record<Status, { ch: string; cls: string; sr: () => string }> = {
  pass: { ch: '✓', cls: 'bg-ok text-white', sr: () => t.pass },
  warn: { ch: '!', cls: 'bg-warn text-white', sr: () => t.warn },
  fail: { ch: '✕', cls: 'bg-accent text-white', sr: () => t.fail },
  manual: { ch: '?', cls: 'bg-panel text-ink ring-1 ring-line', sr: () => t.manualCheck },
};

function StatusIcon({ s }: { s: Status }) {
  const i = ICON[s];
  return (
    <span className={`mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-sm font-bold ${i.cls}`}>
      <span aria-hidden="true">{i.ch}</span>
      <span className="sr-only">{i.sr()}</span>
    </span>
  );
}
