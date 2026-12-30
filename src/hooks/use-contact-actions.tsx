import { useQueryClient } from '@tanstack/react-query';
import { ToastAction } from '@/components/ui/toast';
import { useToast } from '@/hooks/use-toast';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useSessionScope } from '@/lib/session-scope';
import { useBinActions } from '@/hooks/use-bin-actions';
import { contactsApi, contactsQueryKeys, ContactVersionConflict, invalidateContactQueries, MergeRefused, type AutoMergeResult, type BulkContactChange, type ContactInput, type ExportFormat, type MergeRequest } from '@/lib/contacts-api';
import { saveFile } from '@/lib/platform';
import { t, tn } from '@/i18n';


/**
 * Every change to contacts, with its feedback. Saving a contact answers through the editor itself (it shows conflicts inline).
 * An answer that arrives after the session ended (an account switch, a sign-out) shows, caches and saves nothing.
 */
export function useContactActions() {
  const client = useQueryClient();
  const scope = useSessionScope();
  const { toast } = useToast();
  const bin = useBinActions('contacts');
  const refresh = () => { void invalidateContactQueries(client); };
  // After a delete everything but the deleted contacts' own queries: an open one would ask the server for what is gone.
  const refreshWithout = (ids: string[]) => { void client.invalidateQueries({ queryKey: contactsQueryKeys.all, predicate: query => !ids.includes(String(query.queryKey[2])) }); };
  const failed = (title: string) => (error: Error) => toast({ title, description: error.message, variant: 'destructive' });

  // A stale version is answered by the editor (reload or overwrite), not by a notice.
  const unlessConflict = (title: string) => (error: Error) => { if (!(error instanceof ContactVersionConflict)) failed(title)(error); };

  const create = useSessionMutation({
    mutationFn: (contact: ContactInput) => contactsApi.create(contact),
    onSuccess: () => { refresh(); toast({ title: t('Contact added') }); },
    onError: unlessConflict(t('Could not add the contact')),
  });

  const update = useSessionMutation({
    mutationFn: ({ id, contact }: { id: string; contact: ContactInput }) => contactsApi.update(id, contact),
    onSuccess: () => { refresh(); toast({ title: t('Contact saved') }); },
    onError: unlessConflict(t('Could not save the contact')),
  });

  const remove = useSessionMutation({
    mutationFn: (id: string) => contactsApi.remove(id),
    // Deleted contacts wait in the bin; the notice offers Undo.
    onSuccess: (binItemIds, id) => { refreshWithout([id]); bin.movedToBin(tn('{count} contact', '{count} contacts', 1), binItemIds); },
    // It may be gone already: the list then shows so.
    onError: error => { refresh(); failed(t('Could not delete the contact'))(error); },
  });

  const removeMany = useSessionMutation({
    mutationFn: (ids: string[]) => contactsApi.removeMany(ids),
    onSuccess: ({ deleted, binItemIds }, ids) => { refreshWithout(ids); bin.movedToBin(tn('{count} contact', '{count} contacts', deleted), binItemIds); },
    onError: failed(t('Could not delete the contacts')),
  });

  const updateMany = useSessionMutation({
    mutationFn: ({ ids, contact }: { ids: string[]; contact: BulkContactChange }) => contactsApi.updateMany(ids, contact),
    onSuccess: updated => { refresh(); toast({ title: tn('{count} contact updated', '{count} contacts updated', updated) }); },
    onError: failed(t('Could not update the contacts')),
  });

  const setFavorite = useSessionMutation({
    mutationFn: ({ id, favorite }: { id: string; favorite: boolean }) => contactsApi.setFavorite(id, favorite),
    onSuccess: refresh,
    onError: failed(t('Could not update favorites')),
  });

  // The editor shows photo progress and errors in place; these only refresh.
  const setPhoto = useSessionMutation({
    mutationFn: ({ id, file }: { id: string; file: Blob }) => contactsApi.setPhoto(id, file),
    onSuccess: refresh,
  });
  const removePhoto = useSessionMutation({
    mutationFn: (id: string) => contactsApi.removePhoto(id),
    onSuccess: refresh,
  });

  const undoMerge = useSessionMutation({
    mutationFn: (mergeId: string) => contactsApi.undoMerge(mergeId),
    onSuccess: result => {
      refresh();
      // The server says what happened to the merged contact (back as it was, or kept with its later changes).
      toast({ title: t('Merge undone'), description: result.message || tn('{count} contact restored.', '{count} contacts restored.', result.restored_ids.length) });
    },
    onError: failed(t('Could not undo the merge')),
  });

  const merge = useSessionMutation({
    mutationFn: (request: MergeRequest) => contactsApi.merge(request),
    onSuccess: result => {
      refresh();
      toast({
        title: result.contact.display_name ? t('Merged into {name}', { name: result.contact.display_name }) : t('Merged into one contact'),
        description: tn('{count} other contact folded in. Undo is available for 30 days under Recently merged.', '{count} other contacts folded in. Undo is available for 30 days under Recently merged.', result.merged_ids.length),
        action: <ToastAction altText={t('Undo this merge')} onClick={() => undoMerge.mutate(result.merge_id)}>{t('Undo')}</ToastAction>,
      });
    },
    // A refusal to act on (changed contacts, a missing choice, too many values) is shown in the review itself.
    onError: (error: Error) => { if (!(error instanceof MergeRefused)) failed(t('Could not merge'))(error); },
  });

  const mergeAll = useSessionMutation({
    mutationFn: (groupIds: string[]) => contactsApi.mergeAll(groupIds),
    onSuccess: result => {
      refresh();
      const count = (status: AutoMergeResult['results'][number]['status']) => result.results.filter(entry => entry.status === status).length;
      const merged = count('merged');
      const left = [
        count('changed') && tn('{count} group changed meanwhile', '{count} groups changed meanwhile', count('changed')),
        count('needs_choice') && tn('{count} group needs your choice', '{count} groups need your choice', count('needs_choice')),
        count('too_many_values') && tn('{count} group would hold more values than one contact can', '{count} groups would hold more values than one contact can', count('too_many_values')),
      ].filter(Boolean);
      toast({
        title: merged ? tn('{count} group merged', '{count} groups merged', merged) : t('Nothing merged'),
        description: !left.length ? t('Undo each merge under Recently merged for 30 days.')
          : left.length === 1 && result.results.length - merged === 1 ? t('{left}. It stays in the list to review.', { left: left.join('; ') })
          : t('{left}. They stay in the list to review.', { left: left.join('; ') }),
      });
    },
    onError: failed(t('Could not merge the groups')),
  });

  const dismissDuplicates = useSessionMutation({
    mutationFn: (contactIds: string[]) => contactsApi.dismissDuplicates(contactIds),
    onSuccess: () => { void client.invalidateQueries({ queryKey: [...contactsQueryKeys.all, 'duplicates'] }); toast({ title: t('Kept apart'), description: t('These are not shown as duplicates again.') }); },
    onError: failed(t('Could not save the choice')),
  });

  const exportContacts = useSessionMutation({
    mutationFn: async ({ ids, format }: { ids: string[] | null; format: ExportFormat }) => {
      const { blob, filename } = ids ? await contactsApi.exportSelected(ids, format) : await contactsApi.exportAll(format);
      // The previous account's file is never handed to the device in the next session.
      if (scope.ended) return;
      await saveFile(blob, filename || (format.endsWith('csv') ? 'contacts.csv' : 'contacts.vcf'));
    },
    onSuccess: () => toast({ title: t('Contacts exported') }),
    onError: failed(t('Export failed')),
  });

  return { create, update, remove, removeMany, updateMany, setFavorite, setPhoto, removePhoto, merge, mergeAll, undoMerge, dismissDuplicates, exportContacts };
}

export type ContactActions = ReturnType<typeof useContactActions>;
