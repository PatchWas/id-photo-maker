import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n';
import type { AppState } from '../state';
import type { FrameStats } from '../lib/geometry';
import { isDoNotCrop, presetLabel } from '../lib/presets';
import { encode, newCanvas, type Format } from '../lib/render';
import { LIGHT_KEYS, MAKEUP_KEYS, SHAPE_KEYS, SKIN_KEYS, anyOn } from '../lib/retouch';
import { drawSheet, layoutSheet, type Paper } from '../lib/sheet';
import { jpegToPdf } from '../lib/pdf';
import { runChecks, type Check, type Status } from '../lib/checks';
import { checkAccess } from '../lib/exportGate';
import { FOLDERS, canChooseFolder, downloadsApi, inArtifact, saveFile, saveFileAs, type Folder } from '../lib/save';
import BottomSheet from './BottomSheet';
import Notice from './Notice';
import PhotoThumb from './PhotoThumb';
import { Icon } from './Art';
import { OfficialLink } from './PresetMeta';

interface Props {
  open: boolean;
  onClose: () => void;
  mode: 'single' | 'sheet';
  state: AppState;
  single: HTMLCanvasElement | null;
  paper: Paper;
  landscape: boolean;
  copies: number | null;
  cutGuides: boolean;
  stats: FrameStats | null;
  bg: string | null;
  /** After saving: back to the sizes, with this photo kept. */
  onAnother: () => void;
}

interface ReadyFile {
  name: string;
  bytes: Uint8Array;
  mime: string;
}

