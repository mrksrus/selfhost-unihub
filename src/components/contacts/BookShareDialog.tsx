import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/useAuth';
import { useBookShares, useShareCandidates } from '@/hooks/use-address-books';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useToast } from '@/hooks/use-toast';
import { addressBooksApi, addressBooksQueryKeys, type AddressBook, type SharePermission } from '@/lib/address-books-api';
import { can } from '@/lib/permissions';
import { ShareDialog, type ShareChange } from '@/components/organisation/ShareDialog';
import { ResourceActivity } from '@/components/security/ResourceActivity';
import { t } from '@/i18n';

const LEVELS: Record<SharePermission, string> = { read: t('Can read'), edit: t('Can edit') };

/** Who a shared book is shared with, each reading or editing; its creator manages it. */
export function BookShareDialog({ book, open, onClose }: { book: Pick<AddressBook, 'id' | 'name'>; open: boolean; onClose: () => void }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const [query, setQuery] = useState('');
  const shares = useBookShares(book.id, open);
  const candidates = useShareCandidates(book.id, query, open);
  const change = useSessionMutation({
    mutationFn: ({ principal, permission }: ShareChange<SharePermission>) => addressBooksApi.setShare(book.id, { principal, permission }),
    onSuccess: (next, { name, permission }) => {
      client.setQueryData(addressBooksQueryKeys.shares(book.id), next);
      toast({ title: permission === 'edit' ? t('{name} can edit {book}', { name, book: book.name }) : permission ? t('{name} can read {book}', { name, book: book.name }) : t('No longer shared with {name}', { name }) });
    },
    onError: (error: Error) => toast({ title: t('Could not change the share'), description: error.message, variant: 'destructive' }),
  });
  return (
    <ShareDialog open={open} onClose={onClose} title={<>{t('Share {name}', { name: book.name })}</>} description={t('They find it under Contacts, in Shared. A change applies as soon as you make it.')}
      noun="book" levels={LEVELS} fixed={t('Manages it')} shares={shares} query={query} onQuery={setQuery} candidates={candidates}
      notes={[!can(user, 'contacts.books.manage') && t('You can share with the groups you are in and the people in them. An administrator can share with anyone.')]}
      pending={change.isPending} onChange={change.mutate}>
      <ResourceActivity kind="address_book" id={book.id} open={open} />
    </ShareDialog>
  );
}
