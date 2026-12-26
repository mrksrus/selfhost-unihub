import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useContext, type ContextType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountSignedIn, OWNER, stubBrowserApis } from './helpers/data-safety';

// The page's language is state only the client has: what this device stored,
// what the first answers of a page load say, and the reload after the
// person's choice was saved. The server's rule is the real-database test's.

const state = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: state.toast }), clearToasts: vi.fn() }));
vi.mock('@/contexts/useAuth', () => ({ useAuth: () => ({ user: OWNER, isOffline: false, setUser: vi.fn() }) }));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn(), setCsrfToken: vi.fn() } }));
vi.mock('@/utils/service-worker', () => ({ resetBackgroundNotificationState: vi.fn(async () => {}), revokeDevicePushSubscription: vi.fn(async () => {}) }));
vi.mock('@/lib/offline', () => ({
  clearOfflineData: vi.fn(async () => {}), loadOfflineSession: vi.fn(async () => null), offlineOwner: vi.fn(() => null),
  setOfflineAccount: vi.fn(), setOfflineMode: vi.fn(), isOfflineMode: vi.fn(() => false), readOfflineResponse: vi.fn(async () => null),
}));

const reload = vi.fn();
const location = window.location;
beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  reload.mockClear();
  Object.defineProperty(window, 'location', { configurable: true, value: { ...location, reload } });
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Object.defineProperty(window, 'location', { configurable: true, value: location });
});

