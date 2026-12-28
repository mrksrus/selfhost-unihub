import { afterEach, describe, expect, it, vi } from 'vitest';
import { isValidElement, type ReactElement } from 'react';

// The text layer: t, tc, tn, rich and the formats, in English and in German.
// The language is read when the module loads, so each case loads it afresh.
vi.mock('@/i18n/de', async () => ({
  dateLocale: (await import('date-fns/locale/de')).de,
  default: new Map<string, string | readonly [string, string]>([
    ['Send later', 'Später senden'],
    ['Delete {name}?', '{name} löschen?'],
    ['None [reminder]', 'Keine'],
    ['{count} message', ['{count} Nachricht', '{count} Nachrichten']],
    ['Read the <a>upgrade notes</a> first.', 'Lies zuerst die <a>Hinweise zum Update</a>.'],
  ]),
}));

async function load(language: 'en' | 'de' | null, device: readonly string[] = ['en-US']) {
  vi.resetModules();
  localStorage.clear();
  if (language) localStorage.setItem('unihub-language', language);
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(device);
  return { ...await import('@/i18n'), ...await import('@/i18n/format'), ...await import('@/i18n/rich') };
}
// What rich() renders, as text with each tag's chunk marked.
const textOf = (node: unknown): string => Array.isArray(node) ? node.map(textOf).join('')
  : isValidElement(node) ? textOf((node as ReactElement<{ children?: unknown }>).props.children) : node == null ? '' : String(node);

afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

describe('the page\'s language', () => {
  it('is the own choice, else the device\'s first English or German, else the installation\'s default, else English', async () => {
    const { resolveLanguage } = await load(null);
    expect(resolveLanguage('de', 'en', ['en-GB'])).toBe('de');
    expect(resolveLanguage(null, 'en', ['fr-FR', 'de-AT', 'en'])).toBe('de');
    expect(resolveLanguage(null, 'de', ['fr-FR'])).toBe('de');
    expect(resolveLanguage(null, null, ['fr-FR'])).toBe('en');
  });
});

describe('in English', () => {
  it('shows the English with its values and loads no German', async () => {
    const { t, tc, tn, rich, dateLocale, formatNumber, formatBytes, locale } = await load(null);
    expect(t('Send later')).toBe('Send later');
    expect(t('Delete {name}?', { name: 'Team' })).toBe('Delete Team?');
    expect(tc('reminder', 'None')).toBe('None');
    expect([tn('{count} message', '{count} messages', 1), tn('{count} message', '{count} messages', 0)]).toEqual(['1 message', '0 messages']);
    expect(textOf(rich('Read the <a>upgrade notes</a> first.', { a: text => `[${text}]` }))).toBe('Read the [upgrade notes] first.');
    expect(dateLocale).toBeUndefined();
    expect(locale).toBe('en-US');
    expect(formatNumber(1234.5)).toBe('1,234.5');
    expect([0, 512, 48230, 6 * 1024 ** 2, 18350080, 2.5 * 1024 ** 3].map(formatBytes)).toEqual(['0 B', '512 B', '47 KB', '6.0 MB', '17.5 MB', '2.50 GB']);
  });

  it('uses British style where the device has no English', async () => {
    const { locale, formatDate } = await load('en', ['fr-FR']);
    expect(locale).toBe('en-GB');
    expect(formatDate(new Date(Date.UTC(2026, 11, 23, 12)), { dateStyle: 'long', timeZone: 'UTC' })).toBe('23 December 2026');
  });
});

describe('in German', () => {
  it('finds the German by the English, keeps values, contexts and plural forms, and falls back to the English', async () => {
    const { t, tc, tn, language } = await load('de');
    expect(language).toBe('de');
    expect(document.documentElement.lang).toBe('de');
    expect(t('Send later')).toBe('Später senden');
    expect(t('Delete {name}?', { name: 'Team' })).toBe('Team löschen?');
    expect(t('No German for this yet')).toBe('No German for this yet');
    // A text that is the name of an object member finds nothing.
    expect(t('constructor')).toBe('constructor');
    expect(tc('reminder', 'None')).toBe('Keine');
    expect(tc('folder', 'None')).toBe('None');
    expect([1, 2, 0].map(count => tn('{count} message', '{count} messages', count))).toEqual(['1 Nachricht', '2 Nachrichten', '0 Nachrichten']);
  });

  it('keeps the tags of a rich sentence in their German place', async () => {
    const { rich } = await load('de');
    expect(textOf(rich('Read the <a>upgrade notes</a> first.', { a: text => `[${text}]` }))).toBe('Lies zuerst die [Hinweise zum Update].');
  });

  it('formats dates and numbers in German, in the device\'s German variant if it has one', async () => {
    const german = await load('de', ['en-US']);
    expect(german.locale).toBe('de-DE');
    expect(german.formatNumber(1234.5)).toBe('1.234,5');
    expect([48230, 18350080, 2.5 * 1024 ** 3].map(german.formatBytes)).toEqual(['47 KB', '17,5 MB', '2,50 GB']);
    expect([german.formatDayRange(new Date(2026, 5, 15), new Date(2026, 5, 21)), german.formatDayRange(new Date(2026, 8, 28), new Date(2026, 9, 4))]).toEqual(['15.–21. Juni', '28. Sept. – 4. Okt.']);
    expect(german.formatDate(new Date(Date.UTC(2026, 11, 23, 14, 30)), { dateStyle: 'medium', timeZone: 'UTC' })).toBe('23.12.2026');
    expect(german.formatTime(new Date(Date.UTC(2026, 11, 23, 14, 30)), { timeStyle: 'short', timeZone: 'UTC' })).toBe('14:30');
    expect(german.dateLocale?.code).toBe('de');
    expect((await load('de', ['de-AT', 'en'])).locale).toBe('de-AT');
  });
});
