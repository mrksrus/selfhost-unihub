import { describe, expect, it } from 'vitest';
import { loadArticles } from '@/help/content';
import { searchHelp } from '@/help/search';

// Help's search over the real articles: what people type for "take back an
// email I sent" has to lead to that article, in both languages.
const top = async (language: 'en' | 'de', query: string, reader: 'user' | 'admin' = 'user') => {
  const found = searchHelp(await loadArticles(language), reader, query);
  return { ...found, ids: found.hits.map(hit => hit.article.id) };
};

describe('Help search', () => {
  it.each([
    ['en', 'stop sending'], ['en', 'recall'], ['en', 'unsend'], ['en', 'retract sent email'], ['en', 'recal'],
    ['de', 'E-Mail zurückholen'], ['de', 'senden abbrechen'], ['de', 'email zurükholen'], ['de', 'E-Mail zurueckholen'], ['de', 'EMAIL ZURUCKHOLEN'],
  ] as const)('%s "%s" finds how to stop a sent email first or second', async (language, query) => {
    const found = await top(language, query);
    expect(found.close).toBe(false);
    expect(found.ids.slice(0, 2)).toContain('mail-stop-sending');
  });

  it('finds a part of a German compound from four letters on, and shows the matching line', async () => {
    const found = await top('de', 'verzögerung');
    expect(found.ids).toContain('mail-stop-sending');
    expect(found.hits.find(hit => hit.article.id === 'mail-stop-sending')?.line).toMatch(/Sendeverzögerung/);
    expect(found.hits[0].line).not.toMatch(/\*\*|\]\(/);
  });

  it('needs every word; without such an article it gives the nearest as close matches, and nothing for nonsense', async () => {
    const all = await top('en', 'snooze');
    const mixed = await top('en', 'snooze xqzzy');
    expect(all.close).toBe(false);
    expect(mixed.close).toBe(true);
    expect(mixed.ids).toEqual(all.ids);
    expect(await top('en', 'xqzzy')).toMatchObject({ hits: [], close: false });
    expect(await top('en', '  ')).toMatchObject({ hits: [], close: false });
  });

  // Ctrl K offers only these: an article that merely holds the words somewhere is no answer to a search for an event or a person.
  it('marks the articles that are about the words, and a single letter is no beginning of a word', async () => {
    expect((await top('en', 'stop sending')).hits.find(hit => hit.article.id === 'mail-stop-sending')?.named).toBe(true);
    expect((await top('en', 'B Stand')).hits.filter(hit => hit.named)).toEqual([]);
    expect((await top('en', 'Planning Tuesday')).hits.filter(hit => hit.named)).toEqual([]);
  });

  it('lists an administrator\'s task after the articles written for the reader', async () => {
    const asUser = await top('en', 'password');
    const firstAdminOnly = asUser.hits.findIndex(hit => !hit.article.titles.user);
    expect(firstAdminOnly).toBeGreaterThan(0);
    expect(asUser.hits.slice(firstAdminOnly).every(hit => !hit.article.titles.user)).toBe(true);
    expect((await top('en', 'add user', 'admin')).ids[0]).toBe('admin-add-person');
  });
});
