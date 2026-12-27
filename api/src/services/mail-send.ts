import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { StoredFlag, StagedAttachment } from '../types';

import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { db } from '../state';
import { resolveMailConnectionTarget } from '../security/outbound-network';
import { isModuleEnabled } from './module-settings';
import { normalizeComposerAttachments, stageAttachments, insertStagedAttachments, discardStagedAttachments } from './mail-attachments';
import { finishReceipt, recordReceipt, withTransaction } from './mail-engine/repository';
import { log } from '../log';
import { conflict, forbidden, notFound } from '../http/errors';
import { accountTlsOptions, mailLogin, toBooleanFlag } from './mail-host-policy';
import { normalizeRecipients } from './mail-recipients';
import { adoptReplies, boundReferences, messageIds, normalizeMessageId, resolveThreadKey, storedReferences } from './mail-threading';
import { signedMessage } from './smime-send';
import { recordActivity } from './activity';
import { s } from '../i18n';

interface SmtpAccount {
  id: string;
  user_id: string;
  is_active: StoredFlag;
  disconnected_at: Date | null;
  encrypted_password: string | null;
  provider: string | null;
  smtp_host: string;
  smtp_port: number | string;
  username: string | null;
  email_address: string;
  display_name: string | null;
  allow_self_signed: StoredFlag;
  trusted_smtp_fingerprint256: string | null;
}

interface OutgoingEmail {
  /** Recipients as typed in the composer ("Name <a@example.com>, b@example.com") or a stored list. */
  to: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  subject: string;
  body: string;
  isHtml?: boolean;
  /** The plain-text version of an HTML body, sent beside it as multipart/alternative. */
  text?: string | null;
  attachments?: unknown;
  /** The Message-ID this message answers, from replyThreading or a reply draft. */
  inReplyTo?: string | null;
  /** The References of the reply: the parent's References and the parent's Message-ID. */
  references?: string[];
  /** The conversation of the message answered; the Sent copy joins it. */
  threadKey?: string | null;
  /** The UniHub id of the message answered, when the request named it. */
  answeredId?: string | null;
  /** Sign with the account's S/MIME certificate, and encrypt; refused, never sent unsigned or unencrypted, when it cannot. */
  smime?: { sign: boolean; encrypt?: boolean };
}

/** What a reply carries: the threading headers it sends and the conversation its Sent copy joins. */
interface ReplyThreading { inReplyTo: string; references: string[]; threadKey: string | null; answeredId?: string }

const storedRecipients = (recipients: string[]) => recipients.length ? JSON.stringify(recipients) : null;

/**
 * The threading headers of a reply, from the user's own copy of the message
 * it answers: In-Reply-To is that message's Message-ID, References its
 * References (or its In-Reply-To) followed by that id, so the recipient's mail
 * program and UniHub put the reply in the same conversation. Nothing when the
 * message is not the user's or has no usable id.
 */
async function replyThreading(userId: string, emailId: unknown): Promise<ReplyThreading | null> {
  if (emailId === undefined || emailId === null || emailId === '') return null;
  if (typeof emailId !== 'string' || emailId.length > 64) throw Object.assign(new Error('Invalid in_reply_to_email_id'), { status: 400 });
  const [rows] = await db.execute<RowDataPacket[]>('SELECT message_id, in_reply_to, references_header, thread_key FROM emails WHERE id = ? AND user_id = ?', [emailId, userId]);
  const parent = rows[0];
  const messageId = typeof parent?.message_id === 'string' && parent.message_id.trim() === normalizeMessageId(parent.message_id) ? normalizeMessageId(parent.message_id) : null;
  if (!messageId) return null;
  const earlier = messageIds(parent.references_header);
  const chain = (earlier.length ? earlier : messageIds(parent.in_reply_to).slice(0, 1)).filter(id => id !== messageId);
  return { inReplyTo: messageId, answeredId: emailId, references: boundReferences([...chain, messageId]),
    threadKey: typeof parent.thread_key === 'string' && /^[0-9a-f]{64}$/.test(parent.thread_key) ? parent.thread_key : null };
}

/**
 * The threading a stored draft keeps (0.24): its In-Reply-To and References,
 * checked again because the row may come from a restored archive.
 */
function draftThreading(draft: { in_reply_to?: unknown; references_header?: unknown; thread_key?: unknown }): ReplyThreading | null {
  const inReplyTo = normalizeMessageId(draft.in_reply_to);
  if (!inReplyTo || String(draft.in_reply_to).trim() !== inReplyTo) return null;
  const references = boundReferences(messageIds(draft.references_header));
  return { inReplyTo, references: references.length ? references : [inReplyTo],
    threadKey: typeof draft.thread_key === 'string' && /^[0-9a-f]{64}$/.test(draft.thread_key) ? draft.thread_key : null };
}

