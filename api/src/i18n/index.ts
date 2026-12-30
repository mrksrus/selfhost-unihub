import GERMAN from './de';

// The server's own sentences in the reader's language. The English text is
// the key: a sentence without values is looked up as it is; one with values
// is a Msg (msg`...`), looked up by its pattern with {0}, {1} ... for the
// values. Without a German entry the English stands.

type Lang = 'en' | 'de';
const LANGUAGES = ['en', 'de'] as const satisfies readonly Lang[];
const isLang = (value: unknown): value is Lang => value === 'en' || value === 'de';

const fill = (pattern: string, values: readonly unknown[]) =>
  pattern.replace(/\{(\d+)\}/g, (all, index: string) => Number(index) < values.length ? String(values[Number(index)]) : all);

/** A sentence with values. It prints and serialises as its English text, so a log line or a stored copy is never an object. */
class Msg {
  readonly pattern: string;
  readonly values: readonly unknown[];
  constructor(pattern: string, values: readonly unknown[]) { this.pattern = pattern; this.values = values; }
  toString() { return fill(this.pattern, this.values); }
  toJSON() { return this.toString(); }
}

/** msg`Password must be at least ${minimum} characters`: German finds it as "Password must be at least {0} characters". */
function msg(strings: TemplateStringsArray, ...values: unknown[]) {
  return new Msg(strings.reduce((pattern, part, index) => `${pattern}{${index - 1}}${part}`), values);
}

/** Marks a sentence for the catalogue check; returns it unchanged. */
const s = (text: string) => text;

// Without German yet ('') a sentence stays English.
const DE = new Map(Object.entries(GERMAN as Record<string, string>).filter(([, german]) => german !== ''));

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// A stored English sentence that was written with values (a worker's error,
// a policy's reason) finds its German through the pattern, the values kept as they came.
// The longest fixed text first, so the most specific sentence wins; one with fewer than two fixed words could fit a provider's own text and is left out.
const fixed = (key: string) => key.replace(/\{\d+\}/g, '');
const PATTERNS = [...DE.keys()].filter(key => /\{\d+\}/.test(key) && (fixed(key).match(/\p{L}{2,}/gu) ?? []).length >= 2).sort((a, b) => fixed(b).length - fixed(a).length).map(key => {
  const order: number[] = [];
  const source = key.split(/\{(\d+)\}/).map((part, index) => index % 2 ? (order.push(Number(part)), '(.+?)') : escape(part)).join('');
  return { key, order, pattern: new RegExp(`^${source}$`, 's') };
});

// A value that is itself a sentence (a Msg) is put into German too; a number grouped the English way (20,000) gets German points.
const germanValue = (value: unknown): unknown => value instanceof Msg ? tr('de', value)
  : typeof value === 'string' && /^\d{1,3}(,\d{3})+$/.test(value) ? value.replace(/,/g, '.') : value;

function tr(lang: Lang, text: string | Msg): string {
  if (text instanceof Msg) {
    const german = lang === 'de' ? DE.get(text.pattern) : undefined;
    return german === undefined ? text.toString() : fill(german, text.values.map(germanValue));
  }
  if (lang !== 'de' || typeof text !== 'string') return text;
  return DE.get(text) ?? text;
}

// A value inside a stored sentence that is a whole sentence itself ("The backup did not run: <why>.") is read in German
// too. Only a sentence: three words or more that end in a full stop, so a name that equals a catalogue text stays as it is.
// Several sentences (two reasons) stand on a line each, as nothing else tells where one ends.
const storedSentence = (value: string): string => value.includes('\n') ? value.split('\n').map(storedSentence).join('\n')
  : value.endsWith('.') && value.split(' ').length >= 3 ? DE.get(value) ?? byPattern(value) : value;

// Only stored sentences (a worker's error, a policy's reason) are matched by pattern:
// a pattern applied to any text would rewrite a provider's message that happens to fit.
function byPattern(text: string) {
  if (text.length > 1000) return text;
  for (const { key, order, pattern } of PATTERNS) {
    const match = pattern.exec(text);
    if (!match) continue;
    const values: string[] = [];
    order.forEach((index, group) => { values[index] = match[group + 1]; });
    return fill(DE.get(key)!, values.map(value => germanValue(storedSentence(value))));
  }
  return text;
}

/** A stored sentence that may be absent (a stored error column, a policy's reason). */
const trMaybe = (lang: Lang, text: string | Msg | null | undefined) => {
  if (text === null || text === undefined) return null;
  if (lang !== 'de' || text instanceof Msg || DE.has(text)) return tr(lang, text);
  return byPattern(text);
};

export { LANGUAGES, isLang, Msg, msg, s, tr, trMaybe };
export type { Lang };
