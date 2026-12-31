import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { deleteDraft, fetchAttachment, saveDraft, sendDraft, sendMessage, type AttachmentPayload, type DraftInput, type OutgoingMessage, type ReplyThreading } from '@/lib/mail-compose-api';
import { contentMissing, fetchMailDetail, invalidateMailQueries, mailQueryKeys, type Email, type EmailAttachment } from '@/lib/mail-api';
import { answered, ApiError, hasCode } from '@/lib/api-error';
import { cancelMailSchedule, createMailTemplate, mailTemplatesKey, scheduleMailDraft, type MailTemplate } from '@/lib/mail-essentials-api';
import { contactsQueryOptions } from '@/lib/contacts-api';
import { sharedContactsQueryOptions } from '@/lib/address-books-api';
import { plainTextToHtml, sanitizeComposeHtml, sanitizeReturnTo, isComposeBodyEmpty, isComposeMeaningful, attachmentRefusal, pictureBytes } from '@/lib/mail-compose';
import { composePath, parseMailto } from '@/lib/mailto';
import { composeBody, convertBody, quoteOf, responseRecipients, responseSubject, signatureFor, type BodyParts, type ComposeFormat, type ResponseMode } from '@/lib/compose-body';
import { htmlToPlainText } from '@/lib/html-text';
import { formatWhen } from '@/lib/mail-times';
import { addressedRecipients, looksLikeAddress, recipientAddress } from '@/lib/recipient-chips';
import { smimeRecipientsQueryOptions } from '@/lib/smime-api';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useToast } from '@/hooks/use-toast';
import { useServerEventsConnected } from '@/hooks/use-server-events';
import { sendFailureToast } from '@/components/mail/send-failure-toast';
import { scheduledSendToast, sendDelayToast } from '@/components/mail/scheduled-send-toast';
import { useSessionScope } from '@/lib/session-scope';
import { useUserTimezone } from '@/contexts/useAuth';
import { useMailAccounts } from '@/hooks/use-mail-queries';
import { sharedDone } from '@/lib/platform';
import { takeShared } from '@/lib/share';
import { mailAccountSettingsQueryOptions, selectUserSetting, userSettingsQueryOptions } from '@/lib/settings-api';
import type { ModulePreference } from '@/lib/modules';
import {
  formatRecipient, getContactDisplayName,
  type ComposeAttachment, type ComposeForm, type ComposeMode, type ContactEmailSuggestion, type StoredFile,
} from '@/components/mail/mail-page-model';
import { t } from '@/i18n';

type RecipientField = 'to' | 'cc' | 'bcc';

/** The content of a stored file; null when the server has it no more or cannot read it. */
const storedContent = ({ id, filename }: EmailAttachment) => fetchAttachment(id).catch((error: Error & { status?: number }) => {
  if (error.status === 404 || error.status === 500) return null;
  throw new Error(t('Failed to read {name}', { name: filename }));
});

const EMPTY_COMPOSE_FORM: ComposeForm = { to: '', cc: '', bcc: '', subject: '', body: '' };
/** A stored message's files as the composer adds them: the server copies them when it saves the draft or sends the message. */
const storedFile = ({ id, filename, size_bytes, content_type }: EmailAttachment): StoredFile => ({ attachmentId: id, name: filename, size: size_bytes, type: content_type, lastModified: 0 });
const storedFiles = (email: Email) => (email.attachments ?? []).map(storedFile);
/** A save refused because the draft was deleted, sent or changed by another window, device or mail program. */
const changedOrGone = (error: unknown): error is ApiError => hasCode(error, 'DRAFT_NOT_FOUND') || hasCode(error, 'DRAFT_CHANGED');
const withoutFiles = (lost: string[]) => lost.length ? t('Files that are gone with the old draft: {files}', { files: lost.join(', ') }) : '';
const asAttachments = (files: ComposeAttachment['file'][]): ComposeAttachment[] => files.map(file => ({ id: crypto.randomUUID(), file }));
/** What encryption a stored draft asks for; one that another mail program encrypted stays so. */
const encrypts = ({ smime_encryption: state }: Email) => state === 'requested' || state === 'decrypted';
/** A recipients field as it is sent: without empty entries and names typed without an address. */
const sendable = (value: string) => addressedRecipients(value).join(', ');
/** A link's recipients as bare addresses: a name the link brings could pass itself off as the address. */
const linkRecipients = (value: string | null) => addressedRecipients(value ?? '').map(recipientAddress).join(', ');

const fileToBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error(t('Failed to read {name}', { name: file.name })));
        return;
      }
      const base64 = reader.result.split(',')[1] || '';
      resolve(base64);
    };
    reader.onerror = () => reject(new Error(t('Failed to read {name}', { name: file.name })));
    reader.readAsDataURL(file);
  });

// Each file carries its composer id, so a draft save answers which stored
// attachment it became.
const buildAttachmentPayload = (attachments: ComposeAttachment[]): Promise<AttachmentPayload> =>
  Promise.all(
    attachments.map(async ({ id, file }) => ({
      filename: file.name,
      contentType: file.type || 'application/octet-stream',
      size: file.size,
      client_id: id,
      ...('attachmentId' in file ? { attachment_id: file.attachmentId } : { dataBase64: await fileToBase64(file) }),
    }))
  );

/** An added file in the draft: being uploaded with a save, stored with it, or that save failed. */
export type AttachmentUpload = 'uploading' | 'saved' | 'failed';

interface ComposeOptions {
  /** The account in view, which a new message starts from; virtual views (all, legacy) have none. */
  activeMailAccountId: string | null;
  /** The selected view, including virtual ones. Only restarts the autosave timer. */
  selectedAccount: string | null;
  isMobile: boolean;
}

/**
 * Compose, reply, forward and draft state. The dialog (new messages and
 * mobile) and the desktop inline reply share this one state.
 */