const outcomeUnknown = () => Object.assign(new Error(s('The connection to the mail server was lost after the message was handed over, so it may have been sent. Check Sent, or ask a recipient, before sending it again.')),
  { status: 409, code: 'SEND_OUTCOME_UNKNOWN' });

// Once DATA has been sent, a lost connection or timeout does not prove that
// the server refused the message: it may have queued it. A reply refusing the
// sender, every recipient, the DATA command or the message proves it was not
// taken. With PIPELINING nodemailer sends DATA together with MAIL FROM and
// RCPT TO, so a refused envelope arrives after DATA went out.
// The provider's token is its own: a refusal means sending from other apps is off for the mailbox.
const SMTP_REFUSED: Record<string, string> = {
  microsoft: s('Microsoft refused sending from this mailbox. "Authenticated SMTP" has to be switched on for it at Microsoft (Microsoft 365 admin center, Mail, Manage email apps).'),
  google: s('Google refused sending from this mailbox. In an organisation, IMAP and SMTP have to be allowed for it.'),
};
const REFUSABLE_COMMANDS = new Set(['MAIL FROM', 'RCPT TO', 'DATA']);
function refusedByServer(error: unknown) {
  const { command, responseCode } = (error || {}) as { command?: unknown; responseCode?: unknown };
  return typeof command === 'string' && REFUSABLE_COMMANDS.has(command)
    && typeof responseCode === 'number' && responseCode >= 400 && responseCode < 600;
}

// nodemailer's transaction log is the only place that says which SMTP
// command was sent last; only the DATA command is looked at, nothing is kept.
function dataPhaseWatcher() {
  const watcher = { dataSent: false, logger: {} as Record<string, (entry: { tnx?: string }, message?: unknown) => void> };
  for (const level of ['trace', 'debug', 'info', 'warn', 'error', 'fatal']) {
    watcher.logger[level] = (entry, message) => {
      if (entry?.tnx === 'client' && typeof message === 'string' && message.trim().toUpperCase() === 'DATA') watcher.dataSent = true;
    };
  }
  return watcher;
}

