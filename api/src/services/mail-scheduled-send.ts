import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { SqlExecutor } from '../types';
import type { ScheduledSend } from '../contracts/mail';

import crypto from 'crypto';
import { db } from '../state';
import { ApiError, badRequest, conflict, notFound } from '../http/errors';
import { log, requestOrigin } from '../log';
import { blockedBackgroundModulesByUser, canRunModule } from './access-policy';
import { withTransaction } from './transactions';
import { isDraftSendRunning, loadDraftEmail, lockDraftForSend, sendStoredDraft, trackDraftSend } from './mail-drafts';
// Through the facade, as the draft routes did, so their tests can stub sending.
import { sendOnce } from './mail';
import { STALE_PENDING_SECONDS } from './mail-send';
import { getReceipt } from './mail-engine/repository';
import { s, trMaybe } from '../i18n';
import { currentLanguage } from '../i18n/language';

// Scheduled send (0.24): a stored draft sends itself at a chosen time, once.
// Each schedule has its own send-once key (client_key, mail_command_receipts),
// so a crash, a restart or a second worker pass never sends it twice: a send
// whose outcome is not known stays 'unknown' and is not tried again. The
// draft can be edited or the schedule cancelled until the send starts
// ('sending'). The schedule is installation-local work: a restore brings the
// draft back unscheduled and waits for running sends (trackDraftSend).
//
// The same row reserves a draft that is sent by hand (origin 'send_now'), so a
// send by hand, a schedule, an edit and a delete of one draft never overlap.
// Every writer locks the draft first, then this row (lockDraftForSend).
//
// status: scheduled -> sending -> (row removed with the sent draft) | sent
//         (draft kept) | failed (refused before the message left) | unknown
// Short enough for the shortest send delay, half a minute.
const MIN_LEAD_MS = 10 * 1000;
const MAX_LEAD_MS = 366 * 24 * 60 * 60 * 1000;
// A send claimed this long ago without an outcome belongs to a process that
// stopped; its key decides what happened (sendOnce answers from the receipt).
// A send by hand holds its draft no longer than its key reports it in progress
// (STALE_PENDING_SECONDS): it is only settled from its key, never sent again.
const STALE_SENDING_SECONDS = 600;
const staleSql = "s.status = 'sending' AND s.updated_at < UTC_TIMESTAMP() - INTERVAL IF(s.origin = 'send_now', ?, ?) SECOND";
const BATCH = 20;
const UNKNOWN_TEXT = s('The connection to the mail server was lost after the message was handed over. Check Sent before sending it again.');

interface ScheduleRow extends RowDataPacket {
  id: string; user_id: string; email_id: string; send_at: Date | string; status: ScheduledSend['status'];
  origin: 'schedule' | 'send_now'; client_key: string; last_error: string | null;
}

const present = (row: ScheduleRow): ScheduledSend => ({
  email_id: row.email_id, send_at: new Date(row.send_at).toISOString(), status: row.status, last_error: row.last_error,
});

/** The time to send at: `send_at`, or `delay_seconds` from now by this server's clock (a device's own clock can be wrong). */
function parseSendAt(input: { send_at?: unknown; delay_seconds?: unknown } | null, now = Date.now()) {
  const { send_at: at, delay_seconds: delay } = input ?? {};
  const sendAt = typeof delay === 'number' ? new Date(now + delay * 1000)
    : typeof at === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(at) ? new Date(at) : null;
  if (!sendAt || Number.isNaN(sendAt.getTime())) throw badRequest('SCHEDULE_TIME_INVALID', 'Choose when the message should be sent');
  if (sendAt.getTime() < now + MIN_LEAD_MS) throw badRequest('SCHEDULE_TIME_PAST', 'Choose a time at least 10 seconds from now');
  if (sendAt.getTime() > now + MAX_LEAD_MS) throw badRequest('SCHEDULE_TIME_FAR', 'Choose a time within a year');
  return new Date(Math.floor(sendAt.getTime() / 1000) * 1000);
}

