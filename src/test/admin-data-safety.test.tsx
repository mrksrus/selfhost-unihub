import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useNavigate, type NavigateFunction } from 'react-router-dom';
import { api } from '@/lib/api';
import AdminPolicies from '@/pages/AdminPolicies';
import AdminBackups from '@/pages/AdminBackups';
import FirstRun from '@/pages/FirstRun';
import AdminUserDetail from '@/pages/AdminUserDetail';
import AdminUsers from '@/pages/AdminUsers';
import { SessionQueryProvider } from '@/components/SessionQueryProvider';
import { AuthContext, type AuthContextType } from '@/contexts/auth-context';
import { AdminMailAccountDialog } from '@/components/admin/AdminAccountDialogs';
import type { AdminPoliciesResponse } from '@/lib/admin-api';
import { instanceBackupQueryKey, type InstanceBackupStatus } from '@/lib/instance-backup-api';
import { DEFAULT_POLICY_VALUES, POLICY_KEYS } from '@/lib/policies-api';
import { ADMIN, mountSignedIn, person, policiesAnswer, stubBrowserApis, testClient } from './helpers/data-safety';

const state = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: state.toast }), clearToasts: vi.fn() }));
vi.mock('@/contexts/useAuth', () => ({ useAuth: () => ({ user: { id: 'user-admin', email: 'admin@example.com', role: 'admin', permissions: ['users.read', 'users.manage', 'server.settings', 'storage.read', 'audit.read', 'groups.manage'] } }) }));
vi.mock('@/hooks/use-modules', () => ({ useModules: () => ({ isPending: false, isEnabled: () => true, canAccess: () => true, modules: [], pages: [] }), moduleForPath: () => undefined }));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

const VALUES: Record<string, unknown[]> = {
  'mail.mode.new_accounts': ['user_choice', 'download', 'download_delete', 'sync'], 'mail.provider_delete': ['user_choice', 'forbidden', 'required'],
  'accounts.admin_manage': ['available'],
  'app_lock.required': [[]], 'app_lock.max_background': ['none', '900', '300', '60', '0'],
};
const adminPolicies = (): AdminPoliciesResponse => ({
  revision: 3,
  policies: Object.fromEntries(POLICY_KEYS.map(key => [key, { value: DEFAULT_POLICY_VALUES[key], source: 'default', default: DEFAULT_POLICY_VALUES[key], values: VALUES[key] ?? ['allowed', 'forbidden'], effect: key === 'mail.mode.sync' ? 'Existing Sync accounts keep working.' : null }])) as AdminPoliciesResponse['policies'],
});
const instanceStatus = (fields: Partial<InstanceBackupStatus> = {}): InstanceBackupStatus => ({
  enabled: false, destination: '/app/uploads/instance-backups', destination_source: 'default', destination_problem: 'not_mounted', destination_warning: null,
  key_source: null, key_shown: false, key_fingerprint: null, include_synced_mail: false, first_run: false, last_restore: null, time_utc: '03:30', keep: 14, scheduled: false, schedule_source: 'environment', schedule_defaults: { time_utc: '03:30', keep: 14 }, next_run_at: null, overdue: false, last_run: null, last_success: null,
  kept: { count: 0, bytes: 0, legacy: 0 }, running: false, runs: [], restore_command: 'node /app/api/dist/scripts/instance-restore.js --file <backup.uhib> --key-file <key>', ...fields,
});
const USERS = [person({ id: 'user-admin', email: 'admin@example.com', full_name: 'Avery Admin', role: 'admin' }),
  person({ id: 'user-alex', email: 'alex@example.com', full_name: 'Alex Example', two_factor_enabled: true }),
  person({ id: 'user-blair', email: 'blair@example.com', full_name: 'Blair Example' })];
const BIN_ITEMS = [
  { id: 'bin-1', module: 'contacts', item_type: 'contact', title: 'Grace Hopper', reason: 'deleted', group_id: null, deleted_at: '2026-06-10T09:00:00.000Z', purge_after: '2026-07-10T09:00:00.000Z', provider: 'local', origin: null },
  { id: 'bin-2', module: 'calendar', item_type: 'event', title: 'Seed swap', reason: 'calendar_deleted', group_id: 'grp', deleted_at: '2026-06-11T09:00:00.000Z', purge_after: null, provider: 'local', origin: null },
  { id: 'bin-3', module: 'calendar', item_type: 'calendar', title: 'Garden club', reason: 'calendar_deleted', group_id: 'grp', deleted_at: '2026-06-11T09:00:00.000Z', purge_after: null, provider: 'local', origin: null },
];
const MAIL_ACCOUNT = { id: 'm1', email_address: 'alex@mail.example.com', display_name: null, provider: 'custom', sync_mode: 'sync', delete_emails_on_server: false, is_active: true, sync_status: 'ok', last_synced_at: null, disconnected_at: null };

beforeEach(() => {
  stubBrowserApis();
  vi.mocked(api.get).mockImplementation(async (path: string) => {
    if (path === '/admin/policies') return { data: adminPolicies() };
    if (path === '/policies/effective') return policiesAnswer();
    if (path === '/admin/instance-backup') return { data: instanceStatus() };
    if (path === '/admin/personal-backups') return { data: { files: 0, left: null } };
    if (path === '/admin/users') return { data: { users: USERS } };
    // 0.30: the person page also shows their groups and devices, the policies page its scope chooser.
    if (path === '/admin/groups') return { data: { groups: [] } };
    if (/^\/admin\/users\/[^/]+\/devices$/.test(path)) return { data: { devices: [] } };
    if (path === '/admin/users/user-alex/accounts') return { data: { user_id: 'user-alex', mail_accounts: [MAIL_ACCOUNT], calendar_accounts: [] } };
    if (path === '/admin/users/user-alex/exports') return { data: { exports: [] } };
    if (path === '/admin/users/user-alex/bin') return { data: { items: BIN_ITEMS, retention: '30' } };
    if (path === '/admin/users/user-blair/accounts') return { data: { user_id: 'user-blair', mail_accounts: [], calendar_accounts: [] } };
    if (path === '/admin/users/user-blair/exports') return { data: { exports: [] } };
    if (path === '/admin/users/user-blair/bin') return { data: { items: [], retention: '30' } };
    throw new Error(`unexpected GET ${path}`);
  });
  vi.mocked(api.put).mockImplementation(async (path: string, body: unknown) => {
    if (path === '/admin/policies') {
      const answer = adminPolicies();
      for (const [key, value] of Object.entries((body as { values: Record<string, unknown> }).values)) answer.policies[key as keyof typeof answer.policies] = { ...answer.policies[key as keyof typeof answer.policies], value, source: 'policy' } as never;
      return { data: answer };
    }
    return { data: {} };
  });
  vi.mocked(api.post).mockResolvedValue({ data: { account: MAIL_ACCOUNT } });
  vi.mocked(api.delete).mockResolvedValue({ data: { deleted: 1 } });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); sessionStorage.clear(); });

