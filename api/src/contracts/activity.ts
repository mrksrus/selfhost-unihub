// The Activity log (routes/activity.ts): what people, mail rules, the sync
// and background jobs changed. Entries hold ids, counts and folder, calendar
// or list names, never content. The frontend imports these as types only.

/** Where a change came from: a browser, the Android app, an AI client's connection, a mail rule, the mail or calendar server seen in sync, a background job. */
export type ActivitySource = 'web' | 'android' | 'ios' | 'ai' | 'rule' | 'sync' | 'job';

export type ActivityModule = 'mail' | 'calendar' | 'contacts' | 'recordings' | 'chat' | 'settings' | 'data';

/** `changed` never carries field values; `details.what` may say which kind of change (state, snooze, merge, photo). */
export type ActivityAction = 'created' | 'changed' | 'moved' | 'binned' | 'deleted' | 'restored' | 'sent' | 'wrote' | 'call_started'
  | 'shared' | 'unshared' | 'permission_changed';

/** A shared calendar (or task list) or address book an entry belongs to; its managers see the entry. */
export type ActivityResourceKind = 'calendar' | 'address_book';

export interface ActivityPerson { id: string; email: string | null; full_name: string | null }

export interface ActivityEntry {
  id: string;
  created_at: string;
  /** Who did it; null for a rule, the sync or a job. */
  actor: ActivityPerson | null;
  /** Whose data it is. */
  owner: ActivityPerson | null;
  source: ActivitySource;
  /** Administrators only, until the address period erases them. */
  ip_address?: string | null;
  device_id?: string | null;
  module: ActivityModule;
  action: ActivityAction;
  item_type: string;
  item_id: string | null;
  /** How many items one bulk action changed; `item_ids` holds at most the first 500. */
  item_count: number;
  item_ids: string[] | null;
  /** Folder slugs, calendar or list ids, or a setting's scope. */
  from_ref: string | null;
  to_ref: string | null;
  /** The current name of the calendar or task list `from_ref` or `to_ref` names by id; null when it is gone, absent for a mail folder (its slug reads as it is). */
  from_label?: string | null;
  to_label?: string | null;
  resource: { kind: ActivityResourceKind; id: string } | null;
  request_id: string | null;
  /** Ids, counts and kinds only. A settings entry: `keys`, and `values` `{ key: [from, to] }` for on/off, choice and number settings. */
  details: Record<string, unknown> | null;
}

/**
 * GET /api/admin/activity (audit.read; filters user, module, action, source,
 * item), GET /api/activity (the person's own: what they did and what was done
 * to their data; filter item) and GET /api/activity/resources/:kind/:id (a
 * manager of that calendar or address book; no address or device). All take
 * `limit` and `before` (`created_at|id` of the last entry). `on` is whether
 * the log records now; entries made before it was switched off stay until
 * they age out.
 */
export interface ActivityListResponse {
  on: boolean;
  entries: ActivityEntry[];
  more: boolean;
  /** GET /api/activity only. */
  notice?: ActivityNotice;
}

/** What a person is told about the log: who switched it on and when (null when no entry says), and how long entries and addresses are kept. */
export interface ActivityNotice {
  turned_on_by: string | null;
  turned_on_at: string | null;
  retention_days: number;
  ip_retention_days: number;
}
