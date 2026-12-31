import type { RowDataPacket } from 'mysql2/promise';
import type { RouteRequest, ApiError } from '../types';
import crypto from 'crypto';
import { db } from '../state';
import {
  ensureDefaultMailFoldersForUser,
  sendEmail,
  sendOnce,
  replyThreading,
  deleteStoredAttachmentFiles,
} from '../services/mail';
import { adoptReplies, resolveThreadKey, storedReferences } from '../services/mail-threading';
import type { ReplyThreading } from '../services/mail-send';
import type { PoolConnection } from 'mysql2/promise';
import { deleteDraftUnlessSending, loadDraftEmail, loadMailAccountForDraft, saveDraftMutation, takeOverProviderDraft } from '../services/mail-drafts';
import { assertDraftEditable, releaseStoppedSend, sendDraftNow } from '../services/mail-scheduled-send';
import { cellBars, markCells, withoutStyles, withoutTags } from '../services/html-text';
import { normalizeRecipients } from '../services/mail-recipients';
import { filesFromStorage } from '../services/mail-attachments';
import { extractMailRouteId, routeError, idempotencyKey } from './mail-route-helpers';
import { recordReceipt } from '../services/mail-engine/repository';
import { smimeRequest } from '../services/smime-send';

type Request = RouteRequest & { url: string; params: Record<string, string> };
interface Input {
  account_id?: string;
  isHtml?: boolean;
  to?: string;
  cc?: string;
  bcc?: string;
  subject?: string;
  body?: string;
  body_html?: string;
  /** A formatted body's plain-text version, from the composer. */
  text?: unknown;
  /** Files with their content (dataBase64), or `attachment_id`: a file of one of the person's stored messages, copied here. */
  attachments?: unknown;
  existing_attachment_ids?: unknown[] | null;
  /** The UniHub id of the message a reply answers; on a draft, null or '' removes the reply link. */
  in_reply_to_email_id?: unknown;
  /** contracts/smime.ts SmimeSendRequest; a draft keeps it. */
  smime?: unknown;
  /** The version of the draft this save was written on, as a save or the open message answered it: refused (409 DRAFT_CHANGED) when another is stored. */
  draft_version?: unknown;
}

const MAIL_DRAFT_FOLDER = 'drafts';
// One key makes one draft, whatever the repeat of a first save holds.
const FIRST_SAVE = crypto.createHash('sha256').update('first save of a draft').digest('hex');
const RECIPIENT_FIELDS = ['to', 'cc', 'bcc'] as const;
const MAX_RECIPIENT_FIELD_LENGTH = 10000;

/** A refusal, such as a draft changed on another device, is the caller's to read; only a failure of the server is logged. */
function draftError(error: unknown, answer: ReturnType<typeof routeError>) {
  if (answer.status >= 500) console.error('Draft error:', error);
  return answer;
}

function recipientFieldError(body: Input | undefined) {
  for (const field of RECIPIENT_FIELDS) {
    const value = body?.[field];
    if (value === undefined || value === null) continue;
    if (typeof value !== 'string') return `${field} must be a string`;
    if (value.length > MAX_RECIPIENT_FIELD_LENGTH) return `${field} is too long`;
    if (/[\r\n]/.test(value)) return `${field} must be on one line`;
  }
  return null;
}

function htmlToDraftText(value: unknown) {
  return cellBars(withoutTags(markCells(withoutStyles(String(value || '')))
    .replace(/<br\s*\/?>|(?=<tr[\s>])/gi, '\n')
    .replace(/<\/p>/gi, '\n\n'))
    .replace(/&nbsp;/g, ' ')
    .replace(/(?<!\s)\s+\n/g, '\n')
    .replace(/[ \t]+/g, ' '))
    .trim();
}

const draftRecipients = (value: unknown) => {
  const recipients = normalizeRecipients(value);
  return recipients.length ? JSON.stringify(recipients) : null;
};

// A composer names each file it uploads (client_id); the answer pairs those
// names with the attachments they became, so the composer never guesses which
// stored attachment is which of its files.
const CLIENT_ID = /^[A-Za-z0-9-]{1,64}$/;
function uploadedAttachments(attachments: unknown, ids: string[]) {
  if (!Array.isArray(attachments)) return [];
  return ids.flatMap((id, index) => {
    const clientId = (attachments[index] as { client_id?: unknown } | null)?.client_id;
    return typeof clientId === 'string' && CLIENT_ID.test(clientId) ? [{ client_id: clientId, id }] : [];
  });
}

