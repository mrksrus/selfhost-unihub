// The Activity log's three views (api/src/routes/activity.ts) and the words
// of an entry. Entries hold ids, counts and folder, calendar or list
// references, never content.
import { api } from '@/lib/api';
import { unwrap } from '@/lib/api-error';
import type { ActivityAction, ActivityEntry, ActivityListResponse, ActivityModule, ActivityResourceKind, ActivitySource } from '../../api/src/contracts/activity';
import { t } from '@/i18n';
import { connectionRef } from '@/lib/ai-access-api';
import { settingWords } from '@/components/settings/setting-words';

export type { ActivityEntry, ActivityListResponse, ActivityModule, ActivityResourceKind, ActivitySource } from '../../api/src/contracts/activity';

export interface ActivityFilter { user?: string; module?: ActivityModule; source?: ActivitySource; item?: string }

export const activityQueryKeys = {
  all: (filter: ActivityFilter) => ['admin', 'activity', filter] as const,
  own: ['activity', 'own'] as const,
  resource: (kind: ActivityResourceKind, id: string) => ['activity', 'resource', kind, id] as const,
};

async function page(path: string, before: string | null, signal?: AbortSignal, filter: ActivityFilter = {}): Promise<ActivityListResponse> {
  const query = new URLSearchParams(Object.entries({ ...filter, before }).filter((pair): pair is [string, string] => !!pair[1])).toString();
  const answer = unwrap(await api.get<ActivityListResponse>(`${path}${query ? `?${query}` : ''}`, { signal }));
  return { on: !!answer?.on, entries: answer?.entries ?? [], more: !!answer?.more };
}

export const fetchAllActivity = (filter: ActivityFilter, before: string | null, signal?: AbortSignal) => page('/admin/activity', before, signal, filter);
export const fetchOwnActivity = (before: string | null, signal?: AbortSignal) => page('/activity', before, signal);
export const fetchResourceActivity = (kind: ActivityResourceKind, id: string, before: string | null, signal?: AbortSignal) =>
  page(`/activity/resources/${kind}/${encodeURIComponent(id)}`, before, signal);

/** The `before` of the page after this one; undefined at the end. */
export const nextActivityPage = (last: ActivityListResponse) => {
  const entry = last.entries[last.entries.length - 1];
  return last.more && entry ? `${entry.created_at}|${entry.id}` : undefined;
};

// ── Words ────────────────────────────────────────────────────────

export const ACTIVITY_MODULES: Record<ActivityModule, string> = {
  mail: t('Mail'), calendar: t('Calendar and ToDo'), contacts: t('Contacts'), recordings: t('Recordings'), chat: t('Chat'), settings: t('Settings'), data: t('Backups and data'),
};
export const ACTIVITY_SOURCES: Record<ActivitySource, string> = {
  web: t('Browser'), android: t('Android app'), ios: t('iPhone app'), ai: t('AI assistant'), rule: t('Mail rule'), sync: t('Seen in sync'), job: t('UniHub itself'),
};

/** Where an entry came from; an AI assistant's names the connection it came through, as the connection lists do. */
export function activitySource(entry: Pick<ActivityEntry, 'source' | 'details'>) {
  const connection = entry.source === 'ai' ? entry.details?.connection : null;
  return typeof connection === 'string' ? t('AI assistant (connection {ref})', { ref: connectionRef(connection) }) : ACTIVITY_SOURCES[entry.source] ?? entry.source;
}

