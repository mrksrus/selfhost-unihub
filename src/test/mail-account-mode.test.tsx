import { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MailAccountDialog } from '@/components/mail/MailAccountDialog';
import { MailSyncControl, type SyncPanelFocus } from '@/components/mail/MailSyncControl';
import { useMailAccountEditor } from '@/hooks/use-mail-account-editor';
import { api } from '@/lib/api';
import type { MailAccount, MailModeImpact } from '@/lib/mail-api';
import { setOfflineMode } from '@/lib/offline';
import { AuthContext, type AuthContextType } from '@/contexts/auth-context';
import { policiesAnswer } from './helpers/data-safety';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), getDownloadUrl: (path: string) => `/api${path}` } }));
vi.mock('@/contexts/useAuth', () => ({ useAuth: () => ({ user: { id: 'owner' } }) }));
const toasts = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: toasts.toast }), clearToasts: vi.fn() }));

const syncAccount: MailAccount = {
  id: 'a1', email_address: 'Owner@Example.test', display_name: 'Owner', provider: 'custom', username: 'owner',
  imap_host: 'imap.example.test', imap_port: 993, smtp_host: 'smtp.example.test', smtp_port: 587,
  is_active: true, last_synced_at: null, sync_mode: 'sync', sync_window_days: null, trash_window_days: 30,
  sync_policy_confirmed: true, sync_policy_pending_removals: 0,
};
const downloadAccount: MailAccount = { ...syncAccount, id: 'a2', email_address: 'archive@example.test', sync_mode: 'download' };
const impact = (extra: Partial<MailModeImpact> = {}): MailModeImpact => ({
  mode: 'sync', local_only: 0, outside_window: 0, outside_trash_window: 0, gmail_duplicates: 0, local_duplicates: 0, total_removals: 0, notes: [], ...extra,
});

let client: QueryClient;
beforeAll(() => {
  // Radix Select needs these browser APIs, which jsdom lacks.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
beforeEach(() => {
  vi.clearAllMocks();
  setOfflineMode(false);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  vi.mocked(api.get).mockResolvedValue({ data: impact() });
  vi.mocked(api.post).mockResolvedValue({ data: {} });
  vi.mocked(api.put).mockResolvedValue({ data: {} });
});

function EditorHarness({ account }: { account?: MailAccount }) {
  const editor = useMailAccountEditor();
  return <>
    {account && <button type="button" onClick={() => editor.startEdit(account)}>Edit account</button>}
    <MailAccountDialog editor={editor} trigger={<button type="button">Add account</button>} />
  </>;
}
const mountEditor = (account?: MailAccount) => {
  render(<QueryClientProvider client={client}><EditorHarness account={account} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button', { name: account ? 'Edit account' : 'Add account' }));
  return screen.getByRole('dialog');
};
const chooseWindow = (dialog: HTMLElement, label: string, option: string) => {
  fireEvent.keyDown(within(dialog).getByLabelText(label), { key: 'Enter' });
  fireEvent.keyDown(screen.getByRole('option', { name: option }), { key: 'Enter' });
};
const impactCalls = () => vi.mocked(api.get).mock.calls.map(([endpoint]) => endpoint).filter(endpoint => endpoint.includes('/mode-impact'));
const saveButton = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: 'Save Changes' });

describe('an account changed meanwhile (409 ACCOUNT_CHANGED)', () => {
  const CHANGED = 'This account changed in the meantime. Try again.';
  it('keeps the edits, shows the server\'s sentence, reads the accounts again, and the next save goes through', { timeout: 20_000 }, async () => {
    vi.mocked(api.put).mockResolvedValueOnce({ status: 409, error: CHANGED, code: 'ACCOUNT_CHANGED' });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const dialog = mountEditor(syncAccount);
    chooseWindow(dialog, 'Trash & spam: keep the last', '2 weeks');
    expect(await within(dialog).findByText('Nothing will be removed from UniHub.')).toBeInTheDocument();
    fireEvent.click(saveButton(dialog));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(CHANGED);
    expect(within(dialog).getByLabelText('Trash & spam: keep the last')).toHaveTextContent('2 weeks');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['mail-accounts'] });
    expect(screen.getByRole('dialog')).toBe(dialog);
    fireEvent.click(saveButton(dialog));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    expect(api.put).toHaveBeenLastCalledWith('/mail/accounts/a1', expect.objectContaining({ trash_window_days: 14 }));
  });
});

