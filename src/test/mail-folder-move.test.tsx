import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Folder } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import MailFolderNavigation from '@/components/mail/MailFolderNavigation';
import { Toaster } from '@/components/ui/toaster';
import { useMailFolderView } from '@/hooks/use-mail-folder-view';
import type { MailAccount, MailFolder } from '@/lib/mail-api';
import { ALL_ACCOUNTS, type MailFolderItem } from '@/components/mail/mail-page-model';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

const ROW = 40;
const own = (id: string, label: string, parent: string | null, account = 'acc-1'): MailFolderItem => ({
  id, label, name: label.split(' › ').pop(), parent, icon: Folder, legacy: false, accountId: account,
  pin: { account, ref: `folder:f-${id}`, place: null }, site: { account, id: `f-${id}`, parent: parent && `f-${parent}`, movable: true },
});
// Under "More folders", in this order: Clients, Acme inside it, Receipts, and a folder of another account.
const folders: MailFolderItem[] = [
  { id: 'inbox', label: 'Inbox', icon: Folder, legacy: false, accountId: null },
  own('clients', 'Clients', null), own('acme', 'Clients › Acme', 'clients'), own('receipts', 'Receipts', null), own('elsewhere', 'Elsewhere', null, 'acc-2'),
];
const rowOf = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) }).closest('li')!;
const top = (name: string) => rowOf(name).getBoundingClientRect().top;

// The rows as a browser would lay them out: one under the other, 40 px each.
function layout() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const at = Array.from(document.querySelectorAll('nav li[data-folder]')).indexOf(this);
    const rect = at === -1 ? { x: 0, y: 0, width: 0, height: 0 } : { x: 0, y: at * ROW, width: 300, height: ROW };
    return { ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => rect };
  });
}
function show() {
  layout();
  vi.mocked(api.put).mockResolvedValue({ data: { folders: [] } });
  render(<QueryClientProvider client={new QueryClient()}>
    <MailFolderNavigation folders={folders} systemIds={['inbox']} selectedFolder="inbox" accountLabel="All accounts" unreadByFolder={{}}
      onSelect={() => {}} onManage={() => {}} moreOpen onMoreOpen={() => {}} canPin />
  </QueryClientProvider>);
}
/** Picks `name` up with the mouse and holds it `part` of the way down the row `over`; `look` runs before it is let go. */
async function drag(name: string, over: string, part: number, look?: () => void) {
  const from = top(name) + ROW / 2, to = top(over) + ROW * part;
  await act(async () => { fireEvent.mouseDown(rowOf(name), { button: 0, clientX: 150, clientY: from }); });
  for (const y of [from + 6, to]) await act(async () => { fireEvent.mouseMove(document, { clientX: 150, clientY: y }); });
  look?.();
  await act(async () => { fireEvent.mouseUp(document, { clientX: 150, clientY: to }); });
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });

describe('moving a mail folder by dragging it', () => {
  it('goes inside the folder whose middle it is let go on, to the level of the row a line stands against, and nowhere it may not', async () => {
    show();
    // The middle half of a row is "onto": the row takes the ring, and letting go moves the folder inside.
    await drag('Receipts', 'Clients', 0.5, () => expect(rowOf('Clients')).toHaveClass('ring-2'));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/mail/folders/receipts', { name: undefined, parent_id: 'f-clients' }));

    // Not onto its own subfolder or another account's folder; an outer quarter is "between", where among folders of one level nothing would change.
    vi.mocked(api.put).mockClear();
    const noRing = () => expect(document.querySelector('nav li.ring-2')).toBeNull();
    for (const [name, over, part] of [['Clients', 'Acme', 0.5], ['Receipts', 'Elsewhere', 0.5], ['Receipts', 'Clients', 0.1]] as const) await drag(name, over, part, noRing);
    expect(api.put).not.toHaveBeenCalled();

    // The folder it stands in takes no ring either: held there the folder is beside it, and takes that row's level, the top.
    await drag('Acme', 'Clients', 0.5, noRing);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/mail/folders/acme', { name: undefined, parent_id: null }));
  });
});