// What was done to the item, as one sentence: "Moved 3 emails to the bin".
const VERBS: Record<ActivityAction, (what: string) => string> = {
  created: what => t('Created {what}', { what }), changed: what => t('Changed {what}', { what }), moved: what => t('Moved {what}', { what }),
  binned: what => t('Moved {what} to the bin', { what }), deleted: what => t('Deleted {what} for good', { what }), restored: what => t('Restored {what}', { what }),
  sent: what => t('Sent {what}', { what }), wrote: what => t('Wrote {what}', { what }), call_started: what => t('Started {what}', { what }),
  shared: what => t('Shared {what}', { what }), unshared: what => t('Stopped sharing {what}', { what }), permission_changed: what => t('Changed the share of {what}', { what }),
};
// One and many; a kind the page does not know reads as "item".
const NOUNS: Record<string, (count: number) => string> = {
  email: count => count > 1 ? t('{count} emails', { count }) : t('an email'),
  folder: count => count > 1 ? t('{count} mail folders', { count }) : t('a mail folder'),
  rule: count => count > 1 ? t('{count} mail rules', { count }) : t('a mail rule'),
  event: count => count > 1 ? t('{count} events', { count }) : t('an event'),
  task: count => count > 1 ? t('{count} tasks', { count }) : t('a task'),
  calendar: count => count > 1 ? t('{count} calendars', { count }) : t('a calendar'),
  remote_object: count => count > 1 ? t('{count} calendar entries', { count }) : t('a calendar entry'),
  contact: count => count > 1 ? t('{count} contacts', { count }) : t('a contact'),
  address_book: count => count > 1 ? t('{count} address books', { count }) : t('an address book'),
  recording: count => count > 1 ? t('{count} recordings', { count }) : t('a recording'),
  conversation: count => count > 1 ? t('{count} chats', { count }) : t('a chat'),
  message: count => count > 1 ? t('{count} chat messages', { count }) : t('a chat message'),
  call: count => count > 1 ? t('{count} calls', { count }) : t('a call'),
  backup: count => count > 1 ? t('{count} backups', { count }) : t('a backup'),
};
const SETTING_SCOPES: Record<string, string> = {
  mail_account: t('Changed the settings of a mail account'), calendar: t('Changed the settings of a calendar'), device: t('Changed the settings of a device'),
  mail_account_connection: t('Changed the connection of a mail account'), calendar_connection: t('Changed the connection of a calendar account'),
};
const WHAT: Record<string, string> = {
  snooze: t('snoozed'), unsnooze: t('snooze ended'), snooze_return: t('back from snooze'), merge: t('merged'), cleared: t('all of it'), restore_started: t('from a backup'),
};

// A reference a person can read: a mail folder's slug. A calendar or list is only an id here.
const readable = (ref: string | null) => ref && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(ref) ? ref.replace(/^[a-z]/, letter => letter.toUpperCase()) : null;
const shown = (value: unknown) => value === true ? t('on') : value === false ? t('off') : value === null || value === undefined ? t('not set') : String(value);

/** What an entry says: "Moved 3 emails · from Inbox to Archive"; a settings entry names its settings as their page does and, for simple ones, the old and the new value. */
export function activityWords(entry: ActivityEntry): string {
  const details = entry.details ?? {};
  if (entry.module === 'settings') {
    const keys = Array.isArray(details.keys) ? details.keys.map(String) : [];
    const values = (details.values && typeof details.values === 'object' ? details.values : {}) as Record<string, unknown>;
    const changes = keys.map(key => {
      const words = settingWords(entry.item_type, key);
      const pair = values[key];
      const read = (value: unknown) => words.value(value) ?? shown(value);
      return Array.isArray(pair) ? t('{key}: {now} (was {before})', { key: words.label, now: read(pair[1]), before: read(pair[0]) }) : words.label;
    });
    return [SETTING_SCOPES[entry.item_type] ?? t('Changed settings'), ...changes].join(' · ');
  }
  const subject = NOUNS[entry.item_type]?.(entry.item_count) ?? (entry.item_count > 1 ? t('{count} items', { count: entry.item_count }) : t('an item'));
  const done = VERBS[entry.action]?.(subject) ?? `${entry.action} ${subject}`;
  // A calendar or list by its name where the server sent one, else the stored value.
  const from = entry.from_label ?? readable(entry.from_ref);
  const to = entry.action === 'binned' ? null : entry.to_label ?? readable(entry.to_ref);
  const place = from && to ? t('from {from} to {to}', { from, to }) : to ? t('to {to}', { to }) : from ? t('from {from}', { from }) : null;
  return [done, place, typeof details.what === 'string' && (WHAT[details.what] ?? null)].filter(Boolean).join(' · ');
}

/** Who did it; null when nobody did (a rule, the sync, UniHub itself: the source says which). */
export const activityActor = (entry: ActivityEntry) => entry.actor ? entry.actor.full_name || entry.actor.email || t('Deleted account') : null;
