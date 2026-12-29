import type { RowDataPacket } from 'mysql2/promise';
import type { SqlExecutor, StoredFlag } from '../types';
import type { CalendarAccount, CalendarCalendar, CalendarSubtask, CalendarAttendee, CalendarEvent } from '../types/calendar';

import { db } from '../state';
import { getOrderedUserModules, getUserPages } from './module-settings';
import { presentMailFiling } from './mail-filing';
import { filesNotShown } from './mail-attachments';
import { folderConnections } from './mail-folder-reconciliation';
import { loadMailFolderTree } from './mail-folders';
import { keepsSnoozedInLists } from './mail-snooze';
import { loadContacts } from './contacts';
import { offlineBooks } from './address-books';
import {
  serializeCalendarEvent,
  serializeCalendarAccount,
  serializeCalendarCalendar,
  serializeCalendarSubtask,
  serializeCalendarAttendee,
  safeJsonParse,
} from './calendar';
import { attachRanks } from './task-order';
import { attachMoveState } from './calendar-move-state';
import { atLeast, calendarsWithAccess, presentReached, viewsOfCalendars } from './calendar-shares';
import { attachAssignees } from './task-assign';
import { inCalendarColours, seriesKeySql } from './calendar';
import { BUILT_IN_CALENDAR_LIKE } from './built-in-names';
import { smimeDetail } from './smime-open';
import { currentLanguage } from '../i18n/language';
import type { Lang } from '../i18n';

interface Section { columns: string; table: string; order: string; filter?: string; limit?: number }
interface OfflineMail extends Record<string, unknown> {
  id: string;
  mail_account_id?: string | null;
  filing_account_id?: string | null;
  remote_missing?: StoredFlag;
  is_legacy?: StoredFlag;
}
interface OfflineFolder extends Record<string, unknown> { slug: string }
interface OfflineData {
  contacts: Record<string, unknown>[];
  contactValues: Record<string, unknown>[];
  events: CalendarEvent[];
  subtasks: CalendarSubtask[];
  attendees: CalendarAttendee[];
  calendars: CalendarCalendar[];
  calendarAccounts: CalendarAccount[];
  mailAccounts: Record<string, unknown>[];
  folders: OfflineFolder[];
  emails: OfflineMail[];
}

const OFFLINE_MAIL_LIMIT = 100;
const OFFLINE_MAX_BYTES = 32 * 1024 * 1024;
// Explicit projections keep provider credentials, sync tokens, raw paths and
// future backend-only columns out of the device snapshot.
const SECTIONS = {
  // Sized here; the rows themselves are read through the contact store with
  // their values (no photos: the snapshot shows initials).
  contacts: { table: 'contacts', columns: 'id user_id uid version display_name first_name last_name middle_name name_prefix name_suffix company department job_title birthday anniversary notes is_favorite', order: 'is_favorite DESC, first_name, last_name, id' },
  contactValues: { table: 'contact_values', columns: 'id contact_id kind position is_preferred label custom_label value po_box extended street locality region postal_code country', order: 'contact_id, kind, position' },
  events: { table: 'calendar_events', columns: 'id user_id calendar_id title description start_time end_time all_day all_day_zone location color recurrence reminder_minutes reminders todo_status is_todo_only done_at created_at updated_at source_email_id source_email_json order_key assignee_id assigned_by', order: 'start_time, id' },
  subtasks: { table: 'calendar_event_subtasks', columns: 'id event_id user_id title is_done position created_at updated_at assignee_id assigned_by in_progress due_date', order: 'position, created_at, id' },
  attendees: { table: 'calendar_event_attendees', columns: 'id user_id event_id email display_name response_status is_organizer optional_attendee comment created_at updated_at', order: 'created_at, id' },
  calendars: { table: 'calendar_calendars', columns: 'id user_id account_id name color is_visible auto_todo_enabled read_only is_primary created_at updated_at', order: 'created_at, id' },
  calendarAccounts: { table: 'calendar_accounts', columns: 'id user_id provider account_email display_name is_active capabilities created_at updated_at', order: 'created_at, id' },
  mailAccounts: { table: 'mail_accounts', columns: 'id user_id email_address display_name is_active sync_mode sync_status last_synced_at created_at', order: 'created_at, id' },
  folders: { table: 'mail_folders', columns: 'id user_id mail_account_id slug display_name is_system position', order: 'position, slug' },
  emails: { table: 'emails', columns: 'id user_id mail_account_id filing_account_id is_legacy remote_missing message_id subject from_address from_name to_addresses cc_addresses bcc_addresses body_text body_html folder is_read is_starred is_draft has_attachments received_at created_at thread_key snoozed_until smime_signature smime_encryption smime_detail',
    filter: ' AND is_draft = FALSE', order: 'received_at DESC, id DESC', limit: OFFLINE_MAIL_LIMIT },
};
const groupByEvent = <T extends { event_id: string }>(rows: readonly T[]) => {
  const grouped = new Map<string, T[]>();
  for (const row of rows) { const values = grouped.get(row.event_id) || []; values.push(row); grouped.set(row.event_id, values); }
  return grouped;
};
/**
 * The calendars others share with the person, at their level and in their
 * view, with their events as the calendar page shows them (free/busy
 * redacted, no tasks); a revoked calendar is gone from the next copy.
 */
