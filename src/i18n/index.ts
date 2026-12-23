// The page's text layer. The English text is the key: t('Send later') gives
// the German from the catalogue (src/i18n/de) or, without an entry, the
// English. The first argument is always a literal, so the catalogue check
// can collect it; a sentence with values is one text: t('Delete {name}?', { name }).
//
// The language is fixed for the page's life: it is read here, before any
// other module runs (a German page waits for its catalogue with a top-level
// await), so t() works in tables built when a module loads. Changing it
// reloads the page (setLanguage).

import { texts, type Entry } from './texts';

export type Language = 'en' | 'de';
export const isLanguage = (value: unknown): value is Language => value === 'en' || value === 'de';

// The signed-in person's own choice, removed with 'auto' and at sign-out;
// and the installation's default as the server last told it.
export const OWN_LANGUAGE_KEY = 'unihub-language';
export const DEFAULT_LANGUAGE_KEY = 'unihub-language-default';

function stored(key: string): Language | null {
  try { const value = localStorage.getItem(key); return isLanguage(value) ? value : null; } catch { return null; }
}
function store(key: string, value: Language | null) {
  try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch { /* Storage may be disabled. */ }
}
const deviceLanguages = () => typeof navigator === 'undefined' ? [] : navigator.languages?.length ? navigator.languages : [navigator.language];

/**
 * The page's language: the person's own choice, else the device's (the first
 * of its languages that is English or German), else the installation's
 * default, else English. public/start-init.js applies the same rule.
 */
export function resolveLanguage(own: Language | null, fallback: Language | null, languages: readonly string[] = deviceLanguages()): Language {
  const device = languages.map(tag => String(tag).split('-')[0].toLowerCase()).find(isLanguage);
  return own ?? device ?? fallback ?? 'en';
}

export const language: Language = resolveLanguage(stored(OWN_LANGUAGE_KEY), stored(DEFAULT_LANGUAGE_KEY));
if (typeof document !== 'undefined') document.documentElement.lang = language;

// English loads nothing and waits for nothing; German waits for its chunk.
const german = language === 'de' ? await import('./de') : null;
const catalogue: ReadonlyMap<string, Entry> = german?.default ?? new Map();
/** date-fns' locale for the page's language; undefined is date-fns' own English. */
export const dateLocale = german?.dateLocale;

/**
 * A change of the person's own choice or of the installation's default.
 * The page reloads when that changes its language, and only then, so it
 * cannot loop: after the reload the stored values give the same language.
 * `reload: false` stores the value for the next start without reloading.
 */
export function setLanguage(change: { own?: Language | null; fallback?: Language }, { reload = true }: { reload?: boolean } = {}) {
  if (change.own !== undefined) store(OWN_LANGUAGE_KEY, change.own);
  if (change.fallback !== undefined) store(DEFAULT_LANGUAGE_KEY, change.fallback);
  const next = resolveLanguage(stored(OWN_LANGUAGE_KEY), stored(DEFAULT_LANGUAGE_KEY));
  if (reload && next !== language) window.location.reload();
  return next;
}

const answered = new Set<string>();
/**
 * What a server answer at the page's start says: the person's own choice
 * (GET /api/start, null signed out) or the installation's default
 * (GET /api/auth/signup-mode). The first answer of each kind may reload the
 * page; a later one only stores the value, so an open page never changes
 * under the person's hands: it changes at its next start.
 */
export function languageAnswered(source: 'start' | 'signup-mode', change: { own?: Language | 'auto' | null; fallback?: Language }) {
  const first = !answered.has(source);
  answered.add(source);
  const own = change.own === undefined ? undefined : isLanguage(change.own) ? change.own : null;
  return setLanguage({ fallback: change.fallback, own }, { reload: first });
}

export const { t, tc, tn, lower } = texts(language, catalogue);
