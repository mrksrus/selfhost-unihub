import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MailPage from '@/pages/MailPage';
import { api } from '@/lib/api';
import { invalidateChangedMail, mailQueryKeys, type Email } from '@/lib/mail-api';
import { useMailUnreadCounts } from '@/hooks/use-mail-queries';
import { closeMailPeek, openMailPeek } from '@/lib/mail-peek';
import { setOfflineMode } from '@/lib/offline';
import { AuthContext, type AuthContextType } from '@/contexts/auth-context';
import { MailPeek } from '@/components/mail/MailPeek';
import { Toaster } from '@/components/ui/toaster';
import { SessionScopeContext } from '@/lib/session-scope';
import { applyMailPageWaitBudget, MAIL_PAGE_TEST_TIMEOUT } from '@/test/helpers/mail-page-budget';
import { userSettingsAnswer } from './settings-fixtures';

// The Mail page asks which modules are on (Add task needs Calendar and ToDo).
vi.mock('@/contexts/useAuth', async original => ({ ...await original<object>(), useAuth: () => ({ user: { id: 'owner' } }) }));
vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
    getBlob: vi.fn(),
  },
}));

const account = {
  id: 'account-1',
  email_address: 'sender@example.test',
  display_name: 'Sender',
  provider: 'custom',
  is_active: true,
  last_synced_at: null,
};

const folders = [
  { id: 'f-inbox', slug: 'inbox', display_name: 'Inbox', is_system: true, position: 10, total_count: 1, unread_count: 1 },
  { id: 'f-sent', slug: 'sent', display_name: 'Sent', is_system: true, position: 20, total_count: 0, unread_count: 0 },
  { id: 'f-drafts', slug: 'drafts', display_name: 'Drafts', is_system: true, position: 30, total_count: 1, unread_count: 0 },
  { id: 'f-trash', slug: 'trash', display_name: 'Trash', is_system: true, position: 40, total_count: 0, unread_count: 0 },
];

const inboxEmail: Email = {
  id: 'email-1',
  mail_account_id: 'account-1',
  subject: 'Inbox subject',
  from_address: 'reader@example.test',
  from_name: 'Reader',
  to_addresses: ['sender@example.test'],
  body_text: 'Inbox body',
  body_html: null,
  folder: 'inbox',
  is_read: false,
  is_starred: false,
  is_draft: false,
  received_at: '2026-06-16T10:00:00.000Z',
  has_attachments: false,
};

const draftEmail: Email = {
  id: 'draft-1',
  mail_account_id: 'account-1',
  subject: 'Draft subject',
  from_address: 'sender@example.test',
  from_name: 'Sender',
  to_addresses: ['reader@example.test'],
  body_text: 'Draft body',
  body_html: '<p>Draft body</p>',
  folder: 'drafts',
  is_read: true,
  is_starred: false,
  is_draft: true,
  received_at: '2026-06-16T11:00:00.000Z',
  has_attachments: false,
  attachments: [],
};

// A draft written in another client that quoted a hostile message; the provider's Drafts folder brings it here.
const hostileDraft: Email = {
  ...draftEmail,
  id: 'draft-2',
  subject: 'Quoted draft subject',
  body_text: 'Quoted offer',
  body_html: '<p>Quoted <b>offer</b></p><img src="x" onerror="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)">terms</a>',
};

const peekEmail: Email = { ...inboxEmail, id: 'email-2', subject: 'Peek subject', body_text: 'Peek body', is_read: true };

