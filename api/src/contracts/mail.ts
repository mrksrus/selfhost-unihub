// Request and response shapes of the 0.24 mail routes (F11). The frontend
// imports these as types only.

/** PUT /api/mail/accounts/:id/signature. Empty text clears the signature. */
export interface SignatureRequest { html: string; text: string }
export interface SignatureResponse { id: string; signature_html: string | null; signature_text: string | null }

export interface MailTemplate {
  id: string;
  name: string;
  subject: string;
  /** Rich version; null for a plain-text template. */
  body_html: string | null;
  body_text: string;
  updated_at: string;
}
/** POST /api/mail/templates and PUT /api/mail/templates/:id. */
export interface MailTemplateRequest { name: string; subject?: string; body_html?: string | null; body_text?: string }
export interface MailTemplatesResponse { templates: MailTemplate[] }
export interface MailTemplateResponse { template: MailTemplate }

/** A draft's scheduled send (POST/DELETE /api/mail/drafts/:id/schedule; list rows carry scheduled_send_at, scheduled_send_status and scheduled_send_error). */
export interface ScheduledSend {
  email_id: string;
  send_at: string;
  /** scheduled, being sent, sent (the draft could not be removed), failed (not sent) or unknown (may have been sent: check Sent). */
  status: 'scheduled' | 'sending' | 'sent' | 'failed' | 'unknown';
  last_error: string | null;
}
/** POST /api/mail/drafts/:id/schedule: a chosen time, or a send delay the server counts from now by its own clock. */
export type ScheduleRequest = { send_at: string } | { delay_seconds: number }
export interface ScheduleResponse { schedule: ScheduledSend }
/** POST /api/mail/emails/:id/snooze */
export interface SnoozeRequest { until: string }
export interface SnoozeResponse { id: string; snoozed_until: string | null }
/** GET /api/mail/emails/:id/remote-images: the ticket the message's image addresses carry to GET /api/mail/remote-image. */
export interface RemoteImageTicketResponse { ticket: string; expires_at: string }

/**
 * One server copy of a mail folder as UniHub last read it (GET /api/mail/folders,
 * `server_copies`): the account, the mailbox's exact name there and its
 * generation, UIDVALIDITY and, where the server has OBJECTID, MAILBOXID. A
 * folder deleted and created again under the same name has another
 * generation. uidvalidity is null while UniHub has not read the mailbox yet.
 */
export interface FolderServerCopy { account_id: string; remote_name: string; uidvalidity: string | null; mailbox_id: string | null }
/**
 * DELETE /api/mail/folders/:slug?server=1: the copies the person was shown.
 * The server deletes only those, and only while each still has that generation.
 */
export interface FolderDeleteRequest { copies: FolderServerCopy[] }
/**
 * What happened to each copy, in the details of 409 FOLDER_PARTLY_DELETED
 * (and of a 502 whose DELETE went unanswered): deleted (or already gone),
 * changed since it was shown (refresh and try again), refused by the server,
 * unknown (a DELETE was sent but its answer never came), or not tried after
 * an earlier one failed.
 */
export interface FolderCopyOutcome { account_id: string; email_address: string; outcome: 'deleted' | 'changed' | 'failed' | 'unknown' | 'not_tried' }
export interface FolderPartlyDeletedDetails {
  deleted_on: string[];
  remaining_on: string[];
  /** Whether UniHub's own copy of the deleted ones was updated. */
  settled: boolean;
  copies: FolderCopyOutcome[];
}
/**
 * PUT /api/mail/folders/:slug for a folder with a server copy: its new own
 * name and its new parent (a folder or a level of the same account, as
 * POST's `parent_id`; null is the top level). Either may be left out.
 * Answers the folder list once the mail server renamed it, or 202
 * `{ pending: true }` when it has not answered yet; the list then shows the
 * folder `moving` until it has.
 */
export interface FolderMoveRequest { name?: string; parent_id?: string | null }
