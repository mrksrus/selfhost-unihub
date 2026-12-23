import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionQueryProvider } from '@/components/SessionQueryProvider';
import { AuthContext, type AuthContextType, type User } from '@/contexts/auth-context';
import { connectReturnPath, connectReturnState } from '@/lib/ai-access-api';
import { api } from '@/lib/api';
import AiConnect from '@/pages/AiConnect';
import Auth from '@/pages/Auth';
import { policiesAnswer } from './helpers/data-safety';

// /ai/connect (AI access over MCP): what only the page holds. Someone who
// has to sign in first comes back to the same request, and an answer for
// one account never shows to the next. The server's rules (limits, the
// password, the second factor) are proven in its own database tests.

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
    expect(screen.getByText(/calls itself Synthetic assistant \(assistant\.example\)/)).toBeInTheDocument();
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
    expect(await screen.findByText(/calls itself Assistant asked as Blair/, {}, { timeout: 10_000 })).toBeInTheDocument();
    await act(async () => { forAda.resolve(answer('Assistant asked as Ada')); });
    expect(screen.queryByText(/Assistant asked as Ada/)).not.toBeInTheDocument();
    expect(screen.getByText('Blair Example (blair@example.com)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Connect' })).toBeDisabled();
  });
});