describe('at the start of a page', () => {
  it('the language this device stored for the person wins over the device\'s', async () => {
    localStorage.setItem('unihub-language', 'de');
    expect((await import('@/i18n')).language).toBe('de');
    expect(document.documentElement.lang).toBe('de');
  });

  it('a first start answer with another language stores it and reloads once; a later answer only stores', async () => {
    const { language, languageAnswered } = await import('@/i18n');
    expect(language).toBe('en');
    languageAnswered('start', { own: 'de' });
    expect(localStorage.getItem('unihub-language')).toBe('de');
    expect(reload).toHaveBeenCalledTimes(1);
    // The same page, later (another tab signed in, a session check again): never under the person's hands.
    languageAnswered('start', { own: 'auto' });
    languageAnswered('start', { own: 'de' });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('an answer that leaves the language as it is reloads nothing', async () => {
    const { languageAnswered } = await import('@/i18n');
    languageAnswered('start', { own: 'auto' });
    languageAnswered('signup-mode', { fallback: 'de' });
    expect(reload).not.toHaveBeenCalled();
    expect(localStorage.getItem('unihub-language-default')).toBe('de');
  });

  it('the installation\'s default decides on a device with neither English nor German', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['fr-FR']);
    const { languageAnswered } = await import('@/i18n');
    languageAnswered('signup-mode', { fallback: 'de' });
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('the session provider', () => {
  const person = { id: 'person-1', email: 'casey@example.com' };
  const startAnswer = (own: string, fallback: string) => ({ data: { user: person, csrfToken: 'token', settings: { language: { value: own } }, default_language: fallback } });
  // The page as AuthProvider runs it, with the i18n module of this page load.
  async function mountAuth(answers: unknown[]) {
    const { api } = await import('@/lib/api');
    const get = vi.mocked(api.get);
    get.mockReset();
    for (const answer of answers) get.mockResolvedValueOnce(answer as never);
    const { AuthProvider } = await import('@/contexts/AuthContext');
    const { AuthContext } = await import('@/contexts/auth-context');
    const auth: { current?: ContextType<typeof AuthContext> } = {};
    const Probe = () => { auth.current = useContext(AuthContext); return null; };
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(auth.current?.loading).toBe(false));
    return { api, auth };
  }

  it('a start answer brings a changed installation default to a device that stays signed in, reloading once', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['fr-FR']);
    localStorage.setItem('unihub-language-default', 'en');
    await mountAuth([startAnswer('auto', 'de')]);
    expect(localStorage.getItem('unihub-language-default')).toBe('de');
    expect(reload).toHaveBeenCalledTimes(1);
    // The page after that reload gets the same answer and stays.
    cleanup();
    vi.resetModules();
    expect((await import('@/i18n')).language).toBe('de');
    await mountAuth([startAnswer('auto', 'de')]);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('a session that ended before the start is cleaned up before the device\'s language reloads the page', async () => {
    localStorage.setItem('unihub-language', 'de');
    const offline = await import('@/lib/offline');
    const order: string[] = [];
    vi.mocked(offline.clearOfflineData).mockImplementationOnce(async () => { await new Promise(done => setTimeout(done, 10)); order.push('cleared'); });
    reload.mockImplementationOnce(() => { order.push('reload'); });
    await mountAuth([{ error: 'Unauthorized', status: 401 }]);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(order).toEqual(['cleared', 'reload']);
  });

  it('a sign-in brings the person\'s own language to a page still in the previous person\'s', { timeout: 20_000 }, async () => {
    localStorage.setItem('unihub-language', 'de');
    const { api, auth } = await mountAuth([startAnswer('de', 'en'), { error: 'Unauthorized', status: 401 }]);
    expect(reload).not.toHaveBeenCalled();
    // The session ends in the open tab: the second start answer only stores.
    act(() => window.dispatchEvent(new Event('unihub:session-expired')));
    await waitFor(() => expect(auth.current?.user).toBeNull());
    expect(reload).not.toHaveBeenCalled();
    vi.mocked(api.post).mockResolvedValueOnce({ data: { user: { ...person, id: 'person-2' }, csrfToken: 'token', language: 'auto' } } as never);
    // The reload comes only after the sign-in deleted the chat store.
    await new Promise<void>(done => { const opening = indexedDB.open('unihub-chat:person-2'); opening.onsuccess = () => { opening.result.close(); done(); }; });
    let atReload: Promise<IDBDatabaseInfo[]> | undefined;
    reload.mockImplementationOnce(() => { atReload = indexedDB.databases(); });
    await act(async () => { await auth.current!.signIn('blair@example.com', 'synthetic-password'); });
    expect(reload).toHaveBeenCalledTimes(1);
    expect((await atReload!).map(database => database.name)).not.toContain('unihub-chat:person-2');
    expect(localStorage.getItem('unihub-language')).toBeNull();
  });

  it('a sign-in in the page\'s language reloads nothing', async () => {
    const { api, auth } = await mountAuth([{ error: 'Unauthorized', status: 401 }]);
    vi.mocked(api.post).mockResolvedValueOnce({ data: { user: person, csrfToken: 'token', language: 'en' } } as never);
    await act(async () => { await auth.current!.signIn('casey@example.com', 'synthetic-password'); });
    expect(localStorage.getItem('unihub-language')).toBe('en');
    expect(reload).not.toHaveBeenCalled();
  });
  it('a sign-out the server did not confirm forgets the person\'s language without reloading', { timeout: 20_000 }, async () => {
    localStorage.setItem('unihub-language', 'de');
    const { api, auth } = await mountAuth([startAnswer('de', 'en')]);
    vi.mocked(api.post).mockImplementation(async (path: string) => (path === '/auth/signout' ? { error: 'Network error' } : { data: {} }) as never);
    await act(async () => { await auth.current!.signOut(); });
    expect(localStorage.getItem('unihub-language')).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('Settings › Profile, Language', () => {
  const setting = (value: unknown) => ({ value, source: 'default', locked: false });
  async function mountProfile() {
    stubBrowserApis();
    const { api } = await import('@/lib/api');
    vi.mocked(api.get).mockImplementation(async (path: string) => path === '/settings/values'
      ? { data: { settings: { language: setting('auto') } } } : { data: {} });
    const { default: AccountSettings } = await import('@/components/settings/AccountSettings');
    mountSignedIn(<AccountSettings />);
    const row = await screen.findByRole('combobox', { name: 'Language' });
    await waitFor(() => expect(row).toBeEnabled());
    return { api, row };
  }
  const choose = async (row: HTMLElement, name: string) => {
    fireEvent.click(row);
    fireEvent.click(await screen.findByRole('option', { name }));
  };

  it('reloads the page only once the server saved the choice', { timeout: 20_000 }, async () => {
    const { api, row } = await mountProfile();
    let answer!: (value: unknown) => void;
    vi.mocked(api.put).mockReturnValue(new Promise(resolve => { answer = resolve; }) as never);
    await choose(row, 'Deutsch');
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/settings/values', { values: { language: 'de' } }));
    expect(reload).not.toHaveBeenCalled();
    answer({ data: { settings: { language: { ...setting('de'), source: 'user' } } } });
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(localStorage.getItem('unihub-language')).toBe('de');
  });

  it('a refused save keeps the page and the language as they are', { timeout: 20_000 }, async () => {
    const { api, row } = await mountProfile();
    vi.mocked(api.put).mockResolvedValue({ error: 'Could not save', status: 500 } as never);
    await choose(row, 'Deutsch');
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })));
    expect(reload).not.toHaveBeenCalled();
    expect(localStorage.getItem('unihub-language')).toBeNull();
  });
});
