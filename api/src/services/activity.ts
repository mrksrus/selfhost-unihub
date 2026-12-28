import type { RowDataPacket } from 'mysql2/promise';
import type { SqlExecutor } from '../types';
import type { ActivityAction, ActivityEntry, ActivityListResponse, ActivityModule, ActivityNotice, ActivityResourceKind, ActivitySource } from '../contracts/activity';
import type { SettingScope } from '../contracts/settings';

import { db } from '../state';
import { currentRequestId, log, requestOrigin } from '../log';
import { badRequest } from '../http/errors';
import { msg } from '../i18n';
import { currentLanguage } from '../i18n/language';
import { calendarName } from './built-in-names';

// The Activity log: what people, mail rules, the sync and background jobs
// changed, recorded at the services' write functions while the policy
// logs.activity is on. Best effort: written on the caller's executor where
// there is one, so it commits with the change; a failure is logged, never
// thrown. Entries hold ids, counts and folder, calendar or list names, never
// content. Who, address, device and source come from the request context
// (log.ts); a worker names its source, and then nothing comes from the
// context: a job started inside a request is not that person's click.
const IDS_KEPT = 500;
const SWITCH_TTL_MS = 60000;

type DetailValue = string | number | boolean | null | readonly string[] | Record<string, readonly unknown[]>;

interface Activity {
  module: ActivityModule;
  action: ActivityAction;
  itemType: string;
  /** Whose data it is; null for an organisation's calendar or a shared book without an owner. */
  ownerId: string | null;
  /** Who did it, when that is not the request's person (an administrator acting for someone is the request's person). */
  actorId?: string | null;
  itemId?: string | null;
  /** A bulk action: every id; the entry keeps the count and the first 500. */
  itemIds?: readonly string[];
  count?: number;
  from?: string | null;
  to?: string | null;
  resource?: { kind: ActivityResourceKind; id: string } | null;
  /** A worker's own source; never 'web', 'android', 'ios' or 'ai', which only the request context gives. */
  source?: Exclude<ActivitySource, 'web' | 'android' | 'ios' | 'ai'>;
  details?: Record<string, DetailValue> | null;
}

let switchCache: { on: boolean; until: number } | null = null;

/**
 * Whether the Activity log records now (the policy logs.activity), cached for
 * a minute and refreshed on save; read on the caller's executor, so a
 * transaction never waits for a second connection. Never throws: unknown is off.
 */
async function activityOn(executor: SqlExecutor = db): Promise<boolean> {
  if (switchCache && switchCache.until > Date.now()) return switchCache.on;
  try {
    const { policyForEveryone } = require('./settings') as typeof import('./settings');
    const on = (await policyForEveryone('logs.activity', executor)).everyone.value === 'on';
    switchCache = { on, until: Date.now() + SWITCH_TTL_MS };
    return on;
  } catch (error) {
    log.error('ACTIVITY', 'Could not read whether the Activity log is on', error);
    return false;
  }
}

/** After a save of the policy or an instance restore: the next entry reads it again. */
function forgetActivitySwitch() {
  switchCache = null;
}

