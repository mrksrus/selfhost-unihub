import type { ServerResponse } from 'node:http';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { AuthRequest, RouteRequest, SqlExecutor } from '../types';
import type { RouteSpec, RouteTable } from '../http/route';
import type {
  ChatAccount, ChatApproval, ChatChallengeResponse, ChatClaimedKeyPackage, ChatDevice, ChatDeviceResponse, ChatDeviceSignedInDetails, ChatKeyBackup,
  ChatEncryptionResponse, ChatKeyPackageClaimResponse, ChatPreviewKey,
} from '../contracts/chat';

import crypto from 'node:crypto';
import { db } from '../state';
import { JWT_SECRET } from '../config';
import { getAuthTokenFromRequest } from '../auth';
import { badRequest, conflict, forbidden, notFound } from '../http/errors';
import { withTransaction } from './transactions';
import { currentDevice, signedInDeviceNames } from './devices';
import { liveSession } from './sessions';
import { assertCan, conversationPeople } from './access';
import { normalizeKeys } from './notification-rules';
import { recordAudit } from './audit';
import { publishChatDevice } from './realtime';
import { utcIso } from './sql';
import { isXWingKey, seal, XWING_PUBLIC } from './chat-seal';
import { msg } from '../i18n';

// Chat accounts, chat devices and key packages (F5, F14). A chat device is
// one F5 device of the person that enrolled for chat; it is keyed by the
// device record, never by a session. The server holds only public keys,
// opaque MLS key packages and the passphrase-wrapped history key, and its
// list of a person's valid chat devices is trusted (every client runs the
// server's code). A chat device is removed by setting device_id NULL: its
// device record went (the foreign key does it), it signed out or it
// enrolled again; the row stays while a current group names it.
//
// A chat device waits from its enrolment until it joins (approved_at): only
// joined devices are valid, and a waiting one is refused the chat routes
// (joinedOnly). It joins by the first passphrase or a new key on it, by
// opening a challenge sealed to the history key, or by an approval from a
// joined device of the person, which hands the history key over sealed to
// the waiting device's one-time key (pair_*). So a person can be written to
// once they have set Chat up.

// The MLS ciphersuites: the classical one, and the post-quantum one (X-Wing,
// ML-DSA-44) of every new group once each of its devices has key packages of
// it. Per suite: unclaimed key packages a device keeps, the size of one.
const SUITES: Readonly<Record<number, { packages: number; bytes: number }>> = { 1: { packages: 100, bytes: 1024 }, 82: { packages: 25, bytes: 12000 } };
const POST_QUANTUM = 82;
// The 30 days after the post-quantum upgrade step, in which a chat with a device that has no
// suite 82 key packages yet still makes classical groups; a missing step counts as open.
const WINDOW_END = '(SELECT completed_at + INTERVAL 30 DAY FROM schema_migrations WHERE id = 39)';
const WINDOW_OPEN = `COALESCE(${WINDOW_END} > UTC_TIMESTAMP(), TRUE)`;
const READY = `EXISTS (SELECT 1 FROM chat_key_packages k WHERE k.chat_device_id = cd.id AND k.suite = ${POST_QUANTUM})`;
const PROOF_MS = 5 * 60 * 1000;
const APPROVAL_MINUTES = 10;
// Archive copies and challenges are sealed to the history key with a fixed auth secret.
const HISTORY_AUTH = Buffer.alloc(16).toString('base64url');

// Base64url text of a length in bytes; anything else is refused with `code`.
function bytes(value: unknown, min: number, max: number, code: string): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) throw badRequest(code, 'Invalid chat data');
  const length = Math.floor(value.length * 3 / 4);
  if (length < min || length > max) throw badRequest(code, 'Invalid chat data');
  return value;
}
const object = (value: unknown) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
const reload = () => conflict('CHAT_RELOAD', 'Chat\'s encryption was strengthened. Reload UniHub to go on.');

/** A chat public key: an X-Wing key, or (classical) an uncompressed P-256 point; anything else is refused with `code`. */
function chatPublicKey(value: unknown, code: string) {
  const key = bytes(value, 65, XWING_PUBLIC, code);
  if (isXWingKey(key, code)) return { key, xwing: true };
  const raw = Buffer.from(key, 'base64url');
  if (raw.length !== 65 || raw[0] !== 4) throw badRequest(code, 'Invalid chat data');
  return { key, xwing: false };
}

// --- The history key and its backup ---------------------------------------------------

