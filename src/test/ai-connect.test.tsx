import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionQueryProvider } from '@/components/SessionQueryProvider';
import AiAccessSettings from '@/components/settings/AiAccessSettings';
import { AuthContext, type AuthContextType, type User } from '@/contexts/auth-context';
import { connectReturnPath, connectReturnState } from '@/lib/ai-access-api';
import { api } from '@/lib/api';
import AiConnect from '@/pages/AiConnect';
import Auth from '@/pages/Auth';
import { policiesAnswer } from './helpers/data-safety';

// /ai/connect (AI access over MCP): what only the page holds. Someone who
// has to sign in first comes back to the same request, and an answer for
// one account never shows to the next. Settings › AI access, Change: what is
// sent when. The server's rules (limits, the password, the second factor)
// are proven in its own database tests.

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

const QUERY = '?response_type=code&client_id=3f2a91c4-0000-4000-8000-000000000001&redirect_uri=https%3A%2F%2Fassistant.example%2Fcallback&code_challenge=synthetic-challenge&code_challenge_method=S256&state=xyz%20123';
const ADA: User = { id: 'user-ada', email: 'ada@example.com', full_name: 'Ada Example', role: 'user', two_factor_enabled: true };
const BLAIR: User = { id: 'user-blair', email: 'blair@example.com', full_name: 'Blair Example', role: 'user', two_factor_enabled: true };
const answer = (name: string) => ({ data: {
  client: { id: '3f2a91c4-0000-4000-8000-000000000001', name, redirect_host: 'assistant.example' },
  ceilings: { mail: 'read_write', contacts: 'read', calendar: 'read', recordings: 'off' }, lifetimes: [7, 30, 90], default_days: 90, admin_available: false,
  deny_url: 'https://assistant.example/callback?error=access_denied',
} });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

// As App.tsx mounts it: the session's provider keyed by the account, around the router.
function App({ user }: { user: User | null }) {
  const auth = { user, session: user ? { authenticated: true } : null, loading: false, serverUnavailable: false, isOffline: false, signOut: vi.fn(), retrySession: vi.fn() } as unknown as AuthContextType;
  return (
    <AuthContext.Provider value={auth}>
      <SessionQueryProvider key={user?.id ?? 'signed-out'} privateSession={!!user}>
        <BrowserRouter>
          <Routes>
            <Route path="/auth" element={<Auth />} />
            <Route path="/ai/connect" element={<AiConnect />} />
            <Route path="/settings" element={<AiAccessSettings />} />
            <Route path="*" element={<p>The start page</p>} />
          </Routes>
        </BrowserRouter>
      </SessionQueryProvider>
    </AuthContext.Provider>
  );
}

const asked = () => vi.mocked(api.get).mock.calls.map(([path]) => path).filter(path => path.startsWith('/ai/authorize'));

beforeEach(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  window.history.replaceState(null, '', `/ai/connect${QUERY}`);
  vi.mocked(api.get).mockImplementation(async (path: string) => (path === '/policies/effective' ? policiesAnswer() : path.startsWith('/ai/authorize') ? answer('Synthetic assistant') : { data: {} }) as never);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('the Connect page of AI access', () => {
  it('sends someone who is not signed in to the sign-in page and brings them back with the whole request', { timeout: 20_000 }, async () => {
    const { rerender } = render(<App user={null} />);
    await waitFor(() => expect(window.location.pathname).toBe('/auth'));
    expect(asked()).toEqual([]);

    // Signing in mounts the app anew for the account; the request waits in this tab's history entry.
    rerender(<App user={ADA} />);
    expect(await screen.findByRole('heading', { name: 'Connect an AI app' }, { timeout: 10_000 })).toBeInTheDocument();
    expect(window.location.pathname + window.location.search).toBe(`/ai/connect${QUERY}`);
    expect(asked()).toEqual([`/ai/authorize${QUERY}`]);
    // The app chose its name: isolated, so it cannot turn the sentence around, with the address on a line of its own.
    expect(screen.getByText('Synthetic assistant').tagName).toBe('BDI');
    expect(screen.getByText('assistant.example')).toBeInTheDocument();
  });

  it('a refusal goes back to the app only when the person presses for it', { timeout: 20_000 }, async () => {
    const location = window.location, assign = vi.fn();
    vi.mocked(api.get).mockImplementation(async (path: string) => (path === '/policies/effective' ? policiesAnswer() : { status: 403, code: 'AI_CONNECTION_LIMIT', error: 'You have as many as allowed.',
      details: { return_url: 'https://assistant.example/callback?error=access_denied&state=xyz+123', redirect_host: 'assistant.example' } }) as never);
    render(<App user={ADA} />);
    const back = await screen.findByRole('button', { name: 'Back to the AI app at assistant.example' }, { timeout: 10_000 });
    Object.defineProperty(window, 'location', { configurable: true, value: { ...location, assign } });
    try {
      expect(assign).not.toHaveBeenCalled();
      fireEvent.click(back);
      expect(assign).toHaveBeenCalledExactlyOnceWith('https://assistant.example/callback?error=access_denied&state=xyz+123');
    } finally { Object.defineProperty(window, 'location', { configurable: true, value: location }); }
  });

  it('keeps the way back for ten minutes and for the Connect page only', () => {
    const state = connectReturnState(QUERY, 1_000);
    expect(connectReturnPath(state, 1_000 + 9 * 60_000)).toBe(`/ai/connect${QUERY}`);
    expect(connectReturnPath(state, 1_000 + 11 * 60_000)).toBeNull();
    expect(connectReturnPath({ aiConnect: { search: '//elsewhere.example/', at: 1_000 } }, 2_000)).toBe('/ai/connect');
    expect(connectReturnPath(null)).toBeNull();
  });

  it('a sign-in without a waiting request opens the start page', async () => {
    window.history.replaceState(null, '', '/auth');
    render(<App user={ADA} />);
    expect(await screen.findByText('The start page')).toBeInTheDocument();
  });

  it('an answer for the account before never shows to the next one', { timeout: 20_000 }, async () => {
    const forAda = deferred<unknown>();
    vi.mocked(api.get).mockImplementation(async (path: string) => (path === '/policies/effective' ? policiesAnswer() : forAda.promise) as never);
    const { rerender } = render(<App user={ADA} />);
    await waitFor(() => expect(asked()).toHaveLength(1));

    vi.mocked(api.get).mockImplementation(async (path: string) => (path === '/policies/effective' ? policiesAnswer() : answer('Assistant asked as Blair')) as never);
    rerender(<App user={BLAIR} />);
    expect(await screen.findByText('Assistant asked as Blair', {}, { timeout: 10_000 })).toBeInTheDocument();
    await act(async () => { forAda.resolve(answer('Assistant asked as Ada')); });
    expect(screen.queryByText(/Assistant asked as Ada/)).not.toBeInTheDocument();
    expect(screen.getByText('Blair Example (blair@example.com)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Connect' })).toBeDisabled();
  });
});