/** Save sheet: format, pre-export checklist and compliance notice, then a last step with the folder to save to. */
export default function ExportSheet({ open, onClose, mode, state, single, paper, landscape, copies, cutGuides, stats, bg, onAnother }: Props) {
  const p = state.preset!;
  const photo = state.photo!;
  const doNotCrop = isDoNotCrop(p);
  const [fmt, setFmt] = useState<Format | 'pdf'>(p.digital?.format === 'png' ? 'png' : 'jpeg');
  const [kb, setKb] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const [saved, setSaved] = useState(false);
  const [canSave, setCanSave] = useState(true);
  /** The finished file. Having one shows the last step: where to save it. */
  const [file, setFile] = useState<ReadyFile | null>(null);
  const [folder, setFolder] = useState<Folder>('desktop');
  const choose = canChooseFolder();
  const saveButton = useRef<HTMLButtonElement>(null);
  /** Goes up when the sheet closes or the format changes, so a file still being made for the old choice is dropped. */
  const run = useRef(0);

  useEffect(() => {
    if (inArtifact()) downloadsApi().then((d) => setCanSave(!!d));
  }, []);
  useEffect(() => {
    setMsg(null);
    setSaved(false);
    setFile(null);
    run.current++;
  }, [open, mode, fmt]);
  // The button that was pressed is gone in the last step, so keyboard focus moves to the new one.
  useEffect(() => {
    if (file) saveButton.current?.focus({ preventScroll: true });
  }, [file]);
  // PDF is offered for print sheets only.
  useEffect(() => {
    if (mode === 'single' && fmt === 'pdf') setFmt(p.digital?.format === 'png' ? 'png' : 'jpeg');
  }, [mode, fmt, p]);

  const layout = useMemo(() => layoutSheet(paper, p.width_mm, p.height_mm, p.dpi, copies, landscape), [paper, p, copies, landscape]);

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
    shapeOn: !doNotCrop && (!!state.posed || (!!state.face && anyOn(state.retouch, [...SHAPE_KEYS, 'shoulders']))),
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

  // What needs a look comes first; the checks that passed are one tap away.
  const RANK: Record<Status, number> = { fail: 0, warn: 1, manual: 2, pass: 3 };
  const review = checks.filter((c) => c.status !== 'pass').sort((a, b) => RANK[a.status] - RANK[b.status]);
  const passed = checks.filter((c) => c.status === 'pass');
  const unresolved = review.filter((c) => !(c.status === 'manual' && confirmed[c.id]));

  /** Makes the file before the last step, so the save window can open right on the click there. */
  async function prepare() {
    const id = run.current;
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
      if (id === run.current) setFile({ name, bytes, mime });
    } catch {
      if (id === run.current) setMsg(t.errSave);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!file) return;
    setBusy(true);
    setSaved(false);
    setMsg(null);
    try {
      const { result, name } = choose
        ? await saveFileAs(file.name, file.bytes, file.mime, folder)
        : { result: await saveFile(file.name, file.bytes, file.mime), name: undefined };
      setSaved(result === 'saved');
      setMsg(result === 'saved' ? (name ? t.savedAs(name) : inArtifact() ? t.saved : t.savedToDownloads) : result === 'declined' ? t.saveDeclined : t.saveUnavailable);
    } catch {
      setMsg(t.errSave);
    } finally {
      setBusy(false);
    }
  }

  function back() {
    setFile(null);
    setMsg(null);
    setSaved(false);
  }

  const outW = mode === 'sheet' ? layout.sheetW : single.width;
  const outH = mode === 'sheet' ? layout.sheetH : single.height;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={file ? t.whereTitle : mode === 'sheet' ? t.saveSheet : t.saveDigital}
      footer={
        <div className="flex flex-col gap-2">
          {msg && (
            <div className="flex min-h-11 flex-wrap items-center justify-center gap-x-2">
              <p className={`m-0 flex items-center gap-2 text-sm font-semibold wrap-anywhere ${saved ? 'text-ok' : ''}`} role="status">
                {saved && <span aria-hidden="true">✓</span>}
                {msg}
              </p>
              {saved && (
                <button className="min-h-11 rounded-full px-3 text-sm font-semibold text-tint-ink underline underline-offset-4 hover:bg-tint" onClick={onAnother}>
                  {t.makeAnother}
                </button>
              )}
            </div>
          )}
          {file ? (
            <div className="flex gap-2">
              <button className="btn-ghost min-h-13 rounded-full px-5" disabled={busy} onClick={back}>
                {t.whereBack}
              </button>
              <button ref={saveButton} className="btn-primary min-h-13 flex-1 rounded-full text-lg" disabled={busy} onClick={save}>
                {choose ? t.saveTo(t.folders[folder]) : t.saveNow}
              </button>
            </div>
          ) : (
            <button className="btn-primary min-h-13 w-full rounded-full text-lg" disabled={busy || !canSave || (mode === 'sheet' && !layout.cells.length)} onClick={prepare}>
              {busy ? t.downloading : t.whereToSave}
            </button>
          )}
        </div>
      }
    >
      {file ? (
        <WhereToSave file={file} thumb={single} choose={choose} folder={folder} onFolder={setFolder} disabled={busy} />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-4">
            <PhotoThumb src={single} whole className="max-h-24 max-w-24 shadow-md ring-1 ring-line" />
            <div className="flex flex-1 flex-col gap-0.5">
              <p className="m-0 font-semibold leading-snug wrap-anywhere">{presetLabel(p)}</p>
              <p className="m-0 text-sm text-muted">
                {outW} × {outH} px · {p.dpi} DPI{mode === 'single' && kb != null ? ` · ${Math.round(kb)} KB` : ''}
              </p>
              {mode === 'sheet' && <p className="m-0 text-sm text-muted">{t.layoutCount(layout.cells.length, paper.label)}</p>}
            </div>
          </div>
          <div className={`grid gap-2 ${mode === 'sheet' ? 'grid-cols-3' : 'grid-cols-2'}`} role="radiogroup" aria-label={t.format}>
            {(mode === 'sheet' ? (['jpeg', 'png', 'pdf'] as const) : (['jpeg', 'png'] as const)).map((f) => (
              <button key={f} role="radio" aria-checked={fmt === f} className="chip justify-center" onClick={() => setFmt(f)}>
                {FMT_LABEL[f]}
              </button>
            ))}
          </div>
          {p.digital?.format === 'jpeg' && fmt === 'png' && <p className="m-0 text-sm text-warn">{t.wantsJpeg}</p>}
          {fmt === 'pdf' && <p className="m-0 text-sm text-muted">{t.pdfHint}</p>}
          {!canSave && <p className="m-0 text-sm text-muted">{t.saveUnavailable}</p>}

          <div className="flex flex-col gap-3 frost rounded-3xl p-4">
            <h3 className="m-0 flex items-center gap-2 text-base font-semibold" role="status">
              <StatusIcon s={unresolved.some((c) => c.status === 'fail') ? 'fail' : unresolved.length ? 'warn' : 'pass'} />
              {unresolved.length ? t.checksToReview(unresolved.length) : t.checksClear}
            </h3>
            {review.length > 0 && <CheckList checks={review} confirmed={confirmed} onConfirm={(id, on) => setConfirmed({ ...confirmed, [id]: on })} />}
            {passed.length > 0 && (
              <details className="group border-t border-line pt-1">
                <summary className="flex min-h-11 list-none items-center justify-between rounded-xl text-sm font-medium text-muted [&::-webkit-details-marker]:hidden">
                  {t.checksPassed(passed.length)}
                  <Icon.chevron className="size-4 rotate-90 transition-transform group-open:-rotate-90" />
                </summary>
                <CheckList checks={passed} confirmed={confirmed} />
              </details>
            )}
          </div>
          <Notice>{t.disclaimer}</Notice>
          <OfficialLink p={p} />
        </div>
      )}
    </BottomSheet>
  );
}