describe('Server settings → Policies', () => {
  it('the App lock group: chosen modules and a longest time save only their keys, with the password', { timeout: 40_000 }, async () => {
    mountSignedIn(<AdminPolicies />, { user: ADMIN });
    const required = await screen.findByRole('combobox', { name: 'App lock required' });
    expect(required).toHaveTextContent('Not required (default)');
    fireEvent.click(required);
    fireEvent.click(await screen.findByRole('option', { name: 'Chosen modules' }));
    const list = await screen.findByRole('list', { name: 'Required modules' });
    fireEvent.click(within(list).getByRole('checkbox', { name: 'Mail' }));
    fireEvent.click(within(list).getByRole('checkbox', { name: 'Contacts' }));
    const bar = await screen.findByRole('region', { name: 'Unsaved changes' });
    expect(bar).toHaveTextContent('1 rule changed');
    fireEvent.click(screen.getByRole('combobox', { name: 'Longest time in the background' }));
    fireEvent.click(await screen.findByRole('option', { name: '5 minutes' }));
    expect(bar).toHaveTextContent('2 rules changed');
    // Back to nothing required takes the row out of the changes again.
    fireEvent.click(within(list).getByRole('checkbox', { name: 'Mail' }));
    fireEvent.click(within(list).getByRole('checkbox', { name: 'Contacts' }));
    expect(bar).toHaveTextContent('1 rule changed');
    fireEvent.click(within(list).getByRole('checkbox', { name: 'Mail' }));
    fireEvent.click(within(bar).getByRole('button', { name: 'Save changes…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Save the changed rules?' });
    fireEvent.change(within(dialog).getByLabelText('Your password'), { target: { value: 'admin-own-password' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/admin/policies', { values: { 'app_lock.required': ['mail'], 'app_lock.max_background': '300' }, current_password: 'admin-own-password' }));
  });

  it('stages changes and saves only the changed keys with the administrator\'s password', { timeout: 20_000 }, async () => {
    mountSignedIn(<AdminPolicies />, { user: ADMIN });
    const create = await screen.findByRole('combobox', { name: 'Adding mail and calendar accounts' });
    expect(create).toHaveTextContent('Allowed (default)');
    expect(screen.queryByRole('region', { name: 'Unsaved changes' })).not.toBeInTheDocument();
    fireEvent.click(create);
    fireEvent.click(await screen.findByRole('option', { name: 'Not allowed' }));
    const bar = await screen.findByRole('region', { name: 'Unsaved changes' });
    expect(bar).toHaveTextContent('1 rule changed');
    // The effect of a non-default value shows under its row.
    fireEvent.click(screen.getByRole('combobox', { name: 'Sync mode' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Not allowed' }));
    expect(screen.getByText(/Existing Sync accounts keep working/)).toBeInTheDocument();
    expect(bar).toHaveTextContent('2 rules changed');
    fireEvent.click(within(bar).getByRole('button', { name: 'Save changes…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Save the changed rules?' });
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/admin/policies', { values: { 'accounts.add': 'forbidden', 'mail.mode.sync': 'forbidden' }, current_password: 'admin-pw' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Unsaved changes' })).not.toBeInTheDocument());
    expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Policies saved' }));
  });

  // No longer an administrator (403 ADMIN_REQUIRED, caller-proof): nothing was saved; a word, the session read again, and out of the admin screens.
  it('a save refused because the caller is no longer an administrator leaves the admin screen with a word', { timeout: 20_000 }, async () => {
    vi.mocked(api.put).mockResolvedValueOnce({ error: 'Only an administrator can do this; nothing was changed.', status: 403, code: 'ADMIN_REQUIRED' } as never);
    const retrySession = vi.fn(async () => {});
    mountSignedIn(<Routes><Route path="/settings/admin/policies" element={<AdminPolicies />} /><Route path="/settings" element={<p>Settings home</p>} /></Routes>,
      { user: ADMIN, path: '/settings/admin/policies', auth: { retrySession } });
    const create = await screen.findByRole('combobox', { name: 'Adding mail and calendar accounts' });
    fireEvent.click(create);
    fireEvent.click(await screen.findByRole('option', { name: 'Not allowed' }));
    const bar = await screen.findByRole('region', { name: 'Unsaved changes' });
    fireEvent.click(within(bar).getByRole('button', { name: 'Save changes…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Save the changed rules?' });
    fireEvent.change(within(dialog).getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "You're no longer an administrator." })));
    expect(await screen.findByText('Settings home', {}, { timeout: 10_000 })).toBeInTheDocument();
    expect(retrySession).toHaveBeenCalled();
    expect(state.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'Policies saved' }));
  });

  it('the administrator\'s password never enters the mutation cache, also while the save is pending', { timeout: 20_000 }, async () => {
    const client = testClient();
    // The save waits until the test answers it.
    const answered = vi.mocked(api.put).getMockImplementation()!;
    let answer!: () => void;
    const reached = new Promise<void>(signal => {
      vi.mocked(api.put).mockImplementationOnce((path: string, body: unknown) => {
        signal();
        return new Promise(done => { answer = () => done(answered(path, body)); });
      });
    });
    mountSignedIn(<AdminPolicies />, { user: ADMIN, client });
    fireEvent.click(await screen.findByRole('combobox', { name: 'Adding mail and calendar accounts' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Not allowed' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes…' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await reached;
    expect(api.put).toHaveBeenCalledWith('/admin/policies', expect.objectContaining({ current_password: 'admin-pw' }));
    const cached = () => client.getMutationCache().getAll().map(mutation => JSON.stringify([mutation.state.variables ?? null, mutation.state.context ?? null])).join(' ');
    expect(client.getMutationCache().getAll().some(mutation => mutation.state.status === 'pending')).toBe(true);
    expect(cached()).not.toContain('admin-pw');
    act(() => answer());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(cached()).not.toContain('admin-pw'));
  });
});

describe('Server settings → Policies: the bin\'s minimum', () => {
  it('greys the minimum out until the bin rule forbids deleting, then saves it with the bin rule', { timeout: 20_000 }, async () => {
    const withMinimum = (values: Record<string, unknown> = {}, minimum: '30' | '90' | 'forever' = 'forever') => {
      const answer = adminPolicies() as AdminPoliciesResponse & { bin_min_retention: unknown };
      for (const [key, value] of Object.entries(values)) answer.policies[key as keyof typeof answer.policies] = { ...answer.policies[key as keyof typeof answer.policies], value, source: 'policy' } as never;
      answer.bin_min_retention = { value: minimum, source: minimum === 'forever' ? 'default' : 'policy', default: 'forever', values: ['30', '90', 'forever'], applies: answer.policies['bin.delete'].value === 'forbidden', effect: 'The automatic purge waits at least this long.' };
      return answer;
    };
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path === '/admin/policies') return { data: withMinimum() };
      if (path === '/policies/effective') return policiesAnswer();
      throw new Error(`unexpected GET ${path}`);
    });
    vi.mocked(api.put).mockImplementation(async (path: string, body: unknown) => {
      const { values, bin_min_retention } = body as { values: Record<string, unknown>; bin_min_retention?: '30' | '90' | 'forever' };
      return path === '/admin/policies' ? { data: withMinimum(values, bin_min_retention) } : { data: {} };
    });
    mountSignedIn(<AdminPolicies />, { user: ADMIN });
    const minimum = await screen.findByRole('combobox', { name: 'Deleted items are kept at least' });
    expect(minimum).toBeDisabled();
    expect(minimum).toHaveTextContent('Until restored (default)');
    expect(screen.getByText(/Applies once "Users may empty the bin or delete for good" is not allowed/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('combobox', { name: 'Users may empty the bin or delete for good' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Not allowed' }));
    await waitFor(() => expect(minimum).toBeEnabled());
    fireEvent.click(minimum);
    fireEvent.click(await screen.findByRole('option', { name: '90 days' }));
    expect(screen.getByRole('region', { name: 'Unsaved changes' })).toHaveTextContent('2 rules changed');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Save the changed rules?' });
    fireEvent.change(within(dialog).getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/admin/policies', { values: { 'bin.delete': 'forbidden' }, bin_min_retention: '90', current_password: 'admin-pw' }));
    // Saved: the row shows the server's answer and the bar is gone.
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Unsaved changes' })).not.toBeInTheDocument());
    expect(screen.getByRole('combobox', { name: 'Deleted items are kept at least' })).toHaveTextContent('90 days');
  });

  it('shows the minimum greyed out with the reason on a server without it', { timeout: 20_000 }, async () => {
    mountSignedIn(<AdminPolicies />, { user: ADMIN });
    const minimum = await screen.findByRole('combobox', { name: 'Deleted items are kept at least' });
    expect(minimum).toBeDisabled();
    expect(screen.getByText(/This server does not offer a minimum yet/)).toBeInTheDocument();
  });
});

describe('Admin → Backups', () => {
  // The schedule is set here with the administrator's password; the folder and an environment key stay read-only.
  it('saves the schedule with the administrator\'s password and shows the time in their zone too', { timeout: 20_000 }, async () => {
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path === '/admin/personal-backups') return { data: { files: 0, left: null } };
      if (path === '/admin/instance-backup') return { data: instanceStatus({ enabled: true, destination: '/backups', destination_problem: null, key_source: 'environment', key_shown: true, key_fingerprint: 'k1' }) };
      throw new Error(`unexpected GET ${path}`);
    });
    vi.mocked(api.put).mockImplementation(async (path: string, body: unknown) => {
      if (path === '/admin/instance-backup/settings') { const { time_utc, keep, scheduled } = body as { time_utc: string; keep: number; scheduled: boolean }; return { data: instanceStatus({ enabled: true, destination: '/backups', destination_problem: null, key_source: 'environment', key_shown: true, key_fingerprint: 'k1', time_utc, keep, scheduled, schedule_source: 'admin' }) }; }
      throw new Error(`unexpected PUT ${path}`);
    });
    mountSignedIn(<AdminBackups />, { user: ADMIN });
    expect(await screen.findByText('03:30 UTC')).toBeInTheDocument();
    // The browser's zone in tests is UTC: the local reading is the same clock time with its zone's name.
    expect(screen.getAllByText(/3:30.*(UTC|GMT|Universal).*for you/).length).toBeGreaterThan(0);
    // Folder and key cannot be edited: they are text, not inputs.
    expect(screen.queryByRole('textbox', { name: /Folder|Key/ })).not.toBeInTheDocument();
    expect(screen.getByText('Off: no backup runs by itself.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change schedule…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change the backup settings?' });
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Daily backup' }));
    fireEvent.change(within(dialog).getByLabelText('Time (UTC)'), { target: { value: '22:15' } });
    fireEvent.change(within(dialog).getByLabelText('Backups kept'), { target: { value: '7' } });
    const save = within(dialog).getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(save);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/admin/instance-backup/settings', { scheduled: true, time_utc: '22:15', keep: 7, include_synced_mail: false, current_password: 'admin-pw' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('22:15 UTC')).toBeInTheDocument();
    expect(screen.getByText('On.')).toBeInTheDocument();
    expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Settings saved' }));
  });

  // The status polls every three seconds while a backup runs. A changed answer
  // must leave the administrator's unsaved fields alone; Save sends what they typed.
  it('a status answer that arrives while the schedule is being edited leaves the typed values alone', { timeout: 20_000 }, async () => {
    let status = instanceStatus({ enabled: true, destination: '/backups', destination_problem: null, key_source: 'environment', key_shown: true, key_fingerprint: 'k1', running: true });
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path === '/admin/personal-backups') return { data: { files: 0, left: null } };
      if (path === '/admin/instance-backup') return { data: status };
      throw new Error(`unexpected GET ${path}`);
    });
    vi.mocked(api.put).mockImplementation(async (path: string, body: unknown) => {
      if (path === '/admin/instance-backup/settings') { const { time_utc, keep } = body as { time_utc: string; keep: number }; return { data: instanceStatus({ ...status, time_utc, keep, schedule_source: 'admin' }) }; }
      throw new Error(`unexpected PUT ${path}`);
    });
    const client = testClient();
    mountSignedIn(<AdminBackups />, { user: ADMIN, client });
    fireEvent.click(await screen.findByRole('button', { name: 'Change schedule…' }, { timeout: 5000 }));
    const dialog = await screen.findByRole('dialog', { name: 'Change the backup settings?' });
    fireEvent.change(within(dialog).getByLabelText('Time (UTC)'), { target: { value: '22:15' } });
    fireEvent.change(within(dialog).getByLabelText('Backups kept'), { target: { value: '7' } });
    // The run finishes and the server reports another schedule (set by a second administrator meanwhile).
    status = instanceStatus({ ...status, running: false, time_utc: '04:00', keep: 21, schedule_source: 'admin' });
    await act(async () => { await client.refetchQueries({ queryKey: instanceBackupQueryKey }); });
    await waitFor(() => expect(screen.getByText('04:00 UTC')).toBeInTheDocument());
    expect(within(dialog).getByLabelText('Time (UTC)')).toHaveValue('22:15');
    expect(within(dialog).getByLabelText('Backups kept')).toHaveValue(7);
    fireEvent.change(within(dialog).getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/admin/instance-backup/settings', { scheduled: false, time_utc: '22:15', keep: 7, include_synced_mail: false, current_password: 'admin-pw' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // Opened again, the fields start from what the server holds now.
    fireEvent.click(screen.getByRole('button', { name: 'Change schedule…' }));
    const again = await screen.findByRole('dialog', { name: 'Change the backup settings?' });
    expect(within(again).getByLabelText('Time (UTC)')).toHaveValue('22:15');
    expect(within(again).getByLabelText('Backups kept')).toHaveValue(7);
  });

  it('a refused password empties the field and keeps the dialog open for another try', { timeout: 20_000 }, async () => {
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path === '/admin/personal-backups') return { data: { files: 0, left: null } };
      if (path === '/admin/instance-backup') return { data: instanceStatus({ enabled: true, destination: '/backups', destination_problem: null, key_source: 'environment', key_shown: true, key_fingerprint: 'k1' }) };
      throw new Error(`unexpected GET ${path}`);
    });
    vi.mocked(api.put).mockResolvedValueOnce({ error: 'The password is not correct.', status: 403, code: 'ADMIN_PASSWORD_INCORRECT' });
    mountSignedIn(<AdminBackups />, { user: ADMIN });
    fireEvent.click(await screen.findByRole('button', { name: 'Change schedule…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change the backup settings?' });
    const password = within(dialog).getByLabelText('Your password');
    fireEvent.change(password, { target: { value: 'wrong-pw' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Could not save the settings', description: 'The password is not correct.' })));
    expect(screen.getByRole('dialog', { name: 'Change the backup settings?' })).toBeInTheDocument();
    await waitFor(() => expect((password as HTMLInputElement).value).toBe(''));
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('refuses an impossible number of kept backups before asking for the password', async () => {
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path === '/admin/personal-backups') return { data: { files: 0, left: null } };
      if (path === '/admin/instance-backup') return { data: instanceStatus({ enabled: true, destination: '/backups', destination_problem: null, key_source: 'environment', key_shown: true, key_fingerprint: 'k1' }) };
      throw new Error(`unexpected GET ${path}`);
    });
    mountSignedIn(<AdminBackups />, { user: ADMIN });
    fireEvent.click(await screen.findByRole('button', { name: 'Change schedule…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change the backup settings?' });
    fireEvent.change(within(dialog).getByLabelText('Backups kept'), { target: { value: '0' } });
    fireEvent.change(within(dialog).getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/between 1 and 1000/);
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('shows the server\'s restore command and says why a run was refused', { timeout: 20_000 }, async () => {
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path === '/admin/personal-backups') return { data: { files: 0, left: null } };
      if (path === '/admin/instance-backup') return { data: instanceStatus({ enabled: true, destination: '/backups', destination_problem: null, key_source: 'environment', key_shown: true, key_fingerprint: 'k1', restore_command: 'node /app/api/dist/scripts/instance-restore.js --file <backup.uhib> --key-file <key>' }) };
      throw new Error(`unexpected GET ${path}`);
    });
    vi.mocked(api.post).mockResolvedValue({ error: 'Conflict', status: 409, code: 'INSTANCE_BACKUP_RUNNING' } as never);
    mountSignedIn(<AdminBackups />, { user: ADMIN });
    expect(await screen.findByText('node /app/api/dist/scripts/instance-restore.js --file <backup.uhib> --key-file <key>')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back up now' }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Could not start the backup', description: 'A backup is already running; it shows on the page when it finishes.' })), { timeout: 5000 });
  });

  it('says why it is off and starts a run while on', async () => {
    const { unmount } = mountSignedIn(<AdminBackups />, { user: ADMIN });
    expect(await screen.findByText(/\/app\/uploads is not a mounted volume/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back up now' })).toBeDisabled();
    unmount();

    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path === '/admin/personal-backups') return { data: { files: 0, left: null } };
      if (path === '/admin/instance-backup') return { data: instanceStatus({ enabled: true, destination: '/backups', destination_problem: null, key_source: 'environment', key_shown: true, key_fingerprint: 'k1', next_run_at: '2026-06-16T03:30:00.000Z', kept: { count: 3, bytes: 3_000_000, legacy: 0 },
        last_run: { id: 'run-1', trigger: 'schedule', actor_email: null, status: 'succeeded', file_name: 'unihub-instance-20260615T0330Z-0.28.0.uhib', size_bytes: 1_000_000, app_version: '0.28.0', error: null, started_at: '2026-06-15T03:30:00.000Z', finished_at: '2026-06-15T03:31:00.000Z', legacy_chat_copies: null, removed: false, downloadable: true, key_matches: true } }) };
      throw new Error(`unexpected GET ${path}`);
    });
    vi.mocked(api.post).mockResolvedValue({ data: { run: { id: 'run-2', trigger: 'manual', actor_email: 'admin@example.com', status: 'running', file_name: null, size_bytes: null, app_version: '0.28.0', error: null, started_at: '2026-06-15T09:30:00.000Z', finished_at: null } } });
    mountSignedIn(<AdminBackups />, { user: ADMIN });
    const run = await screen.findByRole('button', { name: 'Back up now' });
    expect(run).toBeEnabled();
    expect(screen.getByText('/backups')).toBeInTheDocument();
    expect(screen.getByText(/3 backups, 2.9 MB/)).toBeInTheDocument();
    fireEvent.click(run);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/instance-backup/run'));
  });

  // The key is shown once: the dialog with it holds against Escape, Close, Back and leaving until "I have saved the key" is ticked.
  it('the key dialog cannot close or be left before the tick, and a lost answer asks for a new key, also after a reload', { timeout: 20_000 }, async () => {
    const generated = { enabled: true, destination_problem: null, key_source: 'generated' as const, key_shown: false, key_fingerprint: '3f9a12c477e0a1b2' };
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path === '/admin/personal-backups') return { data: { files: 0, left: null } };
      if (path === '/admin/instance-backup') return { data: instanceStatus(generated) };
      throw new Error(`unexpected GET ${path}`);
    });
    vi.mocked(api.post).mockResolvedValueOnce({ data: { key: 'c3ludGhldGljLWtleS1mb3ItdGhlLXRlc3Qtb25seS0wMQ==', key_fingerprint: '3f9a12c477e0a1b2' } });
    const { unmount } = mountSignedIn(<AdminBackups />, { user: ADMIN });
    fireEvent.click(await screen.findByRole('button', { name: 'Show the key…' }));
    const ask = await screen.findByRole('dialog', { name: 'Show the backup key?' });
    fireEvent.change(within(ask).getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(within(ask).getByRole('button', { name: 'Show the key' }));
    const shown = await screen.findByRole('dialog', { name: 'The backup key' });
    expect(api.post).toHaveBeenCalledWith('/admin/instance-backup/key/reveal', { current_password: 'admin-pw' }, expect.anything());
    expect(within(shown).getByLabelText('Backup key')).toHaveTextContent('c3ludGhldGljLWtleS1mb3ItdGhlLXRlc3Qtb25seS0wMQ==');
    // The text button and the dialog's corner cross.
    const [close, cross] = within(shown).getAllByRole('button', { name: 'Close' });
    fireEvent.keyDown(shown, { key: 'Escape' });
    fireEvent.click(cross);
    expect(screen.getByRole('dialog', { name: 'The backup key' })).toBeInTheDocument();
    expect(close).toBeDisabled();
    // Leaving the page asks first, and Back never reaches the router.
    const leaving = () => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; };
    const router = vi.fn();
    window.addEventListener('popstate', router);
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(router).not.toHaveBeenCalled();
    expect(leaving()).toBe(true);
    fireEvent.click(within(shown).getByRole('checkbox', { name: 'I have saved the key.' }));
    fireEvent.click(close);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'The backup key' })).not.toBeInTheDocument());
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(router).toHaveBeenCalledOnce();
    window.removeEventListener('popstate', router);
    expect(leaving()).toBe(false);
    unmount();

    // The server answered 500 after the reveal: it may count as shown, so only a new key helps.
    vi.mocked(api.post).mockResolvedValueOnce({ error: 'Internal error', status: 500 } as never);
    mountSignedIn(<AdminBackups />, { user: ADMIN });
    fireEvent.click(await screen.findByRole('button', { name: 'Show the key…' }));
    const again = await screen.findByRole('dialog', { name: 'Show the backup key?' });
    fireEvent.change(within(again).getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(within(again).getByRole('button', { name: 'Show the key' }));
    expect(await screen.findByText('The key was shown but did not arrive. Replace it and save the new one.')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Save the backup key' })).getByRole('button', { name: 'Replace the key…' })).toBeInTheDocument();
    // A reload: the server now counts the key as shown, and the page still asks for a new one.
    cleanup();
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path === '/admin/personal-backups') return { data: { files: 0, left: null } };
      if (path === '/admin/instance-backup') return { data: instanceStatus({ ...generated, key_shown: true }) };
      throw new Error(`unexpected GET ${path}`);
    });
    mountSignedIn(<AdminBackups />, { user: ADMIN });
    expect(await screen.findByText('The key was shown but did not arrive. Replace it and save the new one.')).toBeInTheDocument();
  });

  it('marks the kept backups that hold chat history under the old encryption and removes the older ones with the password', async () => {
    const backup = (id: string, fields: object) => ({ id, trigger: 'schedule' as const, actor_email: null, status: 'succeeded' as const, file_name: `unihub-instance-${id}.uhib`, size_bytes: 1_000_000, app_version: '0.40.14', error: null,
      started_at: '2026-06-15T03:30:00.000Z', finished_at: '2026-06-15T03:31:00.000Z', legacy_chat_copies: 0, removed: false, downloadable: true, key_matches: true, ...fields });
    const runs = [backup('new', {}), backup('old', { legacy_chat_copies: 12 }), backup('before', { legacy_chat_copies: null }), backup('gone', { legacy_chat_copies: null, removed: true })];
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path === '/admin/personal-backups') return { data: { files: 0, left: null } };
      if (path === '/admin/instance-backup') return { data: instanceStatus({ enabled: true, destination: '/backups', destination_problem: null, key_source: 'environment', key_shown: true, key_fingerprint: 'k1', kept: { count: 3, bytes: 3_000_000, legacy: 2 }, last_run: runs[0], last_success: runs[0], runs }) };
      throw new Error(`unexpected GET ${path}`);
    });
    vi.mocked(api.post).mockResolvedValue({ data: { removed: 2 } });
    mountSignedIn(<AdminBackups />, { user: ADMIN });
    // Only files that are still there are marked: not the clean one, and not the one already removed.
    expect(await screen.findAllByText('Holds chat history under the old encryption')).toHaveLength(1);
    expect(screen.getAllByText(/^From before 0\.40\.14/)).toHaveLength(1);
    expect(screen.getByText(/file removed$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove them…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove 2 older backups?' });
    fireEvent.change(within(dialog).getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove 2 backups' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/instance-backup/remove-legacy', { current_password: 'admin-pw' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

describe('The first run\'s restore', () => {
  it('asks again after a lost answer, and opens the sign-in only once the restored server answers', { timeout: 20_000 }, async () => {
    const location = window.location;
    const assign = vi.fn();
    Object.defineProperty(window, 'location', { configurable: true, value: { ...location, href: location.href, assign } });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const status = (state: string) => ({ data: { candidates: [], state, error: null, last_restore: null } });
      const lost = { error: 'Could not reach the UniHub API.' };
      // The first question is lost too; then the check, a lost answer in its middle, the restore, the restart.
      const answers = [lost, status('checking'), status('checking'), lost, status('checking'), { status: 503, error: 'Restoring', code: 'RESTORE_IN_PROGRESS' }, { status: 502, error: 'Bad gateway' }, lost];
      let asked = 0;
      vi.mocked(api.get).mockImplementation(async (path: string) => {
        if (path === '/admin/instance-backup/restore') return answers[asked++] ?? { status: 401, error: 'Sign in' };
        if (path === '/admin/instance-backup') return { data: instanceStatus({ first_run: true }) };
        return { data: {} };
      });
      mountSignedIn(<FirstRun />, { user: ADMIN });
      expect(await screen.findByText('Checking the whole backup…', undefined, { timeout: 5000 })).toBeInTheDocument();
      while (asked < answers.length) await act(() => vi.advanceTimersByTimeAsync(500));
      expect(assign).not.toHaveBeenCalled();
      expect(screen.getByText(/^Restoring\./)).toBeInTheDocument();
      await act(() => vi.advanceTimersByTimeAsync(2500));
      expect(assign).toHaveBeenCalledExactlyOnceWith('/auth');
    } finally {
      vi.useRealTimers();
      Object.defineProperty(window, 'location', { configurable: true, value: location });
    }
  });
});

describe('Admin → Users → a person', () => {
  // The server knows no such person (404 USER_NOT_FOUND, 400 INVALID_USER_ID): back to the list, with a word.
  it('a person the server no longer knows sends the administrator back to the list', { timeout: 20_000 }, async () => {
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path === '/admin/users') return { data: { users: USERS } };
      if (path.startsWith('/admin/users/user-alex/')) return { error: 'User not found', status: 404, code: 'USER_NOT_FOUND' };
      if (path === '/policies/effective') return policiesAnswer();
      throw new Error(`unexpected GET ${path}`);
    });
    mountSignedIn(<Routes><Route path="/admin/users/:id" element={<AdminUserDetail />} /><Route path="/admin/users" element={<p>The list of users</p>} /></Routes>, { user: ADMIN, path: '/admin/users/user-alex?tab=data' });
    expect(await screen.findByText('The list of users', {}, { timeout: 10_000 })).toBeInTheDocument();
    expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'This person no longer exists' }));
    cleanup();
    // A malformed id in the address is the same case.
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path === '/admin/users') return { data: { users: USERS } };
      if (path.startsWith('/admin/users/not-a-uuid/')) return { error: 'Invalid user id', status: 400, code: 'INVALID_USER_ID' };
      if (path === '/policies/effective') return policiesAnswer();
      throw new Error(`unexpected GET ${path}`);
    });
    mountSignedIn(<Routes><Route path="/admin/users/:id" element={<AdminUserDetail />} /><Route path="/admin/users" element={<p>The list of users</p>} /></Routes>, { user: ADMIN, path: '/admin/users/not-a-uuid' });
    expect(await screen.findByText('The list of users', {}, { timeout: 10_000 })).toBeInTheDocument();
  });

  // The admin path's calendar add proves the caller too: no longer an administrator (403 ADMIN_REQUIRED) leaves the admin screens with a word.
  it('adding a calendar for a person when the caller is no longer an administrator leaves the admin screen with a word', { timeout: 20_000 }, async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ error: 'Only an administrator can do this; nothing was changed.', status: 403, code: 'ADMIN_REQUIRED' } as never);
    const retrySession = vi.fn(async () => {});
    mountSignedIn(<Routes><Route path="/admin/users/:id" element={<AdminUserDetail />} /><Route path="/settings" element={<p>Settings home</p>} /></Routes>,
      { user: ADMIN, path: '/admin/users/user-alex?tab=data', auth: { retrySession } });
    fireEvent.click(await screen.findByRole('button', { name: 'Add calendar account' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a calendar account' });
    fireEvent.change(within(dialog).getByLabelText('Address'), { target: { value: 'https://dav.example.org/' } });
    fireEvent.change(within(dialog).getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add account' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/users/user-alex/calendar-accounts', expect.objectContaining({ current_password: 'admin-pw' })));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "You're no longer an administrator." })));
    expect(await screen.findByText('Settings home', {}, { timeout: 10_000 })).toBeInTheDocument();
    expect(retrySession).toHaveBeenCalled();
  });

  it('another administrator\'s data is greyed with the reason for an administrator who is not the owner', { timeout: 20_000 }, async () => {
    const get = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (path: string) => path === '/admin/users'
      ? { data: { users: USERS.map(entry => entry.id === 'user-alex' ? { ...entry, role: 'admin' as const } : entry) } } : get(path));
    mountSignedIn(<AdminUserDetail />, { user: ADMIN, path: '/admin/users/user-alex?tab=data', routePath: '/admin/users/:id' });
    expect(await screen.findAllByText(/Only the owner can deactivate, activate or delete another administrator, or change their password, two-factor authentication, setup link or data\./)).not.toHaveLength(0);
    for (const button of [...await screen.findAllByRole('button', { name: 'Delete all' }), screen.getByRole('button', { name: 'Add mail account' }), screen.getByRole('button', { name: 'Empty bin' })]) expect(button).toBeDisabled();
  });

  it('a confirmation opened for one person closes when the page moves to another', { timeout: 20_000 }, async () => {
    let navigate!: NavigateFunction;
    function Page() { navigate = useNavigate(); return <AdminUserDetail />; }
    mountSignedIn(<Page />, { user: ADMIN, path: '/admin/users/user-alex?tab=data', routePath: '/admin/users/:id' });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Delete all' }))[0]);
    expect(await screen.findByRole('dialog')).toHaveTextContent('Delete all contacts of Alex Example?');
    await act(async () => navigate('/admin/users/user-blair?tab=data'));
    await screen.findByText(/People · Blair Example/);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('a completion for one person leaves a dialog opened since for another untouched', { timeout: 20_000 }, async () => {
    let navigate!: NavigateFunction;
    function Page() { navigate = useNavigate(); return <AdminUserDetail />; }
    let answerAlex!: (value: unknown) => void;
    vi.mocked(api.post).mockImplementation((path: string) => path === '/admin/users/user-alex/mail-accounts' ? new Promise(resolve => { answerAlex = resolve; }) as never : Promise.resolve({ data: {} }) as never);
    mountSignedIn(<Page />, { user: ADMIN, path: '/admin/users/user-alex?tab=data', routePath: '/admin/users/:id' });
    fireEvent.click(await screen.findByRole('button', { name: 'Add mail account' }));
    const alexDialog = await screen.findByRole('dialog', { name: 'Add a mail account' });
    fireEvent.change(within(alexDialog).getByLabelText('Email address'), { target: { value: 'alex-new@mail.example.com' } });
    fireEvent.change(within(alexDialog).getByLabelText('Mail password'), { target: { value: 'mail-secret' } });
    fireEvent.change(within(alexDialog).getByLabelText('IMAP server'), { target: { value: 'imap.example.com' } });
    fireEvent.change(within(alexDialog).getByLabelText('SMTP server'), { target: { value: 'smtp.example.com' } });
    fireEvent.change(within(alexDialog).getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(within(alexDialog).getByRole('button', { name: 'Add account' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/users/user-alex/mail-accounts', expect.objectContaining({ email_address: 'alex-new@mail.example.com' })));
    // Alex's request is still running when the page moves to Blair and a form opens for them.
    await act(async () => navigate('/admin/users/user-blair?tab=data'));
    await screen.findByText(/People · Blair Example/);
    fireEvent.click(screen.getByRole('button', { name: 'Add mail account' }));
    const blairDialog = await screen.findByRole('dialog', { name: 'Add a mail account' });
    fireEvent.change(within(blairDialog).getByLabelText('Email address'), { target: { value: 'blair@mail.example.com' } });
    await act(async () => answerAlex({ data: { account: MAIL_ACCOUNT } }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Mail account added' })), { timeout: 5000 });
    expect(screen.getByRole('dialog', { name: 'Add a mail account' })).toBeInTheDocument();
    expect(within(blairDialog).getByLabelText('Email address')).toHaveValue('blair@mail.example.com');
  });

  it('sends the ports the administrator edited and leaves the rest of the account untouched', () => {
    const submitted = vi.fn();
    mountSignedIn(<AdminMailAccountDialog account={MAIL_ACCOUNT as never} open onClose={() => {}} pending={false} onSubmit={submitted} />);
    fireEvent.change(screen.getByLabelText('IMAP port'), { target: { value: '1993' } });
    fireEvent.change(screen.getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(submitted).toHaveBeenCalledWith(expect.objectContaining({ imap_port: 1993 }), 'admin-pw');
    const change = submitted.mock.calls[0][0] as Record<string, unknown>;
    for (const key of ['smtp_port', 'imap_host', 'smtp_host', 'username', 'encrypted_password']) expect(change).not.toHaveProperty(key);
  });

  it('every confirmation and account dialog names the person it acts for', { timeout: 20_000 }, async () => {
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path === '/admin/users') return { data: { users: USERS } };
      if (path === '/admin/users/user-alex/accounts') return { data: { user_id: 'user-alex', mail_accounts: [], calendar_accounts: [] } };
      if (path === '/admin/users/user-alex/bin') return { data: { items: [], retention: '30' } };
      if (path === '/admin/users/user-alex/exports') return { data: { exports: [{ id: 'ex-1', status: 'ready', file_size: 1_000_000, created_at: '2026-06-01T10:00:00.000Z', completed_at: '2026-06-01T10:05:00.000Z', expires_at: '2026-06-08T10:05:00.000Z' }] } };
      if (path === '/policies/effective') return policiesAnswer();
      throw new Error(`unexpected GET ${path}`);
    });
    mountSignedIn(<AdminUserDetail />, { user: ADMIN, path: '/admin/users/user-alex?tab=data', routePath: '/admin/users/:id' });
    // Nothing of theirs but an export: the sections say so with their name.
    expect(await screen.findByText('Alex Example has no mail accounts.')).toBeInTheDocument();
    expect(screen.getByText('Alex Example has no calendar accounts.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete this export of Alex Example?' });
    expect(within(confirm).getByTestId('confirm-target')).toHaveTextContent('For Alex Example (alex@example.com)');
    fireEvent.change(within(confirm).getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete export' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/admin/users/user-alex/exports/ex-1', { current_password: 'admin-pw' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add calendar account' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a calendar account' });
    expect(within(dialog).getByTestId('confirm-target')).toHaveTextContent('For Alex Example (alex@example.com)');
  });

  // A group (a calendar with its events, a merge) is one row; deleting it for good must reach every member, not only the one that names it.
  it('deletes a grouped item for good member by member, with the password confirmed once', { timeout: 20_000 }, async () => {
    mountSignedIn(<AdminUserDetail />, { user: ADMIN, path: '/admin/users/user-alex?tab=data', routePath: '/admin/users/:id' });
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Garden club for good' }, { timeout: 10_000 }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete Garden club for good?' });
    expect(confirm).toHaveTextContent('2 items of Alex Example are deleted for good');
    fireEvent.change(within(confirm).getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete for good' }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: '2 items deleted for good' })));
    // The calendar leads its group; its event follows, each through the one-item route with the same password.
    expect(vi.mocked(api.delete).mock.calls.map(call => call[0])).toEqual(['/admin/users/user-alex/bin/bin-3', '/admin/users/user-alex/bin/bin-2']);
    expect(vi.mocked(api.delete).mock.calls.every(call => (call[1] as { current_password: string }).current_password === 'admin-pw')).toBe(true);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete Garden club for good?' })).not.toBeInTheDocument());
  });

  it('a member refused after another was deleted: the notice counts both, shows the server\'s sentence, and the bin is read again', { timeout: 20_000 }, async () => {
    vi.mocked(api.delete).mockResolvedValueOnce({ data: { deleted: 1 } }).mockResolvedValueOnce({ status: 409, error: 'A restore of this person is running.', code: 'RESTORE_IN_PROGRESS' } as never);
    mountSignedIn(<AdminUserDetail />, { user: ADMIN, path: '/admin/users/user-alex?tab=data', routePath: '/admin/users/:id' });
    const binReads = () => vi.mocked(api.get).mock.calls.filter(([path]) => path === '/admin/users/user-alex/bin').length;
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Garden club for good' }, { timeout: 10_000 }));
    const before = binReads();
    const confirm = await screen.findByRole('dialog', { name: 'Delete Garden club for good?' });
    fireEvent.change(within(confirm).getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete for good' }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({
      title: '1 of 2 items deleted for good', description: '1 item remains in the bin. A restore of this person is running.', variant: 'destructive',
    })));
    expect(api.delete).toHaveBeenCalledTimes(2);
    // The confirmation promised the whole group; what remains is read again and shown as the smaller group.
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete Garden club for good?' })).not.toBeInTheDocument());
    await waitFor(() => expect(binReads()).toBeGreaterThan(before));
  });

  // The person's bin comes a page at a time (whole groups, up to 2,000 items); covered with network-mocked pages, an e2e with that many items would be too heavy.
  const INVALID = { status: 400, error: 'This link to older bin items is not valid. Load the bin again from the newest items.', code: 'BIN_INVALID' };
  const pagedBin = (refuse?: unknown) => {
    const gets = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (path: string, ...rest: unknown[]) => {
      if (!path.startsWith('/admin/users/user-alex/bin')) return (gets as (p: string, ...r: unknown[]) => Promise<unknown>)(path, ...rest) as never;
      if (!path.includes('before=')) return { data: { items: [BIN_ITEMS[0]], retention: '30', next_cursor: 'cursor-1' } } as never;
      if (refuse) return refuse as never;
      return { data: { items: BIN_ITEMS.slice(1), retention: '30', next_cursor: null } } as never;
    });
  };
  const binReads = () => vi.mocked(api.get).mock.calls.filter(([path]) => path === '/admin/users/user-alex/bin').length;

  it('the bin shows its newest page with "Show older items", which appends the next page and goes on the last', { timeout: 20_000 }, async () => {
    pagedBin();
    mountSignedIn(<AdminUserDetail />, { user: ADMIN, path: '/admin/users/user-alex?tab=data', routePath: '/admin/users/:id' });
    expect(await screen.findByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.queryByText('Garden club')).not.toBeInTheDocument();
    expect(screen.getByText('1 item shown')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show older items' }));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/admin/users/user-alex/bin?before=cursor-1', expect.anything()));
    expect(await screen.findByText('Garden club')).toBeInTheDocument();
    expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show older items' })).not.toBeInTheDocument();
    expect(screen.getByText('1 item', { exact: true })).toBeInTheDocument();
  });

  it('the bin reloads from the newest items when the server no longer accepts the cursor, with its sentence', { timeout: 20_000 }, async () => {
    pagedBin(INVALID);
    mountSignedIn(<AdminUserDetail />, { user: ADMIN, path: '/admin/users/user-alex?tab=data', routePath: '/admin/users/:id' });
    expect(await screen.findByText('Grace Hopper')).toBeInTheDocument();
    const before = binReads();
    fireEvent.click(screen.getByRole('button', { name: 'Show older items' }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Could not load older items', description: INVALID.error })));
    await waitFor(() => expect(binReads()).toBeGreaterThan(before));
    expect(await screen.findByText('Grace Hopper')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Show older items' })).toBeInTheDocument();
  });

  it('no longer an administrator in the middle of a group delete: the notice says what went, not "Nothing was changed"', { timeout: 20_000 }, async () => {
    vi.mocked(api.delete).mockResolvedValueOnce({ data: { deleted: 1 } }).mockResolvedValueOnce({ status: 403, error: 'Only an administrator may do this.', code: 'ADMIN_REQUIRED' } as never);
    mountSignedIn(<AdminUserDetail />, { user: ADMIN, path: '/admin/users/user-alex?tab=data', routePath: '/admin/users/:id' });
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Garden club for good' }, { timeout: 10_000 }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete Garden club for good?' });
    fireEvent.change(within(confirm).getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete for good' }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({
      title: "You're no longer an administrator.", description: '1 of 2 items were deleted for good before; 1 item remains in the bin.',
    })));
    expect(state.toast).not.toHaveBeenCalledWith(expect.objectContaining({ description: 'Nothing was changed.' }));
  });

  it('a group delete whose session ends between two members sends no further member', { timeout: 20_000 }, async () => {
    let answer!: (value: unknown) => void;
    vi.mocked(api.delete).mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }) as never);
    const mounted = render(
      <AuthContext.Provider value={{ user: ADMIN, isOffline: false } as unknown as AuthContextType}>
        <SessionQueryProvider privateSession><MemoryRouter initialEntries={['/admin/users/user-alex?tab=data']}><Routes><Route path="/admin/users/:id" element={<AdminUserDetail />} /></Routes></MemoryRouter></SessionQueryProvider>
      </AuthContext.Provider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Garden club for good' }, { timeout: 10_000 }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete Garden club for good?' });
    fireEvent.change(within(confirm).getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete for good' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/admin/users/user-alex/bin/bin-3', { current_password: 'admin-pw' }));
    // The session ends (a sign-out, another account) while the first member's answer is on its way.
    mounted.unmount();
    state.toast.mockClear();
    await act(async () => answer({ data: { deleted: 1 } }));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
    // The second member is not sent under whatever session comes next; nothing is shown.
    expect(api.delete).toHaveBeenCalledTimes(1);
    expect(state.toast).not.toHaveBeenCalled();
  });

  it('Show older items waits while the bin is read again after a delete, so the refresh is not lost', { timeout: 20_000 }, async () => {
    const gets = vi.mocked(api.get).getMockImplementation()!;
    let binReadsSeen = 0;
    let refetched!: (value: unknown) => void;
    vi.mocked(api.get).mockImplementation(async (path: string, ...rest: unknown[]) => {
      if (!path.startsWith('/admin/users/user-alex/bin')) return (gets as (p: string, ...r: unknown[]) => Promise<unknown>)(path, ...rest) as never;
      if (path.includes('before=')) return { data: { items: BIN_ITEMS.slice(1), retention: '30', next_cursor: null } } as never;
      binReadsSeen += 1;
      if (binReadsSeen === 1) return { data: { items: [BIN_ITEMS[0]], retention: '30', next_cursor: 'cursor-1' } } as never;
      // The read after the delete: held until the test lets it answer, without Grace (another newer item remains on the first page).
      return new Promise(resolve => { refetched = () => resolve({ data: { items: [{ ...BIN_ITEMS[0], id: 'bin-0', title: 'Ada Lovelace' }], retention: '30', next_cursor: 'cursor-1' } }); }) as never;
    });
    mountSignedIn(<AdminUserDetail />, { user: ADMIN, path: '/admin/users/user-alex?tab=data', routePath: '/admin/users/:id' });
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Grace Hopper for good' }, { timeout: 10_000 }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete Grace Hopper for good?' });
    fireEvent.change(within(confirm).getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete for good' }));
    await waitFor(() => expect(binReadsSeen).toBe(2));
    // The confirmation is over (the delete succeeded); the bin is still being read again. The closing
    // dialog may still hide the page from assistive technology for a moment, hence `hidden`.
    const older = screen.getByRole('button', { name: 'Show older items', hidden: true });
    expect(older).toBeDisabled();
    fireEvent.click(older);
    await act(async () => refetched(undefined));
    await waitFor(() => expect(screen.queryByText('Grace Hopper')).not.toBeInTheDocument());
    expect(api.get).not.toHaveBeenCalledWith(expect.stringContaining('before='), expect.anything());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Show older items', hidden: true })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Show older items', hidden: true }));
    expect(await screen.findByText('Garden club')).toBeInTheDocument();
  });

  it('a mail server that cannot be verified asks the administrator to trust it, then sends the fingerprints with their password again', { timeout: 20_000 }, async () => {
    const trust = { blocked: false, requiresConfirmation: true, requiresInsecureTls: true, warnings: ['The certificate is self-signed.'],
      assessments: { imap: { host: 'imap.example.com', port: 993, knownProvider: false, allowlisted: false, blocked: false }, smtp: { host: 'smtp.example.com', port: 587, knownProvider: false, allowlisted: false, blocked: false } },
      certificates: { imap: { fingerprint256: 'AA:BB', authorized: false, subject: { CN: 'imap.example.com' } }, smtp: { fingerprint256: 'CC:DD', authorized: false, subject: { CN: 'smtp.example.com' } } } };
    vi.mocked(api.post).mockResolvedValueOnce({ error: 'Review mail server authenticity before continuing.', status: 409, requiresHostTrustConfirmation: true, mailHostTrust: trust } as never)
      .mockResolvedValueOnce({ data: { account: MAIL_ACCOUNT } });
    mountSignedIn(<AdminUserDetail />, { user: ADMIN, path: '/admin/users/user-alex?tab=data', routePath: '/admin/users/:id' });
    fireEvent.click(await screen.findByRole('button', { name: 'Add mail account' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a mail account' });
    fireEvent.change(within(dialog).getByLabelText('Email address'), { target: { value: 'new@mail.example.com' } });
    fireEvent.change(within(dialog).getByLabelText('Mail password'), { target: { value: 'mail-secret' } });
    fireEvent.change(within(dialog).getByLabelText('IMAP server'), { target: { value: 'imap.example.com' } });
    fireEvent.change(within(dialog).getByLabelText('SMTP server'), { target: { value: 'smtp.example.com' } });
    fireEvent.change(within(dialog).getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add account' }));
    const ask = await screen.findByRole('dialog', { name: 'Trust this mail server?' });
    expect(within(ask).getByText(/AA:BB/)).toBeInTheDocument();
    expect(within(ask).getByText('The certificate is self-signed.')).toBeInTheDocument();
    expect(within(ask).getByTestId('confirm-target')).toHaveTextContent('Alex Example (alex@example.com)');
    // The password was dropped with the refused request: it is asked for again.
    fireEvent.change(within(ask).getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(within(ask).getByRole('button', { name: 'Trust and save' }));
    await waitFor(() => expect(api.post).toHaveBeenLastCalledWith('/admin/users/user-alex/mail-accounts', expect.objectContaining({
      email_address: 'new@mail.example.com', accept_host_trust: true, trusted_imap_fingerprint256: 'AA:BB', trusted_smtp_fingerprint256: 'CC:DD', provider: 'custom', current_password: 'admin-pw',
    })));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Mail account added' })));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

});

describe('Users list', () => {
  it('a password-confirmed action answered after the session ended shows nothing of its target', { timeout: 20_000 }, async () => {
    let answer!: (value: unknown) => void;
    vi.mocked(api.post).mockImplementation(() => new Promise(resolve => { answer = resolve; }) as never);
    const mounted = render(
      <AuthContext.Provider value={{ user: ADMIN, isOffline: false } as unknown as AuthContextType}>
        <SessionQueryProvider privateSession><MemoryRouter><AdminUsers /></MemoryRouter></SessionQueryProvider>
      </AuthContext.Provider>,
    );
    fireEvent.pointerDown(await screen.findByRole('button', { name: 'Actions for alex@example.com' }, { timeout: 10_000 }), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Reset 2FA' }));
    await screen.findByText('Reset 2FA for alex@example.com');
    fireEvent.change(screen.getByLabelText('Your password'), { target: { value: 'admin-pw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset 2FA' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/users/user-alex/2fa/reset', { current_password: 'admin-pw' }));
    // The session ends (sign-out or another account) before the server answers.
    mounted.unmount();
    state.toast.mockClear();
    await act(async () => answer({ data: { message: 'reset' } }));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
    expect(state.toast).not.toHaveBeenCalled();
  });
});