function setupApi(emails = [inboxEmail], accountPatch: Record<string, unknown> = {}) {
  vi.mocked(api.get).mockImplementation(async (endpoint: string) => {
    if (endpoint === '/mail/accounts') return { data: { accounts: [{ ...account, ...accountPatch }] } };
    if (endpoint.startsWith('/contacts')) return { data: { contacts: [] } };
    if (endpoint === '/mail/folders') return { data: { folders } };
    if (endpoint.startsWith('/mail/unread-counts')) return { data: { unreadByFolder: { inbox: 1 }, unreadByFolderAccount: {} } };
    if (endpoint.startsWith('/mail/emails/draft-1')) return { data: { email: draftEmail } };
    if (endpoint.startsWith('/mail/emails/draft-2')) return { data: { email: hostileDraft } };
    if (endpoint.startsWith('/mail/emails/email-2')) return { data: { email: peekEmail } };
    if (endpoint.startsWith('/mail/emails/email-1')) return { data: { email: inboxEmail } };
    if (endpoint.startsWith('/mail/emails?')) {
      return {
        data: {
          emails,
          pagination: { total: emails.length, limit: 50, offset: 0, page: 1, totalPages: 1 },
        },
      };
    }
    return { data: {} };
  });
  vi.mocked(api.post).mockResolvedValue({ data: { draft: { ...draftEmail, id: 'draft-auto', subject: 'Long draft' } } });
  vi.mocked(api.put).mockResolvedValue({ data: {} });
  vi.mocked(api.delete).mockResolvedValue({ data: { deleted: true } });
}