describe('a rule set while the login was being tested (403 POLICY_FORBIDS)', () => {
  const FORCED = 'New mail accounts use Download mode and delete mail at the provider, as your administrator set.';
  const REQUIRED = 'Your administrator requires mail to be deleted at the provider once it is downloaded.';
  const fill = (dialog: HTMLElement) => {
    fireEvent.change(within(dialog).getByLabelText('Email Address'), { target: { value: 'new@example.test' } });
    fireEvent.change(within(dialog).getByLabelText('Username'), { target: { value: 'new@example.test' } });
    fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'secret' } });
    fireEvent.change(within(dialog).getByLabelText('IMAP Server'), { target: { value: 'imap.example.test' } });
    fireEvent.change(within(dialog).getByLabelText('SMTP Server'), { target: { value: 'smtp.example.test' } });
  };
  it('shows the reason, reads the rules again so the form takes the forced values, and the next try succeeds with them', { timeout: 20_000 }, async () => {
    let policies = policiesAnswer();
    vi.mocked(api.get).mockImplementation(async (endpoint: string) => {
      if (endpoint === '/policies/effective') return policies;
      if (endpoint === '/modules') return { data: { modules: [{ id: 'calendar', enabled: true, visible: true }] } };
      return { data: impact() };
    });
    vi.mocked(api.post).mockResolvedValueOnce({ status: 403, error: FORCED, code: 'POLICY_FORBIDS', details: { policy: 'mail.mode.new_accounts', reason: FORCED } });
    const session = { user: { id: 'owner' }, isOffline: false } as unknown as AuthContextType;
    render(<AuthContext.Provider value={session}><QueryClientProvider client={client}><EditorHarness /></QueryClientProvider></AuthContext.Provider>);
    fireEvent.click(screen.getByRole('button', { name: 'Add account' }));
    const dialog = screen.getByRole('dialog');
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/policies/effective', expect.anything()));
    fill(dialog);
    const syncRadio = within(dialog).getByDisplayValue('sync');
    fireEvent.click(syncRadio);
    expect(syncRadio).toBeChecked();
    // The administrator forces Download with provider deletion while the login is being tested.
    policies = policiesAnswer({ 'mail.mode.new_accounts': { value: 'download_delete', allowed: true, reason: FORCED }, 'mail.provider_delete': { value: 'required', allowed: true, reason: REQUIRED } });
    fireEvent.submit(within(dialog).getByLabelText('Password').closest('form')!);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(FORCED);
    await waitFor(() => expect(within(dialog).getByDisplayValue('download')).toBeChecked());
    expect(within(dialog).getByDisplayValue('sync')).toBeDisabled();
    const deleteBox = within(dialog).getByRole('checkbox', { name: /Delete emails on server/ });
    await waitFor(() => expect(deleteBox).toBeChecked());
    expect(deleteBox).toBeDisabled();
    expect(within(dialog).getByLabelText('Email Address')).toHaveValue('new@example.test');
    vi.mocked(api.post).mockResolvedValueOnce({ data: { syncInProgress: true } });
    fireEvent.submit(within(dialog).getByLabelText('Password').closest('form')!);
    await waitFor(() => expect(api.post).toHaveBeenLastCalledWith('/mail/accounts', expect.objectContaining({ sync_mode: 'download', delete_emails_on_server: true, email_address: 'new@example.test' })));
  });
});

