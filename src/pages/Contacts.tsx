import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BookUser, Building2, Download, Plus, Search, Upload, Users, X } from 'lucide-react';
import { contactsQueryOptions, contactName, duplicatesQueryOptions, mergesQueryOptions, type Contact, type DuplicateGroup } from '@/lib/contacts-api';
import { CONTACT_VIEWS, filterContacts, inContactView, isContactView, LIST_VIEWS, type ContactView } from '@/lib/contact-views';
import { useEmailLink } from '@/hooks/use-email-link';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useContactActions } from '@/hooks/use-contact-actions';
import { useAddressBooks, useBookContacts } from '@/hooks/use-address-books';
import { useChatEngine } from '@/hooks/use-chat-engine';
import { directoryQueryOptions } from '@/lib/directory-api';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useToast } from '@/hooks/use-toast';
import { addressBooksApi, addressBooksQueryKeys, COMPANY_BOOK, invalidateBookQueries, type AddressBook } from '@/lib/address-books-api';
import { hasCode } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorState, LoadingState, RefreshFailed } from '@/components/ui/page-states';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { cn } from '@/lib/utils';
import { FloatingAction, PageBody, PageHeader, PageShell, PanelGroup, PanelHeader, PanelItem } from '@/components/layout/PageShell';
import { ContactList } from '@/components/contacts/ContactList';
import { ContactDetail, ContactPane } from '@/components/contacts/ContactDetail';
import { ContactEditor, type ContactEditorTarget } from '@/components/contacts/ContactEditor';
import { BulkEditDialog } from '@/components/contacts/BulkEditDialog';
import { DuplicatesView } from '@/components/contacts/DuplicatesView';
import { MergeReviewDialog } from '@/components/contacts/MergeReviewDialog';
import { RecentlyMergedView } from '@/components/contacts/RecentlyMergedView';
import { BinView } from '@/components/bin/BinView';
import { binQueryOptions } from '@/lib/bin-api';
import { ContactImportDialog } from '@/components/contacts/ContactImportDialog';
import { takeShared } from '@/lib/share';
import { ContactExportDialog } from '@/components/contacts/ContactExportDialog';
import { BookView } from '@/components/contacts/BookView';
import { BOOK_WORDS } from '@/components/contacts/book-words';
import { GroupDialog } from '@/components/organisation/GroupDialog';
import { useAfterStart } from '@/lib/start-phase';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { t, tn } from '@/i18n';

const SEARCH_DEBOUNCE_MS = 300;

type Confirm = { title: string; description: string; action: string; destructive?: boolean; run: () => void };