/** The pictures written into an HTML body (a quoted message's) as parts of their own: most mail programs show no `data:` picture. */
function picturesAsParts(body: string) {
  const parts: { cid: string; filename: string; contentType: string; contentDisposition: 'inline'; content: Buffer }[] = [];
  const html = body.replace(/(<img\b[^<>]*?\ssrc=")data:(image\/(png|jpeg|gif|webp|avif|bmp));base64,([a-z0-9+/=\s]+)"/gi, (_picture, start: string, contentType: string, type: string, data: string) => {
    const cid = `${crypto.randomUUID()}@unihub.local`;
    parts.push({ cid, filename: `picture-${parts.length + 1}.${type.toLowerCase()}`, contentType, contentDisposition: 'inline', content: Buffer.from(data, 'base64') });
    return `${start}cid:${cid}"`;
  });
  return { html, parts };
}

// The account is looked up with its owner: a stored reference (a draft's
// account) cannot send from another user's account.
async function sendEmail({ userId, accountId }: { userId: string; accountId: string }, { subject, body, isHtml = false, text = null, attachments = [], inReplyTo = null, references = [], threadKey = null, answeredId = null, smime, ...recipients }: OutgoingEmail) {
  // SMTP and the Sent copy get the same parsed recipients, names kept, whichever route sent.
  const to = normalizeRecipients(recipients.to);
  const cc = normalizeRecipients(recipients.cc);
  const bcc = normalizeRecipients(recipients.bcc);
  try {
    const [accounts] = await db.execute<(RowDataPacket & SmtpAccount)[]>(
      'SELECT * FROM mail_accounts WHERE id = ? AND user_id = ?',
      [accountId, userId]
    );
    if (!accounts[0]) throw notFound('ACCOUNT_NOT_FOUND', 'Account not found');

    const account = accounts[0];
    if (!toBooleanFlag(account.is_active) || account.disconnected_at) throw conflict('MAIL_ACCOUNT_INACTIVE', 'Mail account is inactive or disconnected');
    const smtpAttachments = normalizeComposerAttachments(attachments).map(attachment => ({
      filename: attachment.filename, contentType: attachment.contentType, content: attachment.content,
    }));

    if (!await isModuleEnabled(account.user_id, 'mail')) throw forbidden('MODULE_DISABLED', 'Mail module is disabled', { module: 'mail' });
    // An AI connection's send (ai-access.ts): refused under "drafts only", else UniHub's notice heads each part and the Sent copy.
    const ai = require('./ai-access') as typeof import('./ai-access');
    const outgoing = await ai.aiOutgoing(account.user_id);
    if (outgoing?.mode === 'drafts') throw ai.draftsOnly();
    if (outgoing?.mode === 'notice') {
      const notice = ai.aiNotice(outgoing.name, outgoing.lang);
      if (isHtml) {
        body = `<p>${notice.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>\n${body}`;
        if (text) text = `${notice}\n\n${text}`;
      } else body = `${notice}\n\n${body}`;
    }
    const pictures = isHtml ? picturesAsParts(body) : null;
    const message = {
      from: { name: account.display_name || '', address: account.email_address },
      to: to.length ? to : undefined,
      cc: cc.length ? cc : undefined,
      bcc: bcc.length ? bcc : undefined,
      subject,
      text: isHtml ? text || undefined : body,
      html: pictures?.html,
      attachments: smtpAttachments.length || pictures?.parts.length ? [...smtpAttachments, ...pictures?.parts ?? []] : undefined,
      ...(inReplyTo ? { inReplyTo, references: references.length ? references : [inReplyTo] } : {}),
      disableFileAccess: true,
      disableUrlAccess: true,
    };
    // Signed before any connection: the finished message goes as it is, with the recipients (Bcc too) in the envelope.
    const signed = smime?.sign || smime?.encrypt ? await signedMessage(account.user_id, accountId, message, !!smime.encrypt) : null;
    const login = await mailLogin(account);
    if (!login) throw conflict('MAIL_PASSWORD_MISSING', 'No password configured for this account');

    const smtpPort = Number(account.smtp_port) || 587;
    const target = await resolveMailConnectionTarget(account.smtp_host);
    const phase = dataPhaseWatcher();
    // Port 465 uses implicit SSL/TLS, port 587 uses STARTTLS
    const transporter = nodemailer.createTransport({
      host: target.address,
      port: smtpPort,
      secure: smtpPort === 465, // Implicit SSL/TLS for port 465
      requireTLS: smtpPort !== 465, // Require STARTTLS on explicit-TLS SMTP ports
      auth: 'accessToken' in login ? { type: 'OAuth2', user: account.username || account.email_address, accessToken: login.accessToken }
        : { user: account.username || account.email_address, pass: login.password },
      // Verify the account hostname after DNS pinning, or the confirmed certificate.
      tls: accountTlsOptions('smtp', account, target.hostname),
      connectionTimeout: 60000, // Connection timeout: 60 seconds
      greetingTimeout: 30000, // Greeting timeout: 30 seconds
      socketTimeout: 60000, // Socket timeout: 60 seconds
      logger: phase.logger,
      transactionLog: true,
    });
    const info = await transporter.sendMail(signed ? { envelope: signed.envelope, raw: signed.raw } : message).catch((error: unknown) => {
      if (Object.hasOwn(SMTP_REFUSED, account.provider ?? '') && (error as NodeJS.ErrnoException)?.code === 'EAUTH') {
        throw Object.assign(new Error(SMTP_REFUSED[account.provider!]), { status: 400, code: 'SMTP_SIGN_IN_REFUSED' });
      }
      if (phase.dataSent && !refusedByServer(error)) {
        // The kind only: SMTP errors can carry recipient addresses.
        log.warn('mail', 'the connection ended after DATA; the send outcome is unknown',
          { user_id: account.user_id, account_id: accountId, provider: 'smtp', code: (error as NodeJS.ErrnoException)?.code || (error as Error)?.name || 'Error' });
        throw outcomeUnknown();
      }
      throw error;
    });
    // The status code only: the server's text can carry addresses.
    log.debug('SMTP', 'Message accepted', { account_id: accountId, code: String(info?.response ?? '').slice(0, 3) || null });
    // Saving the copy is a separate effect from SMTP delivery. A failed local
    // copy must never become an overall send failure inviting a second SMTP send.
    let sentCopyState = 'failed';
    let sentCopyError: string | null = null;
    let sentCopyId: string | null = null;
    // Files are staged first and the rows commit together, like drafts and
    // imports: a Sent copy never claims attachments whose rows do not exist.
    let staged: StagedAttachment[] = [];
    let commitAttempted = false;
    try {
      const emailId = crypto.randomUUID();
      const messageId = signed?.messageId || info.messageId || `<${Date.now()}-${emailId}@unihub.local>`;
      staged = await stageAttachments({ userId: account.user_id, emailId, attachments: smtpAttachments });
      const sentReferences = inReplyTo ? (references.length ? references : [inReplyTo]) : [];
      const sentAt = new Date();
      await withTransaction(async connection => {
        commitAttempted = false;
        // A reply joins the conversation of the message it answers.
        const sentThreadKey = threadKey ?? await resolveThreadKey(connection, { userId: account.user_id, emailId, messageId,
          inReplyTo, references: sentReferences, subject: subject || '(No subject)', receivedAt: sentAt,
          participants: [account.email_address, ...to, ...cc, ...bcc] });
        // Bcc stays in the sender's own copy only; SMTP never puts it in the message headers.
        await connection.execute(
          'INSERT INTO emails (id, user_id, mail_account_id, message_id, subject, from_address, from_name, to_addresses, cc_addresses, bcc_addresses, body_text, body_html, has_attachments, received_at, folder, is_read, in_reply_to, references_header, thread_key, smime_signature, smime_encryption) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            emailId,
            account.user_id,
            accountId,
            messageId,
            subject || '(No subject)',
            account.email_address,
            account.display_name || null,
            JSON.stringify(to),
            storedRecipients(cc),
            storedRecipients(bcc),
            isHtml ? text || null : body,
            isHtml ? body : null,
            staged.length > 0 ? 1 : 0,
            sentAt,
            'sent',
            1,
            inReplyTo,
            storedReferences(sentReferences),
            sentThreadKey,
            signed ? 'sent' : null,
            signed && smime?.encrypt ? 'sent' : null,
          ]
        );
        await adoptReplies(connection, { userId: account.user_id, messageId, threadKey: sentThreadKey });
        await insertStagedAttachments(connection, staged);
        commitAttempted = true;
      });
      sentCopyState = 'confirmed';
      sentCopyId = emailId;
      // Other devices keep their lists until told: the Sent copy is new to them.
      (require('./realtime') as typeof import('./realtime')).publishMailChanged(account.user_id, accountId, 'local');
      console.log(`✓ Saved sent email to database: ${emailId}`);
    } catch (saveError) {
      // Keep the files if COMMIT may have reached the server: their rows may exist.
      if (!commitAttempted) await discardStagedAttachments(staged);
      sentCopyError = String((saveError as Error)?.message || saveError).slice(0, 240);
      console.error('Sent message delivered but local Sent copy failed:', sentCopyError);
    }

    if (inReplyTo) await markAnsweredRead(account.user_id, accountId, inReplyTo, answeredId);
    // The Sent copy's id; a scheduled send runs in the worker, with no request, as a job.
    await recordActivity({ module: 'mail', action: 'sent', itemType: 'email', ownerId: account.user_id, itemId: sentCopyId, details: { account: accountId } });
    return { success: true, sent: true, messageId: signed?.messageId || info.messageId,
      sent_copy_state: sentCopyState, sent_copy_id: sentCopyId,
      ...(sentCopyError ? { sent_copy_error: sentCopyError,
        message: 'Message sent, but the local Sent copy failed. Do not resend the message.' } : {}) };
  } catch (error) {
    log.warn('mail', 'A send failed', { account_id: accountId, provider: 'smtp', code: (error as NodeJS.ErrnoException)?.code || (error as Error)?.name || 'Error' });
    throw error;
  }
}

