// t, tc and tn over one catalogue: the page's (index.ts) and the recording
// service worker's (worker.ts).

export type Entry = string | readonly [string, string];

// The names inside braces of a text: 'Delete {name}?' needs { name }.
type Names<T extends string> = T extends `${string}{${infer Name}}${infer Rest}` ? Name | Names<Rest> : never;
type Values<T extends string> = [Names<T>] extends [never] ? [] : [values: Record<Names<T>, string | number>];

const fill = (text: string, values?: Record<string, string | number>) =>
  values ? text.replace(/\{(\w+)\}/g, (all, name: string) => Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : all) : text;

export function texts(language: string, catalogue: ReadonlyMap<string, Entry>) {
  // '' is a text without German yet: the English stands.
  const lookup = (key: string) => { const entry = catalogue.get(key); return typeof entry === 'string' && entry ? entry : undefined; };
  const plurals = new Intl.PluralRules(language);

  /** A text in the page's language. */
  function t<T extends string>(text: T, ...[values]: Values<T>): string {
    return fill(lookup(text) ?? text, values);
  }
  /** The same English with another German, told apart by a context: its entry is 'None [reminder]'. */
  function tc<T extends string>(context: string, text: T, ...[values]: Values<T>): string {
    return fill(lookup(`${text} [${context}]`) ?? text, values);
  }
  /** A count's text: tn('{count} message', '{count} messages', count). Its German entry, keyed by the first form, is [one, other]. */
  function tn<O extends string, M extends string>(one: O, other: M, count: number, values?: Omit<Record<Names<O> | Names<M>, string | number>, 'count'>): string {
    const entry = catalogue.get(one);
    const [singular, many] = Array.isArray(entry) && entry.every(Boolean) ? entry : [one, other];
    return fill(plurals.select(count) === 'one' ? singular : many, { ...values, count });
  }
  /** A label inside a sentence: English lower-cases it, German keeps its capital, which a noun needs. */
  const lower = (text: string) => language === 'en' ? text.toLowerCase() : text;
  return { t, tc, tn, lower };
}
