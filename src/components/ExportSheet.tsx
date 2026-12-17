import { useEffect, useMemo, useState } from 'react';
import { t } from '../i18n';
import type { AppState } from '../state';
import type { FrameStats } from '../lib/geometry';
import { isDoNotCrop } from '../lib/presets';
import { adjustActive, encode, newCanvas, type Format } from '../lib/render';
import { drawSheet, layoutSheet, type Paper } from '../lib/sheet';
import { runChecks, type Status } from '../lib/checks';
import { checkAccess } from '../lib/exportGate';
import { downloadsApi, inArtifact, saveFile } from '../lib/save';
import BottomSheet from './BottomSheet';
import Notice from './Notice';
import { OfficialLink } from './PresetMeta';

interface Props {
  open: boolean;
  onClose: () => void;
  mode: 'single' | 'sheet';
  state: AppState;
  single: HTMLCanvasElement | null;
  paper: Paper;
  copies: number | null;
  cutGuides: boolean;
  stats: FrameStats | null;
  bg: string | null;
}

/** Save sheet: format, pre-export checklist, compliance notice and the download button. */
export default function ExportSheet({ open, onClose, mode, state, single, paper, copies, cutGuides, stats, bg }: Props) {
  const p = state.preset!;
  const photo = state.photo!;
  const doNotCrop = isDoNotCrop(p);
  const [fmt, setFmt] = useState<Format>(p.digital?.format === 'png' ? 'png' : 'jpeg');
  const [kb, setKb] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const [canSave, setCanSave] = useState(true);

  useEffect(() => {
    if (inArtifact()) downloadsApi().then((d) => setCanSave(!!d));
  }, []);
  useEffect(() => setMsg(null), [open, mode]);

  const layout = useMemo(() => layoutSheet(paper, p.width_mm, p.height_mm, p.dpi, copies), [paper, p, copies]);

  // Live file size of the single photo (for the checklist).
  useEffect(() => {
    if (!open || !single) return;
    let live = true;
    setKb(null);
    const id = setTimeout(() => {
      encode(single, fmt, p.dpi, p.max_file_kb).then((r) => live && setKb(r.bytes.length / 1024));
    }, 200);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [open, single, fmt, p.dpi, p.max_file_kb]);

  if (!single) return null;

  const checks = runChecks({
    preset: p,
    W: single.width,
    H: single.height,
    stats: doNotCrop ? null : stats,
    markersFromUser: state.markerSource === 'guess',
    bg: doNotCrop ? null : bg,
    adjustOn: !doNotCrop && state.adjust.enabled && (state.adjust.brightness !== 0 || state.adjust.contrast !== 0),
    retouchOn: !doNotCrop && adjustActive(state.adjust) && state.adjust.smooth > 0,
    outfitOn: !doNotCrop && state.outfit.id !== 'none',
    rotated: !doNotCrop && Math.abs(state.framing?.rot ?? 0) > 0.002,
    srcPx: { w: photo.full.width, h: photo.full.height },
    fileKb: kb,
    quality: state.quality,
  });

  async function download() {
    setBusy(true);
    setMsg(null);
    try {
      const access = await checkAccess(mode);
      if (!access.allowed) return;
      let canvas = single!;
      if (mode === 'sheet') {
        const [c, ctx] = newCanvas(layout.sheetW, layout.sheetH);
        drawSheet(ctx, layout, single!, cutGuides, p.dpi);
        canvas = c;
      }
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

  const outW = mode === 'sheet' ? layout.sheetW : single.width;
  const outH = mode === 'sheet' ? layout.sheetH : single.height;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={mode === 'sheet' ? t.saveSheet : t.saveDigital}
      footer={
        <div className="flex flex-col gap-2">
          {msg && (
            <p className="m-0 text-center text-sm font-semibold" role="status">
              {msg}
            </p>
          )}
          <button className="btn-primary min-h-13 w-full rounded-full text-lg" disabled={busy || !canSave || (mode === 'sheet' && !layout.cells.length)} onClick={download}>
            {busy ? t.downloading : `${t.download} ${fmt === 'png' ? 'PNG' : 'JPG'}`}
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t.format}>
          {(['jpeg', 'png'] as const).map((f) => (
            <button key={f} role="radio" aria-checked={fmt === f} className="chip justify-center aria-checked:border-brand aria-checked:bg-brand aria-checked:text-brand-ink" onClick={() => setFmt(f)}>
              {f === 'jpeg' ? 'JPG' : 'PNG'}
            </button>
          ))}
        </div>
        {p.digital?.format === 'jpeg' && fmt === 'png' && <p className="m-0 text-sm text-warn">{t.wantsJpeg}</p>}
        <p className="m-0 text-center text-sm text-muted">
          {t.fileInfo}: {outW} × {outH} px · {p.dpi} DPI{mode === 'single' && kb != null ? ` · ${Math.round(kb)} KB` : ''}
          {mode === 'sheet' ? ` · ${t.layoutCount(layout.cells.length, paper.label)}` : ''}
        </p>
        {!canSave && <p className="m-0 text-sm text-muted">{t.saveUnavailable}</p>}

        <div className="flex flex-col gap-2 rounded-2xl bg-panel p-4">
          <h3 className="m-0 text-lg font-bold">{t.checklistTitle}</h3>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {checks.map((c) => (
              <li key={c.id} className="flex gap-3">
                <StatusIcon s={c.status === 'manual' && confirmed[c.id] ? 'pass' : c.status} />
                <div className="flex flex-col">
                  <span className="font-medium">{c.label}</span>
                  {c.detail && <span className="text-sm text-muted">{c.detail}</span>}
                  {c.status === 'manual' && (
                    <label className="flex min-h-11 items-center gap-2 text-sm">
                      <input id={`confirm-${c.id}`} type="checkbox" className="size-5" checked={!!confirmed[c.id]} onChange={(e) => setConfirmed({ ...confirmed, [c.id]: e.target.checked })} />
                      {t.confirmManual}
                    </label>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
        <Notice>{t.disclaimer}</Notice>
        <OfficialLink p={p} />
      </div>
    </BottomSheet>
  );
}

const ICON: Record<Status, { ch: string; cls: string; sr: () => string }> = {
  pass: { ch: '✓', cls: 'bg-ok text-white', sr: () => t.pass },
  warn: { ch: '!', cls: 'bg-warn text-white', sr: () => t.warn },
  fail: { ch: '✕', cls: 'bg-accent text-white', sr: () => t.fail },
  manual: { ch: '?', cls: 'bg-bg text-ink ring-1 ring-line', sr: () => t.manualCheck },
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