const inProgress = () => conflict('SCHEDULED_SEND_IN_PROGRESS', 'This message is being sent now.');

/** Schedules one of the user's drafts, or moves its time. A draft whose earlier send failed, is unknown or was by hand gets a new key. */
async function scheduleDraft(userId: string, draftId: string, input: unknown): Promise<ScheduledSend> {
  const sendAt = parseSendAt(input as Parameters<typeof parseSendAt>[0]);
  const draft = await loadDraftEmail(userId, draftId);
  if (!draft) throw notFound('DRAFT_NOT_FOUND', 'Draft not found');
  await releaseStoppedSend(userId, draftId);
  if (![draft.to_addresses, draft.cc_addresses, draft.bcc_addresses].some(list => list.length)) {
    throw badRequest('DRAFT_RECIPIENTS_MISSING', 'Add at least one recipient before scheduling the message');
  }
  // Read before the transaction takes its connection.
  const lang = await currentLanguage();
  return withTransaction(async connection => {
    const locked = await lockDraftForSend(connection, userId, draftId);
    if (!locked) throw notFound('DRAFT_NOT_FOUND', 'Draft not found');
    const current = locked.send;
    if (current?.status === 'sending') throw inProgress();
    if (current) {
      const newKey = current.status !== 'scheduled' || current.origin !== 'schedule';
      await connection.execute(`UPDATE mail_scheduled_sends SET send_at = ?, status = 'scheduled', origin = 'schedule', attempts = 0, last_error = NULL,
        mail_account_id = ?${newKey ? ', client_key = ?' : ''} WHERE id = ? AND user_id = ?`,
      [sendAt, locked.accountId, ...(newKey ? [`scheduled-${crypto.randomUUID()}`] : []), current.id, userId]);
    } else {
      await connection.execute(`INSERT INTO mail_scheduled_sends (id, user_id, email_id, mail_account_id, send_at, client_key)
        VALUES (?, ?, ?, ?, ?, ?)`, [crypto.randomUUID(), userId, draftId, locked.accountId, sendAt, `scheduled-${crypto.randomUUID()}`]);
    }
    const [[saved]] = await connection.execute<ScheduleRow[]>('SELECT * FROM mail_scheduled_sends WHERE email_id = ? AND user_id = ?', [draftId, userId]);
    return { ...present(saved), last_error: trMaybe(lang, saved.last_error) };
  });
}

async function scheduleOf(userId: string, draftId: string, executor: SqlExecutor = db) {
  const [rows] = await executor.execute<ScheduleRow[]>('SELECT * FROM mail_scheduled_sends WHERE email_id = ? AND user_id = ?', [draftId, userId]);
  return rows[0] ?? null;
}

/** Cancels the schedule of one of the user's drafts; the draft stays. Refused while it is being sent. */
async function cancelSchedule(userId: string, draftId: string) {
  await releaseStoppedSend(userId, draftId);
  const [result] = await db.execute<ResultSetHeader>("DELETE FROM mail_scheduled_sends WHERE email_id = ? AND user_id = ? AND status <> 'sending'", [draftId, userId]);
  if (!result.affectedRows) {
    if ((await scheduleOf(userId, draftId))?.status === 'sending') throw inProgress();
    throw notFound('SCHEDULE_NOT_FOUND', 'This message is not scheduled');
  }
  return { email_id: draftId, cancelled: true };
}

/** A draft can be edited or deleted unless it is being sent. The save itself checks again under the lock. */
async function assertDraftEditable(userId: string, draftId: string) {
  await releaseStoppedSend(userId, draftId);
  const schedule = await scheduleOf(userId, draftId);
  if (schedule?.status === 'sending') throw inProgress();
  // The scheduled send runs without the AI's origin, so it would go out without the outgoing-message rule.
  if (schedule?.status === 'scheduled' && requestOrigin()?.source === 'ai') {
    // i18n-skip: only an AI client's call reaches it, and the model reads it
    throw conflict('AI_DRAFT_SCHEDULED', 'This message is scheduled to be sent. The person cancels the schedule in UniHub before an AI assistant can change it.');
  }
}

