import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { AppLockContext } from '@/hooks/use-app-lock';
import AppLayout from '@/components/layout/AppLayout';
import { PageHeader, PageShell, PanelHeader, PanelItem } from '@/components/layout/PageShell';
import { fakeAppLock } from './helpers/app-lock';
import { policiesAnswer, stubBrowserApis } from './helpers/data-safety';

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }), clearToasts: vi.fn() }));
vi.mock('@/contexts/useAuth', () => ({ useAuth: () => ({ user: { id: 'user-ada', email: 'ada@example.com', full_name: 'Ada Example', timezone: 'UTC' }, loading: false, serverUnavailable: false, isOffline: false, retrySession: vi.fn(), signOut: vi.fn() }), useUserTimezone: () => 'UTC' }));
const PAGES = [{ id: 'mail', label: 'Mail', module: 'mail', visible: true }, { id: 'contacts', label: 'Contacts', module: 'contacts', visible: true }, { id: 'today', label: 'Today', module: null, visible: true }];
vi.mock('@/hooks/use-modules', async () => {
  const { moduleForPath } = await vi.importActual<typeof import('@/lib/modules')>('@/lib/modules');
  return { moduleForPath, useModules: () => ({ isPending: false, error: null, isEnabled: () => true, canAccess: () => true, canNavigate: () => true, pages: PAGES, modules: [] }) };
});
vi.mock('@/hooks/use-navigation-counts', () => ({ useNavigationCounts: () => ({}), useChatWaiting: () => false }));
vi.mock('@/hooks/use-attention', () => ({ useAttentionItems: () => [] }));
vi.mock('@/hooks/use-background-notification-checks', () => ({ useBackgroundNotificationChecks: vi.fn() }));
vi.mock('@/hooks/use-calendar-notifications', () => ({ useCalendarNotifications: vi.fn() }));
vi.mock('@/hooks/use-mail-notifications', () => ({ useMailNotifications: vi.fn() }));
vi.mock('@/hooks/use-recording-uploads', () => ({ useRecordingUploadRunner: vi.fn() }));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

// matchMedia never matches in tests, so this is the wide layout: the sidebar with its names.
function mount(path = '/contacts') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AppLockContext.Provider value={fakeAppLock()}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<AppLayout />}>
              <Route path="/contacts" element={
                <PageShell panel={<><PanelHeader title="Contacts" action={<button type="button">New</button>} /><PanelItem>Favorites</PanelItem></>} panelLabel="Contact lists">
                  <PageHeader title="Contacts" scope="All contacts" />
                </PageShell>} />
              <Route path="/mail" element={<PageShell panel={<PanelItem>Inbox</PanelItem>} panelLabel="Folders"><PageHeader title="Mail" /></PageShell>} />
              <Route path="/dashboard" element={<BrokenPage />} />
              <Route path="/settings" element={
                <PageShell panel={<PanelItem>Profile</PanelItem>} panelLabel="Settings sections" panelBeside><PageHeader title="Settings" scope="Profile" /></PageShell>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AppLockContext.Provider>
    </QueryClientProvider>,
  );
}
function BrokenPage(): never { throw new Error('This page cannot be drawn'); }
const sidebar = () => screen.getAllByRole('navigation', { name: 'Main' })[0];

beforeEach(() => {
  stubBrowserApis();
  vi.mocked(api.get).mockImplementation(async (path: string) => path === '/policies/effective' ? policiesAnswer() : { data: {} });
});
afterEach(() => { cleanup(); localStorage.clear(); vi.clearAllMocks(); });

describe('the sidebar and a page\'s lists', () => {
  it('shows the open page\'s lists under the last page, folds for every page, remembers it and keeps keyboard focus', async () => {
    mount();
    // The lists stand in the sidebar after every page, so no page moves when another opens; their action floats over the page instead.
    const lists = await within(sidebar()).findByRole('complementary', { name: 'Contact lists' });
    expect(within(sidebar()).getByRole('link', { name: 'Today' }).compareDocumentPosition(lists) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(lists).queryByRole('button', { name: 'New' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Fold sidebar' }));
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unfold sidebar' })).toHaveFocus();
    expect(localStorage.getItem('unihub:sidebar:folded')).toBe('true');

    cleanup();
    mount();
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    // Folded, the scope opens the lists as a sheet; a choice closes it and focus returns to the scope.
    const scope = screen.getByRole('button', { name: 'All contacts' });
    scope.focus();
    fireEvent.click(scope);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Contact lists' })).getByRole('button', { name: 'Favorites' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(scope).toHaveFocus());

    fireEvent.click(screen.getByRole('button', { name: 'Unfold sidebar' }));
    expect(within(sidebar()).getByRole('complementary', { name: 'Contact lists' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fold sidebar' })).toHaveFocus();
    expect(localStorage.getItem('unihub:sidebar:folded')).toBe('false');
  });

  it('keeps keyboard focus on a sidebar link that opens a page listed below the open one', async () => {
    mount('/mail');
    const link = within(sidebar()).getByRole('link', { name: 'Contacts' });
    link.focus();
    fireEvent.click(link); // what Enter on a link does
    expect(await screen.findByRole('heading', { name: 'Contacts' })).toBeInTheDocument();
    const lists = within(sidebar()).getByRole('complementary', { name: 'Contact lists' });
    expect(within(sidebar()).getByRole('link', { name: 'Today' }).compareDocumentPosition(lists) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(link).toHaveFocus();
  });

  it('keeps a panel that stands beside the sidebar in view while the sidebar is folded', async () => {
    localStorage.setItem('unihub:sidebar:folded', 'true');
    mount('/settings');
    const sections = await screen.findByRole('complementary', { name: 'Settings sections' });
    expect(sidebar().contains(sections)).toBe(false);
    expect(within(sidebar()).getByRole('link', { name: 'Contacts' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Profile', expanded: false })).not.toBeInTheDocument();
  });
});

describe('a page that cannot be drawn', () => {
  it('says so in its own place; the navigation around it stays and opens another page', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    mount('/dashboard');
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on this page');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    fireEvent.click(within(sidebar()).getByRole('link', { name: 'Contacts' }));
    expect(await screen.findByRole('heading', { name: 'Contacts' })).toBeInTheDocument();
    expect(screen.queryByText('Something went wrong on this page')).not.toBeInTheDocument();
    logged.mockRestore();
  });
});

describe('the page header', () => {
  it('draws the updating line only once the page has waited longer than a moment', async () => {
    vi.useFakeTimers();
    const view = render(<PageHeader title="Calendar" updating />);
    await act(() => vi.advanceTimersByTimeAsync(299));
    expect(screen.queryByText('Updating…')).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(screen.getByText('Updating…').closest('[role=status]')).not.toBeNull();
    view.rerender(<PageHeader title="Calendar" />);
    expect(screen.queryByText('Updating…')).not.toBeInTheDocument();
    vi.useRealTimers();
  });
});
