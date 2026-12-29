import { readdirSync, readFileSync } from 'node:fs';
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
// catalogue, the server's, and the Android and iPhone apps' strings.

// As a person reads it: no markup, an ordinary space where the app keeps a number with its unit.
const plain = (text: string) => text.replace(/<[^>]+>/g, '').replace(/\u00a0/g, ' ');
const texts = new Map<string, Set<string>>();
const add = (key: string, value: string | readonly string[]) => {
  // 'Text [context]' is the same English with another German.
  const name = plain(key.replace(/ \[[^\]]+\]$/, ''));
  const set = texts.get(name) ?? new Set<string>();
  for (const one of typeof value === 'string' ? [value] : value) if (one) set.add(plain(one));
  texts.set(name, set);
};
for (const [key, value] of page) {
  add(key, value);
  // A count's English plural stands only in the source; a regular one is the key with an s.
  if (typeof value !== 'string') add(`${key}s`, value);
}
for (const [key, value] of Object.entries(server as Record<string, string>)) add(key, value);
const strings = (file: string) => new Map([...readFileSync(`android/app/src/main/res/${file}/strings.xml`, 'utf8').matchAll(/<string name="(\w+)"[^>]*>([\s\S]*?)<\/string>/g)]
  .map(match => [match[1], match[2].replace(/\\'/g, "'").replace(/&amp;/g, '&')] as const));
const androidGerman = strings('values-de');
for (const [name, text] of strings('values')) add(text, androidGerman.get(name) ?? text);
const iphone = JSON.parse(readFileSync('ios/Strings/Localizable.xcstrings', 'utf8')) as { strings: Record<string, { localizations?: { de?: { stringUnit?: { value: string } } } }> };
for (const [key, entry] of Object.entries(iphone.strings)) add(key, entry.localizations?.de?.stringUnit?.value ?? key);

// A text with values ({name}, {0}, %1$s) matches as a pattern, when enough of it is fixed.
const VALUE = /\{\w+\}|%\d+\$[sd]/g;
const patterns = (list: Iterable<string>) => [...list].filter(text => text.search(VALUE) >= 0 && text.replace(VALUE, '').replace(/[^\p{L}\p{N}]/gu, '').length >= 4)
  .map(text => new RegExp(`^${text.split(VALUE).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+')}$`));
const known = { en: new Set(texts.keys()), de: new Set([...texts.values()].flatMap(set => [...set])) };
const shaped = { en: patterns(known.en), de: patterns(known.de) };
// One to three symbols, or one capital letter, name an icon or a key.
const SYMBOL = /^[^A-Za-zÄÖÜäöü]{1,3}$|^[A-Z]$/;
// A longer name may be the fixed part of a text ("Scheduled for" of "Scheduled for {when}"), a
// shorter one its beginning up to a dash or colon ("Download" of "Download — keep a local copy").
// "…" and <name> in it stand for what the app fills in.
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// One text a line: a plain look for the words over all of them first, as a pattern on every text took many seconds.
const lines = (list: Iterable<string>) => [...list].map(text => text.replace(/\n/g, ' ')).join('\n');
const all = { en: lines(known.en), de: lines(known.de) };
const partOf = (language: 'en' | 'de', name: string) => {
  const words = name.split(/…|<[^>]+>/).map(piece => piece.trim());
  if (!words.every(piece => all[language].includes(piece.replace(/[:.\s]+$/, '')))) return false;
  const pieces = words.map(escaped).join('.*');
  const long = name.replace(/…|<[^>]+>/g, '').replace(/[^\p{L}\p{N}]/gu, '').length >= 10;
  return new RegExp(long ? `(^|[^\\p{L}])${pieces}($|[^\\p{L}])` : `^${pieces.replace(/(\\?[:.*\s])+$/, '')}[^\\S\\n]*[–—:]`, 'mu').test(all[language]);
};
// German may give a name its case ending: "in den Entwürfen" for the folder "Entwürfe".
const bare = (name: string) => name.replace(/n$/, '');
const isText = (language: 'en' | 'de', name: string) => known[language].has(name) || (language === 'de' && known.de.has(bare(name))) || SYMBOL.test(name) || elsewhere.some(entry => entry.name === name)
  || shaped[language].some(pattern => pattern.test(name)) || partOf(language, name);

// A paragraph that is only bold is a sub-heading, not a control.
const controls = (raw: string) => [...new Set([...Object.values(parseArticle(raw).versions).join('\n').split('\n')
  .filter(line => !/^\s*\*\*[^*]+\*\*\s*$/.test(line)).join('\n').matchAll(/\*\*(.+?)\*\*/g)].map(match => match[1].replace(/\u00a0/g, ' ')))];

describe('control names in Help', () => {
  it.each(['en', 'de'] as const)('%s: every bold name is a text of the app', language => {
    const misses = Object.entries(language === 'en' ? english : german).flatMap(([file, raw]) =>
      controls(raw).filter(name => !isText(language, name)).map(name => `${file.replace(/^.*\//, `${language}/`)}: **${name}**`));
    expect(misses).toEqual([]);
  });

  it('the German article names a control as the German app does', () => {
    const misses = Object.entries(english).flatMap(([file, raw]) => {
      const twin = controls(german[file.replace('/en/', '/de/')] ?? '');
      // The German of the name, or of a longer text that begins with it ("Download" of "Download — keep a local copy").
      const longer = (name: string) => [...texts].filter(([key]) => key.startsWith(name) && /^[^\p{L}]/u.test(key.slice(name.length))).flatMap(([, set]) => [...set]);
      const inTwin = (text: string) => twin.some(bold => text === bold || text === bare(bold) || (text.startsWith(bold) && /^[^\p{L}]/u.test(text.slice(bold.length))));
      // A name the app does not translate (names-elsewhere.json) stands in the German article as it is.
      return controls(raw).filter(name => texts.get(name)?.size && !(twin.includes(name) && elsewhere.some(entry => entry.name === name)) && ![...texts.get(name)!].some(inTwin) && !longer(name).some(inTwin))
        .map(name => `${file.replace(/^.*\//, 'de/')}: **${name}** is "${[...texts.get(name)!].join('" or "')}" in the German app`);
    });
    expect(misses).toEqual([]);
  });

  // A spec sheet names a control in English and then in German, in one file.
  it('every bold name in a spec sheet is a text of the app', () => {
    const misses = readdirSync('docs/spec').filter(file => file !== 'README.md').flatMap(file =>
      [...new Set([...readFileSync(`docs/spec/${file}`, 'utf8').split('\n').filter(line => !/^\*\*[^*]+\*\*$/.test(line)).join('\n').matchAll(/\*\*(.+?)\*\*/g)].map(match => match[1].replace(/\u00a0/g, ' ')))]
        .filter(name => !/^[A-Z][a-z ]+:$/.test(name) && !isText('en', name) && !isText('de', name)).map(name => `${file}: **${name}**`));
    expect(misses).toEqual([]);
  });

  it('the list of names that are not texts of the app gives a reason for each, and every one is used', () => {
    const bold = new Set([...Object.values(english), ...Object.values(german)].flatMap(controls));
    expect(elsewhere.filter(entry => !entry.reason || !bold.has(entry.name))).toEqual([]);
  });
});
