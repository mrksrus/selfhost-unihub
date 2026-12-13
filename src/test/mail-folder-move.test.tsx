import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Folder } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import MailFolderNavigation from '@/components/mail/MailFolderNavigation';
import type { MailFolderItem } from '@/components/mail/mail-page-model';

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

function show() {
  // The rows as a browser would lay them out: one under the other, 40 px each.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const at = Array.from(document.querySelectorAll('nav li[data-folder]')).indexOf(this);
    const rect = at === -1 ? { x: 0, y: 0, width: 0, height: 0 } : { x: 0, y: at * ROW, width: 300, height: ROW };
    return { ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => rect };
  });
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
