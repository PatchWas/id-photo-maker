// Light / dark theme.
// index.html runs a tiny blocking script before first paint that sets <html data-theme="light|dark">
// from the saved choice (or the OS setting), so the page never flashes the wrong colours.
// This module keeps that attribute in sync afterwards. Keep STORAGE_KEY and the resolve rules
// in step with the script in index.html.

export type ThemePref = 'system' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

export const STORAGE_KEY = 'idp.theme';
const ORDER: ThemePref[] = ['system', 'light', 'dark'];

const media = () => (typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null);

export function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch {
    /* storage unavailable (private mode, sandbox) */
  }
  return 'system';
}

export function resolve(pref: ThemePref): Theme {
  if (pref !== 'system') return pref;
  return media()?.matches ? 'dark' : 'light';
}

/** Put the resolved theme on <html> and update the mobile browser bar colour. */
export function apply(pref: ThemePref) {
  const theme = resolve(pref);
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.themePref = pref;
  root.style.colorScheme = theme;
  // Read the page colour from the CSS token so the palette stays in one place (index.css).
  const bg = getComputedStyle(root).getPropertyValue('--color-bg').trim();
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta && bg) meta.content = bg;
}

export function savePref(pref: ThemePref) {
  try {
    if (pref === 'system') localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, pref);
  } catch {
    /* not saved; still applied for this visit */
  }
}

export const nextPref = (pref: ThemePref): ThemePref => ORDER[(ORDER.indexOf(pref) + 1) % ORDER.length];

/** Call `onChange` when the OS switches light/dark. Returns an unsubscribe function. */
export function watchSystem(onChange: () => void): () => void {
  const m = media();
  if (!m) return () => {};
  m.addEventListener('change', onChange);
  return () => m.removeEventListener('change', onChange);
}