function renderMailPage(emails: Email[] = [inboxEmail], initialEntry = '/mail', accountPatch: Record<string, unknown> = {}) {
  setupApi(emails, accountPatch);
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <MailPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

/** The Mail page with the app layout's email peek beside it, sharing one query cache. */
function renderMailPageWithPeek(emails: Email[]) {
  setupApi(emails);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const auth = { user: { id: 'owner', email: 'owner@example.test' }, session: { authenticated: true } } as unknown as AuthContextType;
  render(
    <AuthContext.Provider value={auth}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/mail']}><MailPage /><MailPeek /></MemoryRouter>
      </QueryClientProvider>
    </AuthContext.Provider>
  );
  return queryClient;
}

function getComposeEditor() {
  return screen.getAllByRole('textbox').find(element => element.getAttribute('aria-multiline') === 'true');
}

applyMailPageWaitBudget();

describe('MailPage UI regressions', { timeout: MAIL_PAGE_TEST_TIMEOUT }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    setOfflineMode(false);
  });
  afterEach(() => { cleanup(); closeMailPeek(); });

  it('opens notification mail outside the visible list without marking saved offline mail read', async () => {
    setOfflineMode(true);
    renderMailPage([], '/mail?email=email-1');
    expect(await screen.findByText('Inbox body')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/mail/emails/email-1', expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(api.put).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  });

  // B-25: "Open in Mail" from a task's email. React Router applies the URL
  // change as a transition, so the page renders again with the link still in it
  // before the parameter is gone; the link must open the message only once.
  it('asks for the unread counts once when the navigation count already has them', async () => {
    setupApi();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const NavigationCount = () => { useMailUnreadCounts('all'); return null; };
    const counts = () => vi.mocked(api.get).mock.calls.filter(([endpoint]) => endpoint.startsWith('/mail/unread-counts')).length;
    const page = (withMail: boolean) => (
      <QueryClientProvider client={queryClient}><MemoryRouter initialEntries={['/mail']}><NavigationCount />{withMail && <MailPage />}</MemoryRouter></QueryClientProvider>
    );
    const { rerender } = render(page(false));
    await waitFor(() => expect(counts()).toBe(1));
    rerender(page(true));
    expect(await screen.findByText('Inbox subject')).toBeInTheDocument();
    expect(counts()).toBe(1);
  });

  it('asks for the remembered view’s list with the accounts; a remembered account that is gone becomes all accounts, and its late list never shows', async () => {
    localStorage.setItem('mail_last_selected_account', 'gone-account');
    setupApi();
    const answer = vi.mocked(api.get).getMockImplementation()!;
    let accountsArrive!: () => void;
    let goneListArrives!: () => void;
    const accounts = new Promise<void>(resolve => { accountsArrive = resolve; });
    const goneList = new Promise<void>(resolve => { goneListArrives = resolve; });
    vi.mocked(api.get).mockImplementation(async (endpoint: string, options) => {
      if (endpoint === '/mail/accounts') await accounts;
      if (endpoint.includes('account_id=gone-account')) {
        await goneList;
        return { data: { emails: [{ ...inboxEmail, id: 'late', subject: 'Late subject' }], pagination: { total: 1, limit: 50, offset: 0, page: 1, totalPages: 1 } } };
      }
      return answer(endpoint, options);
    });
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={['/mail']}><MailPage /></MemoryRouter></QueryClientProvider>);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith(expect.stringContaining('account_id=gone-account'), expect.anything()));
    expect(screen.getAllByText('Loading mail…').length).toBeGreaterThan(0);
    expect(screen.queryByText('No mail account yet')).not.toBeInTheDocument();
    act(() => accountsArrive());
    expect(await screen.findByText('Inbox subject')).toBeInTheDocument();
    act(() => goneListArrives());
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(screen.queryByText('Late subject')).not.toBeInTheDocument();
    expect(localStorage.getItem('mail_last_selected_account')).toBe('all');
  });

  it('opens a linked unread message once, marks it read and finishes loading', async () => {
    renderMailPage([inboxEmail], '/mail?email=email-1');
    expect(await screen.findByText('Inbox body')).toBeInTheDocument();
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/mail/emails/email-1/read', { is_read: true }, expect.any(Object)));
    await new Promise(resolve => setTimeout(resolve, 50));
    const opened = vi.mocked(api.get).mock.calls.filter(([endpoint]) => endpoint === '/mail/emails/email-1');
    expect(opened).toHaveLength(1);
    expect(api.put).not.toHaveBeenCalledWith('/mail/emails/email-1/read', { is_read: false }, expect.anything());
    expect(screen.queryByText('Loading email…')).not.toBeInTheDocument();
  });

  it('moves the focus into an opened message, and Back gives it to the message\'s row again', async () => {
    renderMailPage([inboxEmail]);
    const row = (await screen.findByText('Inbox subject')).closest('button')!;
    row.focus();
    fireEvent.click(row);
    await waitFor(() => expect(screen.getByRole('region', { name: 'Open message' })).toHaveFocus());
    fireEvent.click(await screen.findByRole('button', { name: /^Back to / }));
    await waitFor(() => expect(row).toHaveFocus());
  });

  it('says that UniHub could not fetch a message instead of showing it empty, and a reply does not wait for it', async () => {
    const refused: Email = { ...inboxEmail, id: 'email-3', subject: '(Loading message)', body_text: null, body_html: null, is_read: true, content_state: 'deferred', import_complete: 0 };
    renderMailPageWithPeek([refused]);
    const answer = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (endpoint: string, options?: unknown) => endpoint === '/mail/emails/email-3' ? { data: { email: refused } } : answer(endpoint, options as never));
    fireEvent.click(await screen.findByText('(Loading message)'));
    expect(await screen.findByText(/it is too large, or it cannot be read/)).toBeInTheDocument();
    expect(screen.queryAllByText('(No content)').filter(element => !element.closest('li'))).toEqual([]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Reply' })[0]);
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Open it in another mail program.');
    expect(screen.getByRole('alertdialog')).not.toHaveTextContent('goes on by itself');
  });

  it('shows a message whose content is still downloading as loading, and in full once a mail change brings it', async () => {
    let downloaded = false;
    const queued: Email = { ...inboxEmail, id: 'email-3', subject: '(Loading message)', body_text: null, body_html: null, is_read: true, content_state: 'queued', import_complete: 0 };
    const queryClient = renderMailPageWithPeek([queued]);
    const answer = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (endpoint: string, options?: unknown) => endpoint === '/mail/emails/email-3'
      ? { data: { email: downloaded ? { ...queued, subject: 'Arrived subject', body_text: 'Arrived body', content_state: 'complete', import_complete: 1 } : queued } }
      : answer(endpoint, options as never));
    fireEvent.click(await screen.findByText('(Loading message)'));
    expect(await screen.findByText('Loading email…')).toBeInTheDocument();
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(screen.getByText('Loading email…')).toBeInTheDocument();
    // The list row keeps its own preview line; the reader shows no empty message.
    expect(screen.queryAllByText('(No content)').filter(element => !element.closest('li'))).toEqual([]);

    downloaded = true;
    await act(async () => { await invalidateChangedMail(queryClient, new Set(['account-1']), false); });
    expect(await screen.findByText('Arrived body')).toBeInTheDocument();
    expect(screen.queryByText('Loading email…')).not.toBeInTheDocument();
  });

  it('opens the sync panel when arriving from the attention tray', async () => {
    renderMailPage([inboxEmail], '/mail?review=sync');
    expect(await screen.findByRole('dialog', { name: 'Mail sync' })).toBeInTheDocument();
  });

  it('shows a save/discard prompt when closing a dirty compose', async () => {
    renderMailPage();

    fireEvent.click(await screen.findByRole('button', { name: /compose/i }));
    fireEvent.change(await screen.findByLabelText('Subject'), { target: { value: 'Long draft' } });
    const editor = getComposeEditor();
    expect(editor).toBeTruthy();
    editor!.innerHTML = '<p>Long message body</p>';
    fireEvent.input(editor!);

    fireEvent.click(screen.getByRole('button', { name: /^cancel$/i }));

    expect(await screen.findByText('Save this draft?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /keep editing/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /discard/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /save draft/i })).toBeInTheDocument();
  });

  it('keeps Starred available as a virtual flag view when no Starred mailbox exists', async () => {
    renderMailPage([inboxEmail]);

    fireEvent.click(await screen.findByRole('button', { name: /starred/i }));

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith(expect.stringContaining('folder=starred'), expect.objectContaining({ signal: expect.any(AbortSignal) }));
    });
  });

  it('opens draft rows in compose instead of the reader', async () => {
    renderMailPage([draftEmail]);

    // A draft's row names whom it goes to; its sender is always the person.
    expect((await screen.findByText('Draft subject')).closest('button')).toHaveTextContent('To: reader@example.test');
    fireEvent.click(await screen.findByText('Draft subject'));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByLabelText('Subject')).toHaveValue('Draft subject');
    expect(screen.getByText(/draft saved/i)).toBeInTheDocument();
  });

  it('opens a stored draft with inert content in the editor', async () => {
    renderMailPage([hostileDraft]);

    fireEvent.click(await screen.findByText('Quoted draft subject'));
    await screen.findByRole('dialog');
    const editor = getComposeEditor();
    expect(editor).toBeDefined();
    await waitFor(() => expect(editor).toHaveTextContent('Quoted offer'));
    expect(editor!.querySelector('b')).toHaveTextContent('offer');
    expect(editor!.querySelector('[onerror], script, a[href^="javascript:"]')).toBeNull();
    expect(editor!.innerHTML).not.toMatch(/onerror|<script|javascript:/i);
  });

  it('keeps the fold of More folders on the device', async () => {
    const mount = () => {
      setupApi();
      const answer = vi.mocked(api.get).getMockImplementation()!;
      vi.mocked(api.get).mockImplementation(async (endpoint: string) => endpoint === '/mail/folders'
        ? { data: { folders: [...folders, { id: 'f-receipts', slug: 'receipts', display_name: 'Receipts', mail_account_id: 'account-1', is_system: false, position: 50, total_count: 0, unread_count: 0 }] } }
        : answer(endpoint));
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(<QueryClientProvider client={queryClient}><MemoryRouter initialEntries={['/mail']}><MailPage /></MemoryRouter></QueryClientProvider>);
    };
    mount();
    const fold = await screen.findByRole('button', { name: /More folders/ });
    expect(fold).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /^Receipts/ })).toBeInTheDocument();
    fireEvent.click(fold);
    expect(screen.queryByRole('button', { name: /^Receipts/ })).not.toBeInTheDocument();
    cleanup();

    mount();
    expect(await screen.findByRole('button', { name: /More folders/ })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: /^Receipts/ })).not.toBeInTheDocument();
  });

  it('marks a message read and loads it while an email peek is cached', async () => {
    const queryClient = renderMailPageWithPeek([inboxEmail, peekEmail]);
    await screen.findByText('Inbox subject');
    act(() => openMailPeek('email-2'));
    const peek = await screen.findByRole('dialog', { name: 'Email' });
    await within(peek).findByText('Peek body');
    act(() => closeMailPeek());
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Email' })).not.toBeInTheDocument());
    expect(queryClient.getQueryData(mailQueryKeys.detail('email-2'))).toMatchObject({ id: 'email-2' });

    fireEvent.click(screen.getByText('Inbox subject'));
    expect(await screen.findByText('Inbox body')).toBeInTheDocument();
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/mail/emails/email-1/read', { is_read: true }, expect.any(Object)));
    // The peek's cached message is left alone by the list patch.
    expect(queryClient.getQueryData(mailQueryKeys.detail('email-2'))).toMatchObject({ id: 'email-2', is_read: true });
  });
});

