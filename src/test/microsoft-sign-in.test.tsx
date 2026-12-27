import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MailAccountDialog } from '@/components/mail/MailAccountDialog';
import { useMailAccountEditor } from '@/hooks/use-mail-account-editor';
import { useMailAccounts } from '@/hooks/use-mail-queries';
import { api } from '@/lib/api';
import type { MailAccount } from '@/lib/mail-api';
import { AuthContext, type AuthContextType } from '@/contexts/auth-context';
import { ADMIN_PERMISSIONS, policiesAnswer } from './helpers/data-safety';

// What only the page holds about a sign-in at Microsoft: which sign-in and
// whose an answer belongs to, and what the dialog shows meanwhile.

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
const session = { user: { id: 'alex', permissions: [] as string[] } };
const toasts = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: toasts.toast }), clearToasts: vi.fn() }));

const APP = 'Mozilla/5.0 (Linux; Android 16; wv) Chrome/140.0 Mobile UniHubAndroid/0.36.1 (36001) UniHubBridge/6';
const KEPT = 'unihub:microsoft-sign-in';
const mailbox: MailAccount = {
  id: 'm1', email_address: 'alex@contoso.example', display_name: 'Alex Example', provider: 'microsoft', username: 'alex@contoso.example',
  imap_host: 'outlook.office365.com', imap_port: 993, smtp_host: 'smtp.office365.com', smtp_port: 587,
  is_active: false, has_saved_password: false, last_synced_at: null, sync_mode: 'download',
};

let available = true;
/** What the server answers for each sign-in, by its flow. */
let flows: Record<string, unknown> = {};
const statusCalls = () => vi.mocked(api.get).mock.calls.map(([path]) => path).filter(path => path.startsWith('/mail/oauth/microsoft/'));
const started = (flow: string) => ({ data: { flow, url: `https://unihub.example.test/api/oauth/microsoft/go?flow=${flow}&key=k` } });

