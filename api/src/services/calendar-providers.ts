// The calendars of an account from a calendar server: what the server lists
// now, taking one out of UniHub or back in, creating one at the server, and a
// calendar's colour written through to the server (docs/CALENDAR.md,
// "Calendars of an account" and "Colour"). Nothing is deleted at a server.
import crypto from 'crypto';
import type { RowDataPacket } from 'mysql2/promise';
import type { SqlExecutor } from '../types';
import type { CalendarColorFields, CalendarServerKind, ProviderCalendarsResponse, ProviderCalendarSwitchResponse } from '../contracts/calendar-providers';
import { db } from '../state';
import { badRequest, conflict, notFound } from '../http/errors';
import { withTransaction } from './transactions';
import { assertFinalStep } from './final-step';
import { withPersonLock } from './person-lock';
import { publishCalendarChanged } from './realtime';
import * as sync from './calendar-sync';
import * as caldav from './caldav';
import * as graph from './calendar-graph';
import * as ews from './calendar-ews';
import * as googleApi from './google-calendar-api';
import * as google from './google-oauth';
import { finishReceipt, recordReceipt } from './mail-engine/repository';
import { msg, s } from '../i18n';

type Account = sync.SyncAccount;
type Login = Parameters<typeof sync.listRemoteCalendars>[1];

const COLOR = /^#[0-9a-f]{6}$/i;
const ONE_CALENDAR = s('A subscription is one calendar.');
const LEFT_OUT_MAX = 500;
// How long a change waits for a sync of the account that is running.
const SYNC_WAIT_SECONDS = 30;
const outlookColors = () => badRequest('CALENDAR_COLOR_OUTLOOK', 'Outlook has nine calendar colours. Pick one of them.', { color_choices: Object.keys(graph.OUTLOOK_COLORS) });
const syncRunning = () => conflict('CALENDAR_SYNC_RUNNING', 'This account is syncing. Try again in a moment.');

const isGoogle = (account: Account) => account.provider === 'caldav' && google.atGoogleCalDav(account.base_url);
function kindOf(account: Account): CalendarServerKind {
  if (isGoogle(account)) return 'google';
  return ({ graph: 'microsoft', ews: 'exchange', ics: 'subscription' } as Record<string, CalendarServerKind>)[account.provider] ?? 'caldav';
}

/** A calendar's identity at its server as the sync compares it (reconcileCalendarList). */
function identity(account: Account, externalId: string | null) {
  if (!externalId) return null;
  if (account.provider !== 'caldav') return externalId;
  try { return caldav.canonicalHref(externalId, account.base_url!); } catch { return null; }
}

async function serverAccount(userId: string, accountId: string) {
  const account = await sync.loadAccount(accountId, userId);
  if (!account || !sync.REMOTE_PROVIDERS.has(account.provider)) throw notFound('CALENDAR_ACCOUNT_NOT_FOUND', 'Calendar account not found');
  return account;
}

// The account's login, read without linking anything (calendar-sync.ts accountLogin).
const withLogin = <T>(account: Account, work: (login: Login) => Promise<T>) =>
  sync.withWriteContext({ account, calendar: {} as sync.SyncCalendar }, ctx => work(ctx.login), { linking: false });

function assertActive(account: Account) {
  if (!account.is_active) throw conflict('CALENDAR_SYNC_PAUSED', 'Sync is paused for this calendar account, so changes cannot be saved to it.');
}

/** GET /api/calendar/accounts/:id/calendars: the server's calendars now, each in UniHub or taken out. */
async function providerCalendars(userId: string, accountId: string): Promise<ProviderCalendarsResponse> {
  const account = await serverAccount(userId, accountId);
  const [rows] = await db.execute<RowDataPacket[]>('SELECT id, name, external_id, color, read_only FROM calendar_calendars WHERE account_id = ? AND user_id = ?', [account.id, userId]);
  if (account.provider === 'ics') {
    return { kind: 'subscription', create_refusal: ONE_CALENDAR, calendars: rows.map(row => ({
      external_id: String(row.external_id), name: String(row.name), color: row.color ?? null, read_only: true, in_unihub: true, calendar_id: String(row.id) })) };
  }
  const remote = await withLogin(account, login => sync.listRemoteCalendars(account, login));
  const leftOut = sync.leftOutOf(account);
  const copies = new Map(rows.map(row => [identity(account, row.external_id), row]));
  return { kind: kindOf(account), create_refusal: null, calendars: remote.map(item => {
    const copy = leftOut.has(item.href) ? null : copies.get(item.href);
    return { external_id: item.href, name: item.displayName, color: item.color?.toLowerCase() ?? copy?.color ?? null, read_only: !!item.readOnly,
      in_unihub: !leftOut.has(item.href), calendar_id: copy ? String(copy.id) : null };
  }) };
}

