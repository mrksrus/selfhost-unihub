import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import AdminUsers from '@/pages/AdminUsers';
import AdminUserDetail from '@/pages/AdminUserDetail';
import { DirectoryEntryForm } from '@/components/settings/DirectoryEntryForm';
import type { User } from '@/contexts/auth-context';
import { SERVER_OWNER, mountSignedIn, person, policiesAnswer, stubBrowserApis } from './helpers/data-safety';

// Server › People (0.30): the list, Add person with a setup link or an
// initial password, roles and what only the owner may do, and a person's
// groups and devices. The network is mocked; the rights come from the
// permissions the server gave the signed-in person.

const state = vi.hoisted(() => ({ toast: vi.fn(), user: null as unknown }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: state.toast }), clearToasts: vi.fn() }));
vi.mock('@/contexts/useAuth', () => ({ useAuth: () => ({ user: state.user, isOffline: false }) }));
vi.mock('@/hooks/use-modules', () => ({ useModules: () => ({ isPending: false, isEnabled: () => true, canAccess: () => true, modules: [], pages: [] }) }));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock('@/lib/platform', async original => ({ ...(await original<typeof import('@/lib/platform')>()), copyText: vi.fn(async () => true) }));

const SUPPORT = { id: 'grp-support', name: 'Support' };
const FINANCE = { id: 'grp-finance', name: 'Finance' };
const PEOPLE = [
  person({ id: 'user-admin', email: 'admin@example.com', full_name: 'Avery Admin', role: 'owner', two_factor_enabled: true, last_active_at: '2026-06-15T08:00:00.000Z' }),
  person({ id: 'user-grace', email: 'grace@example.com', full_name: 'Grace Hopper', role: 'admin', two_factor_enabled: true }),
  person({ id: 'user-alex', email: 'alex@example.com', full_name: 'Alex Example', groups: [{ ...SUPPORT, role: 'manager' }, { ...FINANCE, role: 'member' }], two_factor_grace_ends_at: '2026-06-20T09:00:00.000Z' }),
  person({ id: 'user-blair', email: 'blair@example.com', full_name: 'Blair Example', groups: [{ ...SUPPORT, role: 'member' }], two_factor_enabled: true }),
  person({ id: 'user-casey', email: 'casey@example.com', full_name: 'Casey Example', status: 'invited' }),
  person({ id: 'user-drew', email: 'drew@example.com', full_name: 'Drew Example', status: 'inactive', is_active: false }),
];
const GROUPS = [
  { ...SUPPORT, description: null, member_count: 2, manager_count: 1, has_policies: true },
  { ...FINANCE, description: null, member_count: 1, manager_count: 0, has_policies: false },
];
const LINK = { url: 'https://unihub.example.com/invite#synthetic-token-0123456789', expires_at: '2026-06-22T09:30:00.000Z' };
const DEVICES = [
  { id: 'dev-phone', kind: 'android', app_version: '0.30.0', user_agent: 'Mozilla/5.0 (Linux; Android 16; Pixel 8a; wv) UniHubAndroid/0.30.0 (30000)', created_at: '2026-05-20T18:00:00.000Z', last_seen_at: '2026-06-15T07:10:00.000Z', lock: null, notifications: true },
  { id: 'dev-laptop', kind: 'web', app_version: null, user_agent: 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', created_at: '2026-05-02T09:00:00.000Z', last_seen_at: '2026-06-14T09:00:00.000Z', lock: null, notifications: false },
];

function signInAs(user: User) { state.user = user; return user; }
const openMenu = async (email: string) => {
  fireEvent.pointerDown(await screen.findByRole('button', { name: `Actions for ${email}` }, { timeout: 10_000 }), { button: 0, ctrlKey: false });
  return screen.findByRole('menu');
};
const typePassword = (scope: HTMLElement, value = 'admin-own-password') => fireEvent.change(within(scope).getByLabelText('Your password'), { target: { value } });

beforeEach(() => {
  stubBrowserApis();
  vi.mocked(api.get).mockImplementation(async (path: string) => {
    if (path === '/admin/users') return { data: { users: PEOPLE } };
    if (path === '/admin/groups') return { data: { groups: GROUPS } };
    if (path === '/policies/effective') return policiesAnswer();
    if (/^\/admin\/users\/[^/]+\/devices$/.test(path)) return { data: { devices: DEVICES } };
    if (/^\/admin\/users\/[^/]+\/accounts$/.test(path)) return { data: { mail_accounts: [], calendar_accounts: [] } };
    if (/^\/admin\/users\/[^/]+\/backups$/.test(path)) return { data: { jobs: [] } };
    if (/^\/admin\/users\/[^/]+\/bin$/.test(path)) return { data: { items: [], retention: '30', next_cursor: null } };
    throw new Error(`unexpected GET ${path}`);
  });
  vi.mocked(api.post).mockResolvedValue({ data: {} });
  vi.mocked(api.put).mockResolvedValue({ data: {} });
  vi.mocked(api.delete).mockResolvedValue({ data: { ended: 1 } });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Server › People', () => {
  it('a person without a password gets a new setup link with the administrator\'s password, and a live link can be revoked', { timeout: 30_000 }, async () => {
    // The server knew no origin for the request: the link is a path, completed with this page's origin.
    vi.mocked(api.post).mockResolvedValue({ data: { setup_link: { ...LINK, url: '/invite#synthetic-token-0123456789' } } });
    mountSignedIn(<AdminUsers />, { user: signInAs(SERVER_OWNER) });
    fireEvent.click(within(await openMenu('casey@example.com')).getByRole('menuitem', { name: 'New setup link' }));
    const confirm = await screen.findByRole('dialog', { name: 'New setup link for casey@example.com?' });
    expect(within(confirm).getByTestId('confirm-target')).toHaveTextContent('Casey Example (casey@example.com)');
    typePassword(confirm);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Create link' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledExactlyOnceWith('/admin/users/user-casey/setup-link', { current_password: 'admin-own-password' }));
    const shown = await screen.findByRole('dialog', { name: 'Setup link for Casey Example' });
    expect(within(shown).getByRole('textbox', { name: 'Setup link' })).toHaveValue(`${window.location.origin}/invite#synthetic-token-0123456789`);
    fireEvent.click(within(shown).getByRole('button', { name: 'Done' }));

    fireEvent.click(within(await openMenu('casey@example.com')).getByRole('menuitem', { name: 'Revoke setup link' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledExactlyOnceWith('/admin/users/user-casey/setup-link'));
  });
});

describe('Server › People › a person', () => {
  const mountPerson = (id: string, tab: string, user: User = SERVER_OWNER) => mountSignedIn(<AdminUserDetail />, { user: signInAs(user), path: `/admin/users/${id}?tab=${tab}`, routePath: '/admin/users/:id' });

  it('adds the person to a group, names them manager and removes them, each through its own route', { timeout: 30_000 }, async () => {
    mountPerson('user-blair', 'groups');
    fireEvent.pointerDown(await screen.findByRole('button', { name: 'Add to group' }, { timeout: 10_000 }), { button: 0, ctrlKey: false });
    // Only the groups the person is not in yet are offered.
    expect(screen.queryByRole('menuitem', { name: 'Support' })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Finance' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledExactlyOnceWith('/groups/grp-finance/members', { user_ids: ['user-blair'] }));
    fireEvent.click(screen.getByRole('switch', { name: 'Support: manager' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledExactlyOnceWith('/admin/groups/grp-support/managers/user-blair', { manager: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove from Support' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledExactlyOnceWith('/groups/grp-support/members/user-blair'));
  });

  it('a refused group change shows the server\'s sentence', { timeout: 20_000 }, async () => {
    vi.mocked(api.put).mockResolvedValue({ error: 'These rules cannot hold together for Blair Example: new accounts use Sync, which Support does not allow.', status: 400, code: 'POLICY_CONFLICT' });
    mountPerson('user-blair', 'groups');
    fireEvent.click(await screen.findByRole('switch', { name: 'Support: manager' }, { timeout: 10_000 }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Could not change the groups', description: expect.stringContaining('cannot hold together for Blair Example'), variant: 'destructive' })));
  });

  it('what is typed into the directory entry stays when the entry changes on the server meanwhile', async () => {
    const form = (entry: { phone: string | null; job_title: string | null; department: string | null }) =>
      <DirectoryEntryForm id="entry" entry={entry} pending={false} saveLabel="Save" onSave={save} />;
    const save = vi.fn();
    const view = render(form({ phone: '1', job_title: null, department: null }));
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '+49 30 1234' } });
    // The person saved a job title of their own; the page reads the entry again.
    view.rerender(form({ phone: '1', job_title: 'Engineer', department: null }));
    expect([screen.getByLabelText('Phone'), screen.getByLabelText('Job title')].map(field => (field as HTMLInputElement).value)).toEqual(['+49 30 1234', 'Engineer']);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(save).toHaveBeenCalledExactlyOnceWith({ phone: '+49 30 1234' });
    // Saved, the field follows the entry again.
    view.rerender(form({ phone: '+49 30 1234', job_title: 'Engineer', department: null }));
    view.rerender(form({ phone: '+49 30 9', job_title: 'Engineer', department: null }));
    expect(screen.getByLabelText('Phone')).toHaveValue('+49 30 9');
  });

  it('the owner hands ownership to an active administrator with their password; nobody else is offered it', { timeout: 30_000 }, async () => {
    mountPerson('user-admin', 'sign-in');
    fireEvent.click(await screen.findByRole('button', { name: 'Hand over ownership…' }, { timeout: 10_000 }));
    const dialog = await screen.findByRole('dialog', { name: 'Hand over ownership?' });
    typePassword(dialog);
    const submit = within(dialog).getByRole('button', { name: 'Hand over ownership' });
    // A password alone is not enough: the new owner is chosen first.
    expect(submit).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'New owner' }));
    expect(screen.getAllByRole('option')).toHaveLength(1);
    fireEvent.click(screen.getByRole('option', { name: 'Grace Hopper (grace@example.com)' }));
    fireEvent.click(submit);
    await waitFor(() => expect(api.post).toHaveBeenCalledExactlyOnceWith('/admin/owner/transfer', { user_id: 'user-grace', current_password: 'admin-own-password' }));
  });

});
