import { useQueryClient } from '@tanstack/react-query';
import { BookUser } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useAdminAddressBooks } from '@/hooks/use-address-books';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useToast } from '@/hooks/use-toast';
import { addressBooksApi, invalidateBookQueries, type AdminAddressBook } from '@/lib/address-books-api';
import { can } from '@/lib/permissions';
import { formatDay } from '@/components/admin/person-words';
import { GroupRow } from '@/components/organisation/GroupRow';
import { SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { SettingsShell } from '@/components/settings/SettingsPanel';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/page-states';
import { PageBody } from '@/components/layout/PageShell';
import { t, tn } from '@/i18n';

// Server › Shared books: every shared address book of the organisation, also
// those not shared with the administrator, who manages each of them from its
// page in Contacts. A deleted book waits here until it is purged; Restore
// brings it back with its contacts and shares.

const meta = (book: AdminAddressBook) => [
  tn('{count} contact', '{count} contacts', book.contact_count),
  book.created_by ? t('by {name}', { name: book.created_by.full_name || book.created_by.email }) : t('its creator has left'),
].join(', ');

const AdminAddressBooks = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const books = useAdminAddressBooks();
  const restore = useSessionMutation({
    mutationFn: addressBooksApi.adminRestore,
    onSuccess: book => { void invalidateBookQueries(client); toast({ title: t('{name} restored', { name: book.name }), description: t('It is back for everyone it was shared with.') }); },
    onError: (error: Error) => toast({ title: t('Could not restore the book'), description: error.message, variant: 'destructive' }),
  });
  const live = books.data?.filter(book => !book.deleted_at) ?? [];
  const deleted = books.data?.filter(book => book.deleted_at) ?? [];

  return (
    <SettingsShell active="admin-address-books" title={t('Shared books')}>
      <PageBody width="reading">
        {!can(user, 'contacts.books.manage') ? <p className="text-sm text-muted-foreground">{t('Only administrators can see this page.')}</p> : (
          <>
            <div className="mb-4">
              <h2 className="sr-only">{t('Shared books')}</h2>
              <p className="max-w-prose text-sm text-muted-foreground">{t('Every shared address book on this server, also those not shared with you. A book belongs to the organisation: it stays when its creator leaves, and you manage each of them from its page.')}</p>
            </div>
            {books.isLoading ? <LoadingState label={t('Loading the books…')} />
              : books.isLoadingError ? <ErrorState title={t('Could not load the books')} error={books.error} onRetry={() => void books.refetch()} retrying={books.isFetching} />
              : (
                <>
                  {live.length === 0 ? <EmptyState icon={BookUser} title={t('No shared books yet')} description={t('Anyone can make one in Contacts, under Shared, and share it with people or groups.')} />
                    : (
                      <ul aria-label={t('Shared books')} className="mb-10 rounded-card bg-card p-1.5">
                        {live.map(book => <GroupRow key={book.id} to={`/contacts?book=${encodeURIComponent(book.id)}`} name={book.name} description={book.description} meta={meta(book)} />)}
                      </ul>
                    )}
                  {deleted.length > 0 && (
                    <SettingsSection title={t('Deleted')} description={t('Hidden for everyone. A deleted book is kept as long as a shared book\'s bin keeps its contacts, at least 30 days, and then deleted for good with them. Restore brings it back with its contacts and shares.')}>
                      {deleted.map(book => (
                        <SettingsRow key={book.id} label={book.name} description={t('{meta}, deleted {day}', { meta: meta(book), day: formatDay(book.deleted_at!) })}>
                          <Button variant="outline" size="sm" disabled={restore.isPending} aria-label={t('Restore {name}', { name: book.name })} onClick={() => restore.mutate(book.id)}>{t('Restore')}</Button>
                        </SettingsRow>
                      ))}
                    </SettingsSection>
                  )}
                </>
              )}
          </>
        )}
      </PageBody>
    </SettingsShell>
  );
};

export default AdminAddressBooks;
