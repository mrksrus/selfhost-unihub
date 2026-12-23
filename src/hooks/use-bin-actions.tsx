import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { ToastAction } from '@/components/ui/toast';
import { useToast } from '@/hooks/use-toast';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useSessionScope } from '@/lib/session-scope';
import { ApiError } from '@/lib/api-error';
import { binApi, destinationAsked, invalidateBinQueries, restoreRefusal, type BinDestinationKind, type BinModule, type BinRestoreResponse } from '@/lib/bin-api';
import { invalidateCalendarQueries } from '@/lib/calendar-api';
import { invalidateContactQueries } from '@/lib/contacts-api';
import { invalidateBookQueries } from '@/lib/address-books-api';
import { recordingsQueryKeys } from '@/lib/recordings-api';
import { t, tn } from '@/i18n';


/** The lists a restored item returns to. */
export function refreshAfterRestore(client: QueryClient, modules: Iterable<BinModule | undefined>) {
  const wanted = new Set(modules);
  const all = wanted.has(undefined) || wanted.size === 0;
  void invalidateBinQueries(client);
  if (all || wanted.has('contacts')) void invalidateContactQueries(client);
  if (all || wanted.has('calendar')) void invalidateCalendarQueries(client);
  if (all || wanted.has('recordings')) void client.invalidateQueries({ queryKey: recordingsQueryKeys.all });
}

function restoredNotice(result: BinRestoreResponse) {
  const notes = result.restored.map(entry => entry.note).filter((note): note is string => !!note);
  const pending = result.restored.filter(entry => entry.pending).length;
  if (pending) notes.push(tn('{count} item is being created on the calendar server again.', '{count} items are being created on the calendar server again.', pending));
  const failed = result.failed.length ? tn('{count} item could not be restored: {reasons}', '{count} items could not be restored: {reasons}', result.failed.length, { reasons: [...new Set(result.failed.map(entry => restoreRefusal(entry.code, entry.error)))].join(' ') }) : '';
  return {
    title: result.restored.length === 0 ? t('Nothing restored') : result.restored.length === 1 ? t('Restored') : t('{count} items restored', { count: result.restored.length }),
    description: [...notes, failed].filter(Boolean).join(' ') || undefined,
    variant: result.restored.length === 0 && result.failed.length ? 'destructive' as const : undefined,
  };
}

/** The items the server could restore only to a calendar or list the person chooses. */
export interface DestinationAsk { ids: string[]; kind: BinDestinationKind; modules?: BinModule[] }
export interface RestoreVariables { ids: string[]; modules?: BinModule[]; calendarId?: string }

/**
 * Restoring, deleting for good and emptying, with their feedback, and the
 * "Moved to the bin · Undo" notice every delete shows. An answer after an
 * account switch shows and caches nothing (useSessionMutation). With `book`
 * they act on that shared book's bin, whose items return to the book; with
 * `calendar` on that calendar's.
 */
export function useBinActions(module?: BinModule, { onDestinationAsked, book, calendar }: { onDestinationAsked?: (ask: DestinationAsk) => void; book?: string; calendar?: string } = {}) {
  const client = useQueryClient();
  const { toast } = useToast();
  const scope = useSessionScope();
  const failed = (title: string) => (error: Error) => toast({ title, description: error instanceof ApiError ? restoreRefusal(error.code, error.message) : error.message, variant: 'destructive' });

  const restore = useSessionMutation({
    mutationFn: ({ ids, calendarId }: RestoreVariables) => binApi.restore(ids, calendarId),
    onSuccess: (result, { modules }) => {
      refreshAfterRestore(client, modules ?? [module]);
      if (book) void invalidateBookQueries(client);
      // An item whose own calendar is gone or read-only waits for the person's choice; the rest is reported.
      const asked = result.failed.filter(entry => destinationAsked(entry.code));
      const rest = { ...result, failed: result.failed.filter(entry => !destinationAsked(entry.code)) };
      if (rest.restored.length || rest.failed.length) toast(restoredNotice(rest));
      if (asked.length && onDestinationAsked) onDestinationAsked({ ids: asked.map(entry => entry.id), kind: destinationAsked(asked[0].code)!, modules });
      else if (asked.length) toast({ title: t('Nothing restored'), description: restoreRefusal(asked[0].code, asked[0].error), variant: 'destructive' });
    },
    onError: failed(t('Could not restore')),
  });

  const remove = useSessionMutation({
    mutationFn: (id: string) => binApi.delete(id),
    onSuccess: () => { void invalidateBinQueries(client); toast({ title: t('Deleted for good') }); },
    // The list is read again after a refusal too: it may still show an item the server has removed meanwhile.
    onError: error => { void invalidateBinQueries(client); failed(t('Could not delete'))(error); },
  });

  const empty = useSessionMutation({
    mutationFn: (target: BinModule | undefined) => binApi.empty(target, book, calendar),
    onSuccess: deleted => { void invalidateBinQueries(client); toast({ title: deleted === 0 ? t('The bin was already empty') : tn('{count} item deleted for good', '{count} items deleted for good', deleted) }); },
    onError: error => {
      // Emptying runs in batches. A rule set meanwhile stops it between two: the server says how many
      // items the earlier batches deleted (details.deleted); those stay deleted, the list is read again.
      void invalidateBinQueries(client);
      const deleted = error instanceof ApiError && error.code === 'POLICY_FORBIDS' ? Number((error.details as { deleted?: unknown } | undefined)?.deleted) : 0;
      if (deleted > 0) toast({ title: t('Emptying stopped'), description: tn('{count} item was deleted before your administrator stopped deleting from the bin. The rest stays in the bin.', '{count} items were deleted before your administrator stopped deleting from the bin. The rest stays in the bin.', deleted), variant: 'destructive' });
      else failed(t('Could not empty the bin'))(error);
    },
  });

  /**
   * The notice after a delete: what went to the bin and one Undo, which
   * restores the same items. Pass the ids the delete route answered with:
   * one item, or one group (a list with its events, several contacts at
   * once), which the server restores as a unit from any one of its members,
   * so Undo sends the first id and stays under the request's id limit.
   * A delete answered after the session ended names nothing: the caller's
   * callbacks may run unguarded (plain useMutation), so the check is here.
   */
  const movedToBin = (what: string, binItemIds: string[], target: BinModule | undefined = module) => {
    if (scope.ended) return;
    void invalidateBinQueries(client);
    toast({
      title: t('Moved to the bin'),
      description: what,
      action: binItemIds.length ? <ToastAction altText={t('Undo: bring {what} back', { what })} onClick={() => restore.mutate({ ids: binItemIds.slice(0, 1), modules: target ? [target] : undefined })}>{t('Undo')}</ToastAction> : undefined,
    });
  };

  return { restore, remove, empty, movedToBin };
}

export type BinActions = ReturnType<typeof useBinActions>;
