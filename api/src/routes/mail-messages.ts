import type { RowDataPacket } from 'mysql2/promise';
import type { RouteRequest, ApiError } from '../types';
import { presentMailFiling } from '../services/mail-filing';
import { mailListColumns, mailListView, presentMailListRow, SCHEDULED_SEND_SQL } from '../services/mail-list';
import { pendingMoveSql } from '../services/mail-folder-view';
import { keepsSnoozedInLists } from '../services/mail-snooze';
import { parseStoredRecipients, providerDraftRecipients, replyToRecipients } from '../services/mail-recipients';
import { db } from '../state';
import { trMaybe } from '../i18n';
import { currentLanguage } from '../i18n/language';
import { draftVersion } from '../services/mail-drafts';
import { attachmentFileForUser, filesNotShown } from '../services/mail-attachments';
import { tasksForEmail } from '../services/email-tasks';
import { isModuleEnabled } from '../services/module-settings';
import { appLockRefusal } from '../services/devices';
import { toBooleanFlag } from '../services/mail';
import { publishMailChanged } from '../services/realtime';
import { checkOnOpening, smimeDetail } from '../services/smime-open';
import { pendingFlagSql, EFFECTIVE_READ_SQL, EFFECTIVE_STAR_SQL, extractMailRouteId, routeError } from './mail-route-helpers';

type Request = RouteRequest & { url: string; params: Record<string, string> };
type Input = unknown;