/** The history public key and its passphrase-wrapped private half, as a device sends them: format 1 for a P-256 key, 2 for an X-Wing key. */
function parseAccount(input: unknown): { history_public: string; key_backup: ChatKeyBackup } {
  const body = object(input);
  const { key, xwing } = chatPublicKey(body.history_public, 'CHAT_ACCOUNT_INVALID');
  const backup = object(body.key_backup);
  if (backup.format !== (xwing ? 2 : 1) || !Number.isSafeInteger(backup.rounds) || Number(backup.rounds) < 600000 || Number(backup.rounds) > 10000000) {
    throw badRequest('CHAT_ACCOUNT_INVALID', 'Invalid chat data');
  }
  return { history_public: key, key_backup: {
    format: xwing ? 2 : 1, salt: bytes(backup.salt, 16, 64, 'CHAT_ACCOUNT_INVALID'), rounds: Number(backup.rounds), wrapped: bytes(backup.wrapped, 16, 1024, 'CHAT_ACCOUNT_INVALID'),
  } };
}

/** The signed-in person's own account; null before they chose a passphrase. */
async function getAccount(userId: string, executor: SqlExecutor = db): Promise<ChatAccount | null> {
  const [[row]] = await executor.execute<RowDataPacket[]>(`SELECT history_public, key_backup, backup_salt, backup_rounds, backup_format, updated_at,
      history_old_public, history_old_sealed FROM chat_accounts WHERE user_id = ?`, [userId]);
  return row ? {
    history_public: String(row.history_public),
    key_backup: { format: Number(row.backup_format) as 1 | 2, salt: String(row.backup_salt), rounds: Number(row.backup_rounds), wrapped: String(row.key_backup) },
    history_old_public: row.history_old_public === null ? null : String(row.history_old_public),
    history_old_sealed: row.history_old_sealed === null ? null : String(row.history_old_sealed),
    updated_at: utcIso(row.updated_at),
  } : null;
}

/** A new history key is X-Wing: a P-256 one comes only from a page from before (409 CHAT_RELOAD). */
function newKeyIsXWing(input: ReturnType<typeof parseAccount>) {
  if (input.key_backup.format !== 2) throw reload();
}

const accountValues = (userId: string, { history_public, key_backup }: ReturnType<typeof parseAccount>) =>
  [userId, history_public, key_backup.wrapped, key_backup.salt, key_backup.rounds, key_backup.format, key_backup.format === 2];

/** The first passphrase, which joins the request's device: 409 CHAT_ACCOUNT_EXISTS when the person has an account. */
async function createAccount(userId: string, token: string | null, input: ReturnType<typeof parseAccount>): Promise<ChatAccount> {
  newKeyIsXWing(input);
  const joined = await withTransaction(async cx => {
    try {
      await cx.execute(`INSERT INTO chat_accounts (user_id, history_public, key_backup, backup_salt, backup_rounds, backup_format, upgraded_at)
        VALUES (?, ?, ?, ?, ?, ?, IF(?, UTC_TIMESTAMP(), NULL))`, accountValues(userId, input));
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ER_DUP_ENTRY') throw conflict('CHAT_ACCOUNT_EXISTS', 'You already chose a chat passphrase');
      throw error;
    }
    return joinOwnDevice(userId, token, cx);
  });
  if (joined) publishChatDevice(userId, joined);
  return (await getAccount(userId))!;
}

/** A new passphrase for the same key, after the route confirmed the account password. */
async function replaceKeyBackup(userId: string, input: ReturnType<typeof parseAccount>): Promise<ChatAccount> {
  const [result] = await db.execute<ResultSetHeader>(`UPDATE chat_accounts SET key_backup = ?, backup_salt = ?, backup_rounds = ?, backup_format = ?, updated_at = UTC_TIMESTAMP()
    WHERE user_id = ? AND history_public = ?`, [input.key_backup.wrapped, input.key_backup.salt, input.key_backup.rounds, input.key_backup.format, userId, input.history_public]);
  if (!result.affectedRows) {
    if (await getAccount(userId)) throw conflict('CHAT_KEY_CHANGED', 'A new chat key was started on another device. Open Chat again.');
    throw notFound('CHAT_ACCOUNT_NOT_FOUND', 'Choose a chat passphrase first');
  }
  return (await getAccount(userId))!;
}

/**
 * A new history key and passphrase, after the route confirmed the account
 * password; it joins the request's device. The person's archive copies were
 * sealed to the old key, which no device holds any more, so they go with it.
 * Refused while another joined device of the person is signed in: otherwise
 * the account password alone would join every chat.
 */