async function writeLeftOut(cx: SqlExecutor, account: Pick<Account, 'id'>, config: unknown, leftOut: Set<string>) {
  const { leftOut: _old, ...rest } = (sync.jsonValue(config, {}) || {}) as Record<string, unknown>;
  const next = leftOut.size ? { ...rest, leftOut: [...leftOut] } : rest;
  await cx.execute('UPDATE calendar_accounts SET provider_config = ? WHERE id = ?', [JSON.stringify(next), account.id]);
}

/**
 * PUT /api/calendar/accounts/:id/calendars: a calendar of the server in or out
 * of UniHub. Out removes its copy, its events and what UniHub added to them,
 * as removing the account does (accounts.remove); while UniHub added
 * anything, only when `confirm` repeats that number. In: it comes back with
 * the sync started now.
 */
async function switchProviderCalendar(userId: string, accountId: string, input: unknown): Promise<ProviderCalendarSwitchResponse> {
  const body = (input && typeof input === 'object' ? input : {}) as { external_id?: unknown; in_unihub?: unknown; confirm?: unknown };
  const externalId = body.external_id;
  if (typeof externalId !== 'string' || !externalId || externalId.length > 500 || typeof body.in_unihub !== 'boolean'
    || (body.confirm !== undefined && !Number.isSafeInteger(body.confirm))) {
    throw badRequest('INVALID_INPUT', 'Expected { external_id: string, in_unihub: boolean, confirm?: number }.');
  }
  const account = await serverAccount(userId, accountId);
  if (account.provider === 'ics') throw badRequest('CALENDAR_SUBSCRIPTION', ONE_CALENDAR);
  const wantIn = body.in_unihub;
  // Under the account's sync lock: no sync adds the calendar back or writes into it meanwhile.
  const done = await sync.withAccountLock(account.id, () => withPersonLock(userId, () => withTransaction(async cx => {
    const [[row]] = await cx.execute<RowDataPacket[]>('SELECT provider_config FROM calendar_accounts WHERE id = ? AND user_id = ? FOR UPDATE', [account.id, userId]);
    if (!row) throw notFound('CALENDAR_ACCOUNT_NOT_FOUND', 'Calendar account not found');
    const leftOut = sync.leftOutOf(row as Account);
    if (wantIn) {
      await assertFinalStep(cx, { userId, modules: ['calendar'] });
      if (leftOut.delete(externalId)) await writeLeftOut(cx, account, row.provider_config, leftOut);
      return { in_unihub: true, removed_events: 0 };
    }
    await assertFinalStep(cx, { userId, policies: ['accounts.remove'], modules: ['calendar'] });
    if (!leftOut.has(externalId) && leftOut.size >= LEFT_OUT_MAX) throw badRequest('INVALID_INPUT', 'Too many calendars are taken out of this account.');
    const [calendars] = await cx.execute<RowDataPacket[]>('SELECT id, external_id FROM calendar_calendars WHERE account_id = ? AND user_id = ? FOR UPDATE', [account.id, userId]);
    const ids = calendars.filter(item => identity(account, item.external_id) === externalId).map(item => String(item.id));
    const [[count]] = ids.length ? await cx.execute<RowDataPacket[]>(`SELECT COUNT(*) AS events,
        COALESCE(SUM(e.todo_status IS NOT NULL OR e.source_email_id IS NOT NULL OR e.source_email_json IS NOT NULL
          OR EXISTS (SELECT 1 FROM calendar_event_subtasks s WHERE s.event_id = e.id)
          OR EXISTS (SELECT 1 FROM calendar_event_attendees a WHERE a.event_id = e.id)), 0) AS additions
      FROM calendar_events e WHERE e.user_id = ? AND e.calendar_id IN (${ids.map(() => '?').join(', ')})`, [userId, ...ids]) : [[{ events: 0, additions: 0 }]];
    const events = Number(count.events), additions = Number(count.additions);
    if (additions && body.confirm !== additions) {
      throw conflict('CALENDAR_OUT_CONFIRM', msg`UniHub added something of its own to ${additions} of its events (ticks, subtasks, linked emails, people invited); that is removed with it.`, { events, additions });
    }
    leftOut.add(externalId);
    await writeLeftOut(cx, account, row.provider_config, leftOut);
    await sync.removeCalendars(cx, userId, ids);
    return { in_unihub: false, removed_events: events };
  })), SYNC_WAIT_SECONDS);
  if ('skipped' in done) throw syncRunning();
  publishCalendarChanged(userId, account.id, 'sync');
  if (wantIn) sync.syncCalendarAccountInBackground(account.id, { userId, reason: 'manual' });
  return done;
}