export = {
  'GET /api/mail/emails': async (req: Request, userId: string | null) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };

    let query: string | undefined, params: (string | number | Date | null)[] | undefined, folder: string | null | undefined, accountId: string | null | undefined;
    try {
      const url = new URL(req.url, `http://${req.headers.host}`);
      // The view and row shape are shared with the conversation list (services/mail-list.ts).
      const view = mailListView(url.searchParams, userId, await keepsSnoozedInLists(userId));
      ({ folder, accountId, params } = view);
      const { hasFolderFilter, hasAccountFilter, includeCount, limit, offset, page, whereSql } = view;

      // Use template literals for LIMIT/OFFSET since they're already sanitized integers
      // This avoids parameter binding issues with mysql2
      // The order of idx_emails_user_date, as in the conversation list: the scan stops
      // after one page. With id DESC the database read and sorted the whole view.
      query = `
        SELECT ${await mailListColumns(userId)}
        FROM emails
        WHERE ${whereSql}
        ORDER BY received_at DESC, id ASC
        LIMIT ${limit + 1} OFFSET ${offset}`;

      // Get total count for pagination
      // The count and the page run at once.
      const [countResult, [rows]] = await Promise.all([
        includeCount ? db.execute<RowDataPacket[]>(`SELECT COUNT(*) as total FROM emails WHERE ${whereSql}`, params) : null,
        db.execute<RowDataPacket[]>(query, params),
      ]);
      const total = countResult ? countResult[0][0]?.total || 0 : null;
      // One row past the page says whether a next page exists, without a count.
      const emails = rows.slice(0, limit);
      console.log(`[API] GET /api/mail/emails: Found ${emails.length} emails for user ${userId}, folder ${hasFolderFilter ? folder : 'all'}, account ${hasAccountFilter ? accountId : 'all'}, total ${includeCount ? total : 'not requested'}`);

      const lang = await currentLanguage();
      const parsedEmails = emails.map(email => presentMailListRow(email, view, lang));
      return {
        emails: parsedEmails,
        pagination: {
          total,
          limit,
          offset,
          page,
          totalPages: includeCount ? Math.ceil(total / limit) : null,
          hasMore: rows.length > limit,
        }
      };
    } catch (error) {
      console.error(`[API] GET /api/mail/emails ERROR:`, (error as ApiError).message);
      console.error(`[API] Query:`, query || 'N/A');
      console.error(`[API] Folder:`, folder || 'N/A', `AccountId:`, accountId || 'N/A');
      console.error(`[API] Error stack:`, (error as ApiError).stack);
      return routeError(error, 'Failed to get emails');
    }
  },

  'GET /api/mail/emails/:id': async (req: Request, userId: string | null) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };

    try {
      const id = extractMailRouteId(req)!;
      await checkOnOpening(userId, id);
      const [emails] = await db.execute<RowDataPacket[]>(
        `SELECT emails.*, ${EFFECTIVE_READ_SQL} AS effective_is_read,
          ${EFFECTIVE_STAR_SQL} AS effective_is_starred,
          ${pendingFlagSql('read')} AS read_sync_pending,
          ${pendingFlagSql('star')} AS star_sync_pending,
          ${SCHEDULED_SEND_SQL},
          COALESCE(${pendingMoveSql}, folder) AS folder,
          EXISTS (SELECT 1 FROM smime_peer_certificates p WHERE p.email = LOWER(emails.from_address)
            AND p.last_seen_at > UTC_TIMESTAMP() - INTERVAL 90 DAY) AS earlier_signed FROM emails WHERE id = ? AND user_id = ?`,
        [id, userId]
      );

      if (emails.length === 0) {
        return { error: 'Email not found', status: 404 };
      }

      const email = emails[0];
      const { effective_is_read, effective_is_starred, earlier_signed, ...storedEmail } = email;
      // Parse JSON fields
      const parsedEmail: Record<string, unknown> = {
        ...presentMailFiling(storedEmail),
        to_addresses: parseStoredRecipients(email.to_addresses),
        cc_addresses: parseStoredRecipients(email.cc_addresses),
        bcc_addresses: parseStoredRecipients(email.bcc_addresses),
        ...(email.folder === 'drafts' && !email.is_draft ? await providerDraftRecipients(email, userId) : {}),
        reply_to_addresses: await replyToRecipients(email.raw_storage_path, userId, email.from_address),
        is_read: toBooleanFlag(effective_is_read),
        is_starred: toBooleanFlag(effective_is_starred),
        read_sync_pending: !!email.read_sync_pending,
        star_sync_pending: !!email.star_sync_pending,
        is_draft: !!email.is_draft,
        scheduled_send_error: trMaybe(await currentLanguage(), email.scheduled_send_error),
        smime_detail: smimeDetail(email.smime_detail),
        // A received message without S/MIME from an address whose signed mail was seen within 90 days.
        smime_earlier_signed: !!Number(earlier_signed) && !email.is_draft && email.folder !== 'sent' && !email.smime_signature && !email.smime_encryption,
      };

      const [attachments] = await db.execute<RowDataPacket[]>(
        'SELECT id, filename, content_type, size_bytes, content_id FROM email_attachments WHERE email_id = ? AND user_id = ? ORDER BY filename',
        [id, userId]
      );

      if (email.is_draft || email.folder === 'drafts') parsedEmail.draft_version = draftVersion(email, attachments);
      // A locked message's only file is its own ciphertext; the raw archive keeps it.
      parsedEmail.attachments = email.smime_encryption === 'locked' ? [] : filesNotShown(attachments, email.body_html).map(att => ({
        id: att.id,
        filename: att.filename,
        content_type: att.content_type,
        size_bytes: att.size_bytes,
      }));
      // Stored while a picture in the text still counted as a file: the paper clip goes once the message was opened.
      if (email.has_attachments && !email.is_draft && email.smime_encryption !== 'locked' && !(parsedEmail.attachments as unknown[]).length) {
        parsedEmail.has_attachments = 0;
        await db.execute('UPDATE emails SET has_attachments = 0 WHERE id = ? AND user_id = ?', [id, userId]);
        publishMailChanged(userId, email.mail_account_id, 'local');
      }

      // The tasks made from this email are Calendar data: none while that
      // module is off, or locked for this device (the app lock gate).
      parsedEmail.tasks = await isModuleEnabled(userId, 'calendar') && !await appLockRefusal(userId, req.sessionDeviceId ?? null, ['calendar'])
        ? await tasksForEmail(userId, id) : [];

      return { email: parsedEmail };
    } catch (error) {
      return routeError(error, 'Failed to get email');
    }
  },

  'GET /api/mail/attachments/:id': async (req: Request, userId: string | null) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };

    try {
      const file = await attachmentFileForUser(userId, extractMailRouteId(req)!);
      if (!file) return { error: 'Attachment not found', status: 404 };
      // The bounded-memory download response used by recordings/backups.
      return {
        __streamPath: file.path,
        __contentLength: file.size,
        __contentType: file.contentType,
        __filename: file.filename,
      };
    } catch (error) {
      console.error('[ATTACH] Error:', error);
      return routeError(error, 'Failed to fetch attachment');
    }
  },
};
