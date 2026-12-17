import { useEffect, useState } from 'react';
import { t } from '../i18n';
import type { AppState } from '../state';
import type { Patch } from '../App';
import Notice from './Notice';
import {
  ENGINE_SETUP_URL,
  MODEL_HQ,
  engineCutOut,
  engineHealth,
  loadEngineSettings,
  saveEngineSettings,
  type EngineHealth,
  type EngineSettings,
} from '../lib/localEngine';

/**
 * Opt-in switch for the HivisionIDPhotos engine running on the user's own computer.
 * Off by default; nothing is sent anywhere unless the user turns it on and presses the button.
 */
export default function LocalEnginePanel({ state, set }: { state: AppState; set: (p: Patch) => void }) {
  const [cfg, setCfg] = useState<EngineSettings>(loadEngineSettings);
  const [health, setHealth] = useState<EngineHealth | null>(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const update = (patch: Partial<EngineSettings>) => {
    const next = { ...cfg, ...patch };
    setCfg(next);
    saveEngineSettings(next);
  };

  const check = async () => {
    setChecking(true);
    setHealth(await engineHealth(cfg.url));
    setChecking(false);
  };

  useEffect(() => {
    if (cfg.enabled) void check();
    else setHealth(null);
  }, [cfg.enabled, cfg.url]); // eslint-disable-line react-hooks/exhaustive-deps

  const hqInstalled = !!health?.models.includes(MODEL_HQ);

  async function run() {
    if (!state.photo) return;
    setBusy(true);
    setFailed(false);
    try {
      const mask = await engineCutOut(cfg.url, state.photo.src, cfg.hq && hqInstalled);
      set({ mask });
    } catch (e) {
      console.warn('Local engine failed', e);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="rounded-xl border border-line px-3 py-2" open={cfg.enabled}>
      <summary className="min-h-10 cursor-pointer py-2 text-sm font-semibold">{t.engineTitle}</summary>
      <div className="flex flex-col gap-3 pb-2">
        <label className="flex min-h-11 items-center justify-between gap-3 text-sm font-semibold">
          <span className="flex flex-col">
            {t.engineToggle}
            <span className="text-xs font-normal text-muted">{t.engineNote}</span>
          </span>
          <input id="engine-on" type="checkbox" role="switch" className="size-5 shrink-0" checked={cfg.enabled} onChange={(e) => update({ enabled: e.target.checked })} />
        </label>
        {cfg.enabled && (
          <>
            <p className="m-0 text-sm" role="status" aria-live="polite">
              {checking ? t.engineChecking : health?.ok ? t.engineConnected : t.engineMissing}{' '}
              {!checking && !health?.ok && (
                <>
                  <button className="font-semibold underline" onClick={check}>
                    {t.engineRetry}
                  </button>
                  {' · '}
                  <a className="font-semibold underline" href={ENGINE_SETUP_URL} target="_blank" rel="noreferrer">
                    {t.engineSetup}
                  </a>
                </>
              )}
            </p>
            <label className="flex min-h-11 items-center justify-between gap-3 text-sm">
              <span className="flex flex-col">
                {t.engineHq}
                <span className="text-xs text-muted">{health?.ok && !hqInstalled ? t.engineHqMissing : t.engineHqHelp}</span>
              </span>
              <input
                id="engine-hq"
                type="checkbox"
                role="switch"
                className="size-5 shrink-0"
                checked={cfg.hq}
                disabled={!health?.ok || !hqInstalled}
                onChange={(e) => update({ hq: e.target.checked })}
              />
            </label>
            <button className="btn-primary min-h-11 rounded-full" disabled={!health?.ok || busy || !state.photo} onClick={run}>
              {busy ? t.engineRunning : t.engineRun}
            </button>
            {failed && <Notice tone="warn">{t.engineFailed}</Notice>}
          </>
        )}
      </div>
    </details>
  );
}