/**
 * POST /api/calendar/calendars for a server account: creates the calendar at
 * the server, then reads the server's list so it is in UniHub at once (null
 * when the server does not list it yet; it comes with a later sync).
 */
async function createProviderCalendar(userId: string, account: Account, input: { name?: unknown; color?: unknown }) {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const color = input.color == null ? null : String(input.color).toLowerCase();
  if (!name || name.length > 255) throw badRequest('INVALID_INPUT', 'Enter a name of at most 255 characters.');
  if (color !== null && !COLOR.test(color)) throw badRequest('CALENDAR_COLOR_INVALID', 'A colour is written #rrggbb.');
  if (account.provider === 'graph' && color !== null && !graph.OUTLOOK_COLORS[color]) throw outlookColors();
  if (account.provider === 'ics') throw badRequest('CALENDAR_CREATE_REFUSED', ONE_CALENDAR);
  assertActive(account);
  const done = await sync.withAccountLock(account.id, () => withLogin(account, async login => {
    let made: string;
    if (isGoogle(account)) {
      made = await googleApi.createCalendar(login, name);
      if (color) await googleApi.setCalendarColor(login, made, color).catch(() => null);
    } else if (account.provider === 'caldav') {
      // An account connected at one calendar's own address has no home to create in.
      const [[single]] = await db.execute<RowDataPacket[]>('SELECT COUNT(*) AS count FROM calendar_calendars WHERE account_id = ? AND external_id = ?',
        [account.id, identity(account, account.base_url!)]);
      if (Number(single.count)) throw badRequest('CALENDAR_CREATE_REFUSED', 'This account is one calendar of its server. Create calendars at the server.');
      made = (await caldav.createCalendar({ homeUrl: account.base_url!, name, color, ...login })).href;
    } else made = account.provider === 'graph' ? await graph.createCalendar(login, name, color) : await ews.createCalendar(login, name);
    const found = (href: string) => (isGoogle(account) ? googleApi.calendarIdOf(href) : href) === made;
    const current = (await sync.loadAccount(account.id, userId)) ?? account;
    const listed = await sync.reconcileCalendarList(current, await sync.listRemoteCalendars(current, login), login);
    const calendar = listed.find(item => found(item.remote.href))?.calendar ?? null;
    // A server that keeps no colour (Exchange, or one that ignored it) shows the one asked for.
    if (calendar && color && calendar.color !== color && account.provider !== 'graph') {
      await db.execute('UPDATE calendar_calendars SET color = ? WHERE id = ?', [color, calendar.id]);
    }
    return calendar ? calendar.id : null;
  }), SYNC_WAIT_SECONDS);
  if (typeof done === 'object' && done && 'skipped' in done) throw syncRunning();
  publishCalendarChanged(userId, account.id, 'sync');
  return done as string | null;
}

/**
 * createProviderCalendar once per Idempotency-Key: a repeat of a create whose
 * answer was lost gets the first one's calendar, never a second one at the
 * server. A failed create frees the key for another try.
 */
