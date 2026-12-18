// One front for the live channels this process holds: the browser event
// stream (server-events.ts) and the Android app's notification stream
// (android-push.ts). Producers publish here and session changes close streams
// here, so the channels can later move behind a database outbox or into
// another process without touching a producer. The buses stay as they are.
//
// A browser stream filters events by the user's enabled modules; a device
// stream is bound to its device id as its only "module". An event published
// with a module therefore never reaches a phone, and one published without a
// module reaches every channel of the user. Every producer below names a
// module, so phones receive nothing from them today.
import { hashToken, serverEvents } from './server-events';
import { androidStreams } from './android-push';
import { callMedia } from './call-media';
import { OPERATION_STATES } from './mail-engine/operation-states';
import { JOB_KINDS } from './mail-engine/job-kinds';

type Bus = Pick<typeof serverEvents, 'publish' | 'hasListeners' | 'closeUser' | 'closeToken' | 'closeTokenHash' | 'setUserModules' | 'stats'>;
type BrowserBus = Bus & Pick<typeof serverEvents, 'onPresence' | 'revalidateUser'>;
interface PublishOptions<T> {
  module?: string | null;
  throttleKey?: string | null;
  merge?: ((previous: T, next: T) => T) | null;
}
interface CloseOptions { reason?: string }
interface CloseUserOptions extends CloseOptions { exceptToken?: string | null }
type Realtime = ReturnType<typeof createRealtime>;

interface MailJobHint {
  user_id?: string;
  mail_account_id?: unknown;
  state?: string;
  kind?: string;
  phase?: string | null;
  id?: unknown;
  operation_id?: string | null;
  processed?: unknown;
  total?: unknown;
  result?: { inserted?: unknown; updated?: unknown; processed?: unknown; changed?: unknown };
}
interface OperationHint { accountId: string | null; operationIds: (string | null)[]; state: string | null }

// `media` is the calls' media sockets: a session's end closes them too.
function createRealtime({ browser, devices, media = null }: { browser: BrowserBus; devices: Bus; media?: Pick<typeof callMedia, 'closeUser' | 'closeTokenHash'> | null }) {
  const buses = [browser, devices];

  function publishToUser<T>(userId: unknown, type: string, data: T, options: PublishOptions<T> = {}) {
    let delivered = 0;
    for (const bus of buses) delivered += bus.publish(userId, type, data, options);
    return delivered;
  }

  // Every page of the person, whatever its modules: a device waiting to join Chat hears that it was answered.
  function publishToBrowsers<T>(userId: unknown, type: string, data: T) {
    return browser.publish(userId, type, data);
  }

  function publishToUsers<T>(userIds: Iterable<unknown>, type: string, data: T, options: PublishOptions<T> = {}) {
    let delivered = 0;
    for (const userId of new Set(userIds)) delivered += publishToUser(userId, type, data, options);
    return delivered;
  }

  /** Ends the streams opened with this session token, on every channel. */
  function closeSession(token: unknown, { reason = 'session_ended' }: CloseOptions = {}) {
    let closed = 0;
    for (const bus of buses) closed += bus.closeToken(token, { reason });
    return closed + (media?.closeTokenHash(hashToken(token)) ?? 0);
  }

  /** Ends the streams of a session known by its stored token hash (a session ended from another device). */
  function closeSessionKey(key: string, { reason = 'session_ended' }: CloseOptions = {}) {
    let closed = 0;
    for (const bus of buses) closed += bus.closeTokenHash(key, { reason });
    return closed + (media?.closeTokenHash(key) ?? 0);
  }

  /** Ends a user's streams on every channel, except those of `exceptToken`. */
  function closeUser(userId: unknown, { exceptToken = null, reason = 'session_ended' }: CloseUserOptions = {}) {
    let closed = 0;
    for (const bus of buses) closed += bus.closeUser(userId, { exceptToken, reason });
    return closed + (media?.closeUser(userId, exceptToken) ?? 0);
  }

  function isOnline(userId: unknown) {
    return buses.some(bus => bus.hasListeners(userId));
  }

  // Presence: a page of the person holds a browser stream that takes chat
  // hints (a device that joined Chat). A phone's notification stream alone
  // does not count, or every phone would be online.
  function isPresent(userId: unknown) {
    return browser.hasListeners(userId, 'chat');
  }
  function onPresence(listener: (userId: string, present: boolean) => void) {
    browser.onPresence(listener);
  }

  // Module filters belong to browser streams; a device stream's filter is its
  // device id and must not be replaced by the module set.
  function setUserModules(userId: unknown, modules: Iterable<string>) {
    browser.setUserModules(userId, modules);
  }

  function stats() {
    return { browser: browser.stats(), devices: devices.stats() };
  }

  function revalidateUser(userId: unknown) {
    return browser.revalidateUser(userId);
  }

  return { publishToUser, publishToUsers, publishToBrowsers, revalidateUser, closeSession, closeSessionKey, closeUser, isOnline, isPresent, onPresence, setUserModules, stats };
}

