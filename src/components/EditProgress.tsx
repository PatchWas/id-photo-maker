import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { EDIT_SECONDS, type EditJob, type EditKind } from '../lib/editJob';
import ProcessingDialog from './ProcessingDialog';

/** Edits quicker than this show no popup, so it doesn't flash. */
const SHOW_AFTER_MS = 150;
/** Time for the counter to reach 100%, as after an upload. */
const FINISH_MS = 450;

const HINT: Record<EditKind, () => string> = {
  enhance: () => t.aiEnhanceWorking,
  outfit: () => t.outfitAiWorking,
  outfitCloud: () => t.outfitCloudWorking,
  background: () => t.bgWorking,
  light: () => t.lightWorking,
  posture: () => t.postureWorking,
};

/** The progress popup with the magic wand, for the slow edits in the editor. `succeeded` tells if an edit that just ended worked. */
export default function EditProgress({ job, succeeded, onCancel }: { job: EditJob | null; succeeded: (k: EditKind) => boolean; onCancel: (k: EditKind) => void }) {
  const [phase, setPhase] = useState<'hidden' | 'running' | 'finishing'>('hidden');
  const last = useRef<EditJob | null>(job);
  if (job) last.current = job;
  const kind = job?.kind ?? null;

  useEffect(() => {
    if (kind) {
      if (phase !== 'hidden') {
        setPhase('running'); // one edit straight after another
        return;
      }
      const id = setTimeout(() => setPhase('running'), SHOW_AFTER_MS);
      return () => clearTimeout(id);
    }
    if (phase === 'hidden' || !last.current || !succeeded(last.current.kind)) {
      setPhase('hidden');
      return;
    }
    setPhase('finishing');
    const id = setTimeout(() => setPhase('hidden'), FINISH_MS);
    return () => clearTimeout(id);
  }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = last.current;
  if (phase === 'hidden' || !shown) return null;
  const { download } = shown;
  // a first-time download fills the first half
  const target = phase === 'finishing' ? 1 : download?.total ? (0.5 * download.loaded) / download.total : 0;
  return (
    <ProcessingDialog
      key={shown.kind}
      art="wand"
      target={target}
      seconds={EDIT_SECONDS[shown.kind]}
      hint={HINT[shown.kind]()}
      download={download}
      downloadHint={shown.kind === 'light' ? t.lightLoading : shown.kind === 'background' ? t.bgLoading : shown.kind === 'posture' ? t.postureLoading : t.outfitAiLoading}
      onCancel={() => onCancel(shown.kind)}
    />
  );
}
