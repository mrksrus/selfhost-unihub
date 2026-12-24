// The Activity log's three views (api/src/routes/activity.ts) and the words
// of an entry. Entries hold ids, counts and folder, calendar or list
// references, never content.
import { api } from '@/lib/api';
import { unwrap } from '@/lib/api-error';
import { plural } from '@/lib/utils';
import { connectionRef } from '@/lib/ai-access-api';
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
  web: 'Browser', android: 'Android app', ios: 'iPhone app', ai: 'AI assistant', rule: 'Mail rule', sync: 'Seen in sync', job: 'UniHub itself',
};

/** Where an entry came from; an AI assistant's names the connection it came through, as the connection lists do. */
export function activitySource(entry: Pick<ActivityEntry, 'source' | 'details'>) {
  const connection = entry.source === 'ai' ? entry.details?.connection : null;
  return typeof connection === 'string' ? `AI assistant (connection ${connectionRef(connection)})` : ACTIVITY_SOURCES[entry.source] ?? entry.source;
}

// The verb, and what follows the item: "Moved 3 emails to the bin".
const VERBS: Record<ActivityAction, [string, string?]> = {
  created: ['Created'], changed: ['Changed'], moved: ['Moved'], binned: ['Moved', 'to the bin'], deleted: ['Deleted', 'for good'], restored: ['Restored'], sent: ['Sent'],
  wrote: ['Wrote'], call_started: ['Started'], shared: ['Shared'], unshared: ['Stopped sharing'], permission_changed: ['Changed the share of'],
};
// One and many; a kind the page does not know reads as "item".
const NOUNS: Record<string, [string, string]> = {
  email: ['email', 'emails'], folder: ['mail folder', 'mail folders'], rule: ['mail rule', 'mail rules'],
  event: ['event', 'events'], task: ['task', 'tasks'], calendar: ['calendar', 'calendars'], remote_object: ['calendar entry', 'calendar entries'],
  contact: ['contact', 'contacts'], address_book: ['address book', 'address books'], recording: ['recording', 'recordings'],
  conversation: ['chat', 'chats'], message: ['chat message', 'chat messages'], call: ['call', 'calls'], backup: ['backup', 'backups'],
};
const SETTING_SCOPES: Record<string, string> = {
  user: 'settings', mail_account: 'the settings of a mail account', calendar: 'the settings of a calendar', device: 'the settings of a device',
  mail_account_connection: 'the connection of a mail account', calendar_connection: 'the connection of a calendar account',
};
const WHAT: Record<string, string> = {
  snooze: 'snoozed', unsnooze: 'snooze ended', snooze_return: 'back from snooze', merge: 'merged', cleared: 'all of it', restore_started: 'from a backup',
};

// A reference a person can read: a mail folder's slug. A calendar or list is only an id here.
const readable = (ref: string | null) => ref && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(ref) ? ref.replace(/^[a-z]/, letter => letter.toUpperCase()) : null;
const shown = (value: unknown) => value === true ? 'on' : value === false ? 'off' : value === null || value === undefined ? 'not set' : String(value);

/** What an entry says: "Moved 3 emails · from Inbox to Archive"; a settings entry names its keys and, for simple settings, the old and the new value. */
export function activityWords(entry: ActivityEntry): string {
  const details = entry.details ?? {};
  if (entry.module === 'settings') {
    const keys = Array.isArray(details.keys) ? details.keys.map(String) : [];
    const values = (details.values && typeof details.values === 'object' ? details.values : {}) as Record<string, unknown>;
    const changes = keys.map(key => {
      const pair = values[key];
      return Array.isArray(pair) ? `${key}: ${shown(pair[1])} (was ${shown(pair[0])})` : key;
    });
    return [`Changed ${SETTING_SCOPES[entry.item_type] ?? 'settings'}`, ...changes].join(' · ');
  }
  const [one, many] = NOUNS[entry.item_type] ?? ['item', 'items'];
  const subject = entry.item_count > 1 ? plural(entry.item_count, one, many) : `${/^[aeiou]/.test(one) ? 'an' : 'a'} ${one}`;
  const [verb, after] = VERBS[entry.action] ?? [entry.action];
  // A calendar or list by its name where the server sent one, else the stored value.
  const from = entry.from_label ?? readable(entry.from_ref);
  const to = entry.action === 'binned' ? null : entry.to_label ?? readable(entry.to_ref);
  const place = from && to ? `from ${from} to ${to}` : to ? `to ${to}` : from ? `from ${from}` : null;
  return [[verb, subject, after].filter(Boolean).join(' '), place, typeof details.what === 'string' && (WHAT[details.what] ?? null)].filter(Boolean).join(' · ');
}

/** Who did it; null when nobody did (a rule, the sync, UniHub itself: the source says which). */
export const activityActor = (entry: ActivityEntry) => entry.actor ? entry.actor.full_name || entry.actor.email || 'Deleted account' : null;