// "Mark messages as read: On reply": the message answered, through the same
// writeback as the Read action; its copies in other accounts keep their state.
// A reply sent from Drafts knows the message only by its Message-ID: that is
// the copy in the account it is sent from, or the person's only one. The reply
// is already out, so a failure here only leaves the message unread.
async function markAnsweredRead(userId: string, accountId: string, messageId: string, answeredId: string | null) {
  try {
    const { settingValues } = require('./settings') as typeof import('./settings');
    if ((await settingValues('user', userId, userId)).mail_mark_read !== 'reply') return;
    const [copies] = await db.execute<RowDataPacket[]>('SELECT id, mail_account_id, is_read FROM emails WHERE user_id = ? AND message_id = ? AND is_draft = FALSE LIMIT 500', [userId, messageId]);
    const here = copies.filter(row => answeredId ? row.id === answeredId : row.mail_account_id === accountId);
    const rows = (answeredId || here.length || copies.length > 1 ? here : copies).filter(row => !toBooleanFlag(row.is_read));
    if (rows.length) await (require('./mail-writebacks') as typeof import('./mail-writebacks')).mutateMessages(userId, rows.map(row => String(row.id)), { read: 1 });
  } catch (error) {
    log.warn('mail', 'a replied message could not be marked read', { user_id: userId, code: (error as NodeJS.ErrnoException)?.code || (error as Error)?.name || 'Error' });
  }
}