/** Records one entry; nothing while the log is off. Never throws. */
async function recordActivity(entry: Activity, executor: SqlExecutor = db): Promise<void> {
  try {
    if (!await activityOn(executor)) return;
    const origin = entry.source ? null : requestOrigin();
    const ids = entry.itemIds ? [...new Set(entry.itemIds)] : null;
    const count = entry.count ?? ids?.length ?? 1;
    const details = origin?.connectionId ? { ...entry.details, connection: origin.connectionId } : entry.details;
    const itemId = entry.itemId ?? (ids?.length === 1 ? ids[0] : null);
    await executor.execute(`INSERT INTO activity_log (owner_id, actor_id, source, ip_address, device_id, module, action, item_type, item_id, item_count, item_ids,
        from_ref, to_ref, resource_kind, resource_id, request_id, details) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
      entry.ownerId, entry.actorId !== undefined ? entry.actorId : origin?.userId ?? null, entry.source ?? origin?.source ?? 'job',
      origin?.ip?.slice(0, 45) ?? null, origin?.deviceId ?? null, entry.module, entry.action, entry.itemType.slice(0, 24), itemId?.slice(0, 64) ?? null, count,
      ids && ids.length > 1 ? JSON.stringify(ids.slice(0, IDS_KEPT)) : null, entry.from?.slice(0, 191) ?? null, entry.to?.slice(0, 191) ?? null,
      entry.resource?.kind ?? null, entry.resource?.id ?? null, origin ? currentRequestId() : null, details ? JSON.stringify(details) : null,
    ]);
  } catch (error) {
    log.error('ACTIVITY', 'Could not record an activity entry', error, { module: entry.module, action: entry.action });
  }
}

/** A share given (shared), changed (permission_changed) or removed (unshared) on a calendar or address book: who and the levels. */
async function recordShare(cx: SqlExecutor, resource: { kind: ActivityResourceKind; id: string }, ownerId: string | null,
  principal: { kind: string; id?: string }, from: string | null, to: string | null) {
  await recordActivity({ module: resource.kind === 'calendar' ? 'calendar' : 'contacts', action: from === null ? 'shared' : to === null ? 'unshared' : 'permission_changed',
    itemType: resource.kind, itemId: resource.id, ownerId, resource, from, to, details: { principal: principal.kind, principal_id: principal.id ?? null } }, cx);
}

// --- Settings ----------------------------------------------------------------

type SettingKind = { type: string };
/** Kinds whose values an entry may carry: on/off, a choice, a number. Never text, lists, references, passwords or tokens. */
const SHOWN_KINDS = new Set(['boolean', 'enum', 'integer']);
type SettingChange = { key: string; kind: SettingKind; from: unknown; to: unknown };

/**
 * A save of one or more settings as one entry: the keys, and from/to for the
 * kinds above. `scope` is the registry's scope or a connection ('mail_account_connection').
 */
async function recordSettingsChange({ scope, ownerId, itemId = null, changes, source }: {
  scope: SettingScope | 'mail_account_connection' | 'calendar_connection'; ownerId: string; itemId?: string | null;
  changes: readonly SettingChange[]; source?: Activity['source'];
}, executor: SqlExecutor = db) {
  const changed = changes.filter(change => JSON.stringify(change.from ?? null) !== JSON.stringify(change.to ?? null));
  if (!changed.length) return;
  const values = Object.fromEntries(changed.filter(change => SHOWN_KINDS.has(change.kind.type))
    .map(change => [change.key, [change.from ?? null, change.to ?? null]]));
  await recordActivity({ module: 'settings', action: 'changed', itemType: scope, ownerId, itemId, source,
    details: { keys: changed.map(change => change.key), ...(Object.keys(values).length ? { values } : {}) } }, executor);
}

// --- The three views -------------------------------------------------------------

interface ActivityRow extends RowDataPacket {
  id: string; created_at: Date | string; owner_id: string | null; owner_email: string | null; owner_name: string | null;
  actor_id: string | null; actor_email: string | null; actor_name: string | null; source: ActivitySource; ip_address: string | null; device_id: string | null;
  module: ActivityModule; action: ActivityAction; item_type: string; item_id: string | null; item_count: number; item_ids: unknown;
  from_ref: string | null; to_ref: string | null; from_label: string | null; to_label: string | null; from_mark: string | null; to_mark: string | null; resource_kind: ActivityResourceKind | null; resource_id: string | null; request_id: string | null; details: unknown;
}

interface ActivityQuery {
  limit?: string | null; before?: string | null; item?: string | null;
  user?: string | null; module?: string | null; action?: string | null; source?: string | null;
}

const MODULES: readonly ActivityModule[] = ['mail', 'calendar', 'contacts', 'recordings', 'chat', 'settings', 'data'];
const ACTIONS: readonly ActivityAction[] = ['created', 'changed', 'moved', 'binned', 'deleted', 'restored', 'sent', 'wrote', 'call_started', 'shared', 'unshared', 'permission_changed'];
const SOURCES: readonly ActivitySource[] = ['web', 'android', 'ios', 'ai', 'rule', 'sync', 'job'];
const ID = /^[A-Za-z0-9._:@-]{1,64}$/;

const json = (value: unknown) => (typeof value === 'string' ? JSON.parse(value) : value ?? null);
const person = (id: string | null, email: string | null, name: string | null) => id ? { id, email, full_name: name } : null;

function oneOf<T extends string>(value: string | null | undefined, allowed: readonly T[], name: string): T | null {
  if (!value) return null;
  if (!allowed.includes(value as T)) throw badRequest('ACTIVITY_FILTER_INVALID', msg`Unknown ${name}`);
  return value as T;
}

/**
 * One page of entries, newest first. `where` is the view's own condition;
 * `addresses` decides per row whether its address and device are shown.
 */
async function listEntries(where: string, values: unknown[], query: ActivityQuery, addresses: (row: ActivityRow) => boolean): Promise<ActivityListResponse> {
  const size = Math.min(Math.max(Math.trunc(Number(query.limit)) || 50, 1), 200);
  const conditions = [where];
  if (query.before) {
    const [at, id] = query.before.split('|');
    const time = new Date(at);
    if (Number.isNaN(time.getTime()) || !id || !ID.test(id)) throw badRequest('ACTIVITY_FILTER_INVALID', 'before is created_at|id of an entry');
    conditions.push('(a.created_at, a.id) < (?, ?)'); values.push(time, id);
  }
  if (query.item) {
    if (!ID.test(query.item)) throw badRequest('ACTIVITY_FILTER_INVALID', 'item is an id');
    conditions.push('(a.item_id = ? OR JSON_CONTAINS(a.item_ids, JSON_QUOTE(?)))'); values.push(query.item, query.item);
  }
  // A calendar's or list's current name for its id in from/to (null once it is gone).
  const [rows] = await db.query<ActivityRow[]>(`SELECT a.*, o.email AS owner_email, o.full_name AS owner_name, u.email AS actor_email, u.full_name AS actor_name,
      cf.name AS from_label, ct.name AS to_label, cf.external_id AS from_mark, ct.external_id AS to_mark
    FROM activity_log a LEFT JOIN users o ON o.id = a.owner_id LEFT JOIN users u ON u.id = a.actor_id
      LEFT JOIN calendar_calendars cf ON a.module = 'calendar' AND cf.id = a.from_ref LEFT JOIN calendar_calendars ct ON a.module = 'calendar' AND ct.id = a.to_ref
    WHERE ${conditions.join(' AND ')} ORDER BY a.created_at DESC, a.id DESC LIMIT ${size + 1}`, values);
  const lang = await currentLanguage();
  const entries: ActivityEntry[] = rows.slice(0, size).map(row => ({
    id: row.id,
    created_at: new Date(row.created_at).toISOString(),
    actor: person(row.actor_id, row.actor_email, row.actor_name),
    owner: person(row.owner_id, row.owner_email, row.owner_name),
    source: row.source,
    ...(addresses(row) ? { ip_address: row.ip_address, device_id: row.device_id } : {}),
    module: row.module,
    action: row.action,
    item_type: row.item_type,
    item_id: row.item_id,
    item_count: Number(row.item_count),
    item_ids: json(row.item_ids),
    from_ref: row.from_ref,
    to_ref: row.to_ref,
    ...(row.module === 'calendar' ? { from_label: row.from_label && calendarName(lang, { name: row.from_label, external_id: row.from_mark }), to_label: row.to_label && calendarName(lang, { name: row.to_label, external_id: row.to_mark }) } : {}),
    resource: row.resource_kind && row.resource_id ? { kind: row.resource_kind, id: row.resource_id } : null,
    request_id: row.request_id,
    details: json(row.details),
  }));
  return { on: await activityOn(), entries, more: rows.length > size };
}

/** GET /api/admin/activity: everything, with addresses. */
async function listAllActivity(query: ActivityQuery) {
  const conditions = ['TRUE'];
  const values: unknown[] = [];
  if (query.user) {
    if (!ID.test(query.user)) throw badRequest('ACTIVITY_FILTER_INVALID', 'user is an id');
    conditions.push('(a.actor_id = ? OR a.owner_id = ?)'); values.push(query.user, query.user);
  }
  const module = oneOf(query.module, MODULES, 'module');
  const action = oneOf(query.action, ACTIONS, 'action');
  const source = oneOf(query.source, SOURCES, 'source');
  if (module) { conditions.push('a.module = ?'); values.push(module); }
  if (action) { conditions.push('a.action = ?'); values.push(action); }
  if (source) { conditions.push('a.source = ?'); values.push(source); }
  return listEntries(conditions.join(' AND '), values, query, () => true);
}

/** GET /api/activity: what the person did, and what a rule, the sync, a job or an administrator did to their data. Addresses only of their own actions. */
async function listOwnActivity(userId: string, query: ActivityQuery) {
  return { ...await listEntries('(a.actor_id = ? OR a.owner_id = ?)', [userId, userId], query, row => row.actor_id === userId), notice: await activityNotice() };
}

/** Who switched the log on last, and how long its entries and their addresses are kept. */
async function activityNotice(): Promise<ActivityNotice> {
  const [[by]] = await db.execute<RowDataPacket[]>(`SELECT a.created_at, u.full_name, u.email FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
    WHERE a.action = 'admin.policy_changed' AND JSON_VALUE(a.details, '$.key') = 'logs.activity' AND JSON_VALUE(a.details, '$.to') = 'on'
    ORDER BY a.created_at DESC LIMIT 1`);
  const { getLogSettings } = require('./app-log') as typeof import('./app-log');
  const { getSecuritySettings } = require('./security-settings') as typeof import('./security-settings');
  return {
    turned_on_by: by ? by.full_name || by.email || null : null,
    turned_on_at: by ? new Date(by.created_at).toISOString() : null,
    retention_days: (await getLogSettings()).activity_retention_days,
    ip_retention_days: (await getSecuritySettings()).ip_retention_days,
  };
}

/** GET /api/activity/resources/:kind/:id: for a manager of the calendar or address book; colleagues' addresses are not shown. */
async function listResourceActivity(userId: string, kind: string, id: string, query: ActivityQuery) {
  const { assertCan } = require('./access') as typeof import('./access');
  if (kind !== 'calendar' && kind !== 'address_book') throw badRequest('ACTIVITY_FILTER_INVALID', 'kind is calendar or address_book');
  if (!ID.test(id)) throw badRequest('ACTIVITY_FILTER_INVALID', 'id is an id');
  await assertCan(userId, { kind, id }, 'manage');
  const page = await listEntries('a.resource_kind = ? AND a.resource_id = ?', [kind, id], query, () => false);
  // The other end of a move may be a calendar this manager cannot see: only this one is named.
  for (const entry of page.entries) {
    if (entry.from_ref !== id && entry.from_label) entry.from_label = null;
    if (entry.to_ref !== id && entry.to_label) entry.to_label = null;
  }
  return page;
}

// --- Retention and the mass-change rule ----------------------------------------------

/** Entries older than the administrator's period, 10,000 a batch, up to ten batches. Answers how many went. */
async function pruneActivity(retentionDays: number) {
  let removed = 0;
  for (let batch = 0; batch < 10; batch++) {
    const [result] = await db.execute<import('mysql2/promise').ResultSetHeader>(
      `DELETE FROM activity_log WHERE created_at < UTC_TIMESTAMP() - INTERVAL ${Math.trunc(retentionDays)} DAY LIMIT 10000`);
    removed += result.affectedRows;
    if (result.affectedRows < 10000) break;
  }
  return removed;
}

/** People who binned, deleted or moved at least `threshold` items themselves since `since`. */
async function massChangers(since: Date, until: Date, threshold: number): Promise<{ userId: string; items: number; first: Date }[]> {
  const [rows] = await db.execute<RowDataPacket[]>(`SELECT actor_id, SUM(item_count) AS items, MIN(created_at) AS first FROM activity_log
    WHERE created_at >= ? AND created_at <= ? AND actor_id IS NOT NULL AND source IN ('web', 'android', 'ios', 'ai') AND action IN ('binned', 'deleted', 'moved') AND module <> 'settings'
    GROUP BY actor_id HAVING items >= ?`, [since, until, threshold]);
  return rows.map(row => ({ userId: String(row.actor_id), items: Number(row.items), first: new Date(row.first) }));
}

export { activityOn, forgetActivitySwitch, recordActivity, recordShare, recordSettingsChange, listAllActivity, listOwnActivity, listResourceActivity, pruneActivity, massChangers };
export type { Activity, ActivityQuery, SettingChange };