async function startNewKey(userId: string, token: string | null, input: ReturnType<typeof parseAccount>, req: AuthRequest): Promise<ChatAccount> {
  newKeyIsXWing(input);
  const joined = await withTransaction(async cx => {
    const { deviceId } = await currentDevice(userId, token, cx);
    const [joined] = await cx.execute<RowDataPacket[]>('SELECT device_id FROM chat_devices WHERE user_id = ? AND approved_at IS NOT NULL AND device_id <> ?', [userId, deviceId]);
    const others = await signedInDeviceNames(userId, joined.map(row => String(row.device_id)), cx);
    if (others.length) {
      throw conflict('CHAT_DEVICE_SIGNED_IN', 'Another of your devices is still in Chat. Enter your passphrase there or approve this device from it, or sign it out first.',
        { devices: others } satisfies ChatDeviceSignedInDetails);
    }
    await cx.execute(`INSERT INTO chat_accounts (user_id, history_public, key_backup, backup_salt, backup_rounds, backup_format, upgraded_at)
      VALUES (?, ?, ?, ?, ?, ?, IF(?, UTC_TIMESTAMP(), NULL))
      ON DUPLICATE KEY UPDATE history_public = VALUES(history_public), key_backup = VALUES(key_backup), backup_salt = VALUES(backup_salt),
        backup_rounds = VALUES(backup_rounds), backup_format = VALUES(backup_format), upgraded_at = VALUES(upgraded_at),
        history_old_public = NULL, history_old_sealed = NULL, updated_at = UTC_TIMESTAMP()`, accountValues(userId, input));
    await cx.execute('DELETE FROM chat_archive WHERE user_id = ?', [userId]);
    await recordAudit({ action: 'chat.new_key', actorId: userId, targetUserId: userId, req }, cx);
    return joinOwnDevice(userId, token, cx);
  });
  if (joined) publishChatDevice(userId, joined);
  return (await getAccount(userId))!;
}

/**
 * POST /api/chat/account/upgrade: a joined device of a person whose history
 * key is P-256 sends the opened proof of that key, the X-Wing key with its
 * backup and the old private half sealed to the new key (format 2). The new
 * key holds from now on; every archive copy stays, and the old key stays
 * until none of the person's copies is sealed to it (listArchive). 409
 * CHAT_ACCOUNT_UPGRADED when the account has an X-Wing key already.
 */
async function upgradeAccount(userId: string, token: string | null, input: unknown, req: AuthRequest): Promise<ChatAccount> {
  const body = object(input);
  const account = parseAccount(body);
  const sealedOld = bytes(body.history_old_sealed, 1137, 2048, 'CHAT_ACCOUNT_INVALID');
  if (account.key_backup.format !== 2 || Buffer.from(sealedOld, 'base64url')[0] !== 2) throw badRequest('CHAT_ACCOUNT_INVALID', 'Invalid chat data');
  const value = Buffer.from(bytes(body.value, 40, 40, 'CHAT_PROOF_INVALID'), 'base64url');
  await withTransaction(async cx => {
    const id = await ownChatDevice(userId, token, cx);
    if (!id) throw notEnrolled();
    const [[row]] = await cx.execute<RowDataPacket[]>('SELECT history_public, backup_format FROM chat_accounts WHERE user_id = ? FOR UPDATE', [userId]);
    if (!row) throw notFound('CHAT_ACCOUNT_NOT_FOUND', 'Choose a chat passphrase first');
    if (Number(row.backup_format) === 2) throw conflict('CHAT_ACCOUNT_UPGRADED', 'Chat\'s key was strengthened on another of your devices. Open Chat again.');
    if (!proven(value, id, String(row.history_public))) throw invalidProof();
    // Left to right: the old key moves aside before the new one takes its place.
    await cx.execute(`UPDATE chat_accounts SET history_old_public = history_public, history_old_sealed = ?, history_public = ?, key_backup = ?, backup_salt = ?,
      backup_rounds = ?, backup_format = 2, upgraded_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP() WHERE user_id = ?`,
    [sealedOld, account.history_public, account.key_backup.wrapped, account.key_backup.salt, account.key_backup.rounds, userId]);
    await recordAudit({ action: 'chat.key_upgraded', actorId: userId, targetUserId: userId, req }, cx);
  });
  return (await getAccount(userId))!;
}

// --- Chat devices and their key packages ------------------------------------------------

type KeyPackage = { key_package: string; suite: number };

/** One key package, with the suite its bytes name (a KeyPackage's bytes 2 and 3). */
function keyPackage(value: unknown): KeyPackage {
  const item = bytes(value, 32, SUITES[POST_QUANTUM].bytes, 'CHAT_KEY_PACKAGES_INVALID');
  const suite = Buffer.from(item.slice(0, 8), 'base64url').readUInt16BE(2);
  if (!SUITES[suite] || Math.floor(item.length * 3 / 4) > SUITES[suite].bytes) throw badRequest('CHAT_KEY_PACKAGES_INVALID', 'Invalid chat data');
  return { key_package: item, suite };
}

function parseKeyPackages(value: unknown, min: number): KeyPackage[] {
  const max = SUITES[1].packages + SUITES[POST_QUANTUM].packages;
  if (!Array.isArray(value) || value.length < min || value.length > max) throw badRequest('CHAT_KEY_PACKAGES_INVALID', msg`Send ${min} to ${max} key packages`);
  return value.map(keyPackage);
}

/** A device's last resort: one, or one per suite. */
function parseLastResorts(value: unknown): KeyPackage[] {
  const items = (Array.isArray(value) ? value : [value]).map(keyPackage);
  if (!items.length || items.length > 2 || new Set(items.map(item => item.suite)).size !== items.length) throw badRequest('CHAT_KEY_PACKAGES_INVALID', 'Send one last resort per suite');
  return items;
}

