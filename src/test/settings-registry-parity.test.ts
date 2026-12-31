import { describe, expect, it } from 'vitest';
import { SETTINGS, type Entry } from '../../api/src/services/settings-registry';
import { settingWords } from '@/components/settings/setting-words';
import { activityWords, type ActivityEntry } from '@/lib/activity-api';
import { DEFAULT_CALENDAR_SETTINGS, DEFAULT_MAIL_ACCOUNT_SETTINGS, DEFAULT_USER_SETTINGS } from '@/lib/settings-api';
import { DEFAULT_DEVICE_SETTINGS } from '@/lib/settings-defaults';

// The page shows these until the account's settings load (and offline); a
// mismatch would show one value and then jump to another.
describe('settings registry parity', () => {
  it('the frontend defaults are the registry defaults, key for key', () => {
    const defaults = (scope: Record<string, { default: unknown }>) => Object.fromEntries(Object.entries(scope).map(([key, entry]) => [key, entry.default]));
    expect(DEFAULT_USER_SETTINGS).toEqual(defaults(SETTINGS.user));
    expect(DEFAULT_MAIL_ACCOUNT_SETTINGS).toEqual(defaults(SETTINGS.mail_account));
    expect(DEFAULT_CALENDAR_SETTINGS).toEqual(defaults(SETTINGS.calendar));
    expect(DEFAULT_DEVICE_SETTINGS).toEqual(defaults(SETTINGS.device));
  });

  it('every setting and each value the Activity log may hold has a word', () => {
    const missing = Object.entries<Record<string, Entry>>(SETTINGS).flatMap(([scope, entries]) => Object.entries(entries).flatMap(([key, { kind }]) => {
      const words = settingWords(scope, key);
      const values: readonly unknown[] = kind.type === 'enum' ? kind.values : kind.type === 'integer' ? [...kind.values ?? [kind.min, kind.max], ...kind.nullable ? [null] : []] : [];
      return [...words.label === key ? [`${scope}.${key}`] : [], ...values.filter(value => !words.value(value)).map(value => `${scope}.${key}: ${value}`)];
    }));
    expect(missing).toEqual([]);
  });

  it('a changed setting reads as its page does; one no page knows stays as stored', () => {
    const entry = (item_type: string, values: Record<string, unknown>) => ({ module: 'settings', action: 'changed', item_type, item_count: 1, details: { keys: Object.keys(values), values } }) as unknown as ActivityEntry;
    expect(activityWords(entry('device', { app_lock_relock_after: ['60', '0'] })))
      .toBe('Changed the settings of a device · App lock › Ask again: Every time UniHub opens (was After 1 minute in the background)');
    expect(activityWords(entry('user', { default_event_reminder: [0, null], 'modules.mail.enabled': [true, false] })))
      .toBe('Changed settings · Reminder for new events: No reminder (was At event time) · Modules › Mail: off (was on)');
    expect(activityWords(entry('user', { gone_setting: ['a', 'b'] }))).toBe('Changed settings · gone_setting: b (was a)');
  });
});