/** Last step: the file and the folder it goes to. */
function WhereToSave({ file, thumb, choose, folder, onFolder, disabled }: { file: ReadyFile; thumb: HTMLCanvasElement; choose: boolean; folder: Folder; onFolder: (f: Folder) => void; disabled: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <PhotoThumb src={thumb} whole className="max-h-24 max-w-24 shadow-md ring-1 ring-line" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="m-0 font-semibold leading-snug wrap-anywhere">{file.name}</p>
          <p className="m-0 text-sm text-muted">{Math.max(1, Math.round(file.bytes.length / 1024))} KB</p>
        </div>
      </div>
      {choose ? (
        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0" disabled={disabled}>
          <legend className="sr-only">{t.whereTitle}</legend>
          {FOLDERS.map((f) => (
            <label key={f} className="frost flex min-h-13 cursor-pointer items-center gap-3 rounded-2xl px-4 font-medium has-checked:ring-2 has-checked:ring-brand has-focus-visible:outline-2 has-focus-visible:outline-offset-2">
              <Icon.folder className="size-6 shrink-0 text-tint-ink" />
              <span className="flex-1">{t.folders[f]}</span>
              <input type="radio" name="save-folder" className="size-5 accent-brand" checked={folder === f} onChange={() => onFolder(f)} />
            </label>
          ))}
        </fieldset>
      ) : (
        <p className="frost m-0 flex min-h-13 items-center gap-3 rounded-2xl px-4 font-medium">
          <Icon.folder className="size-6 shrink-0 text-tint-ink" />
          {t.whereFixed}
        </p>
      )}
      <p className="m-0 text-sm text-muted">{choose ? t.whereHint : t.whereFixedHint}</p>
    </div>
  );
}

const FMT_LABEL = { jpeg: 'JPG', png: 'PNG', pdf: 'PDF' } as const;

const ICON: Record<Status, { ch: string; cls: string; sr: () => string }> = {
  pass: { ch: '✓', cls: 'bg-ok text-on-fill', sr: () => t.pass },
  warn: { ch: '!', cls: 'bg-warn text-on-fill', sr: () => t.warn },
  fail: { ch: '✕', cls: 'bg-accent text-on-fill', sr: () => t.fail },
  manual: { ch: '?', cls: 'bg-panel text-ink ring-1 ring-muted', sr: () => t.manualCheck },
};

function CheckList({ checks, confirmed, onConfirm }: { checks: Check[]; confirmed: Record<string, boolean>; onConfirm?: (id: string, on: boolean) => void }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {checks.map((c) => (
        <li key={c.id} className="flex gap-3">
          <StatusIcon s={c.status === 'manual' && confirmed[c.id] ? 'pass' : c.status} />
          <div className="flex flex-col">
            <span className="font-medium">{c.label}</span>
            {c.detail && <span className="text-sm text-muted">{c.detail}</span>}
            {c.status === 'manual' && onConfirm && (
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input id={`confirm-${c.id}`} type="checkbox" className="size-5" checked={!!confirmed[c.id]} onChange={(e) => onConfirm(c.id, e.target.checked)} />
                {t.confirmManual}
              </label>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function StatusIcon({ s }: { s: Status }) {
  const i = ICON[s];
  return (
    <span className={`mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-sm font-bold ${i.cls}`}>
      <span aria-hidden="true">{i.ch}</span>
      <span className="sr-only">{i.sr()}</span>
    </span>
  );
}
