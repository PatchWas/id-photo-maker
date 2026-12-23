import { useEffect, useState } from 'react';
import { t } from '../i18n';
import { lens } from '../lib/liquidGlass';
import { apply, readPref, resolve, savePref, STORAGE_KEY, watchSystem, type ThemePref } from '../lib/theme';

/** Shared theme state: one source of truth even if several toggles are on screen. */
const listeners = new Set<() => void>();
let current: ThemePref = typeof window === 'undefined' ? 'system' : readPref();
const notify = () => listeners.forEach((l) => l());

function setPref(p: ThemePref) {
  current = p;
  savePref(p);
  apply(p);
  notify();
}

/** Follow the OS setting until the user picks a theme, and choices made in other tabs. */
export function useThemeSync() {
  useEffect(() => {
    apply(current);
    const stopSystem = watchSystem(() => {
      if (current === 'system') {
        apply('system');
        notify();
      }
    });
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === STORAGE_KEY) {
        current = readPref();
        apply(current);
        notify();
      }
    };
    addEventListener('storage', onStorage);
    return () => {
      stopSystem();
      removeEventListener('storage', onStorage);
    };
  }, []);
}

/** Round sun/moon button: a moon in light mode (tap for dark), a sun in dark mode (tap for light). */
export default function ThemeToggle({ className = '' }: { className?: string }) {
  const [theme, setTheme] = useState(() => resolve(current));
  useEffect(() => {
    const l = () => setTheme(resolve(current));
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  const dark = theme === 'dark';
  const text = dark ? t.themeToLight : t.themeToDark;
  return (
    <button ref={lens} type="button" className={`glass inline-flex shrink-0 items-center justify-center rounded-full text-ink ${className}`} onClick={() => setPref(dark ? 'light' : 'dark')} aria-label={text} title={text}>
      {dark ? <SunIcon /> : <MoonIcon />}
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