/**
 * Sends one of the user's drafts by hand. It reserves the draft first (its
 * schedule, if any, stands back, and is there again when the send is refused;
 * refused while another send of it runs), so no schedule, edit or delete can
 * overlap the send. A repeat of the same
 * request (same key) is answered by sendOnce. `send` is the draft sender (tests replace it).
 */
async function sendDraftNow(userId: string, draftId: string, clientKey: string | undefined, replyTo: unknown,
  send: typeof sendStoredDraft = sendStoredDraft): Promise<Record<string, unknown>> {
  // Before this send registers itself, so an earlier one that stopped is not taken for it.
  await releaseStoppedSend(userId, draftId);
  return trackDraftSend(async () => {
    const reservationKey = clientKey ?? `send-now-${crypto.randomUUID()}`;
    let schedule: { client_key: string; send_at: Date } | null = null;
    const reserved = await withTransaction(async connection => {
      schedule = null;
      const locked = await lockDraftForSend(connection, userId, draftId);
      // Gone: a repeat after it was sent gets the first result from its key.
      if (!locked) return false;
      if (locked.send?.status === 'sending') {
        if (locked.send.origin === 'send_now' && clientKey && locked.send.client_key === clientKey) return false;
        throw inProgress();
      }
      if (locked.send?.status === 'scheduled') schedule = locked.send;
      await connection.execute(`INSERT INTO mail_scheduled_sends (id, user_id, email_id, mail_account_id, send_at, status, origin, client_key, attempts)
        SELECT ?, user_id, id, mail_account_id, UTC_TIMESTAMP(), 'sending', 'send_now', ?, 1 FROM emails WHERE id = ? AND user_id = ? AND is_draft = TRUE
        ON DUPLICATE KEY UPDATE send_at = VALUES(send_at), status = 'sending', origin = 'send_now', client_key = VALUES(client_key),
          attempts = 1, last_error = NULL, updated_at = UTC_TIMESTAMP()`, [crypto.randomUUID(), reservationKey, draftId, userId]);
      return true;
    });
    const mine = "WHERE email_id = ? AND user_id = ? AND origin = 'send_now' AND client_key = ?";
    const settleMine = (sql: string, values: (string | Date)[] = []) => reserved ? db.execute(`${sql} ${mine}`, [...values, draftId, userId, reservationKey])
      .catch((error: unknown) => log.warn('mail', 'could not settle the reservation of a draft sent by hand', { user_id: userId }, error)) : undefined;
    // Refused before it left: the draft is free again, or waits for its schedule as before (whose own key sent nothing yet).
    const release = () => schedule
      ? settleMine("UPDATE mail_scheduled_sends SET status = 'scheduled', origin = 'schedule', attempts = 0, client_key = ?, send_at = ?", [schedule.client_key, schedule.send_at])
      : settleMine('DELETE FROM mail_scheduled_sends');
    let result: Record<string, unknown>;
    try {
      result = await sendOnce({ userId, clientKey, request: { draftId, replyTo } }, () => send(userId, draftId, replyTo));
    } catch (error) {
      const code = (error as ApiError)?.code;
      if (code === 'SEND_OUTCOME_UNKNOWN') await settleMine("UPDATE mail_scheduled_sends SET status = 'unknown', last_error = ?", [UNKNOWN_TEXT]);
      else if (code !== 'SEND_IN_PROGRESS') await release();
      throw error;
    }
    // Sent: the draft took its reservation with it; one that could not be removed keeps a 'sent' mark.
    if (result.error) await release();
    else {
      await settleMine("UPDATE mail_scheduled_sends SET status = 'sent', last_error = NULL");
      // Another device's Drafts list drops the sent draft only when told.
      (require('./realtime') as typeof import('./realtime')).publishMailChanged(userId, null, 'local');
    }
    return result;
  }, { userId, draftId });
}

