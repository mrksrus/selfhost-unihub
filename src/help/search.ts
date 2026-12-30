import { RELATED, textFor, titleFor, writtenFor, type Article, type Reader } from './content';

// Help's search, in the page: nothing is sent anywhere. Every word of the
// query has to match an article; when none does, the best partial matches
// are returned as close matches (docs/HELP.md).

/** Lower case, ä = ae = a (ö, ü alike), ß = ss, accents dropped. */
export const fold = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/([aou])e/g, '$1');
// "E-Mail" is one word, so "email" finds it.
const words = (text: string) => fold(text).replace(/\b([a-z])-(?=[a-z])/g, '$1').split(/[^a-z0-9]+/).filter(Boolean);

/** At most one letter wrong: changed, missing, extra, or two swapped. */
function near(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const rest = (skipA: number, skipB: number) => a.slice(i + skipA) === b.slice(i + skipB);
  return rest(1, 1) || rest(1, 0) || rest(0, 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(2, 2));
}

/** How well a word of the query fits a word of an article: the word, its beginning, a part of it (German compounds), one wrong letter; 0 for none. */
function fit(query: string, word: string) {
  if (word === query) return 4;
  // A single letter is no beginning: it would fit a word of nearly every article.
  if (query.length >= 2 && word.startsWith(query)) return 3;
  if (query.length >= 4 && word.includes(query)) return 2;
  // A typo is looked for in the word's beginning (the whole word when it is no longer), not in its first letter,
  // and counts little: a misspelt word must not outrank one that was found as typed.
  if (query.length >= 5 && word[0] === query[0] && [0, 1, -1].some(more => near(query, word.slice(0, query.length + more)))) return 0.5;
  return 0;
}

const WEIGHTS = { title: 10, search: 8, heading: 3, text: 1 };
/** A line of an article as plain words. */
export const plainLine = (line: string) => line.replace(/^(#{3} |\d+\. |- )/, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|`/g, '').trim();
const isHeading = (line: string) => /^### |^\*\*[^*]+\*\*$/.test(line.trim());

interface Entry { article: Article; title: string; written: boolean; fields: [string[], number][]; lines: string[] }

function entry(article: Article, reader: Reader): Entry {
  const title = titleFor(article, reader);
  const lines = textFor(article, reader).split('\n').filter(line => line.trim() && !line.startsWith('![') && !RELATED.test(line.trim()));
  const unique = (list: string[]) => [...new Set(list)];
  return {
    article, title, written: writtenFor(article, reader), lines,
    fields: [
      [words(title), WEIGHTS.title],
      [unique(words(article.search)), WEIGHTS.search],
      [unique(words(lines.filter(isHeading).join(' '))), WEIGHTS.heading],
      [unique(words(lines.map(plainLine).join(' '))), WEIGHTS.text],
    ],
  };
}

const indexes = new WeakMap<Article[], Partial<Record<Reader, Entry[]>>>();
function indexOf(articles: Article[], reader: Reader) {
  let byReader = indexes.get(articles);
  if (!byReader) indexes.set(articles, byReader = {});
  return byReader[reader] ??= articles.map(article => entry(article, reader));
}

export interface HelpHit { article: Article; title: string; line: string; /** Every word is in the title, the search words or a heading, not only somewhere in the text. */ named: boolean }
export interface HelpResults { hits: HelpHit[]; /** Not every word matched: these are the nearest articles. */ close: boolean }

/** The articles for a query, best first, each with the line of its text that matches most of it. */
export function searchHelp(articles: Article[], reader: Reader, query: string, limit = 30): HelpResults {
  // The first words are enough: a pasted page would be matched word by word on every keystroke.
  const asked = [...new Set(words(query))].slice(0, 10);
  if (!asked.length) return { hits: [], close: false };
  const scored = indexOf(articles, reader).map(item => {
    let score = 0, matched = 0, named = 0;
    for (const word of asked) {
      let best = 0, inName = false;
      for (const [list, weight] of item.fields) for (const candidate of list) {
        const value = fit(word, candidate) * weight;
        if (value && weight > WEIGHTS.text) inName = true;
        best = Math.max(best, value);
      }
      if (best) matched++;
      if (inName) named++;
      score += best;
    }
    return { item, score, matched, named: named === asked.length };
  }).filter(result => result.matched);
  const full = scored.filter(result => result.matched === asked.length);
  // An article that is not written for this reader (an administrator's task under User) comes after those that are.
  const ranked = (full.length ? full : scored).sort((a, b) => b.matched - a.matched || Number(b.item.written) - Number(a.item.written) || b.score - a.score);
  return {
    close: !full.length && scored.length > 0,
    hits: ranked.slice(0, limit).map(({ item, named }) => {
      let line = '', most = 0;
      for (const candidate of item.lines) {
        const has = words(plainLine(candidate));
        const count = asked.filter(word => has.some(found => fit(word, found))).length;
        if (count > most) { most = count; line = candidate; }
      }
      // A match in the title or the search words alone: the article's first line says what it is about.
      return { article: item.article, title: item.title, named, line: plainLine(line || item.lines.find(candidate => !isHeading(candidate)) || '') };
    }),
  };
}