describe('Settings › AI access, a connection a rule blocks', () => {
  const connection = { id: '7c1d2e3f-0000-4000-8000-000000000002', client_name: 'Synthetic assistant', redirect_host: 'assistant.example', kind: 'personal',
    levels: { mail: 'read_write', contacts: 'read_write', calendar: 'read' }, created_at: '2026-06-01T09:00:00.000Z', expires_at: '2026-08-30T09:00:00.000Z', last_used_at: null };
  const off = { value: 'off' as const, reason: '' }, on = { value: 'on' as const, allowed: true, reason: '' };
  const open = { mail: 'read_write', contacts: 'read_write', calendar: 'read_write', recordings: 'read_write' };
  it.each([
    ['AI access off', {}, connection, open, 'Blocked now: your administrator has turned AI access off.'],
    ['some kinds of data', { 'ai.access': on }, connection, { ...open, mail: 'off', contacts: 'read', recordings: 'off' },
      'Blocked now: Mail. Your administrator\'s rules do not allow it, or the page is turned off. Your administrator\'s rules allow only reading now: Contacts.'],
    ['the administration tools', { 'ai.access': on, 'ai.admin': off }, { ...connection, kind: 'admin', levels: {} }, open, 'Blocked now: your administrator does not allow AI apps to use the administration tools.'],
  ])('says so: %s', { timeout: 20_000 }, async (_name, rules, row, ceilings, text) => {
    window.history.replaceState(null, '', '/settings');
    vi.mocked(api.get).mockImplementation(async (asked: string) => (asked === '/policies/effective' ? policiesAnswer(rules) : { data: { connections: [row], ceilings } }) as never);
    render(<App user={ADA} />);
    expect(await screen.findByText(text, {}, { timeout: 10_000 })).toBeInTheDocument();
  });
});

describe('Settings › AI access, Change', () => {
  it('sends less at once, and more only with the password and a code', { timeout: 20_000 }, async () => {
    const connection = { id: '7c1d2e3f-0000-4000-8000-000000000002', client_name: 'Synthetic assistant', redirect_host: 'assistant.example', kind: 'personal',
      levels: { mail: 'read_write', contacts: 'read' }, created_at: '2026-06-01T09:00:00.000Z', expires_at: '2026-08-30T09:00:00.000Z', last_used_at: null };
    const path = `/ai/connections/${connection.id}`;
    window.history.replaceState(null, '', '/settings');
    vi.mocked(api.get).mockImplementation(async (asked: string) => (asked === '/policies/effective' ? policiesAnswer()
      : { data: { connections: [connection], ceilings: { mail: 'read_write', contacts: 'read_write', calendar: 'read', recordings: 'off' } } }) as never);
    vi.mocked(api.put).mockImplementation(async (_path: string, body: unknown) => ({ data: { levels: { ...connection.levels, ...(body as { levels: object }).levels } } }) as never);
    render(<App user={ADA} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Change Synthetic assistant' }, { timeout: 10_000 }));
    const dialog = screen.getByRole('dialog');
    const level = (module: string, name: string) => within(within(dialog).getByRole('radiogroup', { name: module })).getByRole('radio', { name });
    expect(level('Calendar and ToDo', 'Read and write')).toBeDisabled();

    // More waits: nothing is sent, the password and a code are asked for.
    fireEvent.click(level('Contacts', 'Read and write'));
    expect(within(dialog).getByLabelText('Password')).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();

    // Less goes at once, that module alone; the waiting choice stays.
    fireEvent.click(level('Mail', 'Read'));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith(path, { levels: { mail: 'read' }, current_password: undefined, code: undefined }));
    await within(dialog).findByText(/^Saved\./);
    expect(level('Contacts', 'Read and write')).toBeChecked();

    fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'a-synthetic-password' } });
    fireEvent.change(within(dialog).getByLabelText('Authentication code'), { target: { value: '123456' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.put).toHaveBeenLastCalledWith(path, { levels: { contacts: 'read_write' }, current_password: 'a-synthetic-password', code: '123456' }));
  });
});
