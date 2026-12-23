// The page's text layer. The English text is the key: t('Send later') gives
// the German from the catalogue (src/i18n/de) or, without an entry, the
// English. The first argument is always a literal, so the catalogue check
// can collect it; a sentence with values is one text: t('Delete {name}?', { name }).
//
// The language is fixed for the page's life: it is read here, before any
// other module runs (a German page waits for its catalogue with a top-level
// await), so t() works in tables built when a module loads. Changing it
// reloads the page (setLanguage).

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

type Entry = string | readonly [string, string];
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

// The names inside braces of a text: 'Delete {name}?' needs { name }.
type Names<T extends string> = T extends `${string}{${infer Name}}${infer Rest}` ? Name | Names<Rest> : never;
type Values<T extends string> = [Names<T>] extends [never] ? [] : [values: Record<Names<T>, string | number>];

const fill = (text: string, values?: Record<string, string | number>) =>
  values ? text.replace(/\{(\w+)\}/g, (all, name: string) => Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : all) : text;
// '' is a text without German yet: the English stands.
const lookup = (key: string) => { const entry = catalogue.get(key); return typeof entry === 'string' && entry ? entry : undefined; };

/** A text in the page's language. */
export function t<T extends string>(text: T, ...[values]: Values<T>): string {
  return fill(lookup(text) ?? text, values);
}

/** The same English with another German, told apart by a context: its entry is 'None [reminder]'. */
export function tc<T extends string>(context: string, text: T, ...[values]: Values<T>): string {
  return fill(lookup(`${text} [${context}]`) ?? text, values);
}

const plurals = new Intl.PluralRules(language);
/** A count's text: tn('{count} message', '{count} messages', count). Its German entry, keyed by the first form, is [one, other]. */
export function tn<O extends string, M extends string>(one: O, other: M, count: number, values?: Omit<Record<Names<O> | Names<M>, string | number>, 'count'>): string {
  const entry = catalogue.get(one);
  const [singular, many] = Array.isArray(entry) && entry.every(Boolean) ? entry : [one, other];
  return fill(plurals.select(count) === 'one' ? singular : many, { ...values, count });
}