describe('pre-save impact for an existing account', () => {
  it('fetches the impact of a window change and requires the typed address before saving', { timeout: 20_000 }, async () => {
    vi.mocked(api.get).mockResolvedValue({ data: impact({ outside_window: 1200, outside_trash_window: 34, total_removals: 1234, notes: ['Starred mail is kept.'] }) });
    const dialog = mountEditor(syncAccount);
    expect(saveButton(dialog)).toBeEnabled();
    chooseWindow(dialog, 'Keep mail from the last', '3 months');
    expect(saveButton(dialog)).toBeDisabled();
    expect(await within(dialog).findByTestId('mail-mode-impact-total')).toHaveTextContent('1,234 emails will be removed from UniHub. They stay on the server.');
    expect(impactCalls()).toEqual(['/mail/accounts/a1/mode-impact?mode=sync&sync_window_days=90&trash_window_days=30']);
    expect(within(dialog).getByText('older than the mail window')).toBeInTheDocument();
    expect(within(dialog).getByText('Starred mail is kept.')).toBeInTheDocument();

    const address = within(dialog).getByLabelText(/to confirm/);
    expect(saveButton(dialog)).toBeDisabled();
    fireEvent.change(address, { target: { value: 'someone@example.test' } });
    expect(saveButton(dialog)).toBeDisabled();
    fireEvent.change(address, { target: { value: ' owner@example.TEST ' } });
    expect(saveButton(dialog)).toBeEnabled();
    fireEvent.click(saveButton(dialog));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(api.put).toHaveBeenCalledWith('/mail/accounts/a1', expect.objectContaining({
      sync_mode: 'sync', sync_window_days: 90, trash_window_days: 30, confirm_address: 'owner@example.TEST',
    }));
  });

  it('keeps the edits and asks for the address when the server requires confirmation', async () => {
    vi.mocked(api.put).mockResolvedValue({ status: 400, error: 'Type the account address to confirm.', requires_confirmation: true });
    const dialog = mountEditor(syncAccount);
    chooseWindow(dialog, 'Trash & spam: keep the last', '2 weeks');
    expect(await within(dialog).findByText('Nothing will be removed from UniHub.')).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/to confirm/)).not.toBeInTheDocument();
    expect(saveButton(dialog)).toBeEnabled();
    fireEvent.click(saveButton(dialog));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Type the account address to confirm.');
    expect(within(dialog).getByLabelText('Trash & spam: keep the last')).toHaveTextContent('2 weeks');
    expect(saveButton(dialog)).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/to confirm/), { target: { value: 'owner@example.test' } });
    vi.mocked(api.put).mockResolvedValue({ data: {} });
    fireEvent.click(saveButton(dialog));
    await waitFor(() => expect(api.put).toHaveBeenLastCalledWith('/mail/accounts/a1', expect.objectContaining({
      trash_window_days: 14, confirm_address: 'owner@example.test', sync_mode_confirmed: true,
    })));
  });

  it('shows a visible error when the impact cannot be checked and still lets the user confirm', async () => {
    vi.mocked(api.get).mockResolvedValue({ error: 'The API is temporarily unavailable (503).' });
    const dialog = mountEditor(syncAccount);
    chooseWindow(dialog, 'Keep mail from the last', '1 year');
    expect(await within(dialog).findByText(/Couldn’t check how many emails would be removed/)).toBeInTheDocument();
    expect(saveButton(dialog)).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/to confirm/), { target: { value: 'owner@example.test' } });
    expect(saveButton(dialog)).toBeEnabled();
  });

  it('switches Download to Sync with counts, a backup first and the typed address', async () => {
    vi.mocked(api.get).mockImplementation(async (endpoint: string) => endpoint.startsWith('/backup/jobs/')
      ? { data: { job: { id: 'job-1', status: 'running', progress: 40, encryption_enabled: false } } }
      : { data: impact({ local_only: 7, gmail_duplicates: 3, total_removals: 10 }) });
    vi.mocked(api.post).mockResolvedValue({ data: { job: { id: 'job-1', status: 'queued', progress: 0, encryption_enabled: false } } });
    const dialog = mountEditor(downloadAccount);
    fireEvent.click(within(dialog).getByRole('radio', { name: /Sync — works like a mail client/ }));
    expect(within(dialog).getByText(/Sync makes the server the source of truth/)).toBeInTheDocument();
    expect(await within(dialog).findByTestId('mail-mode-impact-total')).toHaveTextContent('10 emails will be removed from UniHub.');
    expect(impactCalls()).toEqual(['/mail/accounts/a2/mode-impact?mode=sync&sync_window_days=&trash_window_days=30']);
    expect(within(dialog).getByText('no longer on the server')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Download a backup first' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/mail/accounts/a2/backup-export'));
    expect(await within(dialog).findByText(/Preparing backup…/)).toBeInTheDocument();

    expect(saveButton(dialog)).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/to confirm/), { target: { value: 'archive@example.test' } });
    fireEvent.click(saveButton(dialog));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/mail/accounts/a2', expect.objectContaining({
      sync_mode: 'sync', confirm_address: 'archive@example.test', sync_mode_confirmed: true, delete_emails_on_server: false,
    })));
  });
});

