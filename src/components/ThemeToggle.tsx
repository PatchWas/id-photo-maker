import { useEffect, useState } from 'react';
import { t } from '../i18n';
import { apply, nextPref, readPref, savePref, STORAGE_KEY, watchSystem, type ThemePref } from '../lib/theme';

/** Shared theme state: one source of truth even if several toggles are on screen. */
const listeners = new Set<(p: ThemePref) => void>();
let current: ThemePref = typeof window === 'undefined' ? 'system' : readPref();

function setPref(p: ThemePref) {
  current = p;
  savePref(p);
  apply(p);
  listeners.forEach((l) => l(p));
}

/** Follow the OS setting while "System" is chosen, and choices made in other tabs. */
export function useThemeSync() {
  useEffect(() => {
    apply(current);
    const stopSystem = watchSystem(() => current === 'system' && apply('system'));
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === STORAGE_KEY) {
        current = readPref();
        apply(current);
        listeners.forEach((l) => l(current));
      }
    };
    addEventListener('storage', onStorage);
    return () => {
      stopSystem();
      removeEventListener('storage', onStorage);
    };
  }, []);
}

const label = (p: ThemePref) => (p === 'light' ? t.themeLight : p === 'dark' ? t.themeDark : t.themeSystem);

/** Round icon button that cycles System → Light → Dark. The icon shows the current choice. */
export default function ThemeToggle({ className = '' }: { className?: string }) {
  const [pref, setLocal] = useState<ThemePref>(current);
  useEffect(() => {
    listeners.add(setLocal);
    return () => void listeners.delete(setLocal);
  }, []);
  const next = nextPref(pref);
  const text = t.themeToggleLabel(label(pref), label(next));
  return (
    <button type="button" className={`inline-flex shrink-0 items-center justify-center rounded-full text-ink ${className}`} onClick={() => setPref(next)} aria-label={text} title={text}>
      {pref === 'light' ? <SunIcon /> : pref === 'dark' ? <MoonIcon /> : <SystemIcon />}
    </button>
  );
}

const svg = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

function SunIcon() {
  return (
    <svg {...svg}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  );
}
function MoonIcon() {
  return (
    <svg {...svg}>
      <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" />
    </svg>
  );
}
function SystemIcon() {
  return (
    <svg {...svg}>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
      <path d="M12 7a3 3 0 0 0 0 6z" fill="currentColor" stroke="none" />
    </svg>
  );
}
