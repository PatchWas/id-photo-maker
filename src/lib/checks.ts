import type { Preset } from './presets';
import { FALLBACK_HEAD_PCT, isDoNotCrop } from './presets';
import type { FrameStats } from './geometry';
import { t } from '../i18n';
import type { FaceQuality } from './faceQuality';
import { FACE_CHECKS } from '../config/faceChecks';
import { BLUR } from './enhance';

export type Status = 'pass' | 'warn' | 'fail' | 'manual';
export interface Check {
  id: string;
  label: string;
  status: Status;
  detail: string;
}

export interface CheckInput {
  preset: Preset;
  W: number;
  H: number;
  stats: FrameStats | null; // null for do-not-crop
  markersFromUser: boolean; // markers never confirmed by detection or by the user
  bg: string | null; // replacement colour or null = original background kept
  adjustOn: boolean;
  rotated: boolean;
  retouchOn?: boolean;
  shapeOn?: boolean;
  makeupOn?: boolean;
  outfitOn?: boolean;
  sharpenOn?: boolean;
  lightOn?: boolean;
  aiEnhanceOn?: boolean;
  /** Face blur score (0 sharp .. 1 very soft), null when not measured. */
  blur?: number | null;
  srcPx?: { w: number; h: number }; // for do-not-crop exports
  fileKb: number | null;
  /** On-device pose and expression result; null when detection did not run. */
  quality?: FaceQuality | null;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function runChecks(i: CheckInput): Check[] {
  const p = i.preset;
  const out: Check[] = [];
  const doNotCrop = isDoNotCrop(p);

  if (doNotCrop && i.srcPx && p.digital) {
    const [minW, minH] = p.digital.min_px ?? [0, 0];
    const ok = i.srcPx.w >= minW && i.srcPx.h >= minH;
    out.push({
      id: 'pixels',
      label: t.checkPixels,
      status: ok ? 'pass' : 'fail',
      detail: `${i.srcPx.w} × ${i.srcPx.h} px (${t.minPx} ${minW} × ${minH})`,
    });
  } else {
    out.push({
      id: 'dims',
      label: t.checkDims,
      status: 'pass',
      detail: `${i.W} × ${i.H} px · ${r1(p.width_mm)} × ${r1(p.height_mm)} ${t.mm} · ${p.dpi} DPI`,
    });
    if (p.digital?.min_px || p.digital?.max_px) {
      const [a, b] = p.digital.min_px ?? [0, 0];
      const [c, d] = p.digital.max_px ?? [Infinity, Infinity];
      const ok = i.W >= a && i.H >= b && i.W <= c && i.H <= d;
      out.push({ id: 'pixels', label: t.checkPixels, status: ok ? 'pass' : 'fail', detail: `${a}–${c} ${t.allowedPx}` });
    }
  }

  if (i.stats) {
    const s = i.stats;
    const inside = s.crownY >= 0 && s.chinY <= i.H;
    out.push({
      id: 'head',
      label: t.checkHeadVisible,
      status: i.markersFromUser ? 'manual' : inside ? 'pass' : 'fail',
      detail: i.markersFromUser ? t.manualCheck : inside ? '' : t.cutOff,
    });
    const range = p.head_height_pct;
    const hr = range ?? FALLBACK_HEAD_PCT;
    const okHead = s.headPct >= hr[0] && s.headPct <= hr[1];
    out.push({
      id: 'headsize',
      label: t.checkHeadSize,
      status: !range ? 'manual' : i.markersFromUser ? 'manual' : okHead ? 'pass' : 'warn',
      detail: `${r1(s.headPct)}% ${t.ofHeight} (${range ? `${hr[0]}–${hr[1]}%` : t.notSpecified})`,
    });
    if (p.eye_line_from_bottom_pct) {
      const [a, b] = p.eye_line_from_bottom_pct;
      const ok = s.eyePct >= a && s.eyePct <= b;
      out.push({
        id: 'eyes',
        label: t.checkEyes,
        status: i.markersFromUser ? 'manual' : ok ? 'pass' : 'warn',
        detail: `${r1(s.eyePct)}% ${t.fromBottom} (${a}–${b}%)`,
      });
    }
    out.push({
      id: 'fill',
      label: t.checkFill,
      status: s.covers ? 'pass' : i.bg ? 'warn' : 'fail',
      detail: s.covers ? '' : t.frameEmpty,
    });
  }

  out.push(...faceChecks(i.quality ?? null));

  if (i.bg) {
    const ok = p.background_colors.some((c) => c.toLowerCase() === i.bg!.toLowerCase());
    out.push({
      id: 'bg',
      label: t.checkBg,
      status: ok ? 'pass' : 'warn',
      detail: ok ? i.bg.toUpperCase() : t.bgNotPreset(i.bg.toUpperCase()),
    });
  } else {
    out.push({
      id: 'bg',
      label: t.checkBg,
      status: 'manual',
      detail: t.bgKept(p.background_colors.join(', ')),
    });
  }

  if (i.blur != null && !doNotCrop) {
    const b = i.blur;
    out.push({
      id: 'sharpness',
      label: t.checkSharp,
      status: b >= BLUR.retake ? 'warn' : b >= BLUR.soft && !i.sharpenOn ? 'warn' : 'pass',
      detail: b >= BLUR.retake ? t.sharpVery : b >= BLUR.soft ? (i.sharpenOn ? t.sharpFixed : t.sharpSoft) : t.sharpOk,
    });
  }

  const edits = !!i.bg || i.adjustOn || i.rotated || !!i.retouchOn || !!i.shapeOn || !!i.makeupOn || !!i.outfitOn || !!i.sharpenOn || !!i.lightOn || !!i.aiEnhanceOn;
  out.push({
    id: 'edits',
    label: t.checkEdits,
    status: !edits ? 'pass' : p.digital_edits_allowed === 'no' ? 'fail' : p.digital_edits_allowed === 'unknown' ? 'warn' : 'pass',
    detail: edits
      ? `${t.editsApplied}: ${[i.bg && t.editBg, i.adjustOn && t.editAdjust, i.rotated && t.editTilt, i.sharpenOn && t.editSharpen, i.aiEnhanceOn && t.editAiEnhance, i.retouchOn && t.editRetouch, i.shapeOn && t.editShape, i.makeupOn && t.editMakeup, i.lightOn && t.editLight, i.outfitOn && t.editOutfit].filter(Boolean).join(', ')}${p.digital_edits_allowed === 'no' ? `. ${t.editsNo}.` : p.digital_edits_allowed === 'unknown' ? `. ${t.editsAsk}` : ''}`
      : t.noEdits,
  });

  if (p.max_file_kb || p.min_file_kb) {
    const kb = i.fileKb;
    const ok = kb != null && (!p.max_file_kb || kb <= p.max_file_kb) && (!p.min_file_kb || kb >= p.min_file_kb);
    out.push({
      id: 'filesize',
      label: t.checkFileSize,
      status: kb == null ? 'manual' : ok ? 'pass' : 'fail',
      detail: `${kb == null ? '…' : `${Math.round(kb)} KB`} (${p.min_file_kb ? `${p.min_file_kb}–` : `${t.maxSize} `}${p.max_file_kb} KB)`,
    });
  }
  return out;
}

/** Pose and expression rows. Guidance only (warn, never fail): the limits are our own tunable values, not official ones. */
export function faceChecks(q: FaceQuality | null): Check[] {
  if (!q) {
    return [
      { id: 'pose', label: t.checkPose, status: 'manual', detail: t.manualCheck },
      { id: 'expression', label: t.checkExpression, status: 'manual', detail: t.manualCheck },
    ];
  }
  const poseBad = q.issues.includes('turned') || q.issues.includes('tilted');
  const exprIssues = q.issues.filter((x) => x === 'eyesClosed' || x === 'mouthOpen' || x === 'notNeutral');
  const deg = (n: number) => `${Math.round(Math.abs(n))}°`;
  return [
    {
      id: 'pose',
      label: t.checkPose,
      status: q.pose ? (poseBad ? 'warn' : 'pass') : 'manual',
      detail: q.pose ? `${t.poseTurn} ${deg(q.pose.yaw)} · ${t.poseChin} ${deg(q.pose.pitch - FACE_CHECKS.pitchOffsetDeg)}${poseBad ? ` · ${t.faceCameraRetake}` : ''}` : t.manualCheck,
    },
    {
      id: 'expression',
      label: t.checkExpression,
      status: q.scores ? (exprIssues.length ? 'warn' : 'pass') : 'manual',
      detail: q.scores ? exprIssues.map((x) => t.faceIssue[x]).join(', ') : t.manualCheck,
    },
  ];
}