// A reply draft keeps the threading of the message it answers (0.24), so a
// reply finished later from Drafts still goes out with In-Reply-To and
// References. The draft's own conversation is the parent's.
async function draftThreadColumns(connection: PoolConnection, { userId, draftId, threading, subject, participants }:
  { userId: string; draftId: string; threading: ReplyThreading | null; subject: string | null; participants: string[] }) {
  const messageId = `<draft-${draftId}@unihub.local>`;
  const threadKey = threading?.threadKey ?? await resolveThreadKey(connection, { userId, emailId: draftId, messageId,
    inReplyTo: threading?.inReplyTo ?? null, references: threading?.references ?? [], subject, receivedAt: new Date(), participants });
  return { in_reply_to: threading?.inReplyTo ?? null, references_header: storedReferences(threading?.references ?? []), thread_key: threadKey,
    adopt: () => adoptReplies(connection, { userId, messageId, threadKey }) };
}
const replyLinkGiven = (value: unknown) => value !== undefined;
const replyLinkRemoved = (value: unknown) => value === null || value === '';

const routes = {
  'POST /api/mail/drafts': async (req: Request, userId: string | null, body: Input) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };

    const earlier: { draft_id?: string } = {};
    try {
      const invalidRecipients = recipientFieldError(body);
      if (invalidRecipients) return { error: invalidRecipients, status: 400 };
      const clientKey = idempotencyKey(req);
      const account = await loadMailAccountForDraft(userId, body?.account_id);
      if (!account) return { error: 'Account not found', status: 404 };

      const draftId = crypto.randomUUID();
      const isHtml = body?.isHtml !== false;
      const draftBody = String(body?.body_html ?? body?.body ?? '');
      const bodyText = isHtml ? (typeof body?.text === 'string' ? body.text : htmlToDraftText(draftBody)) : draftBody;
      const bodyHtml = isHtml ? draftBody : null;
      const subject = String(body?.subject ?? '');
      const threading = replyLinkRemoved(body?.in_reply_to_email_id) ? null : await replyThreading(userId, body?.in_reply_to_email_id);
      const participants = [account.email_address, ...normalizeRecipients(body?.to), ...normalizeRecipients(body?.cc), ...normalizeRecipients(body?.bcc)];
      const smime = smimeRequest(body?.smime);

      await ensureDefaultMailFoldersForUser(userId);
      const attachments = await filesFromStorage(userId, body?.attachments);
      const ids = await saveDraftMutation({ db, userId, emailId: draftId, isNew: true, body: { ...body, attachments },
        deleteFiles: deleteStoredAttachmentFiles,
        mutate: async (connection) => {
        if (clientKey) {
          const claim = await recordReceipt({ userId, clientKey, requestHash: FIRST_SAVE, response: { draft_id: draftId } }, connection);
          if (claim.replayed) {
            Object.assign(earlier, claim.response);
            throw new Error('Saved already: undone here, answered below');
          }
        }
        const thread = await draftThreadColumns(connection, { userId, draftId, threading, subject: subject || null, participants });
        await connection.execute(
        `INSERT INTO emails
          (id, user_id, mail_account_id, message_id, subject, from_address, from_name, to_addresses,
           cc_addresses, bcc_addresses, body_text, body_html, has_attachments, received_at, folder, is_read, is_draft,
           in_reply_to, references_header, thread_key, smime_signature, smime_encryption)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, UTC_TIMESTAMP(), ?, TRUE, TRUE, ?, ?, ?, ?, ?)`,
        [
          draftId,
          userId,
          account.id,
          `<draft-${draftId}@unihub.local>`,
          subject || null,
          account.email_address,
          account.display_name || null,
          JSON.stringify(normalizeRecipients(body?.to)),
          draftRecipients(body?.cc),
          draftRecipients(body?.bcc),
          bodyText || null,
          bodyHtml,
          MAIL_DRAFT_FOLDER,
          thread.in_reply_to,
          thread.references_header,
          thread.thread_key,
          smime.sign ? 'requested' : null,
          smime.encrypt ? 'requested' : null,
        ]
        );
        await thread.adopt();
        },
      });

      (require('../services/realtime') as typeof import('../services/realtime')).publishMailChanged(userId, account.id, 'local');
      return { draft: await loadDraftEmail(userId, draftId), uploaded: uploadedAttachments(body?.attachments, ids) };
    } catch (error) {
      // The answer to the first save was lost: this one goes to the same draft, as its window's next save. It knows no version to name.
      if (earlier.draft_id) return routes['PUT /api/mail/drafts/:id'](Object.create(req, { params: { value: { id: earlier.draft_id } } }), userId, { ...body, draft_version: undefined });
      return draftError(error, routeError(error, 'Failed to save draft'));
    }
  },

  'PUT /api/mail/drafts/:id': async (req: Request, userId: string | null, body: Input) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };

    try {
      const invalidRecipients = recipientFieldError(body);
      if (invalidRecipients) return { error: invalidRecipients, status: 400 };
      const asked = extractMailRouteId(req)!;
      const own = await loadDraftEmail(userId, asked);
      const taken = own ? null : await takeOverProviderDraft(userId, asked, body ?? {});
      const draftId = taken?.id ?? asked;
      const current = own ?? (taken && await loadDraftEmail(userId, draftId));
      if (!current) return { error: 'Draft not found', status: 404, code: 'DRAFT_NOT_FOUND' };
      // A scheduled draft stays editable until it goes out.
      await assertDraftEditable(userId, draftId);

      let account = null;
      if (body?.account_id !== undefined && body.account_id !== current.mail_account_id) {
        account = await loadMailAccountForDraft(userId, body.account_id);
        if (!account) return { error: 'Account not found', status: 404 };
      }

      const updates = ['received_at = UTC_TIMESTAMP()', 'folder = ?', 'is_draft = TRUE', 'is_read = TRUE'];
      const params: (string | null)[] = [MAIL_DRAFT_FOLDER];

      if (account) {
        updates.push('mail_account_id = ?', 'from_address = ?', 'from_name = ?');
        params.push(account.id, account.email_address, account.display_name || null);
      }
      if (body?.to !== undefined) {
        updates.push('to_addresses = ?');
        params.push(JSON.stringify(normalizeRecipients(body.to)));
      }
      if (body?.cc !== undefined) {
        updates.push('cc_addresses = ?');
        params.push(draftRecipients(body.cc));
      }
      if (body?.bcc !== undefined) {
        updates.push('bcc_addresses = ?');
        params.push(draftRecipients(body.bcc));
      }
      if (body?.smime !== undefined) {
        const smime = smimeRequest(body.smime);
        updates.push('smime_signature = ?', 'smime_encryption = ?');
        params.push(smime.sign ? 'requested' : null, smime.encrypt ? 'requested' : null);
      }
      if (body?.subject !== undefined) {
        updates.push('subject = ?');
        params.push(String(body.subject || '') || null);
      }
      if (body?.body !== undefined || body?.body_html !== undefined) {
        const isHtml = body?.isHtml !== false;
        const draftBody = String(body.body_html ?? body.body ?? '');
        updates.push('body_text = ?', 'body_html = ?');
        params.push(isHtml ? (typeof body.text === 'string' ? body.text : htmlToDraftText(draftBody)) || null : draftBody || null, isHtml ? draftBody : null);
      }

      const relink = replyLinkGiven(body?.in_reply_to_email_id);
      const threading = relink && !replyLinkRemoved(body?.in_reply_to_email_id) ? await replyThreading(userId, body?.in_reply_to_email_id) : null;

      // Taken over by this save, the draft has its files already.
      const files = taken?.uploaded ? {} : { attachments: await filesFromStorage(userId, body?.attachments), existing_attachment_ids: body?.existing_attachment_ids };
      const ids = await saveDraftMutation({ db, userId, emailId: draftId, body: files,
        // Taken over just now, it holds what the original held.
        version: taken?.uploaded || typeof body?.draft_version !== 'string' ? undefined : body.draft_version,
        deleteFiles: deleteStoredAttachmentFiles,
        mutate: async (connection) => {
          const thread = relink ? await draftThreadColumns(connection, { userId, draftId, threading,
            subject: body?.subject !== undefined ? String(body.subject || '') || null : current.subject,
            participants: [account?.email_address ?? current.from_address, ...normalizeRecipients(body?.to ?? current.to_addresses),
              ...normalizeRecipients(body?.cc ?? current.cc_addresses)] }) : null;
          const threadUpdates = thread ? ['in_reply_to = ?', 'references_header = ?', 'thread_key = ?'] : [];
          await connection.execute(
            `UPDATE emails SET ${[...updates, ...threadUpdates].join(', ')} WHERE id = ? AND user_id = ? AND is_draft = TRUE`,
            [...params, ...(thread ? [thread.in_reply_to, thread.references_header, thread.thread_key] : []), draftId, userId]
          );
          await thread?.adopt();
        },
      });

      return { draft: await loadDraftEmail(userId, draftId), uploaded: uploadedAttachments(body?.attachments, taken?.uploaded ?? ids) };
    } catch (error) {
      return draftError(error, routeError(error, 'Failed to update draft'));
    }
  },

  'DELETE /api/mail/drafts/:id': async (req: Request, userId: string | null) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };

    try {
      // Refused while the draft is being sent (by hand or scheduled).
      const draftId = extractMailRouteId(req)!;
      await releaseStoppedSend(userId, draftId);
      const result = await deleteDraftUnlessSending(userId, draftId);
      if (!('error' in result)) (require('../services/realtime') as typeof import('../services/realtime')).publishMailChanged(userId, null, 'local');
      return result;
    } catch (error) {
      return draftError(error, routeError(error, 'Failed to delete draft'));
    }
  },

  'POST /api/mail/drafts/:id/send': async (req: Request, userId: string | null, body: Input) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };

    try {
      const draftId = extractMailRouteId(req, 2)!;
      const replyTo = body?.in_reply_to_email_id;
      // Sent now: the draft is reserved, replacing a schedule for it (refused
      // while another send of it runs). A repeat after a lost response gets
      // the first result from its key, before the (deleted) draft is looked up.
      return await sendDraftNow(userId, draftId, idempotencyKey(req), replyTo);
    } catch (error) {
      console.error('Send draft error:', (error as NodeJS.ErrnoException)?.code || (error as Error)?.name || 'Error');
      return routeError(error, 'Failed to send draft');
    }
  },

  // Emails endpoints

  'POST /api/mail/send': async (req: Request, userId: string | null, body: Input) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };

    try {
      const { account_id, to, cc, bcc, subject, body: emailBody, isHtml, text, attachments, in_reply_to_email_id } = body;
      const smime = smimeRequest(body.smime);
      const invalidRecipients = recipientFieldError(body);
      if (invalidRecipients) return { error: invalidRecipients, status: 400 };
      if (attachments !== undefined && !Array.isArray(attachments)) {
        return { error: 'attachments must be an array', status: 400 };
      }
      if (!account_id || !(to?.trim() || cc?.trim() || bcc?.trim()) || !subject || (!emailBody && !attachments?.length)) {
        return { error: 'Missing required fields', status: 400 };
      }

      // Verify account belongs to user
      const [accounts] = await db.execute<RowDataPacket[]>(
        'SELECT id FROM mail_accounts WHERE id = ? AND user_id = ?',
        [account_id, userId]
      );
      if (accounts.length === 0) return { error: 'Account not found', status: 404 };

      const message = { to: to || '', cc, bcc, subject, body: emailBody || '', isHtml, ...(typeof text === 'string' ? { text } : {}), attachments: attachments || [],
        ...(smime.sign ? { smime } : {}) };
      return await sendOnce({ userId, clientKey: idempotencyKey(req), request: { account_id, ...message, in_reply_to_email_id } }, async () => {
        const result = await sendEmail({ userId, accountId: account_id }, { ...message, attachments: await filesFromStorage(userId, message.attachments), ...(await replyThreading(userId, in_reply_to_email_id) ?? {}) });
        return { ...result, success: true, messageId: result.messageId };
      });
    } catch (error) {
      // SMTP errors carry the rejected recipients in their message and fields; the log gets the kind only.
      console.error('Send email error:', (error as NodeJS.ErrnoException)?.code || (error as Error)?.name || 'Error');
      return routeError(error, 'Failed to send email');
    }
  },
};

export = routes;