async function createProviderCalendarOnce(userId: string, account: Account, input: { name?: unknown; color?: unknown }, clientKey?: string) {
  if (!clientKey) return createProviderCalendar(userId, account, input);
  const requestHash = crypto.createHash('sha256').update(JSON.stringify({ kind: 'calendar-create', account: account.id, name: input.name, color: input.color })).digest('hex');
  const receipt = { userId, clientKey, requestHash };
  const claim = await recordReceipt({ ...receipt, response: { pending: true } });
  if (claim.replayed) {
    const known = claim.response as { pending?: boolean; calendar_id?: string | null };
    if (known.pending) throw conflict('CALENDAR_CREATE_RUNNING', 'This calendar is still being created. Look at the list again in a moment.');
    return known.calendar_id ?? null;
  }
  let created: string | null;
  try {
    created = await createProviderCalendar(userId, account, input);
  } catch (error) {
    await db.execute('DELETE FROM mail_command_receipts WHERE user_id = ? AND client_key = ? AND request_hash = ?', [userId, clientKey, requestHash]).catch(() => null);
    throw error;
  }
  await finishReceipt({ ...receipt, response: { calendar_id: created } }).catch(() => null);
  return created;
}

/**
 * The colour of an own calendar of a server account (PUT
 * /api/calendar/calendars/:id): written to the server first and kept as the
 * calendar's when the server took it; where the server keeps none or refuses,
 * kept as the person's own (calendar_views), which no sync touches. null
 * removes the person's own colour.
 */
async function setProviderCalendarColor(userId: string, target: sync.SyncTarget, value: unknown) {
  const { account, calendar } = target;
  if (value === null) {
    await db.execute('UPDATE calendar_views SET color = NULL WHERE calendar_id = ? AND user_id = ?', [calendar.id, userId]);
    return;
  }
  const color = typeof value === 'string' ? value.toLowerCase() : '';
  if (!COLOR.test(color)) throw badRequest('CALENDAR_COLOR_INVALID', 'A colour is written #rrggbb.');
  if (account.provider === 'graph' && !graph.OUTLOOK_COLORS[color]) throw outlookColors();
  let kept: string | null = null;
  if (account.provider === 'caldav' || account.provider === 'graph') {
    assertActive(account);
    kept = await withLogin(account, async login => {
      if (account.provider === 'graph') return graph.setCalendarColor(login, calendar.external_id!, color);
      if (isGoogle(account)) {
        return googleApi.setCalendarColor(login, googleApi.calendarIdOf(calendar.external_id!), color).catch(error => {
          if (['GOOGLE_CALENDAR_REFUSED', 'GOOGLE_CALENDAR_API_OFF'].includes((error as { code?: string }).code ?? '')) return null;
          throw error;
        });
      }
      return await caldav.setCalendarColor({ calendarUrl: sync.calendarUrl(account, calendar), color, ...login }) ? color : null;
    });
  }
  if (!kept) {
    await db.execute(`INSERT INTO calendar_views (calendar_id, user_id, is_visible, color) VALUES (?, ?, TRUE, ?)
      ON DUPLICATE KEY UPDATE color = VALUES(color)`, [calendar.id, userId, color]);
    return;
  }
  await db.execute('UPDATE calendar_calendars SET color = ? WHERE id = ? AND user_id = ?', [kept, calendar.id, userId]);
  await db.execute('UPDATE calendar_events SET color = ? WHERE calendar_id = ? AND user_id = ?', [kept, calendar.id, userId]);
  await db.execute('UPDATE calendar_views SET color = NULL WHERE calendar_id = ? AND user_id = ?', [calendar.id, userId]);
}

/** Where an own calendar's colour is kept, for the calendars' answer (contracts/calendar-providers.ts). */
function colorFields(provider: string | null | undefined, own: boolean): CalendarColorFields {
  const writes = provider === 'caldav' || provider === 'graph';
  return {
    color_kept: !sync.REMOTE_PROVIDERS.has(provider ?? '') ? null : writes && !own ? 'provider' : 'unihub',
    own_color: own,
    color_choices: provider === 'graph' ? Object.keys(graph.OUTLOOK_COLORS) : null,
  };
}

export { providerCalendars, switchProviderCalendar, createProviderCalendar, createProviderCalendarOnce, setProviderCalendarColor, colorFields };