const realtime = createRealtime({ browser: serverEvents, devices: androidStreams, media: callMedia });

// --- Mail event producers -------------------------------------------------
// Each producer reduces its input to ids/states/counters before publishing.

const MAIL_JOB_STATES = new Set(['queued', 'running', 'idle', 'error', 'cancelled', 'paused']);
// 'accepted' is published by admission before a row state exists.
const MAIL_OPERATION_STATES = new Set<string>(['accepted', ...OPERATION_STATES]);
const MAIL_CHANGE_REASONS = new Set(['import', 'flags', 'folders', 'content', 'operation', 'local']);
const MAIL_JOB_KINDS = new Set<string>(JOB_KINDS);

const id = (value: unknown) => {
  const text = value === null || value === undefined ? '' : String(value);
  return /^[A-Za-z0-9_-]{1,64}$/.test(text) ? text : null;
};
const count = (value: unknown) => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
};

function publishMailJob(job: MailJobHint | null | undefined, hub: Realtime = realtime) {
  const userId = job?.user_id;
  const accountId = id(job?.mail_account_id);
  if (!userId || !accountId || !MAIL_JOB_STATES.has(job.state || '') || !hub.isOnline(userId)) return;
  const kind = MAIL_JOB_KINDS.has(job.kind || '') ? job.kind : null;
  hub.publishToUser(userId, 'mail.job', {
    accountId,
    jobId: id(job.id),
    kind,
    state: job.state,
    phase: MAIL_JOB_KINDS.has(job.phase || '') || job.phase === 'reconcile' ? job.phase : null,
    processed: count(job.processed),
    total: count(job.total),
  }, { module: 'mail', throttleKey: `mail.job:${accountId}` });
  if (job.state === 'running') return;
  // A finished job may have changed lists or settled provider changes.
  const result = job.result || {};
  const changedRows = (count(result.inserted) || 0) + (count(result.updated) || 0);
  let reason = null;
  if (kind === 'operation' || kind === 'reconcile') reason = 'operation';
  // A folder discovery announces itself only when it changed folders or mailboxes; its scans announce their own mail.
  else if (kind === 'sync' && job.state === 'idle') reason = result.changed === true ? 'folders' : null;
  // A folder move that ended, refused or not, takes the folder's moving mark away.
  else if (kind === 'folder_rename') reason = job.state === 'queued' ? null : 'folders';
  else if (kind === 'body' && (count(result.processed) || 0) > 0) reason = 'content';
  // Sync policy removed, merged or refiled local copies in this batch.
  else if (kind === 'prune' && (count(result.processed) || 0) > 0) reason = 'content';
  else if (changedRows > 0) reason = kind === 'recent' || kind === 'history' ? 'import' : 'flags';
  if (reason) publishMailChanged(userId, accountId, reason, hub);
  // A scan can settle a flag or move by observation; mutation jobs settle them directly.
  if (kind === 'operation' || kind === 'reconcile' || (changedRows > 0 && ['recent', 'flags', 'presence'].includes(kind || ''))) {
    publishMailOperation(userId, { accountId, operationIds: job.operation_id ? [job.operation_id] : [], state: null }, hub);
  }
}

// Coalesced operation events keep every id; a mixed burst reports no single state.
function mergeOperations(previous: OperationHint, next: OperationHint) {
  const operationIds = [...new Set([...previous.operationIds, ...next.operationIds])].slice(0, 100);
  return { accountId: next.accountId, operationIds, state: previous.state === next.state ? next.state : null };
}

