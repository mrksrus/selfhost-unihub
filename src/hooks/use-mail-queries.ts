import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useServerEventsConnected } from '@/hooks/use-server-events';
import { LIVE_POLL_MS } from '@/lib/server-events';
import { saveMailAccountSettings } from '@/lib/settings-api';
import { useToast } from '@/hooks/use-toast';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { undoNotice } from '@/components/ui/undo-notice';
import { captureMailFlagReconciler, invalidateMailQueries, mailQueryKeys, fetchMailList, fetchMailThreads, type FolderMoveRequest, type MailAccount, type MailFolder, type MailUnreadCountsResponse, type MailListFilters } from '@/lib/mail-api';

export async function fetchMailAccounts({ signal }: { signal?: AbortSignal } = {}) {
  const response = await api.get<{ accounts: MailAccount[] }>('/mail/accounts', { signal });
  if (response.error) throw new Error(response.error);
  return response.data?.accounts ?? [];
}

export const useMailAccounts = () => useQuery({ queryKey: mailQueryKeys.accounts, queryFn: fetchMailAccounts });

export const useMailFolders = () => useQuery({
  queryKey: mailQueryKeys.folders,
  queryFn: async ({ signal }) => {
    const response = await api.get<{ folders: MailFolder[] }>('/mail/folders', { signal });
    if (response.error) throw new Error(response.error);
    return response.data?.folders ?? [];
  },
});
/** Saves one mail account's pinned folders, in their order. The folder list shows them at once and is read again, so a refused save puts them back. */
export function usePinFolders() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationKey: ['mail', 'pin-folders'],
    mutationFn: ({ account, refs }: { account: string; refs: `folder:${string}`[] }) => saveMailAccountSettings(account, { pinned_folders: refs }),
    onMutate: async ({ account, refs }) => {
      await queryClient.cancelQueries({ queryKey: mailQueryKeys.folders, exact: true });
      queryClient.setQueryData<MailFolder[]>(mailQueryKeys.folders, folders => folders?.map(folder => {
        const { [account]: _was, ...pins } = folder.pins ?? {};
        const place = refs.indexOf(`folder:${folder.id}`);
        return { ...folder, pins: place === -1 ? pins : { ...pins, [account]: place } };
      }));
    },
    onError: (error: Error) => toast({ title: 'Pinned folders not saved', description: error.message, variant: 'destructive' }),
    // A reload while a later pin is still saving would show the older pins and base the next pin on them.
    onSettled: () => queryClient.isMutating({ mutationKey: ['mail', 'pin-folders'] }) > 1 ? undefined : queryClient.invalidateQueries({ queryKey: mailQueryKeys.folders }),
  });
}

/** A folder's new own name or new place (`parentId`: a folder's or level's id, null for the top level), with the words for its notices. */
export interface FolderMove {
  slug: string;
  /** Its own name before the request. */
  label: string;
  name?: string;
  parentId?: string | null;
  parentLabel?: string;
  /** What Undo sends: the earlier name or place. The Undo itself has none. */
  back?: { name?: string; parentId?: string | null };
}
const MOVE_FOLDER = ['mail', 'move-folder'];

/**
 * Renames a folder or moves it to another place on its mail server (FolderMoveRequest). Nothing moves on the screen in
 * advance: the folder counts as moving until UniHub answers, then the folders are read again. The notice says what
 * happened, with Undo, which is the same request with the earlier name or place; where the mail server has not answered
 * yet it says so, offers none, and the list follows the server's next change.
 */