/** Refuses more unclaimed key packages of a suite than a device keeps. */
async function assertRoom(cx: SqlExecutor, chatDeviceId: string, packages: readonly KeyPackage[]) {
  const held = (await deviceAnswer(chatDeviceId, cx)).key_packages_by_suite;
  for (const [suite, { packages: max }] of Object.entries(SUITES)) {
    if (held[Number(suite) as 1 | 82] + packages.filter(item => item.suite === Number(suite)).length > max) {
      throw badRequest('CHAT_KEY_PACKAGES_LIMIT', msg`A device keeps at most ${max} key packages of suite ${suite}`);
    }
  }
}

/** The chat device of the request's device, or null when it is not enrolled. */
async function ownChatDevice(userId: string, token: string | null, executor: SqlExecutor = db): Promise<string | null> {
  const { deviceId } = await currentDevice(userId, token, executor);
  const [[row]] = await executor.execute<RowDataPacket[]>('SELECT id FROM chat_devices WHERE device_id = ? AND user_id = ?', [deviceId, userId]);
  return row ? String(row.id) : null;
}
const notEnrolled = () => notFound('CHAT_DEVICE_NOT_ENROLLED', 'This device is not enrolled for chat');
// An approval request that is still open, of a device that is still signed in.
const OPEN_REQUEST = `cd.approved_at IS NULL AND cd.device_id IS NOT NULL AND cd.pair_public IS NOT NULL
  AND cd.pair_requested_at > UTC_TIMESTAMP() - INTERVAL ${APPROVAL_MINUTES} MINUTE
  AND EXISTS (SELECT 1 FROM sessions s WHERE s.device_id = cd.device_id AND s.user_id = cd.user_id AND s.expires_at > UTC_TIMESTAMP())`;
// A chat device's removal: it leaves its device record and any request it made or answer it was handed.
const REMOVED = 'device_id = NULL, pair_public = NULL, pair_sealed = NULL, pair_requested_at = NULL';

async function deviceAnswer(chatDeviceId: string, executor: SqlExecutor = db): Promise<ChatDeviceResponse> {
  const unclaimed = (suite: number) => `(SELECT COUNT(*) FROM chat_key_packages k WHERE k.chat_device_id = cd.id AND k.last_resort = FALSE AND k.suite = ${suite})`;
  const [[row]] = await executor.execute<RowDataPacket[]>(`SELECT cd.approved_at, IF(${OPEN_REQUEST}, cd.pair_requested_at, NULL) AS requested_at,
      ${unclaimed(1)} AS classical, ${unclaimed(POST_QUANTUM)} AS post_quantum
    FROM chat_devices cd WHERE cd.id = ?`, [chatDeviceId]);
  return { chat_device_id: chatDeviceId, key_packages: Number(row.classical), key_packages_by_suite: { 1: Number(row.classical), 82: Number(row.post_quantum) },
    state: row.approved_at ? 'joined' : 'waiting', approval_requested_at: row.requested_at ? utcIso(row.requested_at) : null, sealed_key: null };
}

/** Joins the request's chat device, ending any request it made; returns its id when it was waiting. */
async function joinOwnDevice(userId: string, token: string | null, cx: SqlExecutor): Promise<string | null> {
  const id = await ownChatDevice(userId, token, cx);
  if (!id) return null;
  const [result] = await cx.execute<ResultSetHeader>(`UPDATE chat_devices SET approved_at = UTC_TIMESTAMP(), pair_public = NULL, pair_sealed = NULL, pair_requested_at = NULL
    WHERE id = ? AND approved_at IS NULL`, [id]);
  return result.affectedRows ? id : null;
}

/** Whether the request's device has a joined chat device; every other chat route is refused it. */
async function chatDeviceJoined(userId: string, token: string | null, executor: SqlExecutor = db): Promise<boolean> {
  const session = await liveSession(userId, token, executor);
  if (!session?.device_id) return false;
  const [[row]] = await executor.execute<RowDataPacket[]>('SELECT 1 AS joined FROM chat_devices WHERE device_id = ? AND user_id = ? AND approved_at IS NOT NULL',
    [session.device_id, userId]);
  return !!row;
}

/**
 * The guard of the chat routes of a route file: a device that has not joined
 * gets 403 CHAT_DEVICE_WAITING on every /api/chat/ route but the `open` ones,
 * which it needs to join.
 */
