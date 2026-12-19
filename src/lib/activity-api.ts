// The Activity log's three views (api/src/routes/activity.ts) and the words
// of an entry. Entries hold ids, counts and folder, calendar or list
// references, never content.
import { api } from '@/lib/api';
import { unwrap } from '@/lib/api-error';
import { plural } from '@/lib/utils';
import type { ActivityAction, ActivityEntry, ActivityListResponse, ActivityModule, ActivityResourceKind, ActivitySource } from '../../api/src/contracts/activity';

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
  mail: 'Mail', calendar: 'Calendar and ToDo', contacts: 'Contacts', recordings: 'Recordings', chat: 'Chat', settings: 'Settings', data: 'Backups and data',
};
export const ACTIVITY_SOURCES: Record<ActivitySource, string> = {
  web: 'Browser', android: 'Android app', rule: 'Mail rule', sync: 'Seen in sync', job: 'UniHub itself',
};

const VERBS: Record<ActivityAction, string> = {
  created: 'Created', changed: 'Changed', moved: 'Moved', binned: 'Moved to the bin', deleted: 'Deleted for good', restored: 'Restored', sent: 'Sent',
  wrote: 'Wrote', call_started: 'Started', shared: 'Shared', unshared: 'Stopped sharing', permission_changed: 'Changed the share of',
};
// One and many; a kind the page does not know reads as "item".
const NOUNS: Record<string, [string, string]> = {
  email: ['email', 'emails'], folder: ['mail folder', 'mail folders'], rule: ['mail rule', 'mail rules'],
  event: ['event', 'events'], task: ['task', 'tasks'], calendar: ['calendar', 'calendars'], remote_object: ['calendar entry', 'calendar entries'],
  contact: ['contact', 'contacts'], address_book: ['address book', 'address books'], recording: ['recording', 'recordings'],
  conversation: ['chat', 'chats'], message: ['chat message', 'chat messages'], call: ['call', 'calls'], backup: ['backup', 'backups'],
};
const SETTING_SCOPES: Record<string, string> = {
  user: 'own settings', mail_account: 'settings of a mail account', calendar: 'settings of a calendar', device: 'settings of a device',
  mail_account_connection: 'connection of a mail account', calendar_connection: 'connection of a calendar account',
};
const WHAT: Record<string, string> = {
  snooze: 'snoozed', unsnooze: 'snooze ended', snooze_return: 'back from snooze', merge: 'merged', cleared: 'all of it', restore_started: 'from a backup',
};

// A reference a person can read: a mail folder's slug. A calendar or list is only an id here.
const readable = (ref: string | null) => ref && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(ref) ? ref.replace(/^[a-z]/, letter => letter.toUpperCase()) : null;
const shown = (value: unknown) => value === true ? 'on' : value === false ? 'off' : value === null || value === undefined ? 'not set' : String(value);

/** What an entry says: "Moved 3 emails · Inbox → Archive"; a settings entry names its keys and, for simple settings, from and to. */
export function activityWords(entry: ActivityEntry): string {
  const details = entry.details ?? {};
  if (entry.module === 'settings') {
    const keys = Array.isArray(details.keys) ? details.keys.map(String) : [];
    const values = (details.values && typeof details.values === 'object' ? details.values : {}) as Record<string, unknown>;
    const changes = keys.map(key => {
      const pair = values[key];
      return Array.isArray(pair) ? `${key}: ${shown(pair[0])} → ${shown(pair[1])}` : key;
    });
    return [`Changed ${SETTING_SCOPES[entry.item_type] ?? 'settings'}`, ...changes].join(' · ');
  }
  const [one, many] = NOUNS[entry.item_type] ?? ['item', 'items'];
  const subject = entry.item_count > 1 ? plural(entry.item_count, one, many) : `${/^[aeiou]/.test(one) ? 'an' : 'a'} ${one}`;
  const from = readable(entry.from_ref);
  const to = readable(entry.to_ref);
  const place = entry.action === 'moved' || entry.action === 'binned' ? (from && to ? `${from} → ${to}` : to ? `to ${to}` : from ? `from ${from}` : null)
    : from ? `from ${from}` : null;
  return [`${VERBS[entry.action] ?? entry.action} ${subject}`, place, typeof details.what === 'string' && (WHAT[details.what] ?? null)].filter(Boolean).join(' · ');
}

/** Who did it: the person, or what acted without one. */
export function activityActor(entry: ActivityEntry): string {
  if (entry.actor) return entry.actor.full_name || entry.actor.email || 'Deleted account';
  return entry.source === 'rule' ? 'A mail rule' : entry.source === 'sync' ? 'The mail or calendar server' : 'UniHub';
}
