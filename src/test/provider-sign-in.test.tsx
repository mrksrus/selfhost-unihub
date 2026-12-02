import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { MailAccountDialog } from '@/components/mail/MailAccountDialog';
import { useMailAccountEditor } from '@/hooks/use-mail-account-editor';
import { api } from '@/lib/api';
import { AuthContext, type AuthContextType } from '@/contexts/auth-context';
import { policiesAnswer } from './helpers/data-safety';

// Two providers, one dialog: which provider's sign-in an answer belongs to is
// state only the page holds.

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
const toasts = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: toasts.toast }), clearToasts: vi.fn() }));

const APP = 'Mozilla/5.0 (Linux; Android 16; wv) Chrome/140.0 Mobile UniHubAndroid/0.36.1 (36001) UniHubBridge/6';
/** What the server answers for each sign-in, by provider and flow. */
let flows: Record<string, unknown> = {};
const asked = () => vi.mocked(api.get).mock.calls.map(([path]) => path).filter(path => /^\/mail\/oauth\/\w+\//.test(path));

beforeAll(() => {
  // Radix Select needs these browser APIs, which jsdom lacks.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => { delete window.UniHubAndroid; vi.restoreAllMocks(); sessionStorage.clear(); });

function Harness() {
  const editor = useMailAccountEditor();
  return <MailAccountDialog editor={editor} trigger={<button type="button">Add account</button>} />;
}
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(['modules'], [{ id: 'calendar', label: 'Calendar', visible: true, enabled: true, background: true }]);
  return render(<QueryClientProvider client={client}><AuthContext.Provider value={{ user: { id: 'alex', permissions: [] } } as unknown as AuthContextType}><MemoryRouter><Harness /></MemoryRouter></AuthContext.Provider></QueryClientProvider>);
}
function choose(dialog: HTMLElement, provider: RegExp) {
  fireEvent.keyDown(within(dialog).getByLabelText('Email Provider'), { key: 'Enter' });
  fireEvent.keyDown(screen.getByRole('option', { name: provider }), { key: 'Enter' });
}

it('a result of a Microsoft sign-in never shows as Google\'s, and each is asked for at its own provider', { timeout: 20_000 }, async () => {
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(APP);
  window.UniHubAndroid = { postMessage: vi.fn() };
  vi.mocked(api.get).mockImplementation(async (path: string) => (
    /^\/mail\/oauth\/\w+$/.test(path) ? { data: { available: true } }
      : path.startsWith('/mail/oauth/') ? { data: flows[path.slice('/mail/oauth/'.length)] ?? { state: 'waiting' } }
      : path === '/policies/effective' ? policiesAnswer() : { data: {} }));
  vi.mocked(api.post).mockImplementation(async (path: string) => ({ data: { flow: 'f1', url: `https://unihub.example.test/api/oauth${path.slice('/mail/oauth'.length)}/go?flow=f1&key=k` } }));
  flows = {};
  const page = mount();
  const dialog = (fireEvent.click(screen.getByRole('button', { name: 'Add account' })), screen.getByRole('dialog'));

  // The person waits at Microsoft, then chooses Google instead: the wait is not Google's.
  choose(dialog, /^Microsoft 365/);
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Sign in with Microsoft' })).toBeEnabled());
  fireEvent.click(within(dialog).getByRole('button', { name: 'Sign in with Microsoft' }));
  expect(await within(dialog).findByRole('status')).toHaveTextContent('Waiting for you at Microsoft.');
  choose(dialog, /^Gmail \(sign in with Google\)/);
  const google = await within(dialog).findByRole('button', { name: 'Sign in with Google' });
  await waitFor(() => expect(google).toBeEnabled());
  expect(within(dialog).queryByRole('status')).toBeNull();

  // Microsoft's sign-in ends meanwhile, refused and with the same flow name: nothing of it shows under Google.
  flows['microsoft/f1'] = { state: 'failed', code: 'admin_consent_required', error: 'Your organisation\'s Microsoft administrator has to approve UniHub first.' };
  fireEvent.click(google);
  expect(await within(dialog).findByRole('status')).toHaveTextContent('Waiting for you at Google. Finish the sign-in in your browser, then come back to UniHub.');
  const before = asked().length;
  await waitFor(() => expect(asked().length).toBeGreaterThan(before), { timeout: 5000 });
  expect(asked().slice(before).every(path => path === '/mail/oauth/google/f1')).toBe(true);
  expect(within(dialog).queryByRole('alert')).toBeNull();
  expect(toasts.toast).not.toHaveBeenCalled();

  // Google's own answer is Google's: connected, and without the calendar permission no calendar is turned on.
  flows['google/f1'] = { state: 'connected', account_id: 'g1', calendar: false };
  await waitFor(() => expect(toasts.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Google mailbox connected' })), { timeout: 5000 });
  expect(toasts.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Mail connected, calendar not connected', description: expect.stringContaining('Google did not give UniHub access to your calendars') }));
  expect(toasts.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringContaining('Microsoft') }));
  expect(api.put).not.toHaveBeenCalled();
  page.unmount();

  // A sign-in the tab left for Microsoft is asked for at Microsoft when it comes back, and told as Microsoft's.
  toasts.toast.mockClear();
  flows = { 'microsoft/kept': { state: 'failed', code: 'cancelled', error: 'Sign-in was cancelled.' }, 'google/kept': { state: 'connected', account_id: 'g2' } };
  sessionStorage.setItem('unihub:microsoft-sign-in', JSON.stringify({ flow: 'kept', calendar: false, user: 'alex' }));
  mount();
  await waitFor(() => expect(toasts.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Microsoft mailbox not connected', description: 'Sign-in was cancelled.' })));
  expect(asked()).not.toContain('/mail/oauth/google/kept');
  expect(toasts.toast).toHaveBeenCalledTimes(1);
});