function joinedOnly<T extends RouteTable>(table: T, open: readonly (keyof T & string)[] = []): T {
  for (const [key, spec] of Object.entries(table)) {
    if (!key.includes(' /api/chat/') || open.includes(key)) continue;
    const { handler } = spec;
    (table as RouteTable)[key] = { ...spec, handler: async (req: RouteRequest, userId: string | null, body: unknown, res: ServerResponse) => {
      if (!await chatDeviceJoined(String(userId), getAuthTokenFromRequest(req))) {
        throw forbidden('CHAT_DEVICE_WAITING', 'Chat opens on this device after your chat passphrase or an approval from another of your devices.');
      }
      return handler(req, userId as string, body, res);
    } } as RouteSpec;
  }
  return table;
}

async function insertKeyPackages(cx: SqlExecutor, chatDeviceId: string, packages: readonly KeyPackage[], lastResort: boolean) {
  if (!packages.length) return;
  await cx.execute(`INSERT INTO chat_key_packages (chat_device_id, key_package, suite, last_resort) VALUES ${packages.map(() => '(?, ?, ?, ?)').join(', ')}`,
    packages.flatMap(item => [chatDeviceId, item.key_package, item.suite, lastResort]));
}

/**
 * Enrols the request's device for chat with its preview key and key
 * packages. A chat device it enrolled before lost its keys (its store was
 * wiped or could not be read), so it is removed: every group naming it is
 * out of date from now on.
 */
async function enrolDevice(userId: string, token: string | null, input: unknown): Promise<ChatDeviceResponse> {
  const body = object(input);
  const preview: ChatPreviewKey | null = body.preview === null ? null : normalizeKeys(object(body.preview) as { p256dh?: unknown; auth?: unknown });
  const packages = parseKeyPackages(body.key_packages, 1);
  const lastResorts = parseLastResorts(body.last_resort);
  return withTransaction(async cx => {
    const { deviceId } = await currentDevice(userId, token, cx);
    await cx.execute(`UPDATE chat_devices SET ${REMOVED} WHERE device_id = ? AND user_id = ?`, [deviceId, userId]);
    const id = crypto.randomUUID();
    await cx.execute('INSERT INTO chat_devices (id, user_id, device_id, preview_p256dh, preview_auth) VALUES (?, ?, ?, ?, ?)',
      [id, userId, deviceId, preview?.p256dh ?? null, preview?.auth ?? null]);
    await assertRoom(cx, id, packages);
    await insertKeyPackages(cx, id, packages, false);
    await insertKeyPackages(cx, id, lastResorts, true);
    return deviceAnswer(id, cx);
  });
}

/** The request's chat device with its unclaimed key packages and the sealed history key of an approval, which is handed out once; 404 CHAT_DEVICE_NOT_ENROLLED. */
async function describeChatDevice(userId: string, token: string | null): Promise<ChatDeviceResponse> {
  return withTransaction(async cx => {
    const id = await ownChatDevice(userId, token, cx);
    if (!id) throw notEnrolled();
    const [[row]] = await cx.execute<RowDataPacket[]>('SELECT pair_sealed FROM chat_devices WHERE id = ? FOR UPDATE', [id]);
    if (row.pair_sealed) await cx.execute('UPDATE chat_devices SET pair_public = NULL, pair_sealed = NULL, pair_requested_at = NULL WHERE id = ?', [id]);
    return { ...await deviceAnswer(id, cx), sealed_key: row.pair_sealed ? String(row.pair_sealed) : null };
  });
}

// --- Joining: the proof of the history key, and approvals ---------------------------------

const PROOF_PURPOSE = 'proof';
let proofKey: Buffer | null = null;
// The value a challenge seals: when it was made, and a keyed hash binding that
// time to this chat device and the current history key; nothing is stored.
function proofValue(chatDeviceId: string, historyPublic: string, issued: bigint) {
  proofKey ??= Buffer.from(crypto.hkdfSync('sha256', String(JWT_SECRET), Buffer.alloc(0), 'unihub chat device proof v1', 32));
  const time = Buffer.alloc(8);
  time.writeBigUInt64BE(issued);
  return Buffer.concat([time, crypto.createHmac('sha256', proofKey).update(`${chatDeviceId}\n${historyPublic}\n`).update(time).digest()]);
}
/** Whether an opened challenge is this chat device's for this history key, and at most five minutes old. */
function proven(value: Buffer, chatDeviceId: string, historyPublic: string) {
  const issued = value.readBigUInt64BE(0);
  const age = Date.now() - Number(issued);
  return age >= 0 && age <= PROOF_MS && crypto.timingSafeEqual(value, proofValue(chatDeviceId, historyPublic, issued));
}
const invalidProof = () => forbidden('CHAT_PROOF_INVALID', 'This device could not prove that it holds your chat key. Open Chat again.');