const Contacts = () => {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const actions = useContactActions();
  const client = useQueryClient();
  const { toast } = useToast();
  const [search, setSearch] = useState(() => params.get('search') || params.get('q') || '');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const anchorId = useRef<string | null>(null);
  const [bulkTargets, setBulkTargets] = useState<Contact[] | null>(null);
  const [editor, setEditor] = useState<ContactEditorTarget>(null);
  const [review, setReview] = useState<DuplicateGroup | null>(null);
  const [importing, setImporting] = useState(false);
  const [sharedFile, setSharedFile] = useState<File | undefined>();
  const [exporting, setExporting] = useState<string[] | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [creatingBook, setCreatingBook] = useState(false);
  const debouncedSearch = useDebouncedValue(search, SEARCH_DEBOUNCE_MS);

  const viewParam = params.get('view');
  const view: ContactView = isContactView(viewParam) ? viewParam : 'all';
  const activeId = params.get('contact');
  // A shared book or the company directory in place of the person's own lists.
  const bookId = params.get('book');

  const contactsQuery = useQuery(contactsQueryOptions);
  // The panel counts for the two server-side views; their bodies read the same queries.
  // Not the first screen's: asked after the start.
  const afterStart = useAfterStart();
  const secondary = !!contactsQuery.data && afterStart;
  const duplicatesQuery = useQuery({ ...duplicatesQueryOptions('low'), enabled: secondary });
  const mergesQuery = useQuery({ ...mergesQueryOptions, enabled: secondary });
  // The first page's count; with older pages the panel shows the newest page's count (the bin view says there is more).
  const binQuery = useInfiniteQuery({ ...binQueryOptions('contacts'), enabled: secondary });
  const emailLink = useEmailLink();
  const allContacts = useMemo(() => contactsQuery.data ?? [], [contactsQuery.data]);
  const contacts = useMemo(() => filterContacts(allContacts, LIST_VIEWS.includes(view) ? view : 'all', debouncedSearch), [allContacts, view, debouncedSearch]);
  const active = !bookId && activeId ? allContacts.find(contact => contact.id === activeId) ?? null : null;

  // A contact with a colleague's address can be written to in Chat: the directory says whose address it is.
  const chat = useChatEngine();
  const directory = useQuery({ ...directoryQueryOptions, enabled: !!active && !!chat }).data;
  const addresses = new Set(active?.emails.map(entry => entry.value.trim().toLowerCase()));
  const colleagueId = directory?.find(entry => addresses.has(entry.email.toLowerCase()))?.user_id;

  const booksQuery = useAddressBooks();
  const books = booksQuery.data ?? [];
  const listed = books.find(entry => entry.id === bookId);
  // A book that is not in the person's list: one an administrator opens from Server › Shared books, or one no longer shared (404).
  const loneBook = useQuery({ queryKey: addressBooksQueryKeys.book(bookId ?? ''), queryFn: ({ signal }) => addressBooksApi.get(bookId!, signal), enabled: !!bookId && booksQuery.isSuccess && !listed, retry: false });
  const book = bookId ? listed ?? loneBook.data ?? null : null;
  const bookContacts = useBookContacts(book?.id);
  const bookContactOpen = !!bookContacts.data?.some(contact => contact.id === activeId);
  const editableBooks = books.filter(entry => entry.id !== COMPANY_BOOK && entry.permission !== 'read');
  const counts = useMemo(() => ({
    ...Object.fromEntries(LIST_VIEWS.map(id => [id, allContacts.filter(contact => inContactView(contact, id)).length])),
    duplicates: duplicatesQuery.data?.groups.length ?? 0,
    merged: mergesQuery.data?.filter(merge => !merge.undone_at).length ?? 0,
    bin: binQuery.data?.pages[0]?.items.length ?? 0,
  }) as Record<ContactView, number>, [allContacts, duplicatesQuery.data, mergesQuery.data, binQuery.data]);

  const updateParams = (change: (next: URLSearchParams) => void, replace = false) => {
    const next = new URLSearchParams(params);
    change(next);
    setParams(next, { replace });
  };

  // Links from Today, Mail and the command palette: ?action=new&name=&email=, ?search=;
  // a contact file another app shared: ?action=import&shared=1.
  useEffect(() => {
    if (params.get('action') !== 'new' && params.get('action') !== 'import' && !params.has('search') && !params.has('q')) return;
    if (params.get('action') === 'new') setEditor({ kind: 'new', name: params.get('name') ?? undefined, email: params.get('email') ?? undefined });
    const shared = params.get('action') === 'import' && params.get('shared') === '1' ? takeShared()?.files[0] : undefined;
    if (shared) { setSharedFile(shared); setImporting(true); }
    const linkedSearch = params.get('search') ?? params.get('q');
    if (linkedSearch !== null) setSearch(linkedSearch);
    updateParams(next => { for (const key of ['action', 'name', 'email', 'search', 'q', 'shared']) next.delete(key); }, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  // A selection belongs to the list it was made in.
  useEffect(() => { setSelectedIds(new Set()); }, [view, bookId, debouncedSearch]);

  const selectView = (id: ContactView) => updateParams(next => { next.delete('contact'); next.delete('book'); if (id === 'all') next.delete('view'); else next.set('view', id); });
  const selectBook = (id: string) => updateParams(next => { next.delete('contact'); next.delete('view'); next.set('book', id); });

  const createBook = useSessionMutation({
    mutationFn: addressBooksApi.create,
    onSuccess: created => { void invalidateBookQueries(client); setCreatingBook(false); toast({ title: t('{name} created', { name: created.name }), description: t('Add contacts to it, then share it.') }); selectBook(created.id); },
    onError: (error: Error) => toast({ title: t('Could not create the book'), description: error.message, variant: 'destructive' }),
  });
  const copyToBook = useSessionMutation({
    mutationFn: ({ target, ids }: { target: Pick<AddressBook, 'id' | 'name'>; ids: string[] }) => addressBooksApi.copy(target.id, ids),
    onSuccess: ({ copied }, { target }) => {
      void invalidateBookQueries(client);
      setSelectedIds(new Set());
      toast({ title: tn('{count} contact copied to {name}', '{count} contacts copied to {name}', copied, { name: target.name }), description: t('Your own stay as they are; the copies are not linked to them.') });
    },
    onError: (error: Error) => toast({ title: t('Could not copy the contacts'), description: error.message, variant: 'destructive' }),
  });
  const openContact = (contact: Contact | null) => updateParams(next => { if (contact) next.set('contact', contact.id); else next.delete('contact'); });

  const toggleSelect = (contact: Contact) => {
    anchorId.current = contact.id;
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(contact.id)) next.delete(contact.id); else next.add(contact.id);
      return next;
    });
  };
  const clickContact = (contact: Contact, event: MouseEvent) => {
    if (event.ctrlKey || event.metaKey) return toggleSelect(contact);
    const from = contacts.findIndex(entry => entry.id === anchorId.current);
    if (event.shiftKey && from >= 0) {
      const to = contacts.indexOf(contact);
      setSelectedIds(prev => new Set([...prev, ...contacts.slice(Math.min(from, to), Math.max(from, to) + 1).map(entry => entry.id)]));
      return;
    }
    // A plain click replaces the selection with the opened contact (as Finder does); the open detail stands for that one item, so no toolbar.
    anchorId.current = contact.id;
    setSelectedIds(new Set());
    openContact(contact);
  };
  const toggleFavorite = (contact: Contact) => actions.setFavorite.mutate({ id: contact.id, favorite: !contact.is_favorite });

  const confirmDelete = (contact: Contact) => setConfirm({
    title: t('Delete {name}?', { name: contactName(contact) }), description: t('It goes to the bin and can be restored from there.'), action: t('Delete'), destructive: true,
    run: () => actions.remove.mutate(contact.id, { onSuccess: () => { if (activeId === contact.id) openContact(null); } }),
  });
  const confirmDeleteSelected = () => setConfirm({
    title: tn('Delete {count} contact?', 'Delete {count} contacts?', selectedIds.size), description: t('They go to the bin and can be restored from there.'), action: t('Delete'), destructive: true,
    run: () => actions.removeMany.mutate([...selectedIds], { onSuccess: () => {
      if (activeId && selectedIds.has(activeId)) openContact(null);
      setSelectedIds(new Set());
    } }),
  });
  const confirmMergeAll = (groups: DuplicateGroup[]) => setConfirm({
    title: tn('Merge {count} group?', 'Merge {count} groups?', groups.length),
    description: t('{contacts} contacts become {count}. Every number, email and other value is kept; only groups where nothing has to be chosen are merged. Each merge can be undone for 30 days under Recently merged.', { contacts: groups.reduce((sum, group) => sum + group.members.length, 0), count: groups.length }),
    action: t('Merge'), run: () => actions.mergeAll.mutate(groups.map(group => group.id)),
  });
  const editSelected = () => setBulkTargets(allContacts.filter(contact => selectedIds.has(contact.id)));

  // With a selection: Escape clears it, Delete asks to delete it. Not while typing or while any dialog is open.
  const selecting = selectedIds.size > 0;
  useEffect(() => {
    if (!selecting) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]')) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      if (event.key === 'Escape') setSelectedIds(new Set());
      else if (event.key === 'Delete') { event.preventDefault(); confirmDeleteSelected(); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const emailInUniHub = emailLink
    ? (address: string) => navigate(emailLink(`mailto:${encodeURIComponent(address)}`)!)
    : undefined;

  // The floating action belongs to the lists of contacts; the duplicates, the merges and the bin have buttons of their own under it.
  const addable = !bookId && LIST_VIEWS.includes(view);
  const panel = (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <PanelHeader title={t('Contacts')} />
      <PanelGroup>
        {(Object.keys(CONTACT_VIEWS) as ContactView[]).map(id => (id === 'all' || counts[id] > 0 || view === id) && (
          <PanelItem key={id} icon={CONTACT_VIEWS[id].icon} active={!bookId && view === id} onSelect={() => selectView(id)}
            count={counts[id]} countLabel={count => id === 'duplicates' ? tn('{count} group', '{count} groups', count) : id === 'merged' ? tn('{count} merge', '{count} merges', count) : id === 'bin' ? t('{count} deleted', { count }) : tn('{count} contact', '{count} contacts', count)} countTone={id === 'duplicates' ? 'warning' : 'default'}>
            {CONTACT_VIEWS[id].label}
          </PanelItem>
        ))}
      </PanelGroup>
      <PanelGroup label={t('Shared')}>
        {books.map(entry => (
          <PanelItem key={entry.id} icon={entry.id === COMPANY_BOOK ? Building2 : BookUser} active={bookId === entry.id} onSelect={() => selectBook(entry.id)}
            count={entry.contact_count} countLabel={count => tn('{count} contact', '{count} contacts', count)}>{entry.name}</PanelItem>
        ))}
        {booksQuery.error && <p className="px-2 py-1.5 text-xs text-muted-foreground">{t('Shared books could not be loaded.')}</p>}
        <PanelItem icon={Plus} onSelect={() => setCreatingBook(true)}>{t('New book')}</PanelItem>
      </PanelGroup>
      <PanelGroup label={t('Files')}>
        <PanelItem icon={Upload} onSelect={() => setImporting(true)}>{t('Import contacts')}</PanelItem>
        <PanelItem icon={Download} onSelect={() => setExporting([])}>{t('Export all contacts')}</PanelItem>
      </PanelGroup>
    </div>
  );

  const allSelected = selecting && contacts.every(contact => selectedIds.has(contact.id));

  const list = contactsQuery.isLoading ? <LoadingState label={t('Loading contacts…')} />
    : contactsQuery.error && !contactsQuery.data ? <ErrorState title={t('Could not load contacts')} error={contactsQuery.error} onRetry={() => void contactsQuery.refetch()} retrying={contactsQuery.isFetching} />
    : view === 'duplicates' ? (
      <DuplicatesView contacts={allContacts} activeId={activeId} selectedIds={selectedIds} actions={actions}
        onOpen={clickContact} onToggleSelect={toggleSelect} onToggleFavorite={toggleFavorite} onReview={setReview} onMergeAll={confirmMergeAll} />
    ) : view === 'merged' ? <RecentlyMergedView actions={actions} />
    : view === 'bin' ? <BinView module="contacts" />
    : (
      <>
        {view !== 'all' && CONTACT_VIEWS[view].hint && contacts.length > 0 && (
          <p className="mb-4 text-sm text-muted-foreground">{CONTACT_VIEWS[view].hint}</p>
        )}
        {contacts.length === 0 ? (
          <EmptyState icon={Users}
            title={debouncedSearch ? t('No contacts match') : view === 'all' ? t('No contacts yet') : t('Nothing in {label}', { label: CONTACT_VIEWS[view].label })}
            description={debouncedSearch ? t('Try another name, address or number.') : view === 'all' ? t('Add a contact, or import a vCard or CSV file from another app.') : undefined}
            action={view === 'all' && !debouncedSearch ? <Button variant="outline" onClick={() => setEditor({ kind: 'new' })}><Plus aria-hidden="true" />{t('New contact')}</Button> : undefined} />
        ) : (
          <ContactList contacts={contacts} activeId={activeId} selectedIds={selectedIds}
            onOpen={clickContact} onToggleSelect={toggleSelect} onToggleFavorite={toggleFavorite} />
        )}
      </>
    );

  return (
    <PageShell panel={panel} panelLabel={t('Contact lists')}>
      <PageHeader title={t('Contacts')} scope={bookId ? book?.name ?? t('Shared book') : CONTACT_VIEWS[view].label} className={active || bookContactOpen ? 'hidden lg:block' : undefined}>
        <div className="flex h-12 items-center gap-2 px-4 md:px-6">
          {selecting ? (
            <>
              <Button variant="ghost" size="icon" aria-label={t('Clear selection')} onClick={() => setSelectedIds(new Set())}><X aria-hidden="true" /></Button>
              <span className="text-sm font-medium">{t('{size} selected', { size: selectedIds.size })}</span>
              {!allSelected && view !== 'duplicates' && view !== 'bin' && <Button variant="ghost" size="sm" onClick={() => setSelectedIds(new Set(contacts.map(contact => contact.id)))}>{t('Select all {count}', { count: contacts.length })}</Button>}
              {/* Bulk editing is a desk job; on phones the toolbar keeps its old width. */}
              <Button variant="outline" size="sm" className="ml-auto hidden md:inline-flex" onClick={editSelected}>{t('Set company…')}</Button>
              <Button variant="outline" size="sm" className="hidden md:inline-flex" onClick={() => setExporting([...selectedIds])}>{t('Export selected')}</Button>
              {editableBooks.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><Button variant="outline" size="sm" className="hidden md:inline-flex" disabled={copyToBook.isPending}>{t('Copy to book…')}</Button></DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {editableBooks.map(target => <DropdownMenuItem key={target.id} onClick={() => copyToBook.mutate({ target, ids: [...selectedIds] })}>{target.name}</DropdownMenuItem>)}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <Button variant="outline" size="sm" className="ml-auto text-destructive hover:text-destructive md:ml-0" onClick={confirmDeleteSelected}>{t('Delete')}</Button>
            </>
          ) : (
            <div className="relative w-full max-w-md">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder={book ? t('Search {name}', { name: book.name }) : t('Search contacts')} aria-label={t('Search contacts')} className="h-9 pl-9 touch:h-10"
                disabled={!bookId && (view === 'duplicates' || view === 'merged' || view === 'bin')} />
            </div>
          )}
        </div>
      </PageHeader>

      {bookId ? (
        book ? <BookView key={book.id} book={book} search={debouncedSearch} onEmail={emailInUniHub} /> : (
          <PageBody width="reading">
            {booksQuery.isLoading || loneBook.isLoading ? <LoadingState label={t('Loading the book…')} />
              : hasCode(loneBook.error, 'BOOK_NOT_FOUND') ? <ErrorState title={t('No such book')} error={t('It was deleted, or it is no longer shared with you.')} />
              : <ErrorState title={t('Could not load the book')} error={booksQuery.error ?? loneBook.error} onRetry={() => void (booksQuery.error ? booksQuery : loneBook).refetch()} retrying={booksQuery.isFetching || loneBook.isFetching} />}
          </PageBody>
        )
      ) : (
        <div className="flex min-h-0 flex-1">
          <div className={cn('relative min-h-0 min-w-0 flex-1 flex-col', active ? 'hidden lg:flex' : 'flex')}>
            <PageBody width="reading">
              {/* The merges and the bin are lists of their own. */}
              {view !== 'merged' && view !== 'bin' && <RefreshFailed query={contactsQuery} />}
              {list}
            </PageBody>
            {addable && <FloatingAction><Button aria-label={t('New contact')} onClick={() => setEditor({ kind: 'new' })}><Plus aria-hidden="true" /><span className="max-md:hidden">{t('New contact')}</span></Button></FloatingAction>}
          </div>
          {active && (
            <ContactPane>
              <ContactDetail contact={active} onEmail={emailInUniHub} onBack={() => openContact(null)} colleagueId={colleagueId}
                copyTo={{ books: editableBooks, onCopy: id => copyToBook.mutate({ target: editableBooks.find(entry => entry.id === id)!, ids: [active.id] }) }}
                onEdit={() => setEditor({ kind: 'edit', contact: active })} onDelete={() => confirmDelete(active)} onToggleFavorite={() => toggleFavorite(active)} />
            </ContactPane>
          )}
        </div>
      )}

      <ContactEditor target={editor} onClose={() => setEditor(null)} actions={actions} />
      <BulkEditDialog contacts={bulkTargets} onClose={() => setBulkTargets(null)} actions={actions} onSaved={() => setSelectedIds(new Set())} />
      <MergeReviewDialog group={review} contacts={allContacts} onClose={() => setReview(null)} actions={actions} />
      <ContactImportDialog open={importing} file={sharedFile} onClose={() => { setImporting(false); setSharedFile(undefined); }} onImported={() => { setSearch(''); }} />
      <ContactExportDialog target={exporting} onClose={() => setExporting(null)} actions={actions} />
      <GroupDialog open={creatingBook} pending={createBook.isPending} words={BOOK_WORDS} onClose={() => setCreatingBook(false)} onSubmit={input => createBook.mutate(input)} />
      <AlertDialog open={!!confirm} onOpenChange={open => { if (!open) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirm?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction className={confirm?.destructive ? buttonVariants({ variant: 'destructive' }) : undefined} onClick={() => confirm?.run()}>{confirm?.action}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
};

export default Contacts;