async function offlineReached(connection: SqlExecutor, userId: string, lang: Lang) {
  const reached = await calendarsWithAccess(userId, [], connection);
  if (!reached.length) return { calendars: [], events: [] };
  const levels = new Map(reached.map(({ row, access }) => [String(row.id), access.permission]));
  const ids = [...levels.keys()];
  const [rows] = await connection.execute<RowDataPacket[]>(`SELECT e.*, ${seriesKeySql('e')} AS series_key FROM calendar_events e
    WHERE e.calendar_id IN (${ids.map(() => '?').join(', ')}) ORDER BY e.start_time, e.id`, ids);
  return {
    calendars: reached.map(({ row, access }) => ({ ...projectRows([serializeCalendarCalendar(row as unknown as CalendarCalendar, lang)], SECTIONS.calendars)[0],
      is_visible: access.view.is_visible, color: access.view.color, account_provider: 'local', default_for_tasks: false, default_for_events: false,
      write_block: atLeast(access.permission, 'edit') ? null : 'read_only', takes_undated_tasks: atLeast(access.permission, 'edit') && (!row.group_id || !!Number(row.auto_todo_enabled)),
      takes_assignees: atLeast(access.permission, 'read') && !!Number(row.auto_todo_enabled),
      ...(access.permission === 'freebusy' || access.permission === 'titles' ? { auto_todo_enabled: false } : {}), ...access })),
    events: await presentReached(userId, rows as CalendarEvent[], levels, connection),
  };
}
const budgetError = () => Object.assign(new Error('Contacts, shared books, events and the latest 100 messages exceed the 32 MiB offline storage budget. The previous snapshot was kept.'), { status: 413 });
const fieldsFor = (section: Pick<Section, 'columns'>) => section.columns.split(' ');
function selectSql(section: Section) {
  return `SELECT ${fieldsFor(section).join(', ')} FROM ${section.table} WHERE user_id = ?${section.filter || ''} ORDER BY ${section.order}${section.limit ? ` LIMIT ${section.limit}` : ''}`;
}
function projectRows(rows: readonly Record<string, unknown>[], section: Pick<Section, 'columns'>) {
  return rows.map(row => Object.fromEntries(fieldsFor(section).map(key => [key, row[key]])));
}
async function preflightSection(connection: SqlExecutor, section: Section, userId: string) {
  const objectFields = fieldsFor(section).map(column => `'${column}', \`${column}\``).join(', ');
  const [[size]] = await connection.execute<RowDataPacket[]>(
    `SELECT COALESCE(SUM(OCTET_LENGTH(JSON_OBJECT(${objectFields}))), 0) AS estimated_bytes FROM (${selectSql(section)}) offline_rows`, [userId]
  );
  return Number(size.estimated_bytes) || 0;
}
function parseRecipients(value: unknown) {
  const parsed = safeJsonParse(value, []);
  return Array.isArray(parsed) ? parsed : [];
}

