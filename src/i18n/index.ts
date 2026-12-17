import { en, type Strings } from './en';
import { th } from './th';

export type Lang = 'th' | 'en';
const locales: Record<Lang, Strings> = { th, en };
const KEY = 'idp.lang';

function initial(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'th' || saved === 'en') return saved;
  } catch {
    /* storage unavailable */
  }
  return 'th'; // Thai is the default language
}

/** Current language. ES module live bindings: importers see the new value after setLang(). */
export let lang: Lang = initial();
export let t: Strings = locales[lang];

if (typeof document !== 'undefined') document.documentElement.lang = lang;

export function setLang(l: Lang) {
  lang = l;
  t = locales[l];
  document.documentElement.lang = l;
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* ignore */
  }
}
