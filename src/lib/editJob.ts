// Which slow edit is running in the editor, for the progress popup (components/EditProgress.tsx).
import type { AiOutfitRun } from './useAiOutfit';
import type { AiEnhanceRun } from './useAiEnhance';
import type { StudioLightRun } from './useStudioLight';
import type { FineMaskRun } from './useFineMask';
import type { PostureStatus } from './usePosture';

export type EditKind = 'enhance' | 'outfit' | 'outfitCloud' | 'background' | 'light' | 'posture';

export interface EditJob {
  kind: EditKind;
  /** Model download, the first time an on-device model is used. */
  download: { loaded: number; total: number } | null;
}

export interface EditRuns {
  outfit: AiOutfitRun;
  /** Where the picked outfit is made; null when it can't be made now (the panel says why). */
  outfitBy: 'cloud' | 'device' | null;
  background: FineMaskRun;
  light: StudioLightRun;
  enhance: AiEnhanceRun['status'];
  posture: PostureStatus;
}

/** About how long each edit takes, in seconds. Only paces the counter. */
export const EDIT_SECONDS: Record<EditKind, number> = { enhance: 45, outfit: 8, outfitCloud: 10, background: 5, light: 4, posture: 20 };

/** The edit to show, or null. AI enhance and posture come first: the others run again on their result. */
export function editJob({ outfit, outfitBy, background, light, enhance, posture }: EditRuns): EditJob | null {
  type Run = AiOutfitRun | FineMaskRun | StudioLightRun | PostureStatus;
  const busy = (r: Run) => r.status === 'loading' || r.status === 'working';
  const download = (r: Run) => (r.status === 'loading' ? { loaded: r.loaded, total: r.total } : null);
  if (enhance === 'working') return { kind: 'enhance', download: null };
  if (busy(posture)) return { kind: 'posture', download: download(posture) };
  if (outfitBy && busy(outfit)) return { kind: outfitBy === 'cloud' ? 'outfitCloud' : 'outfit', download: download(outfit) };
  if (busy(background)) return { kind: 'background', download: download(background) };
  if (busy(light)) return { kind: 'light', download: download(light) };
  return null;
}