function publishMailOperation(userId: unknown, { accountId = null, operationIds = [], state = null }: { accountId?: unknown; operationIds?: unknown; state?: string | null } = {}, hub: Realtime = realtime) {
  if (!userId || !hub.isOnline(userId)) return;
  const ids = [...new Set((Array.isArray(operationIds) ? operationIds : []).map(id).filter(Boolean))].slice(0, 100);
  const account = id(accountId);
  hub.publishToUser(userId, 'mail.operation', {
    accountId: account,
    operationIds: ids,
    state: MAIL_OPERATION_STATES.has(state || '') ? state : null,
  }, { module: 'mail', throttleKey: `mail.operation:${account || '*'}`, merge: mergeOperations });
}

function publishMailChanged(userId: unknown, accountId: unknown, reason: string, hub: Realtime = realtime) {
  if (!userId || !hub.isOnline(userId)) return;
  const account = id(accountId);
  // The browser refreshes the folder list only for these reasons, so a later reason in the same interval must not hide one.
  const refreshesFolders = (hint: { reason: string | null }) => hint.reason === 'folders' || hint.reason === 'operation';
  hub.publishToUser(userId, 'mail.changed', { accountId: account, reason: MAIL_CHANGE_REASONS.has(reason) ? reason : null },
    { module: 'mail', throttleKey: `mail.changed:${account || '*'}`, merge: (previous, next) => refreshesFolders(previous) && !refreshesFolders(next) ? previous : next });
}

// --- Calendar event producers ---------------------------------------------

const CALENDAR_CHANGE_REASONS = new Set(['sync', 'status', 'local']);

function publishCalendarChanged(userId: unknown, accountId: unknown, reason: string, hub: Realtime = realtime) {
  if (!userId || !hub.isOnline(userId)) return;
  const account = id(accountId);
  // A status after a data change in the same interval must not hide that change.
  hub.publishToUser(userId, 'calendar.changed', { accountId: account, reason: CALENDAR_CHANGE_REASONS.has(reason) ? reason : null },
    { module: 'calendar', throttleKey: `calendar.changed:${account || '*'}`, merge: (previous, next) => next.reason === 'status' ? previous : next });
}

// --- Shared address books ------------------------------------------------

/** The books these people can reach may have changed (a share, a membership, a book deleted or restored, the directory): refetch them. */
function publishBooksChanged(userIds: Iterable<unknown>, hub: Realtime = realtime) {
  for (const userId of new Set(userIds)) {
    if (userId && hub.isOnline(userId)) hub.publishToUser(userId, 'contacts.books', {}, { module: 'contacts', throttleKey: 'contacts.books' });
  }
}

/** The calendars these people reach may have changed (a share, a membership, a calendar deleted or restored): refetch them. */
function publishCalendarShares(userIds: Iterable<unknown>, hub: Realtime = realtime) {
  for (const userId of new Set(userIds)) {
    if (userId && hub.isOnline(userId)) hub.publishToUser(userId, 'calendar.shares', {}, { module: 'calendar', throttleKey: 'calendar.shares' });
  }
}

// --- Chat --------------------------------------------------------------------

/** A conversation of these people has new entries or marks: refetch it. */
function publishChatChanged(userIds: Iterable<unknown>, conversationId: string, hub: Realtime = realtime) {
  hub.publishToUsers(userIds, 'chat.changed', { conversation_id: conversationId }, { module: 'chat', throttleKey: `chat.changed:${conversationId}` });
}

/** A person someone shares a conversation with opened their first page or closed their last. */
function publishChatPresence(userId: unknown, subjectId: string, online: boolean, hub: Realtime = realtime) {
  hub.publishToUser(userId, 'chat.presence', { user_id: subjectId, online }, { module: 'chat' });
}

/** A chat device of the person asked to be approved, was answered or joined: refetch the requests or the current device. */
function publishChatDevice(userId: unknown, chatDeviceId: string, hub: Realtime = realtime) {
  hub.publishToBrowsers(userId, 'chat.device', { chat_device_id: chatDeviceId });
  // A device that joined takes chat hints and counts for presence now, not at the next heartbeat.
  void hub.revalidateUser(userId);
}

export {
  createRealtime,
  realtime,
  publishMailJob,
  publishMailOperation,
  publishMailChanged,
  publishCalendarChanged,
  publishBooksChanged,
  publishCalendarShares,
  publishChatChanged,
  publishChatPresence,
  publishChatDevice,
};
export type { Realtime, PublishOptions };