export function useMailCompose({ activeMailAccountId, selectedAccount, isMobile }: ComposeOptions) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [isComposeOpen, setIsComposeOpen] = useState(false);
  const openRef = useRef(false);
  // The account a message is sent from. It starts as the account in view; in a
  // combined view it is the one chosen in Settings, else the first connected
  // one. A reply always comes from the account that received the message.
  // Choosing another account here never changes what the Mail page shows.
  const { data: accounts = [] } = useMailAccounts();
  const preferredAccountId = useQuery({ ...userSettingsQueryOptions, select: selectUserSetting('default_mail_account_id') }).data ?? '';
  const formatSetting = useQuery({ ...userSettingsQueryOptions, select: selectUserSetting('compose_format') });
  const defaultFormat = formatSetting.data ?? 'rich';
  // The saved default is known (or could not be loaded): a compose link may open.
  const formatKnown = formatSetting.isFetched || formatSetting.isError;
  // The optional compose features (P-26): off until switched on in Settings,
  // Mail; only then does the composer show their button.
  const features = {
    templates: useQuery({ ...userSettingsQueryOptions, select: selectUserSetting('compose_templates') }).data ?? false,
    scheduledSend: useQuery({ ...userSettingsQueryOptions, select: selectUserSetting('compose_scheduled_send') }).data ?? false,
    formatSwitch: useQuery({ ...userSettingsQueryOptions, select: selectUserSetting('compose_format_switch') }).data ?? false,
    // Seconds Send waits as a scheduled draft, so it can be undone; 0 sends at once.
    sendDelay: useQuery({ ...userSettingsQueryOptions, select: selectUserSetting('compose_send_delay') }).data ?? 0,
  };
  // The scheduled-send worker skips Mail with background work paused: such a delayed Send would never leave.
  const modules = useQuery<ModulePreference[]>({ queryKey: ['modules'], queryFn: skipToken }).data;
  if (!modules?.some(module => module.id === 'mail' && module.background)) features.sendDelay = 0;
  const scope = useSessionScope();
  const timezone = useUserTimezone();
  const [chosenAccountId, setChosenAccountId] = useState<string | null>(null);
  const connected = (id: string | null | undefined) => !!id && accounts.some(account => account.id === id && account.is_active && !account.disconnected_at);
  const fromAccountId = chosenAccountId ?? activeMailAccountId
    ?? (connected(preferredAccountId) ? preferredAccountId : accounts.find(account => account.is_active && !account.disconnected_at)?.id ?? null);
  const [composeMode, setComposeMode] = useState<ComposeMode>('new');
  const [isReplying, setIsReplying] = useState(false);
  openRef.current = isComposeOpen || isReplying;
  const [composeForm, setComposeForm] = useState<ComposeForm>(EMPTY_COMPOSE_FORM);
  // Rich text or plain text: the account's default for each new message,
  // switched per message where the switch is on (Settings, Mail).
  const [bodyFormat, setBodyFormat] = useState<ComposeFormat>('rich');
  // What the message started from (a template, the quoted message), so a
  // signature can follow the From account while nothing was written yet.
  const partsRef = useRef<BodyParts>({});
  const [composeReturnTo, setComposeReturnTo] = useState<string | null>(null);
  const [focusedRecipientInput, setFocusedRecipientInput] = useState<string | null>(null);
  const [composeAttachments, setComposeAttachments] = useState<ComposeAttachment[]>([]);
  const [existingDraftAttachments, setExistingDraftAttachments] = useState<EmailAttachment[]>([]);
  // What the last draft save did with each added file (by its composer id);
  // a file without an entry has not been saved with the draft yet.
  const [attachmentUploads, setAttachmentUploads] = useState<Record<string, AttachmentUpload>>({});
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  // When the open draft is scheduled to be sent (opened from Drafts); null otherwise.
  const [scheduledAt, setScheduledAt] = useState<string | null>(null);
  const [isComposeDirty, setIsComposeDirty] = useState(false);
  const [attachmentsDirty, setAttachmentsDirty] = useState(false);
  const [isDraftSaving, setIsDraftSaving] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  // Signing (S/MIME). null follows the From account: its "sign by default"
  // while it has a certificate that signs. A draft's stored choice and the
  // person's own are kept, so a request to sign is never dropped silently:
  // without a certificate the server refuses the send and says why.
  const [signChoice, setSignChoice] = useState<boolean | null>(null);
  // Encryption: the person's choice, a draft's stored one, and on for an answer to encrypted mail. It always signs.
  const [encrypt, setEncryptChoice] = useState(false);
  const fromAccount = accounts.find(account => account.id === fromAccountId);
  const canSign = !!fromAccount?.smime?.can_sign;
  // Asked for only while a message is written from an account that can sign, so no page start pays for it.
  const signDefaults = useQuery({ ...mailAccountSettingsQueryOptions, enabled: (isComposeOpen || isReplying) && canSign }).data;
  const sign = encrypt || (signChoice ?? (canSign && (signDefaults?.[fromAccountId ?? '']?.smime_sign?.value ?? false)));
  const setSign = (on: boolean) => { setSignChoice(on); markChanged(); };
  const setEncrypt = (on: boolean) => { setEncryptChoice(on); markChanged(); };
  // Whom the message cannot be encrypted to, asked once typing pauses. The server decides again when it sends.
  const typedAddresses = useMemo(() => [...new Set(addressedRecipients(`${composeForm.to}, ${composeForm.cc}`).filter(looksLikeAddress).map(entry => recipientAddress(entry).toLowerCase()))].sort().join(' '),
    [composeForm.to, composeForm.cc]);
  const askedAddresses = useDebouncedValue(typedAddresses, 400);
  const lookupQuery = useQuery({ ...smimeRecipientsQueryOptions(fromAccountId, askedAddresses.split(' ')), enabled: encrypt && !!askedAddresses && (isComposeOpen || isReplying) });
  const lookup = lookupQuery.data;
  // An answer counts only for the addresses the fields hold now; without one, nobody is named.
  const unencryptable = !encrypt ? [] : [
    ...(fromAccount && !fromAccount.smime?.can_encrypt ? [{ address: fromAccount.email_address, state: 'none' as const }] : []),
    ...(askedAddresses === typedAddresses ? lookup ?? [] : []).filter(recipient => recipient.state !== 'ok'),
  ];
  const recipientsChecked = !encrypt || !typedAddresses || (askedAddresses === typedAddresses && !!lookup);
  const recipientsCheckFailed = !recipientsChecked && askedAddresses === typedAddresses && lookupQuery.isError;
  const [composeClosePromptOpen, setComposeClosePromptOpen] = useState(false);
  const [draftToDelete, setDraftToDelete] = useState<Email | null>(null);
  const [isAttachmentDragOver, setIsAttachmentDragOver] = useState(false);
  const inlineComposeEditorRef = useRef<HTMLDivElement | null>(null);
  const dialogComposeEditorRef = useRef<HTMLDivElement | null>(null);
  // Where the person last wrote: a template is inserted there once the body
  // has been touched. The rich editor's selection is gone once a menu takes
  // focus, so it is remembered as the editor loses it.
  const richRangeRef = useRef<{ editor: HTMLElement; range: Range } | null>(null);
  const plainSelectionRef = useRef<{ start: number; end: number } | null>(null);
  // One Idempotency-Key per composed message: pressing Send again after a lost
  // response returns the first result instead of sending the message twice.
  const sendKeyRef = useRef<string | null>(null);
  const sendKey = () => (sendKeyRef.current ??= `send-${crypto.randomUUID()}`);
  // A send in progress before (or instead of) the send mutation: saving the
  // draft, sending a stored draft, reading the attachments. Send shows it as
  // pending, a second press waits for the first instead of starting again, and
  // Discard waits for its end.
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef<Promise<void> | null>(null);
  // Counts the messages composed here: a send's result (and its "Send again")
  // belongs to the message it sent, not to one opened since.
  const compositionRef = useRef(0);
  // One record per message: its stored draft, and the files it has uploaded
  // (by client id) with the attachment each became, kept by id and never
  // uploaded again. A save that ends after Discard or Send started still
  // records the draft it made in the record of its own message.
  // For a draft opened from Drafts it keeps the draft as it was then, whether a
  // save may have changed it since, and the content of files taken out of it: a
  // save deletes them on the server, and Discard puts them back.
  // `scheduled`: sending it later was asked for here, whatever the answer; Discard takes that back.
  // `last`: the stored draft as it was opened or last saved here. `unanswered`: a save since then may have been stored without this window knowing, so the
  // next one names no version and is not taken for another window's change. `key` names the draft of a first save, so the next one makes no second draft.
  // `unsettled`: a send or schedule of it, with the edits it held, whose outcome is not known yet; `again` repeats the send under its key.
  const draftRef = useRef<{ composition: number; id: string | null; uploaded: Map<string, string>; created?: boolean;
    opened?: Email; changed?: boolean; removed: Map<string, { file: EmailAttachment; content: Promise<Blob | null> }>; scheduled?: boolean; last?: Email; unanswered?: boolean; key?: string;
    unsettled?: { revision: number; again?: () => Promise<unknown> } }>(
    { composition: 0, id: null, uploaded: new Map(), removed: new Map() });
  // A message's saves run one at a time, each from the message as it is when
  // it starts, so two saves never race over the same draft or upload.
  const savesRef = useRef<Promise<unknown>>(Promise.resolve());
  const pendingSavesRef = useRef(0);
  // Discard waits for a send to end, then works on the draft: from then on it cannot be taken back.
  const [discardPhase, setDiscardPhase] = useState<'waiting' | 'working' | null>(null);
  const discardPhaseRef = useRef(discardPhase);
  const discardIs = (phase: typeof discardPhase) => { discardPhaseRef.current = phase; setDiscardPhase(phase); };
  const newComposition = () => {
    discardPhaseRef.current = null;
    setDiscardPhase(null);
    compositionRef.current += 1;
    sendKeyRef.current = null;
    draftRef.current = { composition: compositionRef.current, id: null, uploaded: new Map(), removed: new Map() };
    setAttachmentUploads({});
  };
  // Counts the edits of the open message: a save marks it saved only when
  // nothing changed while the save ran.
  const revisionRef = useRef(0);
  const markChanged = ({ attachments = false } = {}) => {
    revisionRef.current += 1;
    if (attachments) setAttachmentsDirty(true);
    setIsComposeDirty(true);
  };
  // The save that shows "Saving": an earlier one ending does not clear a later one's.
  const savingRef = useRef<object | null>(null);
  // The message a reply answers, for its threading headers. Draft saves pass
  // it too: the server keeps it with the draft, so a draft opened later from
  // Drafts (which does not know it) is still sent as a reply.
  const [replyToEmailId, setReplyToEmailId] = useState<string | null>(null);
  const threading: ReplyThreading = replyToEmailId ? { in_reply_to_email_id: replyToEmailId } : {};
  const accountById = (id: string | null | undefined) => accounts.find(account => account.id === id) ?? null;
  const startingBody = (accountId: string | null, nextFormat: ComposeFormat, parts: BodyParts) => {
    partsRef.current = parts;
    return composeBody(nextFormat, signatureFor(accountById(accountId), nextFormat), parts);
  };

  // Open compose dialog if linked from dashboard, in the person's compose
  // format once that is known.
  const composeLinkHandled = useRef(false);
  useEffect(() => {
    if (composeLinkHandled.current || !formatKnown) return;
    composeLinkHandled.current = true;
    const link = new URLSearchParams(window.location.search);
    if (link.get('action') !== 'compose') return;
    // The browser's email link (the web app as its mail handler) brings the whole link; it reads as the Android app's.
    const mailto = parseMailto(link.get('mailto') || '');
    const params = mailto ? new URLSearchParams(composePath(mailto).split('?')[1]) : link;
    // What another app shared (src/pages/SharePage.tsx): its text, subject and files, nothing sent.
    const shared = params.get('shared') === '1' ? takeShared() : null;
    const sharedSubject = shared?.title.replace(/\s*[\r\n]+\s*/g, ' ') ?? '';
    // A message started while the settings loaded is kept: a link gives way, what was shared goes into it.
    if (compositionRef.current !== 0 && (openRef.current || !shared)) {
      window.history.replaceState({}, '', window.location.pathname);
      if (!shared) return;
      const text = shared.text.trim() && (bodyFormat === 'plain' ? `${shared.text}\n\n` : plainTextToHtml(shared.text));
      setComposeForm(prev => ({ ...prev, subject: prev.subject.trim() ? prev.subject : sharedSubject, body: `${text}${prev.body}` }));
      markChanged();
      addComposeFiles(shared.files);
      return;
    }
    newComposition();
    const returnTo = sanitizeReturnTo(params.get('returnTo'));
    const linkBody = shared ? shared.text : params.get('body') || '';
    setComposeMode('new');
    setBodyFormat(defaultFormat);
    // A body from the link is the start of the message, above the signature.
    const parts: BodyParts = linkBody ? { intro: { html: null, text: linkBody } } : {};
    partsRef.current = parts;
    setComposeForm({
      ...EMPTY_COMPOSE_FORM,
      to: linkRecipients(params.get('to')),
      cc: linkRecipients(params.get('cc')),
      bcc: linkRecipients(params.get('bcc')),
      subject: (shared ? sharedSubject : params.get('subject')) || '',
      body: shared ? startingBody(fromAccountId, defaultFormat, parts) : linkBody ? (defaultFormat === 'plain' ? linkBody : plainTextToHtml(linkBody)) : '',
    });
    setComposeReturnTo(returnTo);
    setIsComposeOpen(true);
    // What was shared counts as written, a text like a file: the draft is saved, and closing the message asks.
    if (shared) markChanged();
    if (shared?.files.length) addComposeFiles(shared.files);
    window.history.replaceState({}, '', window.location.pathname);
    // Once per page: the link is read when the format is known, with the attachments of that render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formatKnown, defaultFormat]);

  const { data: contactsForCompose = [] } = useQuery({ ...contactsQueryOptions, enabled: isComposeOpen || isReplying });
  const { data: sharedForCompose = [] } = useQuery({ ...sharedContactsQueryOptions, enabled: isComposeOpen || isReplying });
  // One suggestion per address: a personal contact's name first, then Company's, then the books'.
  const contactEmailSuggestions = useMemo<ContactEmailSuggestion[]>(() => {
    const seen = new Set<string>();
    const sources = [{ prefix: '', contacts: contactsForCompose }, ...sharedForCompose.map(({ book, contacts }) => ({ prefix: `${book.id}:`, contacts }))];
    return sources.flatMap(({ prefix, contacts }) => contacts.flatMap((contact) => {
      const name = getContactDisplayName(contact);
      // The preferred address first, then the others in their order.
      const emails = contact.emails.map(entry => entry.value.trim()).filter(Boolean);
      const preferred = contact.emails.find(entry => entry.preferred)?.value.trim();
      return (preferred ? [preferred, ...emails.filter(email => email !== preferred)] : emails)
        .filter((email) => {
          const key = email.toLowerCase();
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .map((email, index) => ({
          key: `${prefix}${contact.id}-${index}-${email}`,
          name,
          email,
        }));
    }));
  }, [contactsForCompose, sharedForCompose]);

  const hasMeaningfulContent = () =>
    isComposeMeaningful(composeForm, composeAttachments.length, existingDraftAttachments.length, bodyFormat);

  const openDraftForCompose = useCallback((draft: Email) => {
    newComposition();
    draftRef.current.id = draft.id;
    draftRef.current.opened = draftRef.current.last = draft;
    setComposeMode('new');
    setReplyToEmailId(null);
    setActiveDraftId(draft.id);
    // Another mail program's draft becomes one of UniHub's own with the first save, which copies its files.
    setExistingDraftAttachments(draft.is_draft ? draft.attachments || [] : []);
    setComposeAttachments(draft.is_draft ? [] : asAttachments(storedFiles(draft)));
    setAttachmentsDirty(false);
    setIsComposeDirty(false);
    setDraftSavedAt(draft.received_at || new Date().toISOString());
    setScheduledAt(draft.scheduled_send_status === 'scheduled' ? draft.scheduled_send_at ?? null : null);
    setComposeForm({
      to: draft.to_addresses?.join(', ') || '',
      cc: draft.cc_addresses?.join(', ') || '',
      bcc: draft.bcc_addresses?.join(', ') || '',
      subject: draft.subject || '',
      body: draft.body_html ? sanitizeComposeHtml(draft.body_html) : draft.body_text || '',
    });
    // A draft keeps the format it was written in.
    setBodyFormat(draft.body_html || !draft.body_text ? 'rich' : 'plain');
    partsRef.current = {};
    setSignChoice(draft.smime_signature === 'requested');
    setEncryptChoice(encrypts(draft));
    setChosenAccountId(draft.mail_account_id);
    setIsReplying(false);
    setIsComposeOpen(true);
  }, []);

  /** Each file on its own: one that does not fit beside the body's pictures and the files of these sizes is left out and named. */
  const filesThatFit = <F extends { name: string; size: number }>(files: F[], body: string, sizes: number[]) => {
    const pictures = pictureBytes(body);
    const refused = new Map<string, string[]>();
    const added = files.filter(file => {
      const reason = attachmentRefusal(sizes, file, pictures);
      if (reason) refused.set(reason, [...refused.get(reason) ?? [], file.name]);
      else sizes.push(file.size);
      return !reason;
    });
    if (refused.size) {
      toast({
        title: files.length - added.length === 1 ? t('Attachment not added') : t('{count} attachments not added', { count: files.length - added.length }),
        description: [...refused].map(([reason, names]) => `${names.join(', ')}: ${reason}`).join(' '),
        variant: 'destructive',
      });
    }
    return added;
  };

  const addComposeFiles = (files: FileList | File[]) => {
    const incomingFiles = Array.from(files || []);
    if (incomingFiles.length === 0) return;

    const existingKeys = new Set(
      composeAttachments.map(attachment =>
        `${attachment.file.name}:${attachment.file.size}:${attachment.file.lastModified}`
      )
    );
    const uniqueIncomingFiles = incomingFiles.filter(file => {
      const key = `${file.name}:${file.size}:${file.lastModified}`;
      if (existingKeys.has(key)) return false;
      existingKeys.add(key);
      return true;
    });
    if (uniqueIncomingFiles.length === 0) return;

    const added = filesThatFit(uniqueIncomingFiles, composeForm.body,
      [...existingDraftAttachments.map(attachment => attachment.size_bytes), ...composeAttachments.map(attachment => attachment.file.size)]);
    if (added.length === 0) return;
    setComposeAttachments(prev => [...prev, ...asAttachments(added)]);
    markChanged({ attachments: true });
  };

  const removeComposeAttachment = (attachmentId: string) => {
    setComposeAttachments(prev => prev.filter(att => att.id !== attachmentId));
    markChanged({ attachments: true });
  };

  /** Keeps the content of a stored file that is taken out, for Discard. */
  const keepContent = ({ removed }: typeof draftRef.current, file: EmailAttachment) => {
    const content = storedContent(file);
    content.catch(() => {}); // The next save asks for it again.
    removed.set(file.id, { file, content });
    return content;
  };

  const removeExistingDraftAttachment = (attachmentId: string) => {
    const file = existingDraftAttachments.find(attachment => attachment.id === attachmentId);
    if (file) void keepContent(draftRef.current, file);
    setExistingDraftAttachments(prev => prev.filter(att => att.id !== attachmentId));
    markChanged({ attachments: true });
  };

  const handleComposeAttachmentInput = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      addComposeFiles(e.target.files);
    }
    // Allow re-selecting the same file later
    e.target.value = '';
  };

  // A new From account is an edit: a save in progress is followed by another
  // (Send later), and a stored draft is saved again. An untouched new message
  // stays untouched, so its signature keeps following the account.
  const setFromAccount = (id: string) => {
    if (id === fromAccountId) return;
    // Signing and encryption follow the new account; switched off, the person is told why.
    const next = accounts.find(account => account.id === id);
    const unsigned = sign && !next?.smime?.can_sign, unencrypted = encrypt && !next?.smime?.can_encrypt;
    const address = next?.email_address;
    if (unsigned) toast({ title: t('This message will not be signed'), description: address ? t('{address} has no certificate to sign with.', { address }) : t('This account has no certificate to sign with.') });
    else if (unencrypted) toast({ title: t('This message will not be encrypted'), description: address ? t('{address} has no certificate to encrypt with.', { address }) : t('This account has no certificate to encrypt with.') });
    setSignChoice(null);
    if (unencrypted) setEncryptChoice(false);
    setChosenAccountId(id);
    if (isComposeDirty || activeDraftId) markChanged();
    else revisionRef.current += 1;
  };

  const updateComposeForm = (patch: Partial<ComposeForm>, dirty = true) => {
    setComposeForm(prev => ({ ...prev, ...patch }));
    if (dirty) markChanged();
  };

  const updateComposeBodyFromEditor = (editorRef: RefObject<HTMLDivElement>) => {
    setComposeForm(prev => ({ ...prev, body: editorRef.current?.innerHTML || '' }));
    markChanged();
  };

  const applyComposeCommand = (editorRef: RefObject<HTMLDivElement>, command: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    updateComposeBodyFromEditor(editorRef);
  };

  /** Remembers the rich editor's caret, so a template can be inserted where the person was writing. */
  const rememberRichSelection = (editorRef: RefObject<HTMLDivElement>) => {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    if (editor.contains(range.startContainer)) richRangeRef.current = { editor, range: range.cloneRange() };
  };
  const rememberPlainSelection = (start: number, end: number) => { plainSelectionRef.current = { start, end }; };

  const replaceActiveRecipient = (suggestion: ContactEmailSuggestion, field: RecipientField = 'to') => {
    setComposeForm(prev => {
      const parts = prev[field].split(',');
      parts[parts.length - 1] = ` ${formatRecipient(suggestion)}`;
      const nextValue = parts
        .map((part, index) => (index === 0 ? part.trimStart() : part.trim()))
        .filter(Boolean)
        .join(', ');
      return { ...prev, [field]: `${nextValue}, ` };
    });
    markChanged();
  };

  const resetComposeState = () => {
    newComposition();
    setComposeMode('new');
    setReplyToEmailId(null);
    setComposeForm(EMPTY_COMPOSE_FORM);
    setBodyFormat('rich');
    partsRef.current = {};
    setFocusedRecipientInput(null);
    setComposeAttachments([]);
    setExistingDraftAttachments([]);
    setActiveDraftId(null);
    setScheduledAt(null);
    setIsComposeDirty(false);
    setAttachmentsDirty(false);
    setIsDraftSaving(false);
    setDraftSavedAt(null);
    setIsAttachmentDragOver(false);
    setIsReplying(false);
    setChosenAccountId(null);
    setSignChoice(null);
    setEncryptChoice(false);
    richRangeRef.current = null;
    plainSelectionRef.current = null;
  };

  const closeComposeFlow = (options: { force?: boolean } = {}) => {
    const hasUnsavedWork = (isComposeDirty || attachmentsDirty) && hasMeaningfulContent();
    if (!options.force && hasUnsavedWork) {
      setComposeClosePromptOpen(true);
      return;
    }
    // Emptied again, a message leaves no draft behind of what it held before.
    if (!options.force && draftRef.current.created && !hasMeaningfulContent()) { void discardCurrentCompose(); return; }
    const target = composeReturnTo;
    // Nothing is left to ask about, also when the message was sent while the question stood open.
    setComposeClosePromptOpen(false);
    setIsComposeOpen(false);
    resetComposeState();
    sharedDone();
    setComposeReturnTo(null);
    if (target) navigate(target);
  };

  // A response to a message whose content UniHub does not hold yet: it starts once that is here, or without it when the person says so.
  const [awaited, setAwaited] = useState<{ email: Email; mode: ResponseMode } | null>(null);
  const arrived = useQuery({ queryKey: mailQueryKeys.detail(awaited?.email.id ?? ''), queryFn: ({ signal }) => fetchMailDetail(awaited!.email.id, signal), enabled: !!awaited }).data;
  useEffect(() => {
    if (awaited && arrived?.id === awaited.email.id && !contentMissing(arrived)) startResponse(arrived, awaited.mode);
    // Only the content's arrival starts it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [awaited, arrived]);

  // Counts the replies and forwards started: each one puts the cursor where its writing begins.
  const [responseStarts, setResponseStarts] = useState(0);
  /** Starts a reply, reply to all or forward of the open message; asks first when a dirty compose would be replaced. */
  const startResponse = (email: Email, mode: ResponseMode, withoutContent = false) => {
    if ((isReplying || isComposeOpen) && (isComposeDirty || attachmentsDirty) && hasMeaningfulContent()) {
      setComposeClosePromptOpen(true);
      return;
    }
    setAwaited(!withoutContent && contentMissing(email) ? { email, mode } : null);
    if (!withoutContent && contentMissing(email)) return;
    newComposition();
    setComposeMode(mode === 'forward' ? 'forward' : 'reply');
    setResponseStarts(count => count + 1);
    setReplyToEmailId(mode === 'forward' ? null : email.id);
    const quote = quoteOf(email, mode, timezone);
    // A forward takes the message's files along.
    setComposeAttachments(asAttachments(filesThatFit(mode === 'forward' ? storedFiles(email) : [], defaultFormat === 'rich' ? quote.html : '', [])));
    setExistingDraftAttachments([]);
    setActiveDraftId(null);
    setScheduledAt(null);
    setAttachmentsDirty(false);
    setIsComposeDirty(false);
    setChosenAccountId(email.mail_account_id);
    setSignChoice(null);
    // What was encrypted on the way is not quoted in the clear unless the person says so.
    setEncryptChoice(email.smime_encryption === 'decrypted' || email.smime_encryption === 'sent');
    setBodyFormat(defaultFormat);
    const recipients = responseRecipients(email, mode, accountById(email.mail_account_id)?.email_address);
    setComposeForm({
      ...EMPTY_COMPOSE_FORM,
      ...recipients,
      subject: responseSubject(mode, email.subject),
      body: startingBody(email.mail_account_id, defaultFormat, { quote }),
    });
    if (isMobile) {
      setIsComposeOpen(true);
    } else {
      setIsReplying(true);
    }
  };

  /** Opens an empty new message in the account's compose format, with the sending account's signature. */
  const startNewMessage = () => {
    if (!isComposeOpen && !isReplying) {
      newComposition();
      setComposeMode('new');
      setBodyFormat(defaultFormat);
      setComposeForm({ ...EMPTY_COMPOSE_FORM, body: startingBody(fromAccountId, defaultFormat, {}) });
      setIsComposeDirty(false);
    }
    setIsComposeOpen(true);
  };

  // While nothing was written yet, the body follows the From account's
  // signature: a choice in the composer, or the accounts and the default
  // send-from account arriving after the composer opened.
  const signature = signatureFor(accountById(fromAccountId), bodyFormat);
  useEffect(() => {
    if ((!isComposeOpen && !isReplying) || isComposeDirty || activeDraftId) return;
    setComposeForm(prev => ({ ...prev, body: composeBody(bodyFormat, signature, partsRef.current) }));
    // bodyFormat changes only with a switch, which marks the message changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, isComposeOpen, isReplying, isComposeDirty, activeDraftId]);

  /** Switches this message between rich text and plain text. */
  const switchBodyFormat = (next: ComposeFormat) => {
    if (next === bodyFormat) return;
    setBodyFormat(next);
    setComposeForm(prev => ({ ...prev, body: convertBody(prev.body, next) }));
    markChanged();
  };

  /**
   * Inserts a template: the subject only while none is written; the text
   * replaces an untouched body (above the signature and quote), or goes in
   * where the person was writing.
   */
  const applyTemplate = (template: MailTemplate) => {
    const intro = { html: template.body_html, text: template.body_text };
    const untouched = (!isComposeDirty && !activeDraftId) || composeForm.body === composeBody(bodyFormat, signature, partsRef.current);
    const subjectOf = (current: string) => current.trim() ? current : template.subject || '';
    if (untouched) {
      setComposeForm(prev => ({ ...prev, subject: subjectOf(prev.subject), body: startingBody(fromAccountId, bodyFormat, { ...partsRef.current, intro }) }));
      markChanged();
      return;
    }
    if (bodyFormat === 'plain') {
      const text = intro.text || (intro.html ? htmlToPlainText(intro.html) : '');
      const at = plainSelectionRef.current ?? { start: 0, end: 0 };
      setComposeForm(prev => ({ ...prev, subject: subjectOf(prev.subject), body: `${prev.body.slice(0, at.start)}${text}${prev.body.slice(at.end)}` }));
      plainSelectionRef.current = { start: at.start + text.length, end: at.start + text.length };
      markChanged();
      return;
    }
    const editor = (isComposeOpen ? dialogComposeEditorRef : inlineComposeEditorRef).current;
    const html = intro.html ? sanitizeComposeHtml(intro.html) : plainTextToHtml(intro.text);
    if (!editor) {
      setComposeForm(prev => ({ ...prev, subject: subjectOf(prev.subject), body: `${html}${prev.body}` }));
      markChanged();
      return;
    }
    // At the remembered caret, else at the top of the message. Only
    // sanitized HTML reaches the editor (sanitizeComposeHtml above).
    const remembered = richRangeRef.current?.editor === editor && editor.contains(richRangeRef.current.range.startContainer) ? richRangeRef.current.range : null;
    const range = remembered ?? document.createRange();
    if (!remembered) range.setStart(editor, 0);
    range.deleteContents();
    const fragment = document.createElement('template');
    fragment.innerHTML = html;
    const last = fragment.content.lastChild;
    range.insertNode(fragment.content);
    if (last) { range.setStartAfter(last); range.collapse(true); }
    editor.focus();
    const selection = window.getSelection();
    if (selection) { selection.removeAllRanges(); selection.addRange(range); }
    richRangeRef.current = { editor, range: range.cloneRange() };
    setComposeForm(prev => ({ ...prev, subject: subjectOf(prev.subject), body: editor.innerHTML }));
    markChanged();
  };

  /** The message as written, without the signature and the quoted message: what a template holds. */
  const templateBody = () => {
    const body = composeForm.body;
    if (bodyFormat === 'plain') {
      const cutAt = [signature ? body.indexOf(signature) : -1, body.indexOf('-------- ')].filter(index => index >= 0);
      return (cutAt.length ? body.slice(0, Math.min(...cutAt)) : body).trimEnd();
    }
    const cutAt = [signature ? body.indexOf(signature) : -1, body.indexOf('<hr>')].filter(index => index >= 0);
    return cutAt.length ? body.slice(0, Math.min(...cutAt)) : body;
  };

  /** Saves the open message as a template under the given name; a taken name is refused (ApiError TEMPLATE_NAME_TAKEN). */
  const saveAsTemplate = async (name: string) => {
    const body = templateBody();
    const template = await createMailTemplate({
      name, subject: composeForm.subject.trim(),
      body_html: bodyFormat === 'rich' ? body : null,
      body_text: bodyFormat === 'rich' ? htmlToPlainText(body) : body,
    });
    void queryClient.invalidateQueries({ queryKey: mailTemplatesKey });
    toast({ title: t('Template saved'), description: t('"{name}" is in the Templates menu.', { name: template.name }) });
    return template;
  };

  const sendEmailMutation = useMutation({
    mutationFn: ({ key, owner: _owner, ...message }: OutgoingMessage & ReplyThreading & { attachments?: AttachmentPayload; key: string; owner: typeof draftRef.current }) =>
      sendMessage(message, key),
    onSuccess: (_result, { owner }) => {
      toast({ title: t('✓ Email sent successfully') });
      if (owner === draftRef.current) closeComposeFlow({ force: true });
    },
    onError: (error: Error, { owner }) => toast(answered(error) ? sendFailureToast(error, sendAgainFor(owner), sendAgainFor(owner, true)) : noSendAnswer()),
  });

  // What a save reads when it starts, after the saves before it have ended.
  const latestRef = useRef({ composeForm, composeAttachments, existingDraftAttachments, fromAccountId, attachmentsDirty, bodyFormat, replyToEmailId, sign, encrypt });
  useLayoutEffect(() => {
    latestRef.current = { composeForm, composeAttachments, existingDraftAttachments, fromAccountId, attachmentsDirty, bodyFormat, replyToEmailId, sign, encrypt };
  });

  /** Set below: what becomes of the message when its draft is gone or changed elsewhere. */
  const goneElsewhereRef = useRef<(owner: typeof draftRef.current, error: Error) => void>(() => {});
  const saveNow = useCallback(async (options: { includeAttachments?: boolean; quiet?: boolean; send?: boolean },
    owner: typeof draftRef.current) => {
    // A save that ends after its message was closed or replaced leaves the
    // message open now as it is; one that had not started yet (queued behind
    // another) does nothing, so it never saves the message opened since.
    const composition = owner.composition;
    if (draftRef.current !== owner || compositionRef.current !== composition) return null;
    const { composeForm, composeAttachments, existingDraftAttachments, fromAccountId, attachmentsDirty, bodyFormat, replyToEmailId, sign, encrypt } = latestRef.current;
    if (!fromAccountId) {
      if (!options.quiet) toast({ title: t('Please select an account before saving a draft'), variant: 'destructive' });
      return null;
    }
    if (!isComposeMeaningful(composeForm, composeAttachments.length, existingDraftAttachments.length, bodyFormat)) {
      return null;
    }
    if (!owner.id) owner.created = true;

    const revision = revisionRef.current;
    const saving = {};
    savingRef.current = saving;
    setIsDraftSaving(true);
    let uploading: string[] = [];
    const markUploads = (ids: string[], state: AttachmentUpload | null) => {
      if (ids.length === 0 || composition !== compositionRef.current) return;
      setAttachmentUploads(prev => {
        const next = { ...prev };
        for (const id of ids) if (state) next[id] = state; else delete next[id];
        return next;
      });
    };
    try {
      const includeAttachments = options.includeAttachments ?? (attachmentsDirty || composeAttachments.some(attachment => !owner.uploaded.has(attachment.id)));
      const payload: DraftInput = {
        account_id: fromAccountId,
        // The draft that is sent holds recipients only; a draft being written keeps what was typed.
        to: options.send ? sendable(composeForm.to) : composeForm.to,
        cc: options.send ? sendable(composeForm.cc) : composeForm.cc,
        bcc: options.send ? sendable(composeForm.bcc) : composeForm.bcc,
        subject: composeForm.subject,
        body: composeForm.body || (bodyFormat === 'rich' ? '<p></p>' : ''),
        isHtml: bodyFormat === 'rich',
        ...(bodyFormat === 'rich' ? { text: htmlToPlainText(composeForm.body) } : {}),
        ...(replyToEmailId ? { in_reply_to_email_id: replyToEmailId } : {}),
        smime: { sign, encrypt },
      };

      if (includeAttachments) {
        // The draft keeps exactly what the message shows now: its stored
        // attachments, and the files it holds (each uploaded once).
        const { uploaded } = owner;
        payload.existing_attachment_ids = [
          ...existingDraftAttachments.map(attachment => attachment.id),
          ...composeAttachments.flatMap(attachment => uploaded.has(attachment.id) ? [uploaded.get(attachment.id)!] : []),
        ];
        const toUpload = composeAttachments.filter(attachment => !uploaded.has(attachment.id));
        uploading = toUpload.map(attachment => attachment.id);
        markUploads(uploading, 'uploading');
        payload.attachments = await buildAttachmentPayload(toUpload);
        // The save drops the files taken out: without their content it waits for the next one.
        await Promise.all([...owner.removed.values()].map(({ file, content }) => content.catch(() => keepContent(owner, file))));
        if (composition !== compositionRef.current) return null;
      }

      owner.changed = true;
      owner.key ??= `draft-${crypto.randomUUID()}`;
      const { draft: savedDraft, uploaded } = await saveDraft(owner.id, { ...payload, draft_version: owner.unanswered ? undefined : owner.last?.draft_version }, owner.key).catch(error => {
        // No answer, or a fault of the server: the save may be stored all the same. Only a save that is answered knows the stored draft again.
        if (!answered(error) || error.status! >= 500) owner.unanswered = true;
        throw error;
      });
      owner.unanswered = false;
      owner.id = savedDraft.id;
      owner.last = savedDraft;
      for (const { client_id, id } of uploaded) owner.uploaded.set(client_id, id);
      if (composition !== compositionRef.current) return savedDraft;
      markUploads(uploading.filter(id => owner.uploaded.has(id)), 'saved');
      markUploads(uploading.filter(id => !owner.uploaded.has(id)), null);
      // Edits made while it was saved stay unsaved, and are saved next; a file
      // removed meanwhile is dropped from the draft then.
      const current = revision === revisionRef.current;
      setActiveDraftId(savedDraft.id);
      if (includeAttachments && current) setAttachmentsDirty(false);
      if (current) setIsComposeDirty(false);
      setDraftSavedAt(new Date().toISOString());
      void invalidateMailQueries(queryClient);
      if (!options.quiet) toast({ title: t('Draft saved') });
      return savedDraft;
    } catch (error) {
      markUploads(uploading, 'failed');
      // A quiet save (autosave) keeps typing uninterrupted, except when the
      // draft is being sent by its schedule: the person must know their
      // edits did not reach the message.
      const beingSent = hasCode(error, 'SCHEDULED_SEND_IN_PROGRESS');
      const elsewhere = changedOrGone(error);
      // A send says so itself; pressed already, it goes first.
      if (elsewhere && !options.send && composition === compositionRef.current) goneElsewhereRef.current(owner, error);
      if ((!options.quiet && !elsewhere) || beingSent) {
        toast({
          title: beingSent ? t('Not saved') : t('Failed to save draft'),
          description: error instanceof Error ? error.message : t('Could not save the draft'),
          variant: 'destructive',
        });
      }
      throw error;
    } finally {
      if (savingRef.current === saving) {
        savingRef.current = null;
        setIsDraftSaving(false);
      }
    }
  }, [queryClient, toast]);

  const saveCurrentDraft = useCallback((options: { includeAttachments?: boolean; quiet?: boolean; send?: boolean } = {}) => {
    // Belongs to the message open when it was asked for.
    const owner = draftRef.current;
    const start = () => saveNow(options, owner);
    const run = pendingSavesRef.current === 0 ? start() : savesRef.current.catch(() => {}).then(start);
    pendingSavesRef.current += 1;
    const tracked = run.finally(() => { pendingSavesRef.current -= 1; });
    savesRef.current = tracked;
    return tracked;
  }, [saveNow]);

  const sending = isSubmitting || sendEmailMutation.isPending;
  useEffect(() => {
    if (!isComposeDirty || !fromAccountId) return;
    if (!isComposeOpen && !isReplying) return;
    // A save landing while the message is sent would leave a copy in Drafts.
    if (sending) return;
    if (!isComposeMeaningful(composeForm, composeAttachments.length, existingDraftAttachments.length, bodyFormat)) return;

    const timeout = window.setTimeout(() => {
      saveCurrentDraft({ quiet: true }).catch(() => {
        // Explicit saves and sends surface errors. Autosave should not interrupt typing.
      });
    }, 1500);

    return () => window.clearTimeout(timeout);
  }, [
    bodyFormat,
    composeAttachments.length,
    composeForm,
    existingDraftAttachments.length,
    isComposeDirty,
    isComposeOpen,
    isReplying,
    saveCurrentDraft,
    selectedAccount,
    fromAccountId,
    sending,
  ]);

  const deleteDraftById = async (draftId: string) => {
    await deleteDraft(draftId);
    void invalidateMailQueries(queryClient);
  };

  /** Takes back a schedule set here, also when its answer was lost: what is discarded is not sent. */
  const takeBackSchedule = async (owner: typeof draftRef.current) => {
    if (!owner.scheduled) return;
    await cancelMailSchedule(owner.id!).catch((error: Error) => {
      if (hasCode(error, 'SCHEDULE_NOT_FOUND')) return;
      throw hasCode(error, 'SCHEDULED_SEND_IN_PROGRESS') ? error : new Error(t('The message may still be sent. {reason}', { reason: error.message }));
    });
    if (draftRef.current === owner) setScheduledAt(null);
  };

  /** Whether another window or device changed the stored draft since; Discard then leaves it alone and says so. */
  const changedElsewhere = async (owner: typeof draftRef.current) => {
    if (!owner.last || owner.unanswered || (await fetchMailDetail(owner.id!)).draft_version === owner.last.draft_version) return false;
    toast({ title: t('The draft stays in Drafts'), description: t('It was changed in another window or on another device since, so nothing of it was discarded.'), duration: 10000 });
    return true;
  };

  /**
   * Puts a draft opened from Drafts back as it was then: the autosave has written the changes into it, and Send or
   * Send later may have scheduled it. The schedule goes first, so that nothing is sent while the text changes; one
   * the draft had when it was opened is set again at the end.
   */
  const restoreOpenedDraft = async (owner: typeof draftRef.current, opened: Email) => {
    const { changed, removed, scheduled } = owner;
    if (!changed) return;
    await takeBackSchedule(owner);
    if (await changedElsewhere(owner)) return void invalidateMailQueries(queryClient);
    // Another mail program's draft has all its files in the original.
    const files = opened.is_draft ? opened.attachments ?? [] : [];
    // A file taken out is stored again. Saves wait for its content, so without that it is still there, or was gone before.
    const again = (await Promise.all(files.map(async file => {
      const content = await removed.get(file.id)?.content.catch(() => null);
      return content ? [{ id: file.id, file: new File([content], file.filename, { type: file.content_type }) }] : [];
    }))).flat();
    const kept = files.filter(file => !again.some(({ id }) => id === file.id));
    const attachments = await buildAttachmentPayload(opened.is_draft ? again : asAttachments(storedFiles(opened)));
    const { draft } = await saveDraft(owner.id!, {
      account_id: opened.mail_account_id,
      to: opened.to_addresses?.join(', ') ?? '',
      cc: opened.cc_addresses?.join(', ') ?? '',
      bcc: opened.bcc_addresses?.join(', ') ?? '',
      subject: opened.subject ?? '',
      body: opened.body_html ?? opened.body_text ?? '',
      isHtml: !!opened.body_html,
      text: opened.body_text ?? '',
      smime: { sign: opened.smime_signature === 'requested', encrypt: encrypts(opened) },
      existing_attachment_ids: kept.map(file => file.id),
      attachments,
      ...(owner.unanswered ? {} : { draft_version: owner.last?.draft_version }),
    });
    const lost = kept.filter(file => !draft.attachments?.some(({ id }) => id === file.id));
    if (lost.length) toast({ title: t('Not every file is back in the draft'), description: lost.map(file => file.filename).join(', '), variant: 'destructive' });
    if (scheduled && opened.scheduled_send_status === 'scheduled') {
      await scheduleMailDraft(opened.id, new Date(opened.scheduled_send_at!)).catch((error: Error) =>
        toast({ title: t('The draft is no longer scheduled'), description: error.message, variant: 'destructive' }));
    }
    void invalidateMailQueries(queryClient);
  };

  /** Discard: a new message goes with its draft; a draft opened from Drafts stays as it was when it was opened. */
  const discardCurrentCompose = async () => {
    // A send still preparing (saving the draft, reading attachments) stops
    // now, before the draft is deleted; the key stays for this message. A
    // message closed meanwhile (Save draft in the same prompt) stays closed,
    // and one opened since is not discarded with it.
    if (discardPhaseRef.current === 'working') return;
    const owner = draftRef.current;
    const composition = ++compositionRef.current;
    discardIs('waiting');
    try {
      // A send or schedule on its way ends first: what is out cannot be discarded.
      if (owner.id && submittingRef.current) await submittingRef.current;
      // A save still running may be creating the draft, or changing it: what it stores is this window's, not another's.
      if (pendingSavesRef.current) await savesRef.current.catch(() => {});
      // Sent meanwhile, kept after all (Keep editing, Save draft), or Discard was pressed again and that one goes on.
      if (composition !== compositionRef.current) return;
      discardIs('working');
      if (owner.opened) {
        await restoreOpenedDraft(owner, owner.opened).catch(error => {
          // Another mail program's draft that UniHub refused to take over is as it was.
          if (!owner.opened!.is_draft && owner.id === owner.opened!.id && answered(error)) return;
          if (!(error instanceof ApiError) || error.status !== 404) throw error;
          toast({ title: t('There was no draft to restore'), description: t('UniHub did not find it any more. It may have been sent or deleted meanwhile.') });
          void invalidateMailQueries(queryClient);
        });
      }
      // Gone already (Discard pressed twice) is discarded too.
      else if (owner.id) {
        await changedElsewhere(owner).then(elsewhere => elsewhere ? takeBackSchedule(owner) : deleteDraftById(owner.id!)).catch(error => {
          if (!(error instanceof ApiError) || error.status !== 404) throw error;
          if (owner.unsettled || owner.scheduled) toast({ title: t('This message is no longer in Drafts'), description: t('It may have been sent before you discarded it. Check Sent.') });
        });
      }
      if (draftRef.current !== owner) return;
      closeComposeFlow({ force: true });
    } catch (error) {
      // Still open: its next saves go on with the same draft.
      if (composition === compositionRef.current && draftRef.current === owner) owner.composition = composition;
      toast({
        title: t('Failed to discard draft'),
        description: error instanceof Error ? error.message : t('Could not discard the draft'),
        variant: 'destructive',
      });
    } finally {
      if (composition === compositionRef.current) discardIs(null);
    }
  };

  /** Discard was pressed for this message and has not ended: nothing else saves, sends or closes it meanwhile. */
  const discarding = (owner: typeof draftRef.current) => draftRef.current === owner && owner.composition !== compositionRef.current;

  /** Keep editing and Save draft: a Discard that still waits for a send to end is taken back, and the message is kept. Once it works on the draft it goes on: false. */
  const keepMessage = () => {
    if (discardPhaseRef.current === 'working') return false;
    if (discarding(draftRef.current)) draftRef.current.composition = ++compositionRef.current;
    discardIs(null);
    return true;
  };

  const saveAndClose = () => {
    if (!keepMessage()) return;
    const composition = compositionRef.current;
    const revision = revisionRef.current;
    saveCurrentDraft({ includeAttachments: true })
      .then(() => {
        // Edited again meanwhile ("Keep editing"): the newer text is not saved yet.
        if (composition !== compositionRef.current || revision !== revisionRef.current) return;
        closeComposeFlow({ force: true });
      })
      .catch(() => {});
  };

  const confirmDeleteDraft = () => {
    if (!draftToDelete) return;
    deleteDraftById(draftToDelete.id)
      .then(() => {
        toast({ title: t('Draft deleted') });
        if (activeDraftId === draftToDelete.id) closeComposeFlow({ force: true });
        setDraftToDelete(null);
      })
      .catch((error) => {
        toast({
          title: t('Failed to delete draft'),
          description: error instanceof Error ? error.message : t('Could not delete draft'),
          variant: 'destructive',
        });
      });
  };

  /** One send or schedule at a time: a second press while the first saves the draft would send or schedule it twice. */
  const submitting = async (work: () => Promise<void>) => {
    if (submittingRef.current || sendEmailMutation.isPending) return;
    setIsSubmitting(true);
    try { await (submittingRef.current = work()); } finally { submittingRef.current = null; setIsSubmitting(false); }
  };

  const submitCompose = ({ now = false } = {}) => submitting(() =>
    features.sendDelay > 0 && !now ? scheduleSend({ delaySeconds: features.sendDelay }) : sendAtOnce());

  /** Whether the message can be sent, at once or later; says what is missing. */
  const readyToSend = () => {
    const missing = !fromAccountId ? t('Please select an account')
      : ![composeForm.to, composeForm.cc, composeForm.bcc].some(sendable) ? t('Add at least one recipient')
      : isComposeBodyEmpty(composeForm.body, bodyFormat) && !composeAttachments.length && !existingDraftAttachments.length
        ? t('Please enter a message or add an attachment') : null;
    if (missing) toast({ title: missing, variant: 'destructive' });
    return !missing;
  };

  const noSendAnswer = () => ({ title: t('No answer from UniHub yet'), variant: 'destructive' as const, duration: 20000,
    description: t('The message may have been sent. Press Send again when the connection is back: UniHub sends it only once.') });
  const notCancelled = (error: unknown) => ({ title: answered(error) ? t('Could not cancel the scheduled send') : t('No answer from UniHub yet'),
    description: error instanceof Error ? error.message : undefined, variant: 'destructive' as const });

  /** What the server says became of the message; the composer then shows the schedule it has there. */
  const outcomeOf = async (owner: typeof draftRef.current): Promise<{ is: 'draft' | 'scheduled' | 'sending' | 'sent' | 'unknown' | 'gone' | 'unanswered'; at?: string }> => {
    if (!owner.id) return { is: 'draft' };
    try {
      const { scheduled_send_status: status, scheduled_send_at: at } = await fetchMailDetail(owner.id);
      if (draftRef.current === owner) setScheduledAt(status === 'scheduled' ? at ?? null : null);
      return !status || status === 'failed' ? { is: 'draft' } : { is: status, at: at ?? undefined };
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) return { is: 'unanswered' };
    }
    // Without its draft the send's own key can send nothing: it tells whether that send went out.
    if (!owner.unsettled?.again) return { is: 'gone' };
    return owner.unsettled.again().then(() => ({ is: 'sent' }), error => ({ is: hasCode(error, 'SEND_IN_PROGRESS') ? 'sending' : hasCode(error, 'SEND_OUTCOME_UNKNOWN') ? 'unknown'
      : answered(error) ? 'gone' : 'unanswered' }));
  };

  /**
   * The open message goes on as a new one, with a new send key: the draft it was is gone, or another window's now. The
   * files stored with that draft come along; answers the names of those UniHub no longer has.
   */
  const goOnAsNew = async (owner: typeof draftRef.current) => {
    const { composeAttachments, existingDraftAttachments } = latestRef.current;
    const lost: string[] = [];
    const held = async (file: ComposeAttachment['file']) => {
      if (!('attachmentId' in file)) return file;
      // Unread for want of a connection, it stays a file the server copies.
      const content = await storedContent({ id: file.attachmentId, filename: file.name, content_type: file.type, size_bytes: file.size }).catch(() => undefined);
      if (content === undefined) return file;
      if (content) return new File([content], file.name, { type: file.type });
      lost.push(file.name);
      return null;
    };
    const added = new Map(await Promise.all(composeAttachments.map(async ({ id, file }) => [id, await held(file)] as const)));
    const stored = await Promise.all(existingDraftAttachments.map(async file => ({ id: file.id, file: await held(storedFile(file)) })));
    if (draftRef.current !== owner || discarding(owner)) return [];
    const kept = new Set(latestRef.current.existingDraftAttachments.map(({ id }) => id));
    newComposition();
    setActiveDraftId(null);
    setScheduledAt(null);
    setExistingDraftAttachments([]);
    setComposeAttachments(prev => [...stored.filter(({ id }) => kept.has(id)), ...prev.map(({ id, file }) => ({ id, file: added.has(id) ? added.get(id)! : file }))]
      .flatMap(({ id, file }) => file ? [{ id, file }] : []));
    markChanged({ attachments: true });
    // Starts the autosave again, also when nothing else it waits for changed.
    setComposeForm(prev => ({ ...prev }));
    return lost;
  };

  /** After a send or schedule that failed or got no answer, or a save of a draft that is gone or changed: says what the server knows of it. `refused` is the notice when nothing went out. */
  const settle = async (owner: typeof draftRef.current, refused: Parameters<typeof toast>[0], error?: unknown) => {
    const asked = owner.unsettled;
    const { is, at } = await outcomeOf(owner);
    const changed = hasCode(error, 'DRAFT_CHANGED') && !['sent', 'gone'].includes(is);
    const gone = is === 'gone' || (hasCode(error, 'DRAFT_NOT_FOUND') && (is === 'draft' || (is === 'unanswered' && !asked)));
    const told = answered(error) && !changedOrGone(error);
    if (is === 'unanswered' ? told : is !== 'sending') owner.unsettled = undefined;
    if (scope.ended) return;
    void invalidateMailQueries(queryClient);
    if (is === 'sent') {
      const typedSince = !!asked && asked.revision !== revisionRef.current && draftRef.current === owner;
      const lost = typedSince ? await goOnAsNew(owner) : [];
      toast({ title: t('✓ Email sent successfully'), ...(typedSince ? { description: [t('What you changed since then was not sent. It is open here as a new message.'), withoutFiles(lost)].join(' ').trim() } : {}) });
      if (!typedSince && draftRef.current === owner) closeComposeFlow({ force: true });
    } else if (gone || changed) {
      const lost = await goOnAsNew(owner);
      if (scope.ended) return;
      toast({
        title: gone ? t('This message is no longer in Drafts') : t('The draft was changed elsewhere'),
        description: [
          gone ? t('It may have been sent or deleted meanwhile. Check Sent before you send it again.')
            : is === 'scheduled' ? t('Another window or device changed it, and that message is sent at {when}.', { when: formatWhen(at ?? '') })
            : t('Another window or device changed it, and that draft stays in Drafts.'),
          changed && (asked || is === 'unknown' || is === 'sending') && t('Check Sent before you send it again.'),
          draftRef.current !== owner && openRef.current && t('What is open here goes on as a new message.'),
          withoutFiles(lost),
        ].filter(Boolean).join(' '),
        variant: 'destructive', duration: 20000,
      });
    } else if (told || !asked || is === 'draft') toast(refused);
    else if (is === 'scheduled') toast(asked.again ? refused : { title: t('Scheduled for {when}', { when: formatWhen(at ?? '') }) });
    else if (is === 'unanswered') {
      toast(asked.again ? noSendAnswer() : { title: t('No answer from UniHub yet'), variant: 'destructive', duration: 20000,
        description: t('The message may be scheduled. UniHub looks again when the connection is back.') });
    } else {
      toast(sendFailureToast(new ApiError({ code: is === 'sending' ? 'SEND_IN_PROGRESS' : 'SEND_OUTCOME_UNKNOWN', error: t('Check Sent before you send it again.') }),
        sendAgainFor(owner)));
    }
  };

  goneElsewhereRef.current = (owner, error) => void submitting(() => settle(owner, { title: t('Failed to save draft'), description: error.message, variant: 'destructive' }, error));

  // The connection is back: a send or schedule still without an answer is looked up.
  const live = useServerEventsConnected();
  const lookAgainRef = useRef(() => {});
  lookAgainRef.current = () => {
    const owner = draftRef.current;
    if (owner.unsettled && !scope.ended) void submitting(() => settle(owner, { title: t('Not sent'), description: t('The message is still in Drafts. Send it again.'), variant: 'destructive' }));
  };
  useEffect(() => {
    const look = () => lookAgainRef.current();
    if (live) look();
    window.addEventListener('online', look);
    return () => window.removeEventListener('online', look);
  }, [live]);

  const sendAtOnce = async () => {
    if (!readyToSend()) return;
    const to = sendable(composeForm.to), cc = sendable(composeForm.cc), bcc = sendable(composeForm.bcc);
    // Taken before anything is awaited: a message closed or replaced while
    // its draft is saved or its attachments are read is not sent.
    const composition = compositionRef.current;
    const key = sendKey();
    const closedMeanwhile = () => {
      if (composition === compositionRef.current) return false;
      toast({ title: t('Not sent'), description: t('The message was closed before it was sent.') });
      return true;
    };
    try {
      // A first save still running may be creating this message's draft: the
      // message is then sent as that draft, which leaves no copy in Drafts.
      if (!draftRef.current.id && pendingSavesRef.current) {
        await savesRef.current.catch(() => {});
        if (closedMeanwhile()) return;
      }
      const owner = draftRef.current;
      if (owner.id || owner.unanswered) {
        try {
          const savedDraft = await saveCurrentDraft({ includeAttachments: true, quiet: true, send: true });
          if (closedMeanwhile()) return;
          const again = () => sendDraft(savedDraft?.id || owner.id!, key, threading);
          owner.unsettled = { revision: revisionRef.current, again };
          await again();
        } catch (error) {
          await settle(owner, sendFailureToast(error, sendAgainFor(owner), sendAgainFor(owner, true)), error);
          return;
        }
        toast({ title: t('✓ Email sent successfully') });
        void invalidateMailQueries(queryClient);
        if (draftRef.current === owner) closeComposeFlow({ force: true });
        return;
      }

      const attachmentPayload = await buildAttachmentPayload(composeAttachments);
      if (closedMeanwhile()) return;

      sendEmailMutation.mutate({
        key,
        owner,
        account_id: fromAccountId!,
        to,
        cc,
        bcc,
        // i18n-skip: stored as the message's subject, as the server writes it
        subject: composeForm.subject.trim() || '(No subject)',
        body: composeForm.body || (bodyFormat === 'rich' ? '<p></p>' : ''),
        isHtml: bodyFormat === 'rich',
        ...(bodyFormat === 'rich' ? { text: htmlToPlainText(composeForm.body) } : {}),
        attachments: attachmentPayload,
        ...threading,
        ...(sign ? { smime: { sign, encrypt } } : {}),
      });
    } catch (error) {
      toast({
        title: t('Attachment error'),
        description: error instanceof Error ? error.message : t('Failed to prepare attachments'),
        variant: 'destructive',
      });
    }
  };
  /**
   * Send later, and Send with a send delay: the draft is saved first (the
   * stored draft is what goes out), then scheduled; the composer closes with an
   * Undo that cancels the schedule. A failure never sends: the draft stays.
   */
  const scheduleSend = async (when: Date | { delaySeconds: number }) => {
    const delay = when instanceof Date ? null : when.delaySeconds;
    const notDone = delay === null ? t('Not scheduled') : t('Not sent');
    if (!readyToSend()) return;
    const composition = compositionRef.current;
    const owner = draftRef.current;
    // Saves until a save ends with nothing typed meanwhile, so what is stored
    // (and later sent) is what the composer shows when it closes.
    const saveCurrent = async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const revision = revisionRef.current;
        const saved = await saveCurrentDraft({ includeAttachments: true, quiet: true, send: true });
        if (composition !== compositionRef.current) return { closed: true as const };
        const id = saved?.id ?? draftRef.current.id;
        if (!id) throw new Error(t('The draft could not be saved'));
        if (revision === revisionRef.current) return { id };
      }
      throw new Error(t('The message kept changing while it was saved. Try again.'));
    };
    let draftId: string;
    try {
      const saved = await saveCurrent();
      if ('closed' in saved) {
        if (!scope.ended) toast({ title: notDone, description: delay === null ? t('The message was closed before it was scheduled.') : t('The message was closed before it was sent.') });
        return;
      }
      draftId = saved.id;
    } catch (error) {
      await settle(owner, { title: notDone, description: error instanceof Error ? error.message : t('The draft could not be saved'), variant: 'destructive' }, error);
      return;
    }
    try {
      const revision = revisionRef.current;
      // The delay counts from the saved draft, so the notice says how long is left.
      owner.scheduled = true;
      owner.unsettled = { revision };
      const schedule = await scheduleMailDraft(draftId, when);
      owner.unsettled = undefined;
      if (scope.ended) return;
      if (draftRef.current === owner) setScheduledAt(schedule.send_at);
      void invalidateMailQueries(queryClient);
      // Typed while the schedule was set: saved too (a scheduled draft can still
      // change) before the composer closes; if that fails, it stays open.
      let current = composition === compositionRef.current;
      if (current && revision !== revisionRef.current) {
        try {
          current = !('closed' in await saveCurrent());
        } catch (error) {
          current = false;
          toast({ title: t('Scheduled, but your latest changes are not saved'), description: error instanceof Error ? error.message : undefined, variant: 'destructive' });
        }
      }
      if (scope.ended) return;
      // Discard waits for this to end and takes the schedule back. Taken back itself, it leaves the notice with its Undo.
      if (discarding(owner)) return;
      if (current) closeComposeFlow({ force: true });
      const id = draftId;
      const undo = async () => {
        try {
          await cancelMailSchedule(id);
          if (scope.ended) return;
          void invalidateMailQueries(queryClient);
          // Undo send opens the message again, unless another one is open by now.
          if (delay !== null && !openRef.current) {
            const draft = await fetchMailDetail(id).catch(() => null);
            if (scope.ended) return;
            if (draft && !openRef.current) { openDraftForCompose(draft); return; }
          }
          toast({ title: delay === null ? t('Scheduled send cancelled') : t('Not sent'), description: t('The message stays in Drafts.') });
        } catch (error) {
          if (!scope.ended) toast(notCancelled(error));
        }
      };
      toast(delay === null ? scheduledSendToast(schedule.send_at, undo) : sendDelayToast(delay, undo));
    } catch (error) {
      await settle(owner, { title: notDone, description: error instanceof Error ? error.message : t('Could not schedule the message'), variant: 'destructive' }, error);
    }
  };

  /** Cancels the open draft's scheduled send; the draft stays open. */
  const cancelScheduledSend = async () => {
    const owner = draftRef.current;
    if (!owner.id) return;
    try {
      await cancelMailSchedule(owner.id);
    } catch (error) {
      if ((await outcomeOf(owner)).is !== 'draft') { toast(notCancelled(error)); return; }
    }
    if (owner.opened) owner.opened = { ...owner.opened, scheduled_send_at: null, scheduled_send_status: null };
    if (draftRef.current === owner) setScheduledAt(null);
    void invalidateMailQueries(queryClient);
    toast({ title: t('Scheduled send cancelled'), description: t('Sending at {when} is off; the message stays in Drafts.', { when: formatWhen(scheduledAt ?? '') }) });
  };

  // "Send again" after an unknown outcome is a new send of what the composer
  // holds when it is pressed, under a new key, while that message is still
  // the one open, also after a Discard that was taken back. Another message
  // opened since is never sent by it.
  const submitRef = useRef(submitCompose);
  submitRef.current = submitCompose;
  function sendAgainFor(owner: typeof draftRef.current, signedOnly = false) {
    return () => {
      if (owner !== draftRef.current || discarding(owner)) {
        toast({ title: t('Not sent again'), description: t('That message is no longer open.') });
        return;
      }
      // "Send signed, not encrypted": the choice lands before the send reads it.
      if (signedOnly) flushSync(() => { setEncryptChoice(false); setSignChoice(true); markChanged(); });
      sendKeyRef.current = null;
      void submitRef.current({ now: true });
    };
  }

  return {
    isComposeOpen, openCompose: startNewMessage, composeMode, isReplying, responseStarts,
    composeForm, updateComposeForm, fromAccountId, setFromAccount,
    smime: {
      offered: canSign || sign, sign, setSign,
      encryptOffered: !!fromAccount?.smime?.can_encrypt || encrypt, encrypt, setEncrypt, unencryptable, recipientsChecked, recipientsCheckFailed,
      sendSigned: () => sendAgainFor(draftRef.current, true)(),
    },
    bodyFormat, switchBodyFormat, applyTemplate, saveAsTemplate, features,
    rememberRichSelection, rememberPlainSelection,
    scheduledAt, scheduleSend: (when: Date) => submitting(() => scheduleSend(when)), cancelScheduledSend, send: () => submitCompose(), sendNow: () => submitCompose({ now: true }),
    focusedRecipientInput, setFocusedRecipientInput, replaceActiveRecipient, contactEmailSuggestions,
    composeAttachments, existingDraftAttachments, attachmentUploads, isAttachmentDragOver, setIsAttachmentDragOver,
    addComposeFiles, removeComposeAttachment, removeExistingDraftAttachment, handleComposeAttachmentInput,
    inlineComposeEditorRef, dialogComposeEditorRef, updateComposeBodyFromEditor, applyComposeCommand,
    activeDraftId, isDirty: isComposeDirty || attachmentsDirty, isDraftSaving, draftSavedAt,
    isSending: sending,
    /** Set while a reply or forward waits for the message's content. */
    awaitsContentOf: awaited?.email ?? null, stopWaiting: () => setAwaited(null), respondWithoutContent: () => { if (awaited) startResponse(awaited.email, awaited.mode, true); },
    openDraftForCompose, startResponse, resetComposeState, closeComposeFlow, saveCurrentDraft,
    composeClosePromptOpen, setComposeClosePromptOpen: (open: boolean) => { if (open || keepMessage()) setComposeClosePromptOpen(open); },
    discardCurrentCompose, saveAndClose, discardPhase,
    /** The open message is a draft opened from Drafts: Discard drops the changes since then, not the draft. */
    isOpenedDraft: !!draftRef.current.opened,
    draftToDelete, setDraftToDelete, confirmDeleteDraft,
  };
}

export type MailCompose = ReturnType<typeof useMailCompose>;