describe('pinned mail folders in the view of all accounts', () => {
  const accounts = [{ id: 'acc-1', email_address: 'one@example.com' }, { id: 'acc-2', email_address: 'two@example.com' }] as MailAccount[];
  const stored = (slug: string, account: string, pins: Record<string, number> = {}): MailFolder =>
    ({ id: `f-${slug}`, slug, display_name: slug[0].toUpperCase() + slug.slice(1), is_system: false, position: 0, mail_account_id: account, pins });
  const one = (name: string) => `${name} · one@example.com`, two = (name: string) => `${name} · two@example.com`;
  const pin = (label: string) => fireEvent.click(screen.getByRole('button', { name: `Pin ${label}` }));
  const pinned = (label: string) => screen.queryByRole('button', { name: `Unpin ${label}` }) !== null;
  // The list as the page shows it, from the folders the server answers; a save waits until the test answers it.
  const server: { folders: MailFolder[]; saves: ((answer: { data?: unknown; error?: string }) => void)[] } = { folders: [], saves: [] };
  function List() {
    const view = useMailFolderView(ALL_ACCOUNTS, accounts);
    return <MailFolderNavigation folders={view.folderFilters} systemIds={['starred']} selectedFolder="inbox" accountLabel="All accounts" unreadByFolder={{}}
      onSelect={() => {}} onManage={() => {}} moreOpen onMoreOpen={() => {}} canPin />;
  }
  async function open(folders: MailFolder[]) {
    Object.assign(server, { folders, saves: [] });
    vi.mocked(api.get).mockImplementation(async path => ({ data: path === '/mail/folders' ? { folders: server.folders } : {} }));
    vi.mocked(api.put).mockImplementation(() => new Promise(resolve => { server.saves.push(resolve); }));
    render(<QueryClientProvider client={new QueryClient()}><Toaster /><List /></QueryClientProvider>);
    await screen.findByRole('button', { name: new RegExp(`^${one('Clients')}`) });
  }
  const answer = (reply: { data?: unknown; error?: string }) => act(async () => { server.saves.shift()!(reply); });
  const loads = () => vi.mocked(api.get).mock.calls.filter(([path]) => path === '/mail/folders').length;

  it('a refused save puts its account\'s pins back while another account\'s save waits, and says nothing when a later save of the same account carries the pin', async () => {
    await open([stored('clients', 'acc-1'), stored('receipts', 'acc-1'), stored('elsewhere', 'acc-2')]);
    pin(one('Clients'));
    pin(two('Elsewhere'));
    await waitFor(() => expect(pinned(one('Clients')) && pinned(two('Elsewhere'))).toBe(true));
    await answer({ error: 'The first save was refused.' });
    expect(await screen.findByText('Pinned folders not saved')).toBeInTheDocument();
    expect([pinned(one('Clients')), pinned(two('Elsewhere')), loads()]).toEqual([false, true, 1]);
    server.folders = [stored('clients', 'acc-1'), stored('receipts', 'acc-1'), stored('elsewhere', 'acc-2', { 'acc-2': 0 })];
    await answer({ data: { settings: {} } });
    await waitFor(() => expect(loads()).toBe(2));
    expect([pinned(one('Clients')), pinned(two('Elsewhere'))]).toEqual([false, true]);

    // The second save names both folders: what it stores is what is shown, so the first one's refusal is no news.
    pin(one('Clients'));
    await waitFor(() => expect(pinned(one('Clients'))).toBe(true));
    pin(one('Receipts'));
    await answer({ error: 'The third save was refused.' });
    await waitFor(() => expect(api.put).toHaveBeenLastCalledWith('/settings/values/mail-accounts/acc-1', { values: { pinned_folders: ['folder:f-clients', 'folder:f-receipts'] } }));
    server.folders = [stored('clients', 'acc-1', { 'acc-1': 0 }), stored('receipts', 'acc-1', { 'acc-1': 1 }), stored('elsewhere', 'acc-2', { 'acc-2': 0 })];
    await answer({ data: { settings: {} } });
    await waitFor(() => expect(loads()).toBe(3));
    expect([pinned(one('Clients')), pinned(one('Receipts'))]).toEqual([true, true]);
    expect(screen.queryByText('The third save was refused.')).not.toBeInTheDocument();
  });

  it('putting an account\'s pins in order keeps its pin on another account\'s folder, which this view does not show', async () => {
    layout();
    // The first account pins the second one's folder between its own two; here that folder stands under "More folders", as its own account has it.
    await open([stored('clients', 'acc-1', { 'acc-1': 0 }), stored('shared', 'acc-2', { 'acc-1': 1 }), stored('receipts', 'acc-1', { 'acc-1': 2 })]);
    expect([pinned(one('Clients')), pinned(one('Receipts')), pinned(two('Shared'))]).toEqual([true, true, false]);
    await drag(one('Receipts'), one('Clients'), 0.1);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/settings/values/mail-accounts/acc-1', { values: { pinned_folders: ['folder:f-receipts', 'folder:f-shared', 'folder:f-clients'] } }));
  });
});
