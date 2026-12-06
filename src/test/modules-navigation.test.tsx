import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import StartRedirect from '@/pages/StartRedirect';
import ModuleGuard from '@/components/modules/ModuleGuard';
import ModuleSettings from '@/components/settings/ModuleSettings';
import BottomNav from '@/components/layout/BottomNav';
import AppSidebar from '@/components/layout/AppSidebar';
import { PAGES_QUERY_KEY, useModules, type ModulePreference, type PagePreference } from '@/hooks/use-modules';
import { defaultPages, knownModules } from '@/lib/modules';
import { api } from '@/lib/api';
import { defaultPolicies, policiesQueryKey } from '@/lib/policies-api';
import { userSettingsAnswer } from './settings-fixtures';

vi.mock('@/contexts/useAuth', () => ({ useAuth: () => ({ user: { id: 'owner' } }) }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
function renderWithClient(children: React.ReactNode, modules?: ModulePreference[], path = '/', pages?: PagePreference[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  if (modules) client.setQueryData(['modules'], modules);
  if (pages) client.setQueryData(PAGES_QUERY_KEY, pages);
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>{children}</MemoryRouter></QueryClientProvider>);
}
const module = (id: ModulePreference['id'], label: string, extra: Partial<ModulePreference> = {}): ModulePreference =>
  ({ id, label, visible: true, enabled: true, background: true, ...extra });
const defaults = [module('mail', 'Mail'), module('calendar', 'Calendar and ToDo'), module('contacts', 'Contacts'), module('recordings', 'Recordings and Music')];
const pageNames = (pages: PagePreference[]) => pages.map(page => page.label);
const reorder = (pages: PagePreference[], ids: string[]) => ids.map(id => pages.find(page => page.id === id)!);
function NavigationProbe() { const { canNavigate } = useModules(); return <span>{canNavigate('/contacts') ? 'Navigation shown' : 'Navigation hidden'}</span>; }

describe('optional module access', () => {
  it('keeps hidden modules accessible by direct route', () => {
    renderWithClient(<><NavigationProbe /><ModuleGuard id="contacts"><p>Contact content</p></ModuleGuard></>, [module('contacts', 'Contacts', { visible: false })]);
    expect(screen.getByText('Navigation hidden')).toBeInTheDocument();
    expect(screen.getByText('Contact content')).toBeInTheDocument();
  });
  it('does not mount a disabled page and keeps recovery reachable', () => {
    const mounted = vi.fn(); function Page() { mounted(); return <p>Private content</p>; }
    renderWithClient(<ModuleGuard id="contacts"><Page /></ModuleGuard>, [module('contacts', 'Contacts', { enabled: false })]);
    expect(mounted).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Backup and restore' })).toHaveAttribute('href', '/settings?section=backup');
    expect(screen.getByText('Contacts is disabled')).toBeInTheDocument();
  });
  it('a page mounted after the navigation asks for the modules once', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({ data: { modules: defaults } });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const app = (page: boolean) => <QueryClientProvider client={client}><MemoryRouter><NavigationProbe />{page && <ModuleGuard id="contacts"><p>Contact content</p></ModuleGuard>}</MemoryRouter></QueryClientProvider>;
    const { rerender } = render(app(false));
    expect(await screen.findByText('Navigation shown')).toBeInTheDocument();
    rerender(app(true));
    expect(await screen.findByText('Contact content')).toBeInTheDocument();
    expect(get.mock.calls.filter(([url]) => url === '/modules')).toHaveLength(1);
  });
  it('ignores removed modules in saved device snapshots', () => {
    const saved = [...defaults, { ...module('mail', 'Notes'), id: 'notes' as ModulePreference['id'] }];
    expect(knownModules(saved).map(item => item.id)).toEqual(['mail', 'calendar', 'contacts', 'recordings']);
  });
});

describe('pages', () => {
  it('follows the module order and module visibility until pages are set up', () => {
    const order = [defaults[3], { ...defaults[1], visible: false }, defaults[0], defaults[2]];
    const pages = defaultPages(order);
    expect(pageNames(pages)).toEqual(['Recordings', 'Music', 'Calendar', 'ToDo', 'Mail', 'Contacts', 'Chat', 'Today']);
    expect(pages.filter(page => !page.visible).map(page => page.id)).toEqual(['calendar', 'todo']);
  });

  it('shows and hides pages of one module separately but enables them together', () => {
    const pages = defaultPages(defaults).map(page => page.id === 'todo' || page.id === 'today' ? { ...page, visible: false } : page);
    renderWithClient(<><AppSidebar folded={false} onFold={() => {}} slotRef={() => {}} /><BottomNav /></>, defaults, '/mail', pages);
    const [sidebar, bar] = screen.getAllByRole('navigation', { name: 'Main' });
    expect(within(sidebar).getAllByRole('link').map(link => link.textContent)).toEqual(['Mail', 'Calendar', 'Contacts', 'Recordings', 'Music', 'Settings']);
    expect(within(bar).getAllByRole('link').map(link => link.textContent)).toEqual(['Mail', 'Calendar', 'Contacts', 'Recordings', 'More']);
    cleanup();
    const recordingsOff = defaults.map(item => item.id === 'recordings' ? { ...item, enabled: false } : item);
    function Probe() { const { canNavigate, canAccess } = useModules(); return <p>{[canNavigate('/music'), canAccess('/music'), canNavigate('/dashboard'), canNavigate('/todo'), canAccess('/todo')].join(' ')}</p>; }
    renderWithClient(<Probe />, recordingsOff, '/', pages);
    expect(screen.getByText('false false false false true')).toBeInTheDocument();
  });

  it('the Music page policy takes Music out of navigation while Recordings stay (0.30)', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(['modules'], defaults);
    const answer = { revision: 1, acknowledged_revision: 1, rules: [], two_factor: null,
      policies: { ...defaultPolicies(), 'pages.music': { value: 'forbidden', source: 'policy', allowed: false, reason: 'Your administrator turned the Music page off.' } } };
    client.setQueryData(policiesQueryKey, answer);
    function Probe() { const { canNavigate, canAccess } = useModules(); return <p>{[canNavigate('/music'), canNavigate('/recordings'), canAccess('/recordings')].join(' ')}</p>; }
    render(<QueryClientProvider client={client}><MemoryRouter><Probe /><AppSidebar folded={false} onFold={() => {}} slotRef={() => {}} /></MemoryRouter></QueryClientProvider>);
    expect(screen.getByText('false true true')).toBeInTheDocument();
    expect(within(screen.getByRole('navigation')).queryByRole('link', { name: 'Music' })).toBeNull();
    expect(within(screen.getByRole('navigation')).getByRole('link', { name: 'Recordings' })).toBeInTheDocument();
  });

  it('opens a hidden start page, and falls back to the first shown page when its module is disabled', async () => {
    vi.spyOn(api, 'get').mockResolvedValue(userSettingsAnswer({ default_start_page: 'music' }));
    function Where() { return <p>At {useLocation().pathname}</p>; }
    const app = <Routes><Route path="/" element={<StartRedirect />} /><Route path="*" element={<Where />} /></Routes>;
    const pages = reorder(defaultPages(defaults), ['contacts', 'mail', 'calendar', 'todo', 'recordings', 'music', 'today'])
      .map(page => page.id === 'music' ? { ...page, visible: false } : page);
    renderWithClient(app, defaults, '/', pages);
    expect(await screen.findByText('At /music')).toBeInTheDocument();
    cleanup();
    renderWithClient(app, defaults.map(item => item.id === 'recordings' ? { ...item, enabled: false } : item), '/', pages);
    expect(await screen.findByText('At /contacts')).toBeInTheDocument();
  });

  it('moves a page and saves the full page order', async () => {
    const pages = defaultPages(defaults);
    const moved = reorder(pages, ['calendar', 'mail', 'todo', 'contacts', 'recordings', 'music', 'chat', 'today']);
    const put = vi.spyOn(api, 'put').mockResolvedValue({ data: { modules: defaults, pages: moved } });
    renderWithClient(<ModuleSettings />, defaults, '/', pages);
    // Every page has a drag handle; the menu keeps Move up and Move down for the keyboard, disabled at the ends.
    expect(screen.getByRole('button', { name: 'Reorder Mail' })).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'More actions for Mail' }), { button: 0, ctrlKey: false });
    expect(await screen.findByRole('menuitem', { name: 'Move up' })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move down' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/modules', { page_order: ['calendar', 'mail', 'todo', 'contacts', 'recordings', 'music', 'chat', 'today'] }));
    await waitFor(() => expect(screen.getAllByRole('heading', { level: 3 }).slice(0, 3).map(heading => heading.textContent))
      .toEqual(['Calendar', 'Mail', 'ToDo']));
  });

  it('hides one page without touching its module', async () => {
    const put = vi.spyOn(api, 'put').mockResolvedValue({ data: { modules: defaults, pages: defaultPages(defaults) } });
    renderWithClient(<ModuleSettings />, defaults, '/', defaultPages(defaults));
    fireEvent.click(screen.getByRole('switch', { name: 'Music: show in navigation' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/modules', { pages: { music: { visible: false } } }));
    expect(screen.queryByRole('switch', { name: 'Recordings and Music: visible' })).not.toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Recordings and Music: enabled' })).toBeChecked();
  });

  it('puts rows back when the order is not saved', async () => {
    vi.spyOn(api, 'put').mockResolvedValue({ error: 'Page order must list every page once', status: 400 });
    renderWithClient(<ModuleSettings />, defaults, '/', defaultPages(defaults));
    fireEvent.pointerDown(screen.getByRole('button', { name: 'More actions for Contacts' }), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move up' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Page order must list every page once');
    expect(screen.getAllByRole('heading', { level: 3 }).slice(0, 8).map(heading => heading.textContent))
      .toEqual(['Mail', 'Calendar', 'ToDo', 'Contacts', 'Recordings', 'Music', 'Chat', 'Today']);
  });
});
