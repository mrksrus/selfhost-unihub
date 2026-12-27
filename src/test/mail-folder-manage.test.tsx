import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import type { MailAccount, MailFolder } from '@/lib/mail-api';
import { MailFolderDialogs } from '@/components/mail/MailFolderDialogs';
import { setOfflineMode } from '@/lib/offline';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

const account = { id: 'acc-1', email_address: 'alex@example.test', is_active: true } as MailAccount;
const onServer = (slug: string, name: string, parent: string | null): MailFolder => ({
  id: `f-${slug}`, slug, display_name: name, name, parent_id: parent, is_system: false, position: 100, mail_account_id: 'acc-1',
  server_copies: [{ account_id: 'acc-1', remote_name: name, uidvalidity: '1', mailbox_id: null }],
});
// Bills stands inside the Inbox, which no folder can be moved into; Acme inside Clients, which can be chosen.
const folders: MailFolder[] = [
  { id: 'f-inbox', slug: 'inbox', display_name: 'Inbox', is_system: true, position: 0 },
  onServer('bills', 'Bills', 'f-inbox'), onServer('clients', 'Clients', null), onServer('acme', 'Acme', 'f-clients'),
];
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
  <MailFolderDialogs open onOpenChange={() => {}} activeMailAccountId="acc-1" folders={folders} accounts={[account]} selectedFolder="inbox" onSelectFolder={() => {}} />
</QueryClientProvider>);
const button = (name: string) => screen.getByRole('button', { name });

beforeAll(() => {
  // Radix Select needs these browser APIs, which jsdom lacks.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => { cleanup(); vi.clearAllMocks(); setOfflineMode(false); });

describe('Manage folders', () => {
  it('Move opens on the folder\'s place, or on nothing where that cannot be chosen, and the keyboard takes such a folder to the top level', async () => {
    vi.mocked(api.put).mockResolvedValue({ data: { folders: [] } });
    show();
    fireEvent.click(button('Move Clients › Acme'));
    expect(screen.getByRole('combobox', { name: 'Move Clients › Acme inside' })).toHaveTextContent('Clients');
    expect(button('Move')).toBeDisabled();
    fireEvent.click(button('Cancel'));

    fireEvent.click(button('Move Inbox › Bills'));
    const place = screen.getByRole('combobox', { name: 'Move Inbox › Bills inside' });
    expect(place).toHaveTextContent('Choose a place');
    expect(button('Move')).toBeDisabled();
    fireEvent.keyDown(place, { key: 'Enter' });
    fireEvent.keyDown(screen.getByRole('option', { name: 'Top level' }), { key: 'Enter' });
    expect(place).toHaveTextContent('Top level');
    fireEvent.click(button('Move'));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/mail/folders/bills', { name: undefined, parent_id: null }));
  });

  it('Cancel and Save hand the focus back to the button that opened the row, and offline neither Rename nor Move nor Delete can be pressed', async () => {
    vi.mocked(api.put).mockResolvedValue({ data: { folders: [] } });
    show();
    fireEvent.click(button('Rename Clients'));
    fireEvent.click(button('Cancel'));
    expect(button('Rename Clients')).toHaveFocus();
    fireEvent.click(button('Move Clients › Acme'));
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Move Clients › Acme inside' }), { key: 'Enter' });
    fireEvent.keyDown(screen.getByRole('option', { name: 'Top level' }), { key: 'Enter' });
    fireEvent.click(button('Move'));
    expect(button('Move Clients › Acme')).toHaveFocus();
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/mail/folders/acme', { name: undefined, parent_id: null }));

    act(() => setOfflineMode(true));
    for (const name of ['Rename Clients', 'Move Clients › Acme', 'Delete Clients']) {
      expect(button(name)).toBeDisabled();
      expect(button(name)).toHaveAttribute('title', 'Not available offline');
    }
  });
});
