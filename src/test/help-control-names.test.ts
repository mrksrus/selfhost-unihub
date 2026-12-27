import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import english from '@/help/articles-en';
import german from '@/help/articles-de';
import { parseArticle } from '@/help/content';
import page from '@/i18n/de';
import server from '../../api/src/i18n/de';
import elsewhere from '@/help/content/names-elsewhere.json';

// Every **bold** in an article is a text of the app in that language, so a
// renamed button fails here until its article follows (docs/HELP.md). The
// English text is the catalogue's key, the German its value: the page's
// catalogue, the server's and the Android app's strings.

const texts = new Map<string, Set<string>>();
const add = (key: string, value: string | readonly string[]) => {
  // 'Text [context]' is the same English with another German.
  const name = key.replace(/ \[[^\]]+\]$/, '');
  const set = texts.get(name) ?? new Set<string>();
  for (const one of typeof value === 'string' ? [value] : value) if (one) set.add(one);
  texts.set(name, set);
};
for (const [key, value] of page) add(key, value);
for (const [key, value] of Object.entries(server as Record<string, string>)) add(key, value);
const strings = (file: string) => new Map([...readFileSync(`android/app/src/main/res/${file}/strings.xml`, 'utf8').matchAll(/<string name="(\w+)"[^>]*>([\s\S]*?)<\/string>/g)]
  .map(match => [match[1], match[2].replace(/\\'/g, "'").replace(/&amp;/g, '&')] as const));
const androidGerman = strings('values-de');
for (const [name, text] of strings('values')) add(text, androidGerman.get(name) ?? text);

// A text with values ({name}, {0}, %1$s) matches as a pattern, when enough of it is fixed.
const VALUE = /\{\w+\}|%\d+\$[sd]/g;
const patterns = (list: Iterable<string>) => [...list].filter(text => text.search(VALUE) >= 0 && text.replace(VALUE, '').replace(/[^\p{L}\p{N}]/gu, '').length >= 4)
  .map(text => new RegExp(`^${text.split(VALUE).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+')}$`));
const known = { en: new Set(texts.keys()), de: new Set([...texts.values()].flatMap(set => [...set])) };
const shaped = { en: patterns(known.en), de: patterns(known.de) };
// One to three symbols, or one capital letter, name an icon or a key.
const SYMBOL = /^[^A-Za-zÄÖÜäöü]{1,3}$|^[A-Z]$/;
const isText = (language: 'en' | 'de', name: string) => known[language].has(name) || SYMBOL.test(name) || elsewhere.some(entry => entry.name === name) || shaped[language].some(pattern => pattern.test(name));

// A paragraph that is only bold is a sub-heading, not a control.
const controls = (raw: string) => [...new Set([...Object.values(parseArticle(raw).versions).join('\n').split('\n')
  .filter(line => !/^\s*\*\*[^*]+\*\*\s*$/.test(line)).join('\n').matchAll(/\*\*(.+?)\*\*/g)].map(match => match[1]))];

describe('control names in Help', () => {
  it.each(['en', 'de'] as const)('%s: every bold name is a text of the app', language => {
    const misses = Object.entries(language === 'en' ? english : german).flatMap(([file, raw]) =>
      controls(raw).filter(name => !isText(language, name)).map(name => `${file.replace(/^.*\//, `${language}/`)}: **${name}**`));
    expect(misses).toEqual([]);
  });

  it('the German article names a control as the German app does', () => {
    const misses = Object.entries(english).flatMap(([file, raw]) => {
      const twin = new Set(controls(german[file.replace('/en/', '/de/')] ?? ''));
      return controls(raw).filter(name => texts.get(name)?.size && ![...texts.get(name)!].some(text => twin.has(text)))
        .map(name => `${file.replace(/^.*\//, 'de/')}: **${name}** is "${[...texts.get(name)!].join('" or "')}" in the German app`);
    });
    expect(misses).toEqual([]);
  });

  it('the list of names from other vendors\' pages gives a reason for each, and every one is used', () => {
    const bold = new Set([...Object.values(english), ...Object.values(german)].flatMap(controls));
    expect(elsewhere.filter(entry => !entry.reason || !bold.has(entry.name))).toEqual([]);
  });
});
