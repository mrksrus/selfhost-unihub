import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminUsers from '@/pages/AdminUsers';
import { TotpQrCode } from '@/components/settings/TotpQrCode';
import { api } from '@/lib/api';
import { person } from './helpers/data-safety';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
// The owner: every permission the server grants (the page reads rights from them, never from the role's name).
vi.mock('@/contexts/useAuth', () => ({ useAuth: () => ({ user: { id: 'admin-1', role: 'owner', permissions: ['users.read', 'users.manage', 'server.settings', 'groups.manage', 'admins.manage', 'owner.transfer'] } }) }));
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }));

const users = [
  person({ id: 'admin-1', email: 'admin@example.test', full_name: 'Admin', role: 'owner', two_factor_enabled: true }),
  person({ id: 'user-2', email: 'person@example.test', full_name: 'Person', two_factor_enabled: true }),
  person({ id: 'user-3', email: 'plain@example.test', full_name: 'Plain' }),
];

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.get).mockResolvedValue({ data: { users } });
  vi.mocked(api.post).mockResolvedValue({ data: { message: 'Two-factor authentication reset' } });
});

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter><AdminUsers /></MemoryRouter></QueryClientProvider>);
}

// Opens a user's actions menu and returns its Reset 2FA entry, if offered. The first lookup
// also waits for the page's first render, which a loaded host can take seconds over.
async function resetEntry(email: string) {
  fireEvent.pointerDown(await screen.findByRole('button', { name: `Actions for ${email}` }, { timeout: 10_000 }), { button: 0, ctrlKey: false });
  await screen.findByRole('menu');
  return screen.queryByRole('menuitem', { name: 'Reset 2FA' });
}
async function openReset(email: string) {
  fireEvent.click((await resetEntry(email))!);
  await screen.findByText(`Reset 2FA for ${email}`);
}

describe('admin 2FA reset', () => {

  it('keeps the dialog open and shows the error when the password is wrong', { timeout: 20_000 }, async () => {
    vi.mocked(api.post).mockResolvedValue({ error: 'Current password is incorrect', status: 403 });
    mount();
    await openReset('person@example.test');
    fireEvent.change(screen.getByLabelText('Your password'), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset 2FA' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Current password is incorrect', variant: 'destructive' })));
    expect(screen.getByText('Reset 2FA for person@example.test')).toBeInTheDocument();
  });

  it('a reset that is still running cannot be closed, and reports for the user it was sent for', { timeout: 20_000 }, async () => {
    let finish!: (value: { data: { message: string } }) => void;
    vi.mocked(api.post).mockReturnValue(new Promise(resolve => { finish = resolve; }));
    mount();
    await openReset('person@example.test');
    fireEvent.change(screen.getByLabelText('Your password'), { target: { value: 'synthetic-admin-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset 2FA' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/users/user-2/2fa/reset', expect.anything()));
    // The dialog stays with its person until the server has answered: no other dialog can take its place meanwhile.
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    // The typed password left the field as it was sent.
    expect(screen.getByLabelText('Your password')).toHaveValue('');
    finish({ data: { message: 'Two-factor authentication reset' } });
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Two-factor authentication reset for person@example.test' })));
    await waitFor(() => expect(screen.queryByText('Reset 2FA for person@example.test')).not.toBeInTheDocument());
  });
});

describe('authenticator QR code', () => {
  it('draws the URI as a square code with a quiet zone', () => {
    render(<TotpQrCode uri="otpauth://totp/UniHub%3Aperson%40example.test?secret=JBSWY3DPEHPK3PXP&issuer=UniHub" />);
    const svg = screen.getByRole('img', { name: 'QR code for your authenticator app' });
    const [, , width, height] = svg.getAttribute('viewBox')!.split(' ').map(Number);
    expect(width).toBe(height);
    // Version 4 or more for this length (33 modules) plus a 4-module border on each side.
    expect(width).toBeGreaterThanOrEqual(41);
    expect(svg.querySelector('path')?.getAttribute('d')).toMatch(/^M\d+ \d+h1v1h-1z/);
    expect(svg.querySelector('path')?.getAttribute('d')).not.toMatch(/M[0-3] /);
  });
});

describe('admin changes to another account', () => {
  const openEntry = async (email: string, name: string) => {
    fireEvent.pointerDown(await screen.findByRole('button', { name: `Actions for ${email}` }, { timeout: 10_000 }), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole('menuitem', { name }));
  };

  it('a new password is sent with the admin password, and a refusal keeps the dialog', { timeout: 20_000 }, async () => {
    vi.mocked(api.put).mockResolvedValue({ error: 'Current password is incorrect', status: 403 });
    mount();
    await openEntry('person@example.test', 'Set a new password');
    await screen.findByText('New password for person@example.test');
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'synthetic-new-password' } });
    expect(screen.getByRole('button', { name: 'Set password' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Your password'), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set password' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledExactlyOnceWith('/admin/users/user-2/password', { new_password: 'synthetic-new-password', current_password: 'wrong' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Current password is incorrect', variant: 'destructive' })));
    expect(screen.getByText('New password for person@example.test')).toBeInTheDocument();
  });
});

describe('deleting and deactivating someone', () => {
  async function choose(email: string, item: string) {
    fireEvent.pointerDown(await screen.findByRole('button', { name: `Actions for ${email}` }, { timeout: 10_000 }), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole('menuitem', { name: item }));
  }

  it('deletes only with the admin password, and keeps the dialog when it is wrong', { timeout: 20_000 }, async () => {
    vi.mocked(api.delete).mockResolvedValueOnce({ error: 'Current password is incorrect', status: 403 }).mockResolvedValueOnce({ data: { message: 'User deleted' } });
    mount();
    await choose('plain@example.test', 'Delete person');
    const submit = await screen.findByRole('button', { name: 'Delete person' });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Your password'), { target: { value: 'wrong' } });
    // Confirming waits for the person's shared books and calendars.
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Current password is incorrect' })));
    expect(screen.getByText('Delete plain@example.test?')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Your password'), { target: { value: 'synthetic-admin-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete person' }));
    await waitFor(() => expect(api.delete).toHaveBeenLastCalledWith('/admin/users/user-3', { current_password: 'synthetic-admin-password' }));
    await waitFor(() => expect(screen.queryByText('Delete plain@example.test?')).not.toBeInTheDocument());
  });

  it('a list that fails says so and is asked for again; until it is there nothing can be confirmed', { timeout: 20_000 }, async () => {
    const before = vi.mocked(api.get).getMockImplementation()!;
    let lists: unknown = { error: 'Not reachable', status: 503 };
    vi.mocked(api.get).mockImplementation(async (path: string, ...rest) => (path === '/admin/users/user-3/accounts' ? lists : before(path, ...rest)) as never);
    mount();
    await choose('plain@example.test', 'Deactivate');
    const submit = await screen.findByRole('button', { name: 'Deactivate' });
    fireEvent.change(screen.getByLabelText('Your password'), { target: { value: 'synthetic-admin-password' } });
    expect(await screen.findByText('Could not load the calendars and address books they share')).toBeInTheDocument();
    expect(submit).toBeDisabled();
    lists = { data: { mail_accounts: [], calendar_accounts: [], managed_books: [{ id: 'book-1', name: 'Suppliers' }], shared_calendars: [] } };
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Suppliers')).toBeInTheDocument();
    expect(submit).toBeEnabled();
  });

});