/** POST /api/chat/devices/current/challenge: a value only a holder of the history key can open. */
async function deviceChallenge(userId: string, token: string | null): Promise<ChatChallengeResponse> {
  const id = await ownChatDevice(userId, token);
  if (!id) throw notEnrolled();
  const account = await getAccount(userId);
  if (!account) throw notFound('CHAT_ACCOUNT_NOT_FOUND', 'Choose a chat passphrase first');
  const value = proofValue(id, account.history_public, BigInt(Date.now()));
  if (account.key_backup.format === 2) return { sealed: seal(account.history_public, PROOF_PURPOSE, value, 'CHAT_ACCOUNT_INVALID') };
  // A P-256 key, of an account that has not taken an X-Wing key yet (or restored from an old backup).
  const webPush = require('web-push') as typeof import('web-push');
  const { cipherText } = webPush.encrypt(account.history_public, HISTORY_AUTH, value, 'aes128gcm');
  return { sealed: Buffer.from(cipherText).toString('base64url') };
}

/** POST /api/chat/devices/current/proof: the opened challenge joins the device. */
async function proveDevice(userId: string, token: string | null, input: unknown): Promise<ChatDeviceResponse> {
  const value = Buffer.from(bytes(object(input).value, 40, 40, 'CHAT_PROOF_INVALID'), 'base64url');
  const { answer, joined } = await withTransaction(async cx => {
    const id = await ownChatDevice(userId, token, cx);
    if (!id) throw notEnrolled();
    const account = await getAccount(userId, cx);
    if (!account || !proven(value, id, account.history_public)) throw invalidProof();
    return { joined: await joinOwnDevice(userId, token, cx), answer: await deviceAnswer(id, cx) };
  });
  if (joined) publishChatDevice(userId, joined);
  return answer;
}

/** POST /api/chat/devices/current/approval: a waiting device asks the person's joined devices, with its one-time public key (X-Wing once the account's key is). */
async function askApproval(userId: string, token: string | null, input: unknown): Promise<ChatDeviceResponse> {
  const { key: publicKey, xwing } = chatPublicKey(object(input).public_key, 'CHAT_APPROVAL_INVALID');
  if (!xwing && (await getAccount(userId))?.key_backup.format === 2) throw reload();
  const id = await ownChatDevice(userId, token);
  if (!id) throw notEnrolled();
  const [asked] = await db.execute<ResultSetHeader>(`UPDATE chat_devices SET pair_public = ?, pair_sealed = NULL, pair_requested_at = UTC_TIMESTAMP()
    WHERE id = ? AND approved_at IS NULL`, [publicKey, id]);
  if (asked.affectedRows) {
    publishChatDevice(userId, id);
    const notifications = require('./notifications') as typeof import('./notifications');
    await notifications.enqueueChatDeviceApproval(userId, id);
    void notifications.processNotificationJobs().catch(() => { /* the next pass sends it */ });
  }
  return deviceAnswer(id);
}

/** GET /api/chat/devices/approvals: the person's open requests, the latest first. */
async function listApprovals(userId: string): Promise<ChatApproval[]> {
  const [rows] = await db.execute<RowDataPacket[]>(`SELECT cd.id, cd.device_id, cd.pair_public, cd.pair_requested_at FROM chat_devices cd WHERE cd.user_id = ? AND ${OPEN_REQUEST}
    ORDER BY cd.pair_requested_at DESC, cd.id`, [userId]);
  const names = new Map((await signedInDeviceNames(userId, rows.map(row => String(row.device_id)))).map(device => [device.id, device]));
  return rows.filter(row => names.has(String(row.device_id))).map(row => ({ chat_device_id: String(row.id), device: names.get(String(row.device_id))!,
    public_key: String(row.pair_public), requested_at: utcIso(row.pair_requested_at) }));
}

/** Whether a chat device of the person has a request open for this key (any key without one). */
async function openRequest(userId: string, chatDeviceId: string, publicKey: string | null, cx: SqlExecutor) {
  const [[row]] = await cx.execute<RowDataPacket[]>(`SELECT cd.id FROM chat_devices cd WHERE cd.id = ? AND cd.user_id = ? AND ${OPEN_REQUEST}
    AND (? IS NULL OR cd.pair_public = ?) FOR UPDATE`, [chatDeviceId, userId, publicKey, publicKey]);
  if (!row) throw requestEnded();
}
const requestEnded = () => notFound('CHAT_APPROVAL_NOT_FOUND', 'This request is no longer open. Ask again on the new device.');

/** POST /api/chat/devices/:id/approve: a joined device of the person hands over the sealed history key; the waiting device joins. */
async function approveDevice(userId: string, chatDeviceId: string, input: unknown) {
  const body = object(input);
  const publicKey = bytes(body.public_key, 65, XWING_PUBLIC, 'CHAT_APPROVAL_INVALID');
  const sealed = bytes(body.sealed_key, 32, 1500, 'CHAT_APPROVAL_INVALID');
  await withTransaction(async cx => {
    await openRequest(userId, chatDeviceId, publicKey, cx);
    // A request made just before the upgrade holds a P-256 one-time key: the X-Wing history key is never sealed to it.
    const [[account]] = await cx.execute<RowDataPacket[]>('SELECT backup_format FROM chat_accounts WHERE user_id = ?', [userId]);
    if (Number(account?.backup_format) === 2 && Buffer.from(publicKey, 'base64url').length !== XWING_PUBLIC) throw requestEnded();
    await cx.execute('UPDATE chat_devices SET approved_at = UTC_TIMESTAMP(), pair_sealed = ?, pair_requested_at = NULL WHERE id = ?', [sealed, chatDeviceId]);
  });
  publishChatDevice(userId, chatDeviceId);
  return { approved: true as const };
}