// `lang`: the reader's, for the stored English sentences in the copy.
async function collectOfflineSnapshot(connection: SqlExecutor, userId: string, lang: Lang = 'en') {
  if (!userId) throw Object.assign(new Error('Unauthorized'), { status: 401 });
  const moduleStates = await getOrderedUserModules(userId, connection);
  const modules = new Map(moduleStates.map(module => [module.id, module.enabled]));
  const sectionModule = (key: string) => key === 'contacts' || key === 'contactValues' ? 'contacts' : ['emails', 'mailAccounts', 'folders'].includes(key) ? 'mail' : 'calendar';
  const selected = Object.entries(SECTIONS).filter(([key]) => modules.get(sectionModule(key)));
  let estimatedBytes = 0;
  // Size-check every selected section before transferring potentially large
  // notes/descriptions/mail bodies into Node. Reads share one repeatable snapshot.
  for (const [, section] of selected) {
    estimatedBytes += await preflightSection(connection, section, userId);
    if (estimatedBytes > OFFLINE_MAX_BYTES) throw budgetError();
  }
  const data = Object.fromEntries(Object.keys(SECTIONS).map(key => [key, []])) as unknown as OfflineData;
  for (const [key, section] of selected) {
    if (key === 'contactValues') continue;
    const [rows] = await connection.execute<RowDataPacket[]>(selectSql(section), [userId]);
    (data as Record<keyof OfflineData, Record<string, unknown>[]>)[key as keyof OfflineData] = projectRows(rows, section);
  }
  const subtasks = groupByEvent(data.subtasks.map(serializeCalendarSubtask));
  const attendees = groupByEvent(data.attendees.map(serializeCalendarAttendee));
  // Each event carries its rank (sort_rank, hand_ordered), so ToDo offline
  // shows the saved order; a snapshot from before 0.27 has none and the app
  // falls back to date order.
  // A move not finished yet shows as such offline too (move_pending).
  const own = await attachAssignees(await attachMoveState(userId, await attachRanks(userId, (await inCalendarColours(userId, data.events, connection)).map(row => serializeCalendarEvent(row, subtasks.get(row.id) || [], attendees.get(row.id) || [])), connection), connection), connection);
  const reached = modules.get('calendar') ? await offlineReached(connection, userId, lang) : { calendars: [], events: [] };
  const events = [...own, ...reached.events];
  let attachmentRows: Record<string, unknown>[] = [];
  if (data.emails.length) {
    const section = { columns: 'id email_id filename content_type size_bytes content_id' };
    const placeholders = data.emails.map(() => '?').join(',');
    const params = [userId, ...data.emails.map(row => row.id)];
    const query = `SELECT ${fieldsFor(section).join(', ')} FROM email_attachments WHERE user_id = ? AND email_id IN (${placeholders})`;
    const objectFields = fieldsFor(section).map(column => `'${column}', \`${column}\``).join(', ');
    const [[size]] = await connection.execute<RowDataPacket[]>(`SELECT COALESCE(SUM(OCTET_LENGTH(JSON_OBJECT(${objectFields}))), 0) AS estimated_bytes FROM (${query}) offline_rows`, params);
    if (estimatedBytes + (Number(size.estimated_bytes) || 0) > OFFLINE_MAX_BYTES) throw budgetError();
    const [rows] = await connection.execute<RowDataPacket[]>(query, params);
    attachmentRows = projectRows(rows, section);
  }
  const attachmentsByEmail = new Map<unknown, (Record<string, unknown> & { offline_available: boolean })[]>();
  for (const attachment of attachmentRows) {
    const list = attachmentsByEmail.get(attachment.email_id) || [];
    list.push({ ...attachment, offline_available: false });
    attachmentsByEmail.set(attachment.email_id, list);
  }
  const links = modules.get('mail') ? await folderConnections(userId, connection) : new Map();
  const tree = modules.get('mail') ? await loadMailFolderTree(userId, connection) : null;
  // The lists offline show snoozed messages as the user's lists do online.
  const keepSnoozed = modules.get('mail') ? await keepsSnoozedInLists(userId, connection) : false;
  // A locked message's only file is its own ciphertext, as in the reader online.
  const emails = data.emails.map(row => {
    const attachments = row.smime_encryption === 'locked' ? []
      : filesNotShown(attachmentsByEmail.get(row.id) || [], row.body_html).map(({ content_id: _shown, ...file }) => file);
    return { ...presentMailFiling(row), to_addresses: parseRecipients(row.to_addresses),
      cc_addresses: parseRecipients(row.cc_addresses), bcc_addresses: parseRecipients(row.bcc_addresses),
      is_read: !!row.is_read, is_starred: !!row.is_starred, is_draft: false, has_attachments: attachments.length > 0,
      smime_detail: smimeDetail(row.smime_detail), attachments };
  });
  // Company and the shared books the person sees now: a revoked book is gone from the next copy.
  const shared = modules.get('contacts') ? await offlineBooks(connection, userId) : { books: [], directory: [] };
  const local = new Set<unknown>(data.calendarAccounts.filter(row => row.provider === 'local').map(row => row.id));
  // An own calendar in the person's own colour where they have one (calendar-providers.ts).
  const ownViews = await viewsOfCalendars(userId, data.calendars.map(row => String(row.id)), connection);
  // The calendar UniHub named reads in the reader's language; its external id (a provider's address on other calendars) stays out of the copy.
  const [marked] = data.calendars.length ? await connection.execute<RowDataPacket[]>(`SELECT id FROM calendar_calendars WHERE user_id = ? AND external_id LIKE ${BUILT_IN_CALENDAR_LIKE}`, [userId]) : [[]];
  const builtIn = new Set(marked.map(row => String(row.id)));
  const snapshot = { version: 1, userId, savedAt: new Date().toISOString(), modules: moduleStates,
    pages: await getUserPages(userId, connection),
    contacts: (await loadContacts(connection, userId, data.contacts.map(row => String(row.id)))).map(contact => ({ ...contact, photo: null })), events,
    books: shared.books, directory: shared.directory,
    calendars: [...projectRows(data.calendars.map(row => serializeCalendarCalendar({ ...row, external_id: builtIn.has(String(row.id)) ? 'local-default' : null }, lang)), SECTIONS.calendars).map(row => ({ ...row,
      color: ownViews.get(String(row.id))?.color ?? row.color, takes_assignees: local.has(row.account_id) && !!row.auto_todo_enabled })), ...reached.calendars],
    calendarAccounts: projectRows(data.calendarAccounts.map(row => serializeCalendarAccount(row, lang)), SECTIONS.calendarAccounts),
    mailAccounts: data.mailAccounts.map(row => ({ ...row, is_active: !!row.is_active })),
    // With each folder's place in the tree, and the levels that are no folder, as the folder list online has them.
    folders: [...data.folders.map(row => ({ ...row, is_system: !!row.is_system, connected_account_ids: links.get(row.slug) || [], ...tree?.places.get(String(row.id)) })),
      ...(tree?.parents ?? []).map(parent => ({ ...parent, slug: parent.id, is_system: false, position: 999, selectable: false, connected_account_ids: [] }))], emails, keepSnoozed,
    limits: { mail: OFFLINE_MAIL_LIMIT, bytes: OFFLINE_MAX_BYTES, attachments: false }, bytes: 0 };
  let measuredBytes;
  while ((measuredBytes = Buffer.byteLength(JSON.stringify(snapshot))) !== snapshot.bytes) snapshot.bytes = measuredBytes;
  if (snapshot.bytes > OFFLINE_MAX_BYTES) throw budgetError();
  return snapshot;
}

async function createOfflineSnapshot(userId: string) {
  if (!userId) throw Object.assign(new Error('Unauthorized'), { status: 401 });
  // Before the snapshot's connection: the language reads the person's settings from the pool.
  const lang = await currentLanguage();
  const connection = await db.getConnection();
  try {
    await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await connection.beginTransaction();
    const snapshot = await collectOfflineSnapshot(connection, userId, lang);
    await connection.commit();
    return snapshot;
  } catch (error) { await connection.rollback().catch(() => {}); throw error; }
  finally { connection.release(); }
}
export { createOfflineSnapshot, collectOfflineSnapshot, OFFLINE_MAX_BYTES, OFFLINE_MAIL_LIMIT };