describe('moving mail by dragging it onto a folder', { timeout: MAIL_PAGE_TEST_TIMEOUT }, () => {
  const second: Email = { ...inboxEmail, id: 'email-3', subject: 'Second subject', is_read: true };
  // The rows stand right of the folders; each folder is a 40 px line of the sidebar.
  const measured = () => {
    const original = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      const element = this as Element;
      const nav = element.closest('nav[aria-label="Mail folders"]');
      const row = element.closest('li');
      const index = nav ? Array.from(nav.querySelectorAll('button')).findIndex(button => element.contains(button)) : row?.parentElement ? Array.from(row.parentElement.children).indexOf(row) : -1;
      const [left, width, height] = nav ? [0, 250, 40] : [300, 600, 80];
      const top = Math.max(0, index) * height;
      return { x: left, y: top, top, left, width, height: index < 0 ? 0 : height, right: left + width, bottom: top + height, toJSON() { return this; } } as DOMRect;
    };
    return () => { Element.prototype.getBoundingClientRect = original; };
  };
  const folderAt = (name: string) => {
    const buttons = Array.from(screen.getByRole('navigation', { name: 'Mail folders' }).querySelectorAll('button'));
    return { x: 100, y: buttons.findIndex(button => button.textContent?.startsWith(name)) * 40 + 20 };
  };
  // The pill under the pointer also names the message: the row is the one in the list.
  const drag = (subject: string, to: { x: number; y: number }) => {
    const row = within(screen.getByRole('list', { name: /^Inbox,/ })).getByText(subject);
    fireEvent.mouseDown(row, { clientX: 500, clientY: 30, button: 0 });
    fireEvent.mouseMove(document, { clientX: 500, clientY: 36 });
    fireEvent.mouseMove(document, { clientX: to.x, clientY: to.y });
    fireEvent.mouseUp(document, { clientX: to.x, clientY: to.y });
  };
  const moves = () => vi.mocked(api.post).mock.calls.filter(call => call[0] === '/mail/emails/bulk-move').map(call => call[1]);
  beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); setOfflineMode(false); });
  afterEach(() => { cleanup(); });

  it('moves the row itself or every ticked row, only onto folders Move offers, and Undo on a Sync account moves it back', async () => {
    const restore = measured();
    try {
      renderMailPage([inboxEmail, second], '/mail', { sync_mode: 'sync' });
      render(<Toaster />);
      vi.mocked(api.post).mockResolvedValue({ data: { sync_pending: true } });
      await screen.findByText('Second subject');
      // The open folder and the views that are no folder take nothing.
      for (const name of ['Inbox', 'Snoozed', 'Starred']) { drag('Inbox subject', folderAt(name)); await act(async () => {}); }
      expect(moves()).toEqual([]);

      drag('Inbox subject', folderAt('Sent'));
      await waitFor(() => expect(moves()).toEqual([{ email_ids: ['email-1'], folder: 'sent', account_id: undefined }]));
      expect(await screen.findByText('Moved to Sent')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
      await waitFor(() => expect(moves().at(-1)).toEqual({ email_ids: ['email-1'], folder: 'inbox', account_id: undefined }));
      // The server has not moved it back yet: the notice does not say it has.
      expect(await screen.findByText('Moving back')).toBeInTheDocument();
      expect(screen.getByText('Waiting for the server')).toBeInTheDocument();
    } finally { restore(); }
  });

  it('offers no Undo for a message moved out of Trash, as Trash is never a way back', async () => {
    const restore = measured();
    try {
      renderMailPage([inboxEmail, { ...second, folder: 'trash' }]);
      render(<Toaster />);
      vi.mocked(api.post).mockResolvedValue({ data: { sync_pending: false } });
      await screen.findByText('Second subject');
      drag('Second subject', folderAt('Sent'));
      await waitFor(() => expect(moves()).toEqual([{ email_ids: ['email-3'], folder: 'sent', account_id: undefined }]));
      expect(await screen.findByText('Moved to Sent')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    } finally { restore(); }
  });

  it('carries every ticked message, and shows no notice of an answer that arrives after the account changed', async () => {
    const restore = measured();
    try {
      const scope = { ended: false };
      setupApi([inboxEmail, second]);
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
      const page = render(
        <SessionScopeContext.Provider value={scope}>
          <QueryClientProvider client={queryClient}><MemoryRouter initialEntries={['/mail']}><MailPage /></MemoryRouter></QueryClientProvider>
        </SessionScopeContext.Provider>,
      );
      render(<Toaster />);
      const answer = deferred<{ data: { sync_pending: boolean } }>();
      vi.mocked(api.post).mockReturnValueOnce(answer.promise as never);
      await screen.findByText('Second subject');
      fireEvent.click(screen.getByRole('button', { name: 'Select Inbox subject' }));
      fireEvent.click(screen.getByRole('button', { name: 'Select Second subject' }));
      drag('Second subject', folderAt('Trash'));
      await waitFor(() => expect(api.post).toHaveBeenCalledWith('/mail/emails/bulk-delete', { email_ids: ['email-1', 'email-3'] }, expect.any(Object)));
      // Signed out and in as someone else before the answer: nothing of it, and no Undo, shows.
      scope.ended = true;
      page.unmount();
      await act(async () => { answer.resolve({ data: { sync_pending: false } }); });
      expect(screen.queryByText(/Moved 2 messages to Trash/)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    } finally { restore(); }
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

describe('a message row\'s own buttons, and Move on a phone', { timeout: MAIL_PAGE_TEST_TIMEOUT }, () => {
  const second: Email = { ...inboxEmail, id: 'email-3', subject: 'Second subject', is_read: true };
  const posted = (path: string) => vi.mocked(api.post).mock.calls.filter(call => call[0] === path).map(call => call[1]);
  beforeEach(() => {
    vi.clearAllMocks(); localStorage.clear(); setOfflineMode(false);
    // The sheet's list measures and scrolls itself; jsdom has neither.
    Element.prototype.scrollIntoView ??= () => {};
    globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  });
  afterEach(() => { cleanup(); });

  it('does from the row what the toolbar does for a ticked message: read or unread, a move, a delete; a draft asks first and Trash offers no delete', async () => {
    renderMailPage([inboxEmail, second, { ...draftEmail, folder: 'inbox' }, { ...second, id: 'email-4', subject: 'Binned subject', folder: 'trash' }]);
    vi.mocked(api.post).mockResolvedValue({ data: { sync_pending: false } });
    fireEvent.click(await screen.findByRole('button', { name: 'Mark Inbox subject as read' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith(expect.stringContaining('/mail/emails/email-1/read'), expect.objectContaining({ is_read: true }), expect.anything()));
    expect(screen.getByRole('button', { name: 'Mark Second subject as unread' })).toBeInTheDocument();

    fireEvent.pointerDown(screen.getByRole('button', { name: 'Move Second subject' }), { button: 0, ctrlKey: false });
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Move to Sent' }));
    await waitFor(() => expect(posted('/mail/emails/bulk-move')).toEqual([{ email_ids: ['email-3'], folder: 'sent', account_id: undefined }]));

    fireEvent.click(screen.getByRole('button', { name: 'Delete Inbox subject' }));
    await waitFor(() => expect(posted('/mail/emails/bulk-delete')).toEqual([{ email_ids: ['email-1'] }]));
    expect(screen.queryByRole('button', { name: 'Delete Binned subject' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Delete draft Draft subject' }));
    expect(await screen.findByRole('alertdialog', { name: /Delete draft/ })).toBeInTheDocument();
    expect(api.delete).not.toHaveBeenCalled();
  });

  it('swipes one row on a phone: the band names what will happen to that message, Trash has no delete to swipe, a draft is asked about, and ticked rows do not swipe', async () => {
    const matchMedia = window.matchMedia;
    const box = Element.prototype.getBoundingClientRect;
    window.matchMedia = ((query: string) => ({ ...matchMedia(query), matches: query === '(max-width: 767px)' })) as typeof window.matchMedia;
    Element.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, width: 300, height: 72, right: 300, bottom: 72, toJSON() { return this; } }) as DOMRect;
    try {
      renderMailPage([inboxEmail, second, { ...draftEmail, folder: 'inbox' }, { ...second, id: 'email-4', subject: 'Binned subject', folder: 'trash' }]);
      vi.mocked(api.post).mockResolvedValue({ data: { sync_pending: false } });
      const swipe = (subject: string, by: number, letGo = true) => {
        const row = screen.getByText(subject);
        fireEvent.pointerDown(row, { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 150 });
        for (const part of [0.5, 1]) fireEvent.pointerMove(row, { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 150 + by * part });
        const band = row.closest('li')!.querySelector('span.inset-0')?.textContent ?? null;
        if (letGo) fireEvent.pointerUp(row, { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 150 + by });
        return band;
      };
      await screen.findByText('Second subject');
      // To the left: read or unread, by what the message is now.
      expect(swipe('Second subject', -120)).toBe('Unread');
      await waitFor(() => expect(api.put).toHaveBeenCalledWith(expect.stringContaining('/mail/emails/email-3/read'), expect.objectContaining({ is_read: false }), expect.anything()));
      expect(swipe('Inbox subject', -120, false)).toBe('Read');
      // The browser takes the touch for scrolling: the row returns and nothing is marked.
      fireEvent.pointerCancel(screen.getByText('Inbox subject'), { pointerId: 1, pointerType: 'touch' });
      await waitFor(() => expect(document.querySelector('li span.inset-0')).toBeNull());
      expect(api.put).toHaveBeenCalledTimes(1);

      // To the right: delete. Not for what is in Trash already; a draft keeps its question.
      expect(swipe('Binned subject', 120)).toBeNull();
      expect(swipe('Draft subject', 120)).toBe('Delete');
      expect(await screen.findByRole('alertdialog', { name: /Delete draft/ })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(posted('/mail/emails/bulk-delete')).toEqual([]);
      expect(api.delete).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: 'Select Second subject' }));
      expect(swipe('Inbox subject', 120)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Select Second subject' }));
      expect(swipe('Inbox subject', 120)).toBe('Delete');
      await waitFor(() => expect(posted('/mail/emails/bulk-delete')).toEqual([{ email_ids: ['email-1'] }]));
    } finally { window.matchMedia = matchMedia; Element.prototype.getBoundingClientRect = box; }
  });

  it('offers Add task in the row menu, the reader and a swipe set to it only while Calendar and ToDo are on', async () => {
    const matchMedia = window.matchMedia;
    const box = Element.prototype.getBoundingClientRect;
    window.matchMedia = ((query: string) => ({ ...matchMedia(query), matches: query === '(max-width: 767px)' })) as typeof window.matchMedia;
    Element.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, width: 300, height: 72, right: 300, bottom: 72, toJSON() { return this; } }) as DOMRect;
    try {
      for (const on of [true, false]) {
        setupApi([inboxEmail]);
        const answer = vi.mocked(api.get).getMockImplementation()!;
        vi.mocked(api.get).mockImplementation(async (path: string, ...rest) => path === '/settings/values' ? userSettingsAnswer({ mail_swipe_right: 'task' }) as never : answer(path, ...rest));
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
        queryClient.setQueryData(['modules'], [{ id: 'calendar', label: 'Calendar', visible: true, enabled: on, background: false }]);
        render(<QueryClientProvider client={queryClient}><MemoryRouter initialEntries={['/mail']}><MailPage /></MemoryRouter></QueryClientProvider>);
        const row = await screen.findByText('Inbox subject');
        fireEvent.contextMenu(row, { clientX: 20, clientY: 20 });
        expect(await screen.findByRole('button', { name: 'Star' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Add task' }) !== null).toBe(on);
        fireEvent.keyDown(document, { key: 'Escape' });
        // A swipe stored as Add task does nothing while the module is off.
        await waitFor(() => expect(vi.mocked(api.get).mock.calls.some(([path]) => path === '/settings/values')).toBe(true));
        fireEvent.pointerDown(row, { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 150 });
        fireEvent.pointerMove(row, { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 270 });
        await waitFor(() => expect(row.closest('li')!.querySelector('span.inset-0')?.textContent ?? null).toBe(on ? 'Add task' : null));
        fireEvent.pointerCancel(row, { pointerId: 1, pointerType: 'touch' });
        fireEvent.click(row);
        expect(await screen.findByText('Inbox body')).toBeInTheDocument();
        expect(screen.queryAllByRole('button', { name: 'Add task' }).length > 0).toBe(on);
        cleanup();
        vi.clearAllMocks();
      }
    } finally { window.matchMedia = matchMedia; Element.prototype.getBoundingClientRect = box; }
  });

  it('moves the ticked messages through a sheet on a phone: the open folder is marked, Snooze is for one message, Trash deletes with its Undo', async () => {
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({ ...matchMedia(query), matches: query === '(max-width: 767px)' })) as typeof window.matchMedia;
    try {
      renderMailPage([inboxEmail, second]);
      vi.mocked(api.post).mockResolvedValue({ data: { sync_pending: false } });
      fireEvent.click(await screen.findByRole('button', { name: 'Select Inbox subject' }));
      fireEvent.click(screen.getByRole('button', { name: 'Move selected' }));
      let sheet = await screen.findByRole('dialog', { name: 'Move to' });
      expect(sheet).toHaveTextContent('Inbox subject · Sender');
      expect(within(sheet).getByRole('option', { name: /Inbox.*It is here/ })).toHaveAttribute('aria-disabled', 'true');
      expect(within(sheet).getByRole('option', { name: 'Snooze until…' })).toBeInTheDocument();
      fireEvent.click(within(sheet).getByRole('option', { name: 'Sent' }));
      await waitFor(() => expect(posted('/mail/emails/bulk-move')).toEqual([{ email_ids: ['email-1'], folder: 'sent', account_id: undefined }]));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Move to' })).toBeNull());

      fireEvent.click(await screen.findByRole('button', { name: 'Select Inbox subject' }));
      fireEvent.click(screen.getByRole('button', { name: 'Select Second subject' }));
      fireEvent.click(screen.getByRole('button', { name: 'Move selected' }));
      sheet = await screen.findByRole('dialog', { name: 'Move to' });
      expect(sheet).toHaveTextContent('2 messages');
      expect(within(sheet).queryByRole('option', { name: 'Snooze until…' })).toBeNull();
      fireEvent.click(within(sheet).getByRole('option', { name: 'Trash' }));
      await waitFor(() => expect(posted('/mail/emails/bulk-delete')).toEqual([{ email_ids: ['email-1', 'email-3'] }]));
    } finally { window.matchMedia = matchMedia; }
  });
});
