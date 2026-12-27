import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import english from '@/help/articles-en';
import german from '@/help/articles-de';
import { SECTIONS, parseArticle, type Article } from '@/help/content';
import { ORDER } from '@/help/order';
import { LOOKS } from '@/help/pictures';
import { LINKED_ARTICLES } from '@/help/use-help';

// The articles as files: every link, picture and twin an article relies on
// exists. A list of misses names the article and what it lacks.

// German pictures fall back to English until they are recorded; add 'de' then.
const PICTURE_LANGUAGES = ['en', 'de'];

const read = (files: Record<string, string>) => Object.entries(files).map(([file, raw]) => ({ file: file.replace(/^.*\/(\w+\/[^/]+)$/, '$1'), article: parseArticle(raw) }));
const articles = { en: read(english), de: read(german) };
const versions = (article: Article) => Object.values(article.versions).join('\n');
const used = (article: Article, kind: 'help' | 'app' | 'img') => [...versions(article).matchAll(new RegExp(`\\]\\(${kind}:([^)\\s]+)\\)`, 'g'))].map(match => match[1]);

describe('Help articles', () => {
  it('have a complete front matter, and a version for every title', () => {
    const misses: string[] = [];
    for (const { file, article } of [...articles.en, ...articles.de]) {
      if (file.replace(/^\w+\/|\.md$/g, '') !== article.id) misses.push(`${file}: id "${article.id}" is not the file's name`);
      if (!(SECTIONS as readonly string[]).includes(article.section)) misses.push(`${file}: unknown section "${article.section}"`);
      if (!article.search) misses.push(`${file}: no search words`);
      if (!article.titles.user && !article.titles.admin) misses.push(`${file}: no title`);
      for (const reader of ['user', 'admin'] as const) if (article.titles[reader] && !article.versions[reader]) misses.push(`${file}: title-${reader} without a "## ${reader}" version`);
      if (article.versions.admin && !article.titles.admin) misses.push(`${file}: a "## admin" version without title-admin`);
    }
    expect(misses).toEqual([]);
  });

  it('each have one place in the reading order', () => {
    const ids = articles.en.map(({ article }) => article.id);
    expect(ORDER.filter((id, index) => ORDER.indexOf(id) !== index)).toEqual([]);
    expect({ unplaced: ids.filter(id => !ORDER.includes(id)), unknown: ORDER.filter(id => !ids.includes(id)) }).toEqual({ unplaced: [], unknown: [] });
  });

  it('each have one entry in the spec sheet of their section', () => {
    const entries = SECTIONS.flatMap(section => [...readFileSync(`docs/spec/${section}.md`, 'utf8').matchAll(/^## (.+)$/gm)].map(match => `${section}/${match[1]}`));
    expect(entries.sort()).toEqual(articles.en.map(({ article }) => `${article.section}/${article.id}`).sort());
  });

  it('exist in German with the same id, section and versions', () => {
    const shape = (list: typeof articles.en) => list.map(({ article }) => `${article.id} [${article.section}] ${Object.keys(article.versions).sort().join('+')} titles: ${Object.keys(article.titles).sort().join('+')}`).sort();
    expect(shape(articles.de)).toEqual(shape(articles.en));
  });

  it('link only to articles that exist and to routes of the app', () => {
    const routes = [...readFileSync('src/App.tsx', 'utf8').matchAll(/<Route path="([^"*]+)"/g)]
      .map(match => new RegExp(`^${match[1].replace(/\/:\w+\?/g, '(/[^/]+)?').replace(/:\w+/g, '[^/]+')}$`));
    const misses: string[] = [];
    for (const [language, list] of Object.entries(articles)) {
      const ids = new Set(list.map(({ article }) => article.id));
      for (const { file, article } of list) {
        for (const id of used(article, 'help')) if (!ids.has(id)) misses.push(`${file}: help:${id} is not a ${language} article`);
        for (const path of used(article, 'app')) if (!routes.some(route => route.test(path.split(/[?#]/)[0]))) misses.push(`${file}: app:${path} is not a route of the app`);
      }
    }
    expect(misses).toEqual([]);
  });

  it('exist for every "?" link of a screen', () => {
    const misses = Object.entries(articles).flatMap(([language, list]) => LINKED_ARTICLES.filter(id => !list.some(({ article }) => article.id === id)).map(id => `${language}/${id}.md is linked from a screen and does not exist`));
    expect(misses).toEqual([]);
  });

  it('have every picture in all ten looks, and no picture without an article', () => {
    const misses: string[] = [];
    for (const [language, list] of Object.entries(articles)) {
      const names = new Set(list.flatMap(({ article }) => used(article, 'img')));
      for (const { file, article } of list) {
        for (const name of used(article, 'img')) {
          // A picture a language does not have yet is the English one.
          const pictures = PICTURE_LANGUAGES.includes(language) ? __HELP_PICTURES__[language] : __HELP_PICTURES__[language]?.[name] ? __HELP_PICTURES__[language] : __HELP_PICTURES__.en;
          const missing = LOOKS.filter(look => !pictures?.[name]?.looks.includes(look));
          if (missing.length) misses.push(`${file}: img:${name} lacks ${missing.join(', ')}`);
        }
      }
      for (const name of Object.keys(__HELP_PICTURES__[language] ?? {})) if (!names.has(name)) misses.push(`public/help-pictures/${language}/${name}.*.webp: no ${language} article shows it`);
    }
    expect(misses).toEqual([]);
  });
});
