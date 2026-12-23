import { useCallback, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/hooks/use-toast';
import { undoNotice } from '@/components/ui/undo-notice';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { deleteMailForGood, invalidateMailMoveViews, mailQueryKeys, showRequestedMoveInMailCaches, type Email, type MailFlagKind, type MailThreadSummary, type MovedEmail } from '@/lib/mail-api';
import { acceptMailCommand, newMailCommand, UnknownMailAcceptance } from '@/lib/mail-operations';
import { ALL_MAIL, bulkKey } from '@/components/mail/mail-page-model';
import { t, tn } from '@/i18n';

interface BulkOptions {
  /** Messages of the current list, used to find flags and source folders. */
  emails: Email[];
  /** The conversations of the list in the threaded view: a row then stands for its messages in the view. */
  threads?: MailThreadSummary[];
  selectedEmail: Email | null;
  selectedFolder: string;
  requestFlag: (email: Email, kind: MailFlagKind, value: boolean) => void;
  clearSelection: () => void;
  /** Messages that just left the current folder view (the reader closes if it shows one). */
  onMovedAway?: (emailIds: string[]) => void;
}



/**
 * Read/star/move/trash for one or more messages. A move or trash shows at
 * once and is rolled back if UniHub rejects it; the server-change list in the
 * sync control carries the provider outcome. Its Undo is a second move back
 * to where each message was, by id, on Sync accounts too: the server orders
 * it after the first and never sends it on a guess. An identical request is
 * not sent again while it is in flight; `*Pending` report that for the toolbar.
 */
export function useMailBulkActions({ emails, threads, selectedEmail, selectedFolder, requestFlag, clearSelection, onMovedAway }: BulkOptions) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const bulkRequests = useRef(new Set<string>());
  const [bulkPending, setBulkPending] = useState(new Set<string>());

  const runBulk = useCallback(<T extends object,>(kind: string, payload: T, send: (value: T) => Promise<unknown>) => {
    const key = bulkKey(kind, payload);
    if (bulkRequests.current.has(key)) return;
    bulkRequests.current.add(key);
    setBulkPending(new Set(bulkRequests.current));
    void send(payload).catch(() => { /* Mutation onError displays the API error. */ }).finally(() => {
      bulkRequests.current.delete(key);
      setBulkPending(new Set(bulkRequests.current));
    });
  }, []);

  const members = new Map((threads ?? []).flatMap(thread => (thread.messages ?? []).map(message => [message.id, { ...thread.latest, ...message }] as const)));
  const findEmail = (id: string) => emails.find(item => item.id === id) || members.get(id) || (selectedEmail?.id === id ? selectedEmail : null);
  // A conversation's row acts on all its messages in this view, as in Gmail.
  const expand = (emailIds: string[]) => [...new Set(emailIds.flatMap(id => threads?.find(thread => thread.latest.id === id)?.messages?.map(message => message.id) ?? [id]))];

  // Before the request: rows leave the view, counts follow, the selection is
  // done with. Returns the undo for a rejection.
  const showMove = (emailIds: string[], folder: string) => {
    const moved = emailIds.map(findEmail).filter((email): email is Email => !!email && email.folder !== folder) as MovedEmail[];
    void queryClient.cancelQueries({ queryKey: mailQueryKeys.all });
    const undo = showRequestedMoveInMailCaches(queryClient, moved, folder);
    clearSelection();
    if (folder !== selectedFolder && selectedFolder !== ALL_MAIL && selectedFolder !== 'starred') onMovedAway?.(moved.map(email => email.id));
    return undo;
  };

  // Back to the folder each message came from; Trash is never a way back.
  const moveBack = (restoreFolders: Record<string, string>) => {
    const byFolder = Object.entries(restoreFolders).reduce<Record<string, string[]>>((acc, [emailId, folder]) => {
      if (!folder || folder === 'trash') return acc;
      acc[folder] = [...(acc[folder] || []), emailId];
      return acc;
    }, {});
    Object.entries(byFolder).forEach(([folder, emailIds]) => {
      runBulk('move', { emailIds, folder, undoing: true }, bulkMove.mutateAsync);
    });
  };
  const undoMove = (restoreFolders: Record<string, string>, label: string) => undoNotice(label, () => moveBack(restoreFolders));

  // Session mutations: an answer after an account switch shows no notice, so its Undo can never run in the next session.
  const bulkMove = useSessionMutation({
    mutationFn: async ({ emailIds, folder, accountId }: { emailIds: string[]; folder: string; accountId?: string; folderLabel?: string; restoreFolders?: Record<string, string>; undoing?: boolean }) => {
      const response = await acceptMailCommand(newMailCommand('POST', '/mail/emails/bulk-move', { email_ids: emailIds, folder, account_id: accountId }));
      return response;
    },
    onMutate: ({ emailIds, folder }) => showMove(emailIds, folder),
    onSuccess: (data, variables) => {
      const description = data?.sync_pending !== false ? t('Waiting for the server') : undefined;
      if (variables.undoing) { toast({ title: description ? t('Moving back') : t('Moved back'), description }); return; }
      toast({ title: variables.emailIds.length === 1 ? t('Moved to {folder}', { folder: variables.folderLabel ?? variables.folder }) : t('Moved {count} messages to {folder}', { count: variables.emailIds.length, folder: variables.folderLabel ?? variables.folder }), description,
        ...(Object.keys(variables.restoreFolders ?? {}).length ? undoMove(variables.restoreFolders!, tn('Undo: move the message back', 'Undo: move the messages back', variables.emailIds.length)) : {}) });
    },
    onError: (error: Error, _variables, undo) => {
      undo?.();
      toast({ title: error instanceof UnknownMailAcceptance ? t('No answer from UniHub yet') : t('Could not move'), description: error.message, variant: 'destructive' });
    },
    onSettled: () => { void invalidateMailMoveViews(queryClient); },
  });

  const bulkDelete = useSessionMutation({
    mutationFn: async ({ emailIds }: { emailIds: string[]; restoreFolders: Record<string, string> }) => {
      const response = await acceptMailCommand(newMailCommand('POST', '/mail/emails/bulk-delete', { email_ids: emailIds }));
      return { count: emailIds.length, pending: response.sync_pending !== false };
    },
    onMutate: ({ emailIds }) => showMove(emailIds, 'trash'),
    onSuccess: ({ count, pending }, variables) => {
      toast({ title: count === 1 ? t('Moved to Trash') : t('Moved {count} messages to Trash', { count }), description: pending ? t('Waiting for the server') : undefined, ...undoMove(variables.restoreFolders, t('Undo: move out of Trash back')) });
    },
    onError: (error: Error, _variables, undo) => {
      undo?.();
      toast({ title: error instanceof UnknownMailAcceptance ? t('No answer from UniHub yet') : t('Could not move to Trash'), description: error.message, variant: 'destructive' });
    },
    onSettled: () => { void invalidateMailMoveViews(queryClient); },
  });

  const bulkDeleteForGood = useMutation({
    mutationFn: async ({ emailIds }: { emailIds: string[] }) => deleteMailForGood(emailIds),
    onSuccess: (_data, { emailIds }) => {
      clearSelection();
      onMovedAway?.(emailIds);
      toast({ title: emailIds.length === 1 ? t('Deleted for good') : t('Deleted {count} messages for good', { count: emailIds.length }) });
    },
    onError: (error: Error) => toast({ title: t('Could not delete for good'), description: error.message, variant: 'destructive' }),
    onSettled: () => { void invalidateMailMoveViews(queryClient); },
  });

  // Bulk flag controls use the same per-email/field admission lanes as row and
  // reader clicks. A slow batch must not overtake a later single-message click.
  const flagAll = (emailIds: string[], kind: MailFlagKind, value: boolean) => {
    for (const id of emailIds) {
      const email = findEmail(id);
      if (email) requestFlag(email, kind, value);
    }
  };
  const requestBulkFlags = (emailIds: string[], kind: MailFlagKind, value: boolean) => {
    flagAll(emailIds, kind, value);
    clearSelection();
    return Promise.resolve();
  };

  const trashPayload = (emailIds: string[]) => {
    const restoreFolders: Record<string, string> = {};
    for (const id of emailIds) {
      restoreFolders[id] = findEmail(id)?.folder || selectedFolder || 'inbox';
    }
    return { emailIds, restoreFolders };
  };
  // Where each moved message is now, for its Undo; one this list does not hold, or one out of Trash, has no way back from here.
  const movedFrom = (emailIds: string[], folder: string) => Object.fromEntries(emailIds.flatMap(id => { const from = findEmail(id)?.folder; return from && from !== folder && from !== 'trash' ? [[id, from]] : []; }));

  return {
    expand,
    setRead: (rowIds: string[], is_read: boolean) => { const emailIds = expand(rowIds);
      runBulk('read', { emailIds, is_read }, ({ is_read: value }) => requestBulkFlags(emailIds, 'read', value)); },
    /** One row's read mark (its row action, swipe or menu); the ticked rows stay ticked. */
    markRead: (email: Email, is_read: boolean) => flagAll(expand([email.id]), 'read', is_read),
    star: (emailIds: string[]) =>
      runBulk('star', { emailIds, is_starred: true }, ({ is_starred }) => requestBulkFlags(emailIds, 'star', is_starred)),
    // A recovery from Legacy (accountId) has no folder to go back to.
    move: (rowIds: string[], folder: string, accountId?: string, folderLabel?: string) => { const emailIds = expand(rowIds);
      runBulk('move', { emailIds, folder, ...(accountId === undefined ? { restoreFolders: movedFrom(emailIds, folder) } : { accountId }), ...(folderLabel === undefined ? {} : { folderLabel }) }, bulkMove.mutateAsync); },
    trash: (rowIds: string[]) => runBulk('delete', trashPayload(expand(rowIds)), bulkDelete.mutateAsync),
    deleteForGood: (rowIds: string[]) => runBulk('delete-for-good', { emailIds: expand(rowIds) }, bulkDeleteForGood.mutateAsync),
    readPending: (rowIds: string[], is_read: boolean) => bulkPending.has(bulkKey('read', { emailIds: expand(rowIds), is_read })),
    starPending: (emailIds: string[]) => bulkPending.has(bulkKey('star', { emailIds, is_starred: true })),
    trashPending: (rowIds: string[]) => bulkPending.has(bulkKey('delete', { emailIds: expand(rowIds) })),
    deleteForGoodPending: (rowIds: string[]) => bulkPending.has(bulkKey('delete-for-good', { emailIds: expand(rowIds) })),
  };
}

export type MailBulkActions = ReturnType<typeof useMailBulkActions>;