// What the person sees when a scheduled send did not go out. SMTP errors can
// name recipients, so only messages written for the client are kept.
function failureText(error: unknown) {
  if (error instanceof ApiError || (typeof (error as ApiError)?.status === 'number' && (error as ApiError).status! < 500)) return String((error as Error).message).slice(0, 255);
  return s('The mail server did not accept the message.');
}

async function settle(row: ScheduleRow, status: 'failed' | 'unknown' | 'sent', lastError: string | null) {
  await db.execute('UPDATE mail_scheduled_sends SET status = ?, last_error = ? WHERE id = ? AND user_id = ?', [status, lastError, row.id, row.user_id]);
  (require('./realtime') as typeof import('./realtime')).publishMailChanged(row.user_id, null, 'local');
  if (status === 'sent') return;
  const { enqueueScheduledSendProblem } = require('./notifications') as typeof import('./notifications');
  await enqueueScheduledSendProblem({ userId: row.user_id, emailId: row.email_id, scheduleId: row.id, sendKey: row.client_key, status })
    .catch((error: unknown) => log.warn('mail', 'could not announce a scheduled send that did not go out', { user_id: row.user_id }, error));
}

// A send by hand whose process stopped (a live one in this process is skipped
// above): never sent again from here, the person decides. Its receipt says whether it went out; without one (no key,
// or refused) the draft is simply free again. Only the reservation of that send is settled.
async function settleStoppedSendNow(row: ScheduleRow) {
  const receipt = await getReceipt({ userId: row.user_id, clientKey: row.client_key }).catch(() => null);
  const response = receipt ? (typeof receipt.response_json === 'string' ? JSON.parse(receipt.response_json) : receipt.response_json) as Record<string, unknown> | null : null;
  const reservation = "id = ? AND user_id = ? AND status = 'sending' AND client_key = ?";
  const ids = [row.id, row.user_id, row.client_key];
  if (!response) await db.execute(`DELETE FROM mail_scheduled_sends WHERE ${reservation}`, ids);
  else if (response.send_pending || response.send_unknown) await db.execute(`UPDATE mail_scheduled_sends SET status = 'unknown', last_error = ? WHERE ${reservation}`, [UNKNOWN_TEXT, ...ids]);
  else await db.execute(`UPDATE mail_scheduled_sends SET status = 'sent', last_error = NULL WHERE ${reservation}`, ids);
}

// B-29: a draft whose send by hand stopped (an API restart) is released as
// soon as that send's key no longer reports it in progress, when the person
// edits, deletes, schedules or sends it, instead of at the scheduler's next
// stale pass. A send still running in this process is left alone.
async function releaseStoppedSend(userId: string, draftId: string) {
  if (isDraftSendRunning(userId, draftId)) return;
  const [rows] = await db.execute<ScheduleRow[]>(`SELECT s.* FROM mail_scheduled_sends s
    WHERE s.email_id = ? AND s.user_id = ? AND s.origin = 'send_now' AND ${staleSql}`,
  [draftId, userId, STALE_PENDING_SECONDS, STALE_SENDING_SECONDS]);
  if (rows[0]) await settleStoppedSendNow(rows[0]);
}

// The people whose due messages go out now. One person's messages leave one
// after another; a few people are served side by side, so a mail server that
// does not answer holds back only its own person's mail.
// shortcut: this many people with silent servers at the same moment hold back everybody else, let each message take a turn when that happens.
const PEOPLE_AT_ONCE = 5;
const serving = new Set<string>();

/**
 * Starts sending the scheduled drafts that are due, each at most once; `done`
 * settles when they went out. A later call serves the people no earlier one is
 * still serving. `send` is the draft sender (tests replace it).
 */
