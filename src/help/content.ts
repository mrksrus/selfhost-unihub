import type { Language } from '@/i18n';

// Help's articles: src/help/content/<lang>/<id>.md, one topic per file with a
// `## user` and a `## admin` version (docs/HELP.md). Each language is one
// chunk, loaded when Help or the search first needs it.

export type Reader = 'user' | 'admin';
export const other = (reader: Reader): Reader => reader === 'user' ? 'admin' : 'user';

/** The sections in the order the page lists them. */
export const SECTIONS = ['start', 'mail', 'contacts', 'calendar', 'todo', 'groups', 'chat', 'media', 'account', 'apps', 'admin'] as const;
/** The tour, shown above the sections once it is written. */
export const TOUR_ID = 'start-what-can-i-do';

export interface Article {
  id: string;
  section: string;
  /** An article without a title for a reader is not written for them: an administrator's task has no User title. */
  titles: Partial<Record<Reader, string>>;
  /** Words people search for that the text does not hold. */
  search: string;
  versions: Partial<Record<Reader, string>>;
}

export function parseArticle(raw: string): Article {
  const [, head = '', body = ''] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw) ?? [];
  const meta: Record<string, string> = {};
  for (const line of head.split('\n')) {
    const at = line.indexOf(':');
    if (at > 0) meta[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  // split() with one capture group: the version names stand at the odd places, each before its text.
  const parts = body.split(/^## (user|admin)[ \t]*$/m);
  const versions: Article['versions'] = {};
  for (let index = 1; index < parts.length; index += 2) versions[parts[index] as Reader] = parts[index + 1].trim();
  const titles: Article['titles'] = {};
  if (meta['title-user']) titles.user = meta['title-user'];
  if (meta['title-admin']) titles.admin = meta['title-admin'];
  return { id: meta.id ?? '', section: meta.section ?? '', titles, search: meta.search ?? '', versions };
}

const chunks: Record<Language, () => Promise<{ default: Record<string, string> }>> = {
  en: () => import('./articles-en'),
  de: () => import('./articles-de'),
};
const loaded = new Map<Language, Promise<Article[]>>();

/** A language's articles, by file name. */
export function loadArticles(language: Language): Promise<Article[]> {
  let articles = loaded.get(language);
  if (!articles) {
    articles = Promise.all([chunks[language](), import('./order')]).then(([chunk, { ORDER }]) => {
      const place = new Map(ORDER.map((id, index) => [id, index]));
      // In reading order (order.ts); an article without a place comes last, by its id.
      return Object.keys(chunk.default).sort().map(file => parseArticle(chunk.default[file]))
        .sort((one, two) => (place.get(one.id) ?? ORDER.length) - (place.get(two.id) ?? ORDER.length));
    });
    // A chunk that did not arrive (offline) is asked for again next time.
    articles.catch(() => loaded.delete(language));
    loaded.set(language, articles);
  }
  return articles;
}

/** The title a reader sees: their own, else the other reader's. */
export const titleFor = (article: Article, reader: Reader) => article.titles[reader] ?? article.titles[other(reader)] ?? article.id;
/** The text a reader sees: their version, else the other one. */
export const textFor = (article: Article, reader: Reader) => article.versions[reader] ?? article.versions[other(reader)] ?? '';
/** Whether the article is written for this reader, and so stands in their list. */
export const writtenFor = (article: Article, reader: Reader) => !!article.titles[reader] && !!article.versions[reader];

/** The last line of a version: a short label and links to other articles, "Related: [Title](help:id) · [Title](help:id)". */
export const RELATED = /^([^[\]:*#]{1,40}):\s*((?:\[[^\]]+\]\(help:[\w-]+\)(?:\s*·\s*)?)+)$/;