const SEND_PENDING = { send_pending: true };
// It keeps send_pending, which 0.23.0 answers with SEND_IN_PROGRESS: after a
// rollback the message must not be reported as sent.
const SEND_UNKNOWN = { send_pending: true, send_unknown: true };
// A pending receipt whose send is not running in this process belongs to a
// send that crashed, or to the previous process during a handover (B-06).
// After this long it is reported as unknown instead of in progress.
const STALE_PENDING_SECONDS = 120;
const sendsInFlight = new Set<string>();

async function settleStalePending({ userId, clientKey, requestHash }: { userId: string; clientKey: string; requestHash: string }) {
  if (sendsInFlight.has(`${userId}:${clientKey}`)) return false;
  // updated_at is written in the session's UTC, like UTC_TIMESTAMP().
  const [result] = await db.execute<ResultSetHeader>(`UPDATE mail_command_receipts SET response_json = ?
    WHERE user_id = ? AND client_key = ? AND request_hash = ? AND JSON_EXTRACT(response_json, '$.send_pending') IS NOT NULL
      AND updated_at < UTC_TIMESTAMP() - INTERVAL ? SECOND`,
  [JSON.stringify(SEND_UNKNOWN), userId, clientKey, requestHash, STALE_PENDING_SECONDS]);
  return result.affectedRows === 1;
}

/**
 * Sends at most once per Idempotency-Key. A lost response or a second click
 * repeats the request; the key is claimed (in its own transaction) before
 * SMTP and holds the result after it, so a repeat gets that result, never a
 * second message:
 * - SEND_IN_PROGRESS while the first send runs;
 * - SEND_OUTCOME_UNKNOWN when the connection ended after the message was
 *   handed over, or the send stopped without a recorded outcome (a crash).
 *   The key stays taken; sending again is the person's decision, with a new key.
 * A send refused before the message was handed over (threw, or returned an
 * `error`) releases the key, so the same message can be sent again; `send`
 * must not fail once the message is out.
 */
async function sendOnce<T extends Record<string, unknown>>({ userId, clientKey, request }: { userId: string; clientKey?: string; request: unknown }, send: () => Promise<T>): Promise<T> {
  if (!clientKey) return send();
  const requestHash = crypto.createHash('sha256').update(JSON.stringify({ kind: 'send', request })).digest('hex');
  let claim;
  try {
    claim = await withTransaction(connection => recordReceipt({ userId, clientKey, requestHash, response: SEND_PENDING }, connection));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'IDEMPOTENCY_KEY_REUSED') {
      throw Object.assign(new Error(s('This message was already sent, or may have been, with different content. Check Sent before sending again.')), { status: 409, code: 'IDEMPOTENCY_KEY_REUSED' });
    }
    throw error;
  }
  if (claim.replayed) {
    const response = claim.response as Record<string, unknown>;
    if (response.send_unknown) throw outcomeUnknown();
    if (response.send_pending) {
      if (await settleStalePending({ userId, clientKey, requestHash })) throw outcomeUnknown();
      throw Object.assign(new Error(s('This message is still being sent. Wait a moment, then check Sent.')), { status: 409, code: 'SEND_IN_PROGRESS' });
    }
    return claim.response as T;
  }
  const flightKey = `${userId}:${clientKey}`;
  sendsInFlight.add(flightKey);
  try {
    const release = () => db.execute('DELETE FROM mail_command_receipts WHERE user_id = ? AND client_key = ? AND request_hash = ?', [userId, clientKey, requestHash])
      .catch((cleanup: unknown) => log.warn('mail', 'could not release the key of a failed send', { user_id: userId }, cleanup));
    let result: T;
    try {
      result = await send();
    } catch (error) {
      if ((error as { code?: unknown }).code === 'SEND_OUTCOME_UNKNOWN') {
        // A failure to record this leaves the key pending, which becomes unknown later.
        await finishReceipt({ userId, clientKey, requestHash, response: SEND_UNKNOWN })
          .catch((recordError: unknown) => log.warn('mail', 'could not record an unknown send outcome', { user_id: userId }, recordError));
      } else {
        await release();
      }
      throw error;
    }
    if (result.error) { await release(); return result; }
    // The message is out; a failure to record that leaves the key pending, which refuses a resend.
    await finishReceipt({ userId, clientKey, requestHash, response: result })
      .catch((error: unknown) => log.warn('mail', 'could not record a sent message', { user_id: userId }, error));
    return result;
  } finally {
    sendsInFlight.delete(flightKey);
  }
}

export {
  replyThreading,
  draftThreading,
  sendEmail,
  sendOnce,
  STALE_PENDING_SECONDS,
};
export type { ReplyThreading };