describe('backups forbidden by the rules', () => {
  it('offers no backup before switching Download to Sync', async () => {
    const auth = { user: { id: 'owner' }, isOffline: false } as unknown as AuthContextType;
    vi.mocked(api.get).mockImplementation(async (endpoint: string) => endpoint.startsWith('/policies')
      ? policiesAnswer({ 'backup.create': { value: 'forbidden', reason: 'Your administrator has turned off backups.' } })
      : { data: impact({ local_only: 2, total_removals: 2 }) });
    render(<AuthContext.Provider value={auth}><QueryClientProvider client={client}><EditorHarness account={downloadAccount} /></QueryClientProvider></AuthContext.Provider>);
    fireEvent.click(screen.getByRole('button', { name: 'Edit account' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('radio', { name: /Sync — works like a mail client/ }));
    expect(await within(dialog).findByTestId('mail-mode-impact-total')).toHaveTextContent('2 emails will be removed from UniHub.');
    await waitFor(() => expect(vi.mocked(api.get).mock.calls.some(([endpoint]) => endpoint.startsWith('/policies'))).toBe(true));
    await waitFor(() => expect(within(dialog).queryByRole('button', { name: 'Download a backup first' })).not.toBeInTheDocument());
  });
});

describe('reconnecting a paused account', () => {
  it('reactivates an account a restore paused without disconnecting it', async () => {
    const dialog = mountEditor({ ...downloadAccount, is_active: false, disconnected_at: null });
    expect(within(dialog).getByText(/required to reconnect/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/^Password/), { target: { value: 'app-password' } });
    fireEvent.click(saveButton(dialog));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/mail/accounts/a2', expect.objectContaining({ encrypted_password: 'app-password', is_active: true })));
  });

  it('reconnects a paused account with its saved password when the field stays empty', async () => {
    const dialog = mountEditor({ ...downloadAccount, is_active: false, disconnected_at: null, has_saved_password: true });
    expect(within(dialog).getByText(/reconnect with the saved password/)).toBeInTheDocument();
    fireEvent.click(saveButton(dialog));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/mail/accounts/a2', expect.objectContaining({ is_active: true, encrypted_password: undefined })));
  });

  it('needs a new password for a disconnected account even if one was saved before', async () => {
    const dialog = mountEditor({ ...downloadAccount, is_active: false, disconnected_at: '2026-10-04T09:00:00Z', has_saved_password: true });
    expect(within(dialog).getByText(/required to reconnect/)).toBeInTheDocument();
    fireEvent.click(saveButton(dialog));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.put).mock.calls[0][1]).not.toHaveProperty('is_active');
  });

  it('does not reactivate without a password', async () => {
    const dialog = mountEditor({ ...downloadAccount, is_active: false, disconnected_at: null });
    fireEvent.change(within(dialog).getByLabelText(/Display name/i), { target: { value: 'Archive' } });
    fireEvent.click(saveButton(dialog));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.put).mock.calls[0][1]).not.toHaveProperty('is_active');
  });
});