async function startDueScheduledSends(now = new Date(), send: typeof sendStoredDraft = sendStoredDraft): Promise<{ done: Promise<{ sent: number }> }> {
  // Mail switched off, paused or being restored, or the person deactivated:
  // the schedule waits, and does not hold up anyone else's.
  const waiting = [...await blockedBackgroundModulesByUser(db)].filter(([, modules]) => modules.has('mail')).map(([userId]) => userId).concat(...serving);
  const [due] = await db.execute<ScheduleRow[]>(`SELECT s.* FROM mail_scheduled_sends s JOIN users u ON u.id = s.user_id AND u.is_active = TRUE
    WHERE ((s.status = 'scheduled' AND s.send_at <= ?) OR (${staleSql}))
    ${waiting.length ? `AND s.user_id NOT IN (${waiting.map(() => '?').join(', ')})` : ''}
    ORDER BY s.send_at LIMIT ${BATCH}`, [now, STALE_PENDING_SECONDS, STALE_SENDING_SECONDS, ...waiting]);
  const people = [...new Set(due.map(row => row.user_id))].filter(userId => !serving.has(userId)).slice(0, Math.max(0, PEOPLE_AT_ONCE - serving.size));
  const turns = people.map(async userId => {
    serving.add(userId);
    try {
      let sent = 0;
      for (const row of due) if (row.user_id === userId && await sendDue(row, now, send)) sent += 1;
      return sent;
    } finally {
      serving.delete(userId);
    }
  });
  return { done: Promise.all(turns).then(counts => ({ sent: counts.reduce((sum, count) => sum + count, 0) })) };
}

/** The same, waiting until they went out. */
const runDueScheduledSends = async (...args: Parameters<typeof startDueScheduledSends>) => (await startDueScheduledSends(...args)).done;

/** Sends one due draft, or settles a send that stopped; true when it went out. */
async function sendDue(row: ScheduleRow, now: Date, send: typeof sendStoredDraft): Promise<boolean> {
  // A claim older than the stale window whose send still runs here (a slow
  // server) is alive: neither resumed nor settled as stopped.
  if (isDraftSendRunning(row.user_id, row.email_id)) return false;
  // Registered before the check: a restore that starts later waits for this send.
  return trackDraftSend(async () => {
    if (!await canRunModule(row.user_id, 'mail', { background: true })) return false;
    const [claim] = await db.execute<ResultSetHeader>(`UPDATE mail_scheduled_sends s SET s.status = 'sending', s.attempts = s.attempts + 1, s.updated_at = UTC_TIMESTAMP()
      WHERE s.id = ? AND s.user_id = ? AND ((s.status = 'scheduled' AND s.send_at <= ?) OR (${staleSql}))`,
    [row.id, row.user_id, now, STALE_PENDING_SECONDS, STALE_SENDING_SECONDS]);
    if (!claim.affectedRows) return false;
    if (row.origin === 'send_now') { await settleStoppedSendNow(row); return false; }
    let result: Record<string, unknown>;
    try {
      result = await sendOnce({ userId: row.user_id, clientKey: row.client_key, request: { draftId: row.email_id, scheduled: true } },
        () => send(row.user_id, row.email_id));
    } catch (error) {
      const code = (error as ApiError)?.code;
      // Still running elsewhere (a stale claim of a live send): the claim was renewed, so it is looked at again later.
      if (code === 'SEND_IN_PROGRESS') return false;
      if (code === 'SEND_OUTCOME_UNKNOWN') await settle(row, 'unknown', UNKNOWN_TEXT);
      else await settle(row, 'failed', failureText(error));
      return false;
    }
    if (result.error) { await settle(row, 'failed', failureText(Object.assign(new Error(String(result.error)), { status: Number(result.status) || 400 }))); return false; }
    // The sent draft took its schedule with it; one that could not be removed keeps a 'sent' mark.
    await db.execute("UPDATE mail_scheduled_sends SET status = 'sent', last_error = NULL WHERE id = ? AND user_id = ?", [row.id, row.user_id]);
    (require('./realtime') as typeof import('./realtime')).publishMailChanged(row.user_id, null, 'local');
    return true;
  }, { userId: row.user_id, draftId: row.email_id });
}

export { scheduleDraft, cancelSchedule, sendDraftNow, assertDraftEditable, releaseStoppedSend, startDueScheduledSends, runDueScheduledSends, STALE_SENDING_SECONDS };
