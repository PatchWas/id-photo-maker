import { useEffect, useMemo, useState } from 'react';
import { t } from '../i18n';
import type { AppState } from '../state';
import type { FrameStats } from '../lib/geometry';
import { isDoNotCrop } from '../lib/presets';
import { encode, newCanvas, type Format } from '../lib/render';
import { LIGHT_KEYS, MAKEUP_KEYS, SHAPE_KEYS, SKIN_KEYS, anyOn } from '../lib/retouch';
import { drawSheet, layoutSheet, type Paper } from '../lib/sheet';
import { jpegToPdf } from '../lib/pdf';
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
  const [fmt, setFmt] = useState<Format | 'pdf'>(p.digital?.format === 'png' ? 'png' : 'jpeg');
  const [kb, setKb] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const [canSave, setCanSave] = useState(true);

  useEffect(() => {
    if (inArtifact()) downloadsApi().then((d) => setCanSave(!!d));
  }, []);
  useEffect(() => setMsg(null), [open, mode]);
  // PDF is offered for print sheets only.
  useEffect(() => {
    if (mode === 'single' && fmt === 'pdf') setFmt(p.digital?.format === 'png' ? 'png' : 'jpeg');
  }, [mode, fmt, p]);

  const layout = useMemo(() => layoutSheet(paper, p.width_mm, p.height_mm, p.dpi, copies), [paper, p, copies]);

  // Live file size of the single photo (for the checklist).
  useEffect(() => {
    if (!open || !single) return;
    let live = true;
    setKb(null);
    const id = setTimeout(() => {
      encode(single, fmt === 'png' ? 'png' : 'jpeg', p.dpi, p.max_file_kb, p.min_file_kb).then((r) => live && setKb(r.bytes.length / 1024));
    }, 200);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [open, single, fmt, p.dpi, p.max_file_kb, p.min_file_kb]);

  if (!single) return null;

  const checks = runChecks({
    preset: p,
    W: single.width,
    H: single.height,
    stats: doNotCrop ? null : stats,
    markersFromUser: state.markerSource === 'guess',
    bg: doNotCrop ? null : bg,
    adjustOn: !doNotCrop && anyOn(state.retouch, LIGHT_KEYS),
    retouchOn: !doNotCrop && !!state.face && anyOn(state.retouch, SKIN_KEYS),
    shapeOn: !doNotCrop && !!state.face && anyOn(state.retouch, SHAPE_KEYS),
    makeupOn: !doNotCrop && !!state.face && anyOn(state.retouch, MAKEUP_KEYS),
    outfitOn: !doNotCrop && state.outfit.id !== 'none',
    sharpenOn: !doNotCrop && state.enhance.on && state.enhance.amount > 0,
    aiEnhanceOn: !doNotCrop && state.aiEnhance.on,
    lightOn: !doNotCrop && state.light.on && state.light.strength > 0,
    blur: state.enhance.score,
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
      let bytes: Uint8Array;
      if (fmt === 'pdf') {
        // One page at the paper's real size; the sheet image fills it edge to edge.
        const jpeg = (await encode(canvas, 'jpeg', p.dpi, null)).bytes;
        const [pw, ph] = layout.landscape ? [paper.h_mm, paper.w_mm] : [paper.w_mm, paper.h_mm];
        bytes = jpegToPdf({ jpeg, pxW: canvas.width, pxH: canvas.height, pageWmm: pw, pageHmm: ph, title: `${p.label} – ${paper.label}` });
      } else {
        bytes = (await encode(canvas, fmt, p.dpi, mode === 'single' ? p.max_file_kb : null, mode === 'single' ? p.min_file_kb : null)).bytes;
      }
      const ext = fmt === 'png' ? 'png' : fmt === 'pdf' ? 'pdf' : 'jpg';
      const mime = fmt === 'png' ? 'image/png' : fmt === 'pdf' ? 'application/pdf' : 'image/jpeg';
      const name = mode === 'sheet' ? `${p.id}-sheet-${paper.id}.${ext}` : `${p.id}-${canvas.width}x${canvas.height}.${ext}`;
      const res = await saveFile(name, bytes, mime);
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
            {busy ? t.downloading : `${t.download} ${FMT_LABEL[fmt]}`}
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className={`grid gap-2 ${mode === 'sheet' ? 'grid-cols-3' : 'grid-cols-2'}`} role="radiogroup" aria-label={t.format}>
          {(mode === 'sheet' ? (['jpeg', 'png', 'pdf'] as const) : (['jpeg', 'png'] as const)).map((f) => (
            <button key={f} role="radio" aria-checked={fmt === f} className="chip justify-center" onClick={() => setFmt(f)}>
              {FMT_LABEL[f]}
            </button>
          ))}
        </div>
        {p.digital?.format === 'jpeg' && fmt === 'png' && <p className="m-0 text-sm text-warn">{t.wantsJpeg}</p>}
        {fmt === 'pdf' && <p className="m-0 text-sm text-muted">{t.pdfHint}</p>}
        <p className="m-0 text-center text-sm text-muted">
          {t.fileInfo}: {outW} × {outH} px · {p.dpi} DPI{mode === 'single' && kb != null ? ` · ${Math.round(kb)} KB` : ''}
          {mode === 'sheet' ? ` · ${t.layoutCount(layout.cells.length, paper.label)}` : ''}
        </p>
        {!canSave && <p className="m-0 text-sm text-muted">{t.saveUnavailable}</p>}

        <div className="flex flex-col gap-2 frost rounded-3xl p-4">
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

const FMT_LABEL = { jpeg: 'JPG', png: 'PNG', pdf: 'PDF' } as const;

const ICON: Record<Status, { ch: string; cls: string; sr: () => string }> = {
  pass: { ch: '✓', cls: 'bg-ok text-on-fill', sr: () => t.pass },
  warn: { ch: '!', cls: 'bg-warn text-on-fill', sr: () => t.warn },
  fail: { ch: '✕', cls: 'bg-accent text-on-fill', sr: () => t.fail },
  manual: { ch: '?', cls: 'bg-panel text-ink ring-1 ring-muted', sr: () => t.manualCheck },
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