/** DELETE /api/chat/devices/:id/approval: "This was not me"; the device keeps waiting. */
async function dropApproval(userId: string, chatDeviceId: string) {
  await withTransaction(async cx => {
    await openRequest(userId, chatDeviceId, null, cx);
    await cx.execute('UPDATE chat_devices SET pair_public = NULL, pair_requested_at = NULL WHERE id = ?', [chatDeviceId]);
  });
  publishChatDevice(userId, chatDeviceId);
  return { dropped: true as const };
}

/** More key packages, and new last resorts that replace those of their suites; per suite at most SUITES' number unclaimed are kept. */
async function addKeyPackages(userId: string, token: string | null, input: unknown): Promise<ChatDeviceResponse> {
  const body = object(input);
  const lastResorts = body.last_resort === undefined ? [] : parseLastResorts(body.last_resort);
  const packages = parseKeyPackages(body.key_packages, lastResorts.length ? 0 : 1);
  return withTransaction(async cx => {
    const id = await ownChatDevice(userId, token, cx);
    if (!id) throw notEnrolled();
    // The device's row is the lock: two tabs topping up at once count one after the other.
    await cx.execute('SELECT id FROM chat_devices WHERE id = ? FOR UPDATE', [id]);
    await assertRoom(cx, id, packages);
    await insertKeyPackages(cx, id, packages, false);
    for (const lastResort of lastResorts) {
      await cx.execute('DELETE FROM chat_key_packages WHERE chat_device_id = ? AND last_resort = TRUE AND suite = ?', [id, lastResort.suite]);
      await insertKeyPackages(cx, id, [lastResort], true);
    }
    return deviceAnswer(id, cx);
  });
}

// --- Devices of a conversation's people -------------------------------------------------

/**
 * The valid chat devices of these people: enrolled and joined, with their
 * device record still there, of an active person; after the window, only those
 * with suite 82 key packages (`post_quantum`). An Android device's previews are sealed
 * to its push channel's key.
 */
async function validDevices(userIds: readonly string[], executor: SqlExecutor = db): Promise<ChatDevice[]> {
  if (!userIds.length) return [];
  const push = (column: string) => `(SELECT p.${column} FROM push_subscriptions p WHERE p.device_id = cd.device_id AND p.user_id = cd.user_id AND p.transport = 'android'
    ORDER BY p.updated_at DESC, p.id LIMIT 1)`;
  const [rows] = await executor.execute<RowDataPacket[]>(`SELECT cd.id, cd.user_id, cd.created_at, ${READY} AS ready,
      COALESCE(cd.preview_p256dh, ${push('p256dh')}) AS p256dh, COALESCE(cd.preview_auth, ${push('auth')}) AS auth
    FROM chat_devices cd JOIN users u ON u.id = cd.user_id AND u.is_active = TRUE
    WHERE cd.device_id IS NOT NULL AND cd.approved_at IS NOT NULL AND cd.user_id IN (${userIds.map(() => '?').join(', ')}) AND (${READY} OR ${WINDOW_OPEN})
    ORDER BY cd.user_id, cd.created_at, cd.id`, [...userIds]);
  return rows.map(row => ({
    chat_device_id: String(row.id), user_id: String(row.user_id),
    preview: row.p256dh && row.auth ? { p256dh: String(row.p256dh), auth: String(row.auth) } : null,
    post_quantum: !!Number(row.ready),
    created_at: utcIso(row.created_at),
  }));
}

/** The valid chat devices of the people a conversation reaches; 404 for anyone not in it. */
async function conversationDevices(userId: string, conversationId: string): Promise<ChatDevice[]> {
  await assertCan(userId, { kind: 'conversation', id: conversationId }, 'member');
  return validDevices(await conversationPeople(conversationId));
}

/** The suite of a new group of these devices: 82 once every one has its key packages, else (only inside the window) 1. */
const groupSuite = (devices: readonly ChatDevice[]) => devices.every(device => device.post_quantum) ? POST_QUANTUM : 1;

/**
 * One key package of every valid device of the conversation's people but
 * the caller's own, for a new group of the suite groupSuite chooses; a page
 * that does not name suite 82 among those it knows is refused it (409
 * CHAT_RELOAD). Each package is handed out once (DELETE ... RETURNING); a
 * device with none left gets its last resort, which stays.
 */
