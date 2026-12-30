import { api } from '@/lib/api';
import { unwrap } from '@/lib/api-error';
import type { Email } from '@/lib/mail-api';
import { t } from '@/i18n';

/**
 * A file to upload, or with `attachment_id` a received message's file the server copies itself; client_id names it so a
 * draft save can answer which attachment it became.
 */
export type AttachmentPayload = Array<{ filename: string; contentType: string; size: number; client_id?: string } & ({ dataBase64: string } | { attachment_id: string })>;

export interface OutgoingMessage {
  account_id: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  isHtml: boolean;
  /** A formatted message's plain-text version, sent beside its HTML. */
  text?: string;
  /** Sign the message (S/MIME); a draft keeps the choice. */
  smime?: import('../../api/src/contracts/smime').SmimeSendRequest;
}

export interface DraftInput extends OutgoingMessage, ReplyThreading {
  /** Attachments of the stored draft that stay; the others are removed. */
  existing_attachment_ids?: string[];
  attachments?: AttachmentPayload;
  /** The `draft_version` this save was written on: refused (DRAFT_CHANGED) when another window or device stored something else since. */
  draft_version?: string;
}

// sendKey is the Idempotency-Key of the composed message: a repeat after a
// lost response returns the first result instead of sending twice.
const keyed = (sendKey: string) => ({ headers: { 'Idempotency-Key': sendKey } });

/**
 * What a reply answers: the server puts that message's id in In-Reply-To and
 * References. A draft saved with it keeps the link, so the reply still
 * carries them when it is sent later from Drafts.
 */
export type ReplyThreading = { in_reply_to_email_id?: string };

export async function sendMessage(message: OutgoingMessage & ReplyThreading & { attachments?: AttachmentPayload }, sendKey: string) {
  return unwrap(await api.post('/mail/send', message, keyed(sendKey)));
}

/** Sends a stored draft; the server removes it once sent. */
export async function sendDraft(draftId: string, sendKey: string, threading: ReplyThreading = {}) {
  unwrap(await api.post(`/mail/drafts/${draftId}/send`, threading.in_reply_to_email_id ? threading : undefined, keyed(sendKey)));
}

type SavedDraft = { draft: Email; uploaded?: Array<{ client_id: string; id: string }> };

/**
 * Creates the draft, or updates it when draftId names one. Returns the stored
 * draft and, for each uploaded file that had a client_id, the attachment it became.
 * `key` names the draft a first save creates: the same save again finds it instead of making a second one.
 */
export async function saveDraft(draftId: string | null, draft: DraftInput, key?: string) {
  const saved = unwrap(draftId
    ? await api.put<SavedDraft>(`/mail/drafts/${draftId}`, draft)
    : await api.post<SavedDraft>('/mail/drafts', draft, key ? keyed(key) : undefined));
  if (!saved?.draft) throw new Error(t('Failed to save draft'));
  return { draft: saved.draft, uploaded: saved.uploaded ?? [] };
}

export async function deleteDraft(draftId: string) {
  unwrap(await api.delete(`/mail/drafts/${draftId}`));
}

/** The content of a stored attachment. */
export const fetchAttachment = async (attachmentId: string) => (await api.getBlob(`/mail/attachments/${attachmentId}`)).blob;