describe('sync policy upgrade gate', () => {
  const pending: MailAccount = { ...syncAccount, id: 'p1', email_address: 'old@example.test', sync_policy_confirmed: false, sync_policy_pending_removals: 5 };
  const nothingPending: MailAccount = { ...syncAccount, id: 'p2', email_address: 'empty@example.test', sync_policy_confirmed: false, sync_policy_pending_removals: 0 };
  const confirmed: MailAccount = { ...syncAccount, id: 'p3', email_address: 'done@example.test', sync_policy_pending_removals: 9 };
  const archive: MailAccount = { ...downloadAccount, id: 'p4', email_address: 'keep@example.test', sync_policy_confirmed: false, sync_policy_pending_removals: 4 };

  function PanelHarness({ accounts }: { accounts: MailAccount[] }) {
    const [panel, setPanel] = useState<SyncPanelFocus | null>(null);
    return <>
      {/* What arriving from the attention tray's "Decide" link does (MailPage reads ?review=decision). */}
      <button type="button" onClick={() => setPanel('decision')}>Review</button>
      <MailSyncControl accounts={accounts} viewAccountIds={accounts.map(account => account.id)} jobs={[]} jobsError={false}
        operations={[]} operationsError={false} syncing={new Set()} cancelling={new Set()} onSync={vi.fn()} onCancel={vi.fn()}
        panel={panel} onPanelChange={setPanel} touch={false} />
    </>;
  }
  const mountPanel = (accounts: MailAccount[]) =>
    render(<QueryClientProvider client={client}><PanelHarness accounts={accounts} /></QueryClientProvider>);

  it('appears for every unconfirmed Sync account (with or without removals), and confirm posts the typed address', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { confirmed: true, queued: true } });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    mountPanel([pending, nothingPending, confirmed, archive]);
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    const panel = await screen.findByRole('dialog');
    const notices = within(panel).getAllByRole('group');
    expect(notices).toHaveLength(2);
    expect(notices[0]).toHaveTextContent('Turn on mail-client behavior for old@example.test: 5 emails that are no longer on the server will be removed from UniHub.');
    expect(notices[1]).toHaveTextContent('Turn on mail-client behavior for empty@example.test: nothing is removed now');
    expect(within(notices[0]).getByRole('button', { name: 'Back up first' })).toBeInTheDocument();
    await waitFor(() => expect(within(panel).getAllByText(/Turn on mail-client behavior for/)[0].closest('p')).toHaveFocus());

    fireEvent.click(within(notices[0]).getByRole('button', { name: 'Confirm…' }));
    const confirmDialog = await screen.findByRole('dialog', { name: 'Turn on mail-client behavior' });
    const submit = within(confirmDialog).getByRole('button', { name: 'Turn on and remove 5 emails' });
    expect(submit).toBeDisabled();
    fireEvent.change(within(confirmDialog).getByLabelText(/to confirm/), { target: { value: 'other@example.test' } });
    expect(submit).toBeDisabled();
    fireEvent.change(within(confirmDialog).getByLabelText(/to confirm/), { target: { value: 'OLD@example.test' } });
    fireEvent.click(submit);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/mail/accounts/p1/confirm-sync-policy', { confirm_address: 'OLD@example.test' }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['mail-accounts'] }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Turn on mail-client behavior' })).not.toBeInTheDocument());
  });

  it('shows a failed confirmation inside the dialog', async () => {
    vi.mocked(api.post).mockResolvedValue({ status: 400, error: 'The address does not match this account.' });
    mountPanel([pending]);
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm…' }));
    const confirmDialog = await screen.findByRole('dialog', { name: 'Turn on mail-client behavior' });
    fireEvent.change(within(confirmDialog).getByLabelText(/to confirm/), { target: { value: 'old@example.test' } });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: /Turn on and remove/ }));
    expect(await within(confirmDialog).findByRole('alert')).toHaveTextContent('The address does not match this account.');
  });

  // The confirmation waited for another change and was refused: the server's sentence stays in the dialog, the account is read again.
  it('a confirmation refused because the account changed or a restore runs stays open with the sentence and reads the account again', async () => {
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    vi.mocked(api.post).mockResolvedValueOnce({ status: 409, error: 'This account changed in the meantime. Try again.', code: 'ACCOUNT_CHANGED' });
    mountPanel([pending]);
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm…' }));
    const confirmDialog = await screen.findByRole('dialog', { name: 'Turn on mail-client behavior' });
    fireEvent.change(within(confirmDialog).getByLabelText(/to confirm/), { target: { value: 'old@example.test' } });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: /Turn on and remove/ }));
    expect(await within(confirmDialog).findByRole('alert')).toHaveTextContent('This account changed in the meantime. Try again.');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['mail-accounts'] });
    expect(within(confirmDialog).getByLabelText(/to confirm/)).toHaveValue('old@example.test');
    vi.mocked(api.post).mockResolvedValueOnce({ status: 409, error: 'A restore of Mail is running. Try again when it has finished.', code: 'RESTORE_IN_PROGRESS' });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: /Turn on and remove/ }));
    await waitFor(() => expect(within(confirmDialog).getByRole('alert')).toHaveTextContent('A restore of Mail is running.'));
    expect(screen.getByRole('dialog', { name: 'Turn on mail-client behavior' })).toBeInTheDocument();
  });

  it('a confirmation refused because Mail is off closes the dialog and says so', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ status: 403, error: 'Mail is turned off for this account.', code: 'MODULE_DISABLED' });
    mountPanel([pending]);
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm…' }));
    const confirmDialog = await screen.findByRole('dialog', { name: 'Turn on mail-client behavior' });
    fireEvent.change(within(confirmDialog).getByLabelText(/to confirm/), { target: { value: 'old@example.test' } });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: /Turn on and remove/ }));
    await waitFor(() => expect(toasts.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Mail is turned off', description: 'Mail is turned off for this account.' })));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Turn on mail-client behavior' })).not.toBeInTheDocument());
  });
});

