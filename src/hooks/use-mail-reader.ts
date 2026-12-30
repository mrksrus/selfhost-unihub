import { isOnline } from '@/lib/platform';
import { isOfflineMode } from '@/lib/offline';
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { bodyPending, captureMailFlagReconciler, fetchMailDetail, mailQueryKeys, type Email } from '@/lib/mail-api';
import { t } from '@/i18n';

interface ReaderActions {
  onDraft: (draft: Email) => void;
  /** Left out when opening does not mark read (the person's "Mark messages as read"). */
  onMarkRead?: (email: Email) => void;
  /** Takes back the read mark set on open when the message then fails to load. */
  onUndoMarkRead?: (email: Email) => void;
  reconcileEmail?: (email: Email) => Email;
  onError: (message: string) => void;
}

/**
 * The message open in the reader. Only the latest request may fill it: each
 * load, close, or change of `scope` (the selected account view) invalidates
 * requests started earlier, so a late response for an earlier selection or
 * account is dropped. The first scope (restoring the account on page load)
 * does not cancel a message opened from a link.
 *
 * A load started from a list row opens the reader at once with what the row
 * already knows (sender, subject, flags) and marks it read, where the person
 * chose that; the body follows.
 */
export function useMailReader(scope: string | null = null) {
  const [selectedEmail, setSelectedEmail] = useState<Email | null>(null);
  const [isReaderLoading, setIsReaderLoading] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const generation = useRef(0);

  const cancel = useCallback(() => {
    ++generation.current;
    pending.current?.abort();
    pending.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);

  const previousScope = useRef(scope);
  useEffect(() => {
    const before = previousScope.current;
    previousScope.current = scope;
    // A message already open stays open; only a load still in flight for the
    // previous account view is abandoned.
    if (before !== null && before !== scope && pending.current) {
      cancel();
      setIsReaderLoading(false);
    }
  }, [scope, cancel]);

  const closeReader = useCallback(() => {
    cancel();
    setSelectedEmail(null);
    setIsReaderLoading(false);
  }, [cancel]);

  const loadEmail = useCallback(async (id: string, actions: ReaderActions, preview?: Email | null) => {
    cancel();
    const canMarkRead = !isOfflineMode() && isOnline();
    // Never display the previous message while a different selection loads.
    // A list row's data (not a draft, which opens in compose) is shown at
    // once without its truncated preview text; the body arrives below.
    const known = preview && preview.id === id && !preview.is_draft && preview.folder !== 'drafts' ? preview : null;
    setSelectedEmail(known ? { ...known, body_text: null, body_html: null, attachments: undefined } : null);
    // Pending unread intent must not be undone by simply opening it.
    const markRead = (email: Email) => !!actions.onMarkRead && !email.is_read && !email.read_sync_pending && canMarkRead;
    let marked = false;
    if (known && markRead(known)) {
      actions.onMarkRead?.(known);
      marked = true;
    }
    const current = generation.current;
    const controller = new AbortController();
    pending.current = controller;
    setIsReaderLoading(true);
    try {
      const response = await api.get<{ email: Email }>(`/mail/emails/${encodeURIComponent(id)}`, { signal: controller.signal });
      if (current !== generation.current || controller.signal.aborted) return;
      if (response.error) throw new Error(response.error);
      let email = response.data?.email;
      if (!email || email.id !== id) throw new Error(t('The server did not return the selected email.'));
      email = actions.reconcileEmail?.(email) ?? email;
      // Another mail program's draft can only be read while UniHub does not have all that is in it: a save is refused.
      if (email.is_draft || (email.folder === 'drafts' && !!email.import_complete && email.smime_encryption !== 'locked')) {
        setSelectedEmail(null);
        actions.onDraft(email);
      } else {
        setSelectedEmail(email);
        if (!marked && markRead(email)) actions.onMarkRead?.(email);
      }
    } catch (error) {
      if (current !== generation.current || controller.signal.aborted) return;
      setSelectedEmail(null);
      if (marked && known) actions.onUndoMarkRead?.(known);
      actions.onError(error instanceof Error ? error.message : t('Could not load email'));
    } finally {
      if (current === generation.current) {
        pending.current = null;
        setIsReaderLoading(false);
      }
    }
  }, [cancel]);

  return { selectedEmail, setSelectedEmail, isReaderLoading, closeReader, loadEmail };
}

/**
 * Refreshes the read/star/folder state of the open message after one of its
 * provider writebacks settles. A refresh answers only for the message that
 * was open when it started and loses to any later load or refresh. An open
 * message whose content is still downloading is shown in full once a mail
 * change brings it.
 */
export function useMailReaderRefresh(selectedEmailId: string | undefined, setSelectedEmail: Dispatch<SetStateAction<Email | null>>, waitingForBody = false) {
  const queryClient = useQueryClient();
  const revision = useRef(0);
  useEffect(() => { ++revision.current; }, [selectedEmailId]);

  // The message's own query, which every mail change marks stale (invalidateChangedMail).
  const arrived = useQuery({
    queryKey: mailQueryKeys.detail(selectedEmailId ?? ''),
    queryFn: ({ signal }) => fetchMailDetail(selectedEmailId!, signal),
    enabled: waitingForBody && !!selectedEmailId,
  }).data;
  useEffect(() => {
    if (!waitingForBody || !arrived || arrived.id !== selectedEmailId || bodyPending(arrived)) return;
    // The reader's flags and folder may hold edits the server has not seen yet.
    setSelectedEmail(current => current?.id === arrived.id ? { ...arrived, is_read: current.is_read, is_starred: current.is_starred,
      read_sync_pending: current.read_sync_pending, star_sync_pending: current.star_sync_pending, folder: current.folder } : current);
  }, [arrived, selectedEmailId, waitingForBody, setSelectedEmail]);

  const refreshSettledEmail = useCallback((emailIds: string[]) => {
    if (!selectedEmailId || !emailIds.includes(selectedEmailId)) return;
    const id = selectedEmailId;
    const started = ++revision.current;
    const reconcile = captureMailFlagReconciler(queryClient);
    void api.get<{ email: Email }>(`/mail/emails/${encodeURIComponent(id)}`).then(response => {
      const email = response.data?.email && reconcile(response.data.email);
      if (started === revision.current && !response.error && email?.id === id) {
        setSelectedEmail(current => current?.id === id ? {
          ...current, is_read: email.is_read, is_starred: email.is_starred,
          read_sync_pending: email.read_sync_pending, star_sync_pending: email.star_sync_pending,
          folder: email.folder, remote_missing: email.remote_missing,
        } : current);
      }
    }).catch(() => { /* A failed status refresh must not replace the current message. */ });
  }, [selectedEmailId, setSelectedEmail, queryClient]);

  /** Call when a new message load starts, so an older refresh cannot apply. */
  const supersedeRefresh = useCallback(() => { ++revision.current; }, []);
  return { refreshSettledEmail, supersedeRefresh };
}