beforeAll(() => {
  // Radix Select needs these browser APIs, which jsdom lacks.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
beforeEach(() => {
  vi.clearAllMocks();
  available = true; flows = {};
  session.user = { id: 'alex', permissions: [] };
  sessionStorage.clear();
  vi.mocked(api.get).mockImplementation(async (path: string) => (
    path === '/mail/oauth/microsoft' ? { data: { available } }
      : path.startsWith('/mail/oauth/microsoft/') ? { data: flows[path.split('/').pop()!] ?? { state: 'waiting' } }
      : path === '/policies/effective' ? policiesAnswer() : { data: {} }));
  vi.mocked(api.put).mockResolvedValue({ data: { calendar: { enabled: true, account: null, calendars: [], event_count: 0, provider: null } } });
});
afterEach(() => { delete window.UniHubAndroid; vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function Harness({ account }: { account?: MailAccount }) {
  const editor = useMailAccountEditor();
  return <>
    {account && <button type="button" onClick={() => editor.startEdit(account)}>Edit account</button>}
    <MailAccountDialog editor={editor} trigger={<button type="button">Add account</button>} />
  </>;
}
function mount(account?: MailAccount) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(['modules'], [{ id: 'calendar', label: 'Calendar', visible: true, enabled: true, background: true }]);
  return render(<QueryClientProvider client={client}><AuthContext.Provider value={{ ...session } as unknown as AuthContextType}><MemoryRouter><Harness account={account} /></MemoryRouter></AuthContext.Provider></QueryClientProvider>);
}
const open = (name = 'Add account') => { fireEvent.click(screen.getByRole('button', { name })); return screen.getByRole('dialog'); };
function chooseMicrosoft(dialog: HTMLElement) {
  fireEvent.keyDown(within(dialog).getByLabelText('Email Provider'), { key: 'Enter' });
  fireEvent.keyDown(screen.getByRole('option', { name: /^Microsoft 365/ }), { key: 'Enter' });
}
const signInButton = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: 'Sign in with Microsoft' });
function inTheApp() {
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(APP);
  const postMessage = vi.fn();
  window.UniHubAndroid = { postMessage };
  return () => postMessage.mock.calls.map(([message]) => JSON.parse(message as string) as { type: string; url: string });
}

describe('signing in at Microsoft from the mail account dialog', () => {
  it('asks for no address, password or server, and says who has to set the sign-in up while there is no registration', async () => {
    available = false;
    mount();
    const dialog = open();
    chooseMicrosoft(dialog);
    expect(await within(dialog).findByText(/Microsoft sign-in is not set up on this server\. An administrator sets it up/)).toBeInTheDocument();
    expect(signInButton(dialog)).toBeDisabled();
    for (const label of ['Email Address', 'Username', 'IMAP Server', 'SMTP Server']) expect(within(dialog).queryByLabelText(label)).toBeNull();
    expect(within(dialog).queryByLabelText(/^Password/)).toBeNull();
    expect(within(dialog).queryByRole('link', { name: 'Server settings, Microsoft 365' })).toBeNull();
  });

  it('gives whoever may set it up the link to the page', async () => {
    available = false;
    session.user = { id: 'admin', permissions: [...ADMIN_PERMISSIONS] };
    mount();
    const dialog = open();
    chooseMicrosoft(dialog);
    expect(await within(dialog).findByRole('link', { name: 'Server settings, Microsoft 365' })).toHaveAttribute('href', '/admin/microsoft');
  });

  it('in the app waits while the phone\'s browser is at Microsoft, and the answer of a sign-in given up never shows', { timeout: 20_000 }, async () => {
    const opened = inTheApp();
    let answerFirst!: (value: ReturnType<typeof started>) => void;
    vi.mocked(api.post).mockReturnValueOnce(new Promise<ReturnType<typeof started>>(resolve => { answerFirst = resolve; })).mockResolvedValueOnce(started('second')).mockResolvedValueOnce(started('third'));
    mount();
    let dialog = open();
    chooseMicrosoft(dialog);
    await waitFor(() => expect(signInButton(dialog)).toBeEnabled());
    fireEvent.click(signInButton(dialog));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    dialog = open();
    fireEvent.click(signInButton(dialog));
    expect(await within(dialog).findByRole('status')).toHaveTextContent('Waiting for you at Microsoft. Finish the sign-in in your browser, then come back to UniHub.');
    expect(opened()).toEqual([{ type: 'openExternal', url: started('second').data.url }]);

    // The first sign-in answers late, as connected: neither opened, asked for nor shown.
    flows.first = { state: 'connected', account_id: 'other' };
    answerFirst(started('first'));
    flows.second = { state: 'failed', code: 'admin_consent_required', error: 'Your organisation\'s Microsoft administrator has to approve UniHub first.' };
    expect(await within(dialog).findByRole('alert', undefined, { timeout: 5000 })).toHaveTextContent(/administrator has to approve UniHub first\. They grant it in the Microsoft Entra admin center/);
    expect(opened()).toHaveLength(1);
    expect(statusCalls().every(path => path.endsWith('/second'))).toBe(true);
    expect(toasts.toast).not.toHaveBeenCalled();

    // The next try connects: the dialog closes, and the calendar ticked in it is turned on for the new mailbox.
    flows.third = { state: 'connected', account_id: 'm1' };
    fireEvent.click(signInButton(dialog));
    await waitFor(() => expect(toasts.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Microsoft mailbox connected' })));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(vi.mocked(api.post).mock.calls[2][1]).toMatchObject({ sync_mode: 'download', try_calendar_sync: true });
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/mail/accounts/m1/calendar', expect.objectContaining({ enabled: true })));
  });

  it('a browser leaves for Microsoft and, back on Mail, shows the result of its own sign-in only', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    vi.mocked(api.post).mockResolvedValueOnce(started('mine'));
    const first = mount();
    const dialog = open();
    chooseMicrosoft(dialog);
    await waitFor(() => expect(signInButton(dialog)).toBeEnabled());
    fireEvent.click(signInButton(dialog));
    await waitFor(() => expect(assign).toHaveBeenCalledWith(started('mine').data.url));
    expect(JSON.parse(sessionStorage.getItem(KEPT)!)).toMatchObject({ flow: 'mine', user: 'alex' });
    first.unmount();

    // Another person signs in to UniHub in this tab: the sign-in kept here is not theirs to ask about.
    flows.mine = { state: 'failed', code: 'cancelled', error: 'Sign-in was cancelled.' };
    const kept = sessionStorage.getItem(KEPT)!;
    session.user = { id: 'blair', permissions: [] };
    const other = mount();
    await waitFor(() => expect(sessionStorage.getItem(KEPT)).toBeNull());
    expect(statusCalls()).toEqual([]);
    expect(toasts.toast).not.toHaveBeenCalled();
    other.unmount();

    // The person who started it is told once, and the page keeps nothing of it.
    sessionStorage.setItem(KEPT, kept);
    session.user = { id: 'alex', permissions: [] };
    mount();
    await waitFor(() => expect(toasts.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Microsoft mailbox not connected', description: 'Sign-in was cancelled.' })));
    expect(sessionStorage.getItem(KEPT)).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a mailbox that waits says so and signs in again as its own address; its login is never sent with a save', async () => {
    const opened = inTheApp();
    vi.mocked(api.post).mockResolvedValueOnce(started('again'));
    mount(mailbox);
    const dialog = open('Edit account');
    expect(await within(dialog).findByText(/waits for you to sign in at Microsoft again\. Your mail is kept/)).toBeInTheDocument();
    expect(within(dialog).getByText('Sign in as alex@contoso.example: another account is refused. Microsoft\'s page opens in your phone\'s browser.')).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/^Password/)).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign in again' }));
    await waitFor(() => expect(opened()).toHaveLength(1));
    expect(api.post).toHaveBeenCalledWith('/mail/oauth/microsoft', { account_id: 'm1' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel sign-in' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    const [path, body] = vi.mocked(api.put).mock.calls[0];
    expect(path).toBe('/mail/accounts/m1');
    // As it goes over the wire: a field the server would refuse for this mailbox is not in it.
    for (const field of ['email_address', 'username', 'imap_host', 'smtp_host', 'encrypted_password', 'is_active']) expect(JSON.parse(JSON.stringify(body))).not.toHaveProperty(field);
  });

  it('an open dialog follows the account when the server marks it as waiting, and keeps what was typed', async () => {
    let listed = { ...mailbox, is_active: true };
    const answers = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (path: string, ...rest) => path === '/mail/accounts' ? { data: { accounts: [listed] } } : answers(path, ...rest));
    function Page() {
      const editor = useMailAccountEditor();
      const account = useMailAccounts().data?.[0];
      return <>
        {account && <button type="button" onClick={() => editor.startEdit(account)}>Edit account</button>}
        <MailAccountDialog editor={editor} trigger={<button type="button">Add account</button>} />
      </>;
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<QueryClientProvider client={client}><AuthContext.Provider value={{ ...session } as unknown as AuthContextType}><MemoryRouter><Page /></MemoryRouter></AuthContext.Provider></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit account' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Display Name'), { target: { value: 'Alex at work' } });
    expect(within(dialog).queryByText(/waits for you to sign in at Microsoft again/)).toBeNull();

    listed = { ...listed, is_active: false };
    await act(async () => { await client.invalidateQueries({ queryKey: ['mail-accounts'] }); });
    expect(await within(dialog).findByText(/waits for you to sign in at Microsoft again/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Display Name')).toHaveValue('Alex at work');
  });

  it('Back from Microsoft forgets the sign-in the tab left for', () => {
    mount();
    sessionStorage.setItem(KEPT, JSON.stringify({ flow: 'f1', calendar: false, user: 'alex' }));
    fireEvent(window, Object.assign(new Event('pageshow'), { persisted: true }));
    // A later visit would otherwise ask for a sign-in that ended long ago and show its refusal.
    expect(sessionStorage.getItem(KEPT)).toBeNull();
  });
});