describe('provider sync warnings', () => {
  const gmail: MailAccount = { ...syncAccount, provider: 'gmail', sync_warnings: ['gmail_all_mail_hidden', 'future_warning_code'] };

  it('explains a hidden Gmail All Mail in the sync panel row and the account settings, ignoring unknown codes', async () => {
    render(<QueryClientProvider client={client}>
      <MailSyncControl accounts={[gmail]} viewAccountIds={['a1']} jobs={[]} jobsError={false} operations={[]} operationsError={false}
        syncing={new Set()} cancelling={new Set()} onSync={vi.fn()} onCancel={vi.fn()} panel="default" onPanelChange={vi.fn()} touch={false} />
    </QueryClientProvider>);
    const panel = await screen.findByRole('dialog');
    const rows = within(panel).getAllByText(/Gmail’s “All Mail” is hidden from IMAP/);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('In Gmail: Settings → Labels → All Mail → Show in IMAP.');
    expect(within(panel).queryByText(/future_warning_code/)).not.toBeInTheDocument();
  });
});

describe('calendar of a mail account', () => {
  const link = {
    enabled: true,
    account: {
      id: 'c1', user_id: 'owner', provider: 'caldav', account_email: 'owner@example.test', display_name: 'Owner', token_expires_at: null,
      provider_config: { server: { url: 'https://dav.example.test/dav/', source: 'well-known', label: 'dav.example.test' } },
      capabilities: {}, is_active: true, sync_status: 'error', sync_error: 'The calendar server rejected the login.', last_synced_at: null,
      mail_account_id: 'a1', created_at: '', updated_at: '',
    },
    calendars: [{ id: 'k1', name: 'Personal', color: '#2563eb', read_only: false, is_visible: true }],
    event_count: 12,
    provider: null,
  };
  const routeGet = (calendar: unknown = link) => vi.mocked(api.get).mockImplementation(async (endpoint: string) => {
    if (endpoint === '/modules') return { data: { modules: [{ id: 'calendar', enabled: true, visible: true }] } };
    if (endpoint === '/mail/accounts/a1/calendar') return { data: { calendar } };
    return { data: impact() };
  });

  it('shows the server, status and calendars and asks before turning the calendar off', async () => {
    routeGet();
    vi.mocked(api.put).mockResolvedValue({ data: { calendar: { ...link, enabled: false, account: null, calendars: [], event_count: 0 } } });
    const dialog = mountEditor(syncAccount);
    expect(await within(dialog).findByText('The calendar server rejected the login.')).toBeInTheDocument();
    expect(within(dialog).getByText(/dav\.example\.test \(found automatically\)/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Personal · 12 events/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('switch', { name: 'Calendar' }));
    const confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText(/12 synced events/)).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalledWith('/mail/accounts/a1/calendar', expect.anything());
    fireEvent.click(within(confirm).getByRole('button', { name: 'Turn off' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/mail/accounts/a1/calendar', expect.objectContaining({ enabled: false })));
  });

  it('applies a typed server address and Enter does not save the mail account', async () => {
    routeGet();
    vi.mocked(api.put).mockResolvedValue({ data: { calendar: link } });
    const dialog = mountEditor(syncAccount);
    const input = await within(dialog).findByLabelText('Calendar server address (optional)');
    fireEvent.change(input, { target: { value: 'https://cal.example.test/dav/' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/mail/accounts/a1/calendar',
      expect.objectContaining({ enabled: true, caldav_url: 'https://cal.example.test/dav/' })));
    expect(api.put).not.toHaveBeenCalledWith('/mail/accounts/a1', expect.anything());
  });

  it('turns the calendar on for a new account by default', async () => {
    routeGet();
    vi.mocked(api.post).mockResolvedValue({ data: { syncInProgress: true, calendarSync: { attempted: true, success: true, calendars: 2, server: { url: 'https://dav.example.test/', source: 'dns', label: 'dav.example.test' } } } });
    const fill = (dialog: HTMLElement) => {
      fireEvent.change(within(dialog).getByLabelText('Email Address'), { target: { value: 'new@example.test' } });
      fireEvent.change(within(dialog).getByLabelText('Username'), { target: { value: 'new@example.test' } });
      fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'secret' } });
      fireEvent.change(within(dialog).getByLabelText('IMAP Server'), { target: { value: 'imap.example.test' } });
      fireEvent.change(within(dialog).getByLabelText('SMTP Server'), { target: { value: 'smtp.example.test' } });
    };
    const dialog = mountEditor();
    expect(await within(dialog).findByRole('checkbox', { name: /Sync the calendar too/ })).toBeChecked();
    fill(dialog);
    fireEvent.submit(within(dialog).getByLabelText('Password').closest('form')!);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/mail/accounts', expect.objectContaining({ try_calendar_sync: true, caldav_url: '' })));
    expect(vi.mocked(api.post).mock.calls[0][1]).toHaveProperty('time_zone');
  });

  it('says when the mail account was added but a rule refused its calendar', async () => {
    const ADD = 'Your administrator does not allow adding mail or calendar accounts.';
    routeGet();
    vi.mocked(api.post).mockResolvedValue({ data: { syncInProgress: true, calendarSync: { attempted: true, success: false, code: 'POLICY_FORBIDS', warning: ADD } } });
    const dialog = mountEditor();
    fireEvent.change(within(dialog).getByLabelText('Email Address'), { target: { value: 'new@example.test' } });
    fireEvent.change(within(dialog).getByLabelText('Username'), { target: { value: 'new@example.test' } });
    fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'secret' } });
    fireEvent.change(within(dialog).getByLabelText('IMAP Server'), { target: { value: 'imap.example.test' } });
    fireEvent.change(within(dialog).getByLabelText('SMTP Server'), { target: { value: 'smtp.example.test' } });
    fireEvent.submit(within(dialog).getByLabelText('Password').closest('form')!);
    await waitFor(() => expect(toasts.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Mail account added; its calendar wasn't connected", description: ADD })));
    expect(toasts.toast).toHaveBeenCalledWith(expect.objectContaining({ title: '✓ Account connected successfully' }));
  });

  it('skips the calendar of a Gmail account unless a subscription address is pasted', async () => {
    routeGet();
    vi.mocked(api.post).mockResolvedValue({ data: { syncInProgress: true } });
    const dialog = mountEditor();
    fireEvent.keyDown(within(dialog).getByLabelText('Email Provider'), { key: 'Enter' });
    fireEvent.keyDown(await screen.findByRole('option', { name: 'Gmail (app password)' }), { key: 'Enter' });
    expect(await within(dialog).findByText(/secret iCal address/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Email Address'), { target: { value: 'new@example.test' } });
    fireEvent.change(within(dialog).getByLabelText('Username'), { target: { value: 'new@example.test' } });
    fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'secret' } });
    fireEvent.submit(within(dialog).getByLabelText('Password').closest('form')!);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/mail/accounts', expect.objectContaining({ provider: 'gmail', try_calendar_sync: false })));
  });
});