export function useMoveFolder() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  // An answer after an account switch shows no notice, so its Undo can never run in the next session.
  const move = useSessionMutation({
    mutationKey: MOVE_FOLDER,
    mutationFn: async ({ slug, name, parentId }: FolderMove) => {
      const response = await api.put<{ pending?: boolean }>(`/mail/folders/${encodeURIComponent(slug)}`, { name, parent_id: parentId } satisfies FolderMoveRequest);
      if (response.error) throw new Error(response.error);
      return !!response.data?.pending;
    },
    onSuccess: (pending, { slug, label, name, parentId, parentLabel, back }) => {
      const renamed = name !== undefined;
      if (pending) toast({ title: `Still ${renamed ? 'renaming' : 'moving'} “${label}”`, description: 'The list updates when the mail server answers.' });
      else if (!back) toast({ title: renamed ? 'Renamed back' : 'Moved back' });
      else toast({ title: renamed ? `Renamed to “${name}”` : parentId ? `Moved “${label}” into “${parentLabel}”` : `Moved “${label}” to the top level`,
        ...undoNotice(`Undo: ${renamed ? 'rename' : 'move'} ${label} back`, () => move.mutate({ slug, label: name ?? label, ...back })) });
    },
    onError: (error: Error, { name }) => toast({ title: name === undefined ? 'Folder not moved' : 'Folder not renamed', description: error.message, variant: 'destructive', duration: 10000 }),
    onSettled: () => invalidateMailQueries(queryClient),
  });
  return move;
}
/** The slugs of the folders whose move or rename UniHub has not answered yet. */
export const useFoldersBeingMoved = () => useMutationState({ filters: { mutationKey: MOVE_FOLDER, status: 'pending' }, select: mutation => (mutation.state.variables as FolderMove).slug });

/** One account's folders (GET /api/mail/folders?account_id=), for the notification folder picker. */
export const useMailAccountFolders = (accountId: string) => useQuery({
  queryKey: [...mailQueryKeys.folders, 'account', accountId],
  queryFn: async ({ signal }) => {
    const response = await api.get<{ folders: MailFolder[] }>(`/mail/folders?account_id=${encodeURIComponent(accountId)}`, { signal });
    if (response.error) throw new Error(response.error);
    return response.data?.folders ?? [];
  },
});

export const useMailUnreadCounts = (account: string | null) => useQuery({
  queryKey: mailQueryKeys.unread(account),
  queryFn: async ({ signal }) => {
    const params = new URLSearchParams({ include_by_account: 'true' });
    if (account !== 'all' && account) params.set('account_id', account);
    const response = await api.get<MailUnreadCountsResponse>(`/mail/unread-counts?${params}`, { signal });
    if (response.error) throw new Error(response.error);
    return response.data ?? { unreadByFolder: {} };
  },
  enabled: !!account,
  // The navigation count asks first; the Mail page mounting later reuses its answer. Changes invalidate it.
  staleTime: 30_000,
});

export const useMailList = (filters: MailListFilters, enabled = true) => {
  const client = useQueryClient();
  const live = useServerEventsConnected();
  return useQuery({
    queryKey: mailQueryKeys.list(filters),
    queryFn: async ({ signal }) => {
      const reconcile = captureMailFlagReconciler(client);
      const result = await fetchMailList(filters, signal);
      return { ...result, emails: result.emails.map(reconcile) };
    },
    enabled: enabled && !!filters.account,
    // While connected, list-change events and the reconnect catch-up mark it stale, not the clock.
    staleTime: live ? Infinity : 60000,
    // Fetch the bounded list directly; row count alone misses deletes/read/star
    // changes. Live list-change events replace most of this while connected.
    refetchInterval: live ? LIVE_POLL_MS.mailList : 60000,
    refetchIntervalInBackground: false,
  });
};

/**
 * The conversation view of the same list (mail_threaded_view), one page at a
 * time by cursor. Keyed like the message list, so the same server events,
 * flag refreshes and account switches reach it; a page of another account or
 * folder answers into its own key, never this one.
 */
export const useMailThreads = (filters: MailListFilters, cursor: string | null, enabled = true) => {
  const client = useQueryClient();
  const live = useServerEventsConnected();
  return useQuery({
    queryKey: mailQueryKeys.threads(filters, cursor),
    queryFn: async ({ signal }) => {
      const reconcile = captureMailFlagReconciler(client);
      const result = await fetchMailThreads(filters, signal, cursor);
      return { ...result, threads: result.threads.map(thread => ({ ...thread, latest: reconcile(thread.latest) as typeof thread.latest })) };
    },
    enabled: enabled && !!filters.account,
    staleTime: live ? Infinity : 60000,
    refetchInterval: live ? LIVE_POLL_MS.mailList : 60000,
    refetchIntervalInBackground: false,
  });
};