async function claimKeyPackages(userId: string, token: string | null, conversationId: string, knownSuites: readonly number[]): Promise<ChatKeyPackageClaimResponse> {
  await assertCan(userId, { kind: 'conversation', id: conversationId }, 'member');
  const own = await ownChatDevice(userId, token);
  if (!own) throw notEnrolled();
  const devices = await validDevices(await conversationPeople(conversationId));
  const suite = groupSuite(devices);
  if (!knownSuites.includes(suite)) throw reload();
  const claimed: ChatClaimedKeyPackage[] = [];
  for (const device of devices.filter(item => item.chat_device_id !== own)) {
    const [[taken]] = await db.query<RowDataPacket[]>(`DELETE FROM chat_key_packages WHERE chat_device_id = ? AND suite = ? AND last_resort = FALSE
      ORDER BY id LIMIT 1 RETURNING key_package`, [device.chat_device_id, suite]);
    let row = taken;
    if (!row) [[row]] = await db.execute<RowDataPacket[]>(`SELECT key_package FROM chat_key_packages
      WHERE chat_device_id = ? AND suite = ? AND last_resort = TRUE ORDER BY id DESC LIMIT 1`, [device.chat_device_id, suite]);
    if (row) claimed.push({ chat_device_id: device.chat_device_id, user_id: device.user_id, key_package: String(row.key_package), last_resort: !taken });
  }
  return { key_packages: claimed, suite };
}

/** GET /api/admin/chat/encryption: accounts on each key, who is still on the old one, copies and chats left under it, the window's end. */
async function chatEncryption(): Promise<ChatEncryptionResponse> {
  const [[counts]] = await db.execute<RowDataPacket[]>(`SELECT (SELECT COUNT(*) FROM chat_accounts) AS accounts,
      (SELECT COUNT(*) FROM chat_accounts WHERE backup_format = 2) AS upgraded,
      (SELECT COUNT(*) FROM chat_archive WHERE format = 1) AS old_copies, (SELECT COUNT(*) FROM chat_archive WHERE format = 9) AS unreadable,
      (SELECT COUNT(*) FROM chat_conversations c JOIN chat_groups g ON g.id = c.current_group_id WHERE g.suite = 1) AS classical, ${WINDOW_END} AS window_end`);
  const [waiting] = await db.execute<RowDataPacket[]>(`SELECT u.id, COALESCE(NULLIF(u.full_name, ''), u.email) AS name,
      (SELECT COUNT(*) FROM chat_archive a WHERE a.user_id = u.id AND a.format = 1) AS old_copies
    FROM chat_accounts ca JOIN users u ON u.id = ca.user_id AND u.is_active = TRUE WHERE ca.backup_format = 1 ORDER BY name, u.id`);
  return {
    accounts: Number(counts.accounts), upgraded: Number(counts.upgraded),
    waiting: waiting.map(row => ({ user_id: String(row.id), name: String(row.name), old_copies: Number(row.old_copies) })),
    old_copies: Number(counts.old_copies), unreadable_copies: Number(counts.unreadable), classical_chats: Number(counts.classical),
    window_ends_at: counts.window_end ? utcIso(counts.window_end) : null,
  };
}

// --- Sign-out and clean-up --------------------------------------------------------------

/** Sign-out removes the chat device of the session's device; a session that only expires keeps it. */
async function removeChatDeviceOfSession(userId: string, token: string | null) {
  const session = await liveSession(userId, token);
  if (session?.device_id) await db.execute(`UPDATE chat_devices SET ${REMOVED} WHERE device_id = ? AND user_id = ?`, [session.device_id, userId]);
}

/** Deletes removed chat devices that no conversation's current group names; returns how many. */
async function pruneRemovedChatDevices(executor: SqlExecutor = db): Promise<number> {
  // A device record deleted (the foreign key set device_id NULL) leaves its pairing columns behind.
  await executor.execute(`UPDATE chat_devices SET ${REMOVED} WHERE device_id IS NULL AND (pair_public IS NOT NULL OR pair_sealed IS NOT NULL)`);
  const [result] = await executor.execute<ResultSetHeader>(`DELETE FROM chat_devices WHERE device_id IS NULL AND NOT EXISTS (
    SELECT 1 FROM chat_group_devices gd JOIN chat_conversations c ON c.current_group_id = gd.group_id WHERE gd.chat_device_id = chat_devices.id)`);
  return result.affectedRows;
}

export {
  POST_QUANTUM, WINDOW_END, WINDOW_OPEN, bytes, object, reload, utcIso, ownChatDevice, notEnrolled, chatDeviceJoined, joinedOnly,
  parseAccount, getAccount, createAccount, replaceKeyBackup, startNewKey, upgradeAccount,
  enrolDevice, describeChatDevice, addKeyPackages, validDevices, groupSuite, conversationDevices, claimKeyPackages,
  deviceChallenge, proveDevice, askApproval, listApprovals, approveDevice, dropApproval, chatEncryption,
  removeChatDeviceOfSession, pruneRemovedChatDevices,
};