describe('confirming a mail server certificate', () => {
  it('shows both certificates and confirms exactly the fingerprints shown', async () => {
    const certificate = (fingerprint256: string) => ({ authorized: false, authorizationError: 'DEPTH_ZERO_SELF_SIGNED_CERT',
      subject: { CN: 'mail.example.test' }, issuer: { CN: 'mail.example.test' }, valid_to: 'Jan  1 00:00:00 2030 GMT', fingerprint256 });
    const imap = 'AA:'.repeat(31) + 'AA', smtp = 'BB:'.repeat(31) + 'BB';
    const assessment = (port: number) => ({ host: 'mail.example.test', port, knownProvider: false, allowlisted: false, resolvedAddresses: ['192.0.2.25'] });
    vi.mocked(api.post)
      .mockResolvedValueOnce({ status: 409, error: 'Review and confirm mail server authenticity before continuing.', requiresHostTrustConfirmation: true,
        mailHostTrust: { blocked: false, requiresConfirmation: true, requiresInsecureTls: true, warnings: [],
          assessments: { imap: assessment(993), smtp: assessment(587) }, certificates: { imap: certificate(imap), smtp: certificate(smtp) } } } as never)
      .mockResolvedValue({ data: { syncInProgress: true } });
    const dialog = mountEditor();
    fireEvent.change(within(dialog).getByLabelText('Email Address'), { target: { value: 'new@example.test' } });
    fireEvent.change(within(dialog).getByLabelText('Username'), { target: { value: 'new@example.test' } });
    fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'secret' } });
    fireEvent.change(within(dialog).getByLabelText('IMAP Server'), { target: { value: 'mail.example.test' } });
    fireEvent.change(within(dialog).getByLabelText('SMTP Server'), { target: { value: 'mail.example.test' } });
    fireEvent.submit(within(dialog).getByLabelText('Password').closest('form')!);

    expect(await screen.findByText(`SHA-256 fingerprint: ${imap}`)).toBeInTheDocument();
    expect(screen.getByText(`SHA-256 fingerprint: ${smtp}`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue and Trust Server' }));
    await waitFor(() => expect(api.post).toHaveBeenLastCalledWith('/mail/accounts', expect.objectContaining({
      accept_host_trust: true, trusted_imap_fingerprint256: imap, trusted_smtp_fingerprint256: smtp })));
  });
});
