import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import CalendarPage from '@/pages/CalendarPage';
import TodoPage from '@/pages/TodoPage';
import { useNotificationEventLink } from '@/hooks/use-notification-event-link';
import { api } from '@/lib/api';

const state = vi.hoisted(() => ({ user: { id: 'owner', timezone: 'UTC' }, toast: vi.fn() }));
vi.mock('@/contexts/useAuth', () => ({ useAuth: () => ({ user: state.user }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: state.toast }) }));

const event = (userId = 'owner') => ({
  id: 'target', user_id: userId, calendar_id: 'calendar-1', title: 'Selected notification event', description: 'Exact event body',
  start_time: '2027-12-18T12:00:00Z', end_time: '2027-12-18T13:00:00Z', all_day: false, color: '#2563eb',
  reminders: [0], subtasks: [], attendees: [],
});
function LocationProbe() { const location = useLocation(); return <output aria-label="Current route">{location.pathname}{location.search}{location.hash}</output>; }
function renderPage(page: React.ReactNode, path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>{page}<LocationProbe /></MemoryRouter></QueryClientProvider>);
}
function LinkHarness({ open }: { open: Parameters<typeof useNotificationEventLink>[0] }) {
  useNotificationEventLink(open);
  return null;
}

beforeEach(() => {
  state.user = { id: 'owner', timezone: 'UTC' }; state.toast.mockClear(); localStorage.clear();
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('notification event navigation', () => {
  for (const [path, Page, title] of [['calendar', CalendarPage, 'Edit event'], ['todo', TodoPage, 'Edit task']] as const) {
    it(`opens the exact ${path} item even when absent from the current list`, async () => {
      const get = vi.spyOn(api, 'get').mockImplementation(async endpoint => {
        if (endpoint === '/calendar/events/target') return { data: { event: event() } };
        if (endpoint === '/calendar/accounts') return { data: { accounts: [] } };
        if (endpoint === '/calendar/calendars') return { data: { calendars: [] } };
        return { data: { events: [] } };
      });
      const put = vi.spyOn(api, 'put'); const post = vi.spyOn(api, 'post');
      renderPage(<Page />, `/${path}?event=target&keep=1#details`);
      const dialog = await screen.findByRole('dialog', { name: title });
      expect(within(dialog).getByDisplayValue('Selected notification event')).toBeInTheDocument();
      expect(get).toHaveBeenCalledWith('/calendar/events/target', expect.objectContaining({ signal: expect.any(AbortSignal) }));
      await waitFor(() => expect(screen.getByLabelText('Current route')).toHaveTextContent(`/${path}?keep=1#details`));
      expect(put).not.toHaveBeenCalled(); expect(post).not.toHaveBeenCalled();
    });
  }

  it('ticks the event\'s hidden calendar on a device with no kept layout, also when the calendars arrive after the event', async () => {
    const own = (id: string, is_visible: boolean) => ({ id, user_id: 'owner', account_id: 'acc-1', name: id, color: '#2563eb', is_visible, auto_todo_enabled: false, read_only: false, mine: true });
    let calendarsArrive!: () => void;
    const listed = new Promise<void>(resolve => { calendarsArrive = resolve; });
    const get = vi.spyOn(api, 'get').mockImplementation(async endpoint => {
      if (endpoint === '/calendar/events/target') return { data: { event: event() } };
      if (endpoint === '/calendar/accounts') return { data: { accounts: [] } };
      if (endpoint === '/calendar/calendars') { await listed; return { data: { calendars: [own('calendar-0', true), own('calendar-1', false)] } }; }
      return { data: { events: [] } };
    });
    renderPage(<CalendarPage />, '/calendar?event=target');
    await waitFor(() => expect(get).toHaveBeenCalledWith('/calendar/events/target', expect.anything()));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); calendarsArrive(); });
    await screen.findByRole('dialog', { name: 'Edit event' });
    await waitFor(() => expect(get.mock.calls.some(([endpoint]) => endpoint.startsWith('/calendar/events?') && endpoint.includes('calendar-1'))).toBe(true));
  });

  // A person's own reminder on an event of a calendar they can only read.
  for (const [path, Page] of [['calendar', CalendarPage], ['todo', TodoPage]] as const) {
    it(`shows somebody else's ${path} item read-only, and says so when the server no longer lets them see it`, async () => {
      const shared = { ...event('other'), is_todo_only: path === 'todo' };
      const list = { id: 'calendar-1', user_id: 'other', account_id: 'acc-9', name: 'Shared', color: '#2563eb', is_visible: true, auto_todo_enabled: true, permission: 'read', mine: false,
        read_only: false, write_block: 'permission', owner_kind: 'user', owner_name: 'Ben Example' };
      const answer = vi.fn(async (endpoint: string) => {
        if (endpoint === '/calendar/events/target') return { data: { event: shared } };
        if (endpoint === '/calendar/accounts') return { data: { accounts: [] } };
        if (endpoint === '/calendar/calendars') return { data: { calendars: [list] } };
        return { data: { events: [shared] } };
      });
      vi.spyOn(api, 'get').mockImplementation(answer as never);
      const scrolled = vi.fn(function (this: Element) { return this.id; });
      Element.prototype.scrollIntoView = scrolled;
      const page = renderPage(<Page />, `/${path}?event=target`);
      if (path === 'calendar') {
        const dialog = await screen.findByRole('dialog', { name: 'Event' });
        expect(within(dialog).getByDisplayValue('Selected notification event')).toBeDisabled();
        expect(within(dialog).queryByRole('button', { name: 'Delete' })).toBeNull();
      } else {
        await waitFor(() => expect(scrolled.mock.results.map(result => result.value)).toContain('task-target'));
        expect(screen.queryByRole('dialog')).toBeNull();
      }
      expect(state.toast).not.toHaveBeenCalled();
      page.unmount();
      answer.mockImplementation(async endpoint => endpoint === '/calendar/events/target' ? { error: 'Event not found', status: 404 } as never : { data: { events: [], calendars: [], accounts: [] } } as never);
      renderPage(<Page />, `/${path}?event=target`);
      await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Could not open event' })));
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  }

  it('aborts pending event selection at an account boundary and ignores its late response', async () => {
    let resolveOld!: (value: { data: { event: ReturnType<typeof event> } }) => void;
    const get = vi.spyOn(api, 'get')
      .mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
      .mockResolvedValue({ data: { event: event('next-owner') } });
    const open = vi.fn();
    const client = new QueryClient();
    const tree = () => <QueryClientProvider client={client}><MemoryRouter initialEntries={['/calendar?event=target']}><LinkHarness open={open} /></MemoryRouter></QueryClientProvider>;
    const view = render(tree());
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    const oldSignal = get.mock.calls[0][1]?.signal;
    state.user = { id: 'next-owner', timezone: 'UTC' };
    view.rerender(tree());
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(oldSignal?.aborted).toBe(true);
    await act(async () => resolveOld({ data: { event: event() } }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0].user_id).toBe('next-owner');
  });
});

describe('server calendar events', () => {
  const account = (provider: string) => ({ id: 'acc-1', user_id: 'owner', provider, display_name: 'Team', account_email: null, provider_config: {}, capabilities: {},
    is_active: true, sync_status: 'ok', last_synced_at: null, token_expires_at: null, created_at: '', updated_at: '' });
  const calendar = { id: 'calendar-1', user_id: 'owner', account_id: 'acc-1', name: 'Team', external_id: null, color: '#2563eb', is_visible: true,
    auto_todo_enabled: false, read_only: false, is_primary: false, sync_token: null, created_at: '', updated_at: '' };
  const mockServer = (provider: string, recurrence: string | null) => vi.spyOn(api, 'get').mockImplementation(async endpoint => {
    if (endpoint === '/calendar/events/target') return { data: { event: { ...event(), recurrence } } };
    if (endpoint === '/calendar/accounts') return { data: { accounts: [account(provider)] } };
    if (endpoint === '/calendar/calendars') return { data: { calendars: [calendar] } };
    return { data: { events: [] } };
  });

  it('asks whether a change to a repeating server event applies to one occurrence or the series', async () => {
    mockServer('caldav', 'FREQ=WEEKLY');
    const put = vi.spyOn(api, 'put').mockResolvedValue({ data: { event: null, replaced: true } });
    renderPage(<CalendarPage />, '/calendar?event=target');
    const dialog = await screen.findByRole('dialog', { name: 'Edit event' });
    expect(within(dialog).getByText(/Repeating event/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    const prompt = await screen.findByRole('alertdialog', { name: 'Change repeating event' });
    expect(put).not.toHaveBeenCalled();
    fireEvent.click(within(prompt).getByRole('button', { name: 'All events' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/calendar/events/target', expect.objectContaining({ scope: 'series' })));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith({ title: 'Series updated' }));
  });

  it('confirms deleting one occurrence of a repeating server event, and says plainly that it is gone when nothing went to the bin', async () => {
    mockServer('caldav', 'FREQ=DAILY');
    // The server deletes one occurrence of a series at the calendar server for good: no bin ids.
    const del = vi.spyOn(api, 'delete').mockResolvedValue({ data: { message: 'Event deleted', bin_item_ids: [] } });
    renderPage(<CalendarPage />, '/calendar?event=target');
    const dialog = await screen.findByRole('dialog', { name: 'Edit event' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    const prompt = await screen.findByRole('alertdialog', { name: 'Delete repeating event' });
    fireEvent.click(within(prompt).getByRole('button', { name: 'This event' }));
    await waitFor(() => expect(del).toHaveBeenCalledWith('/calendar/events/target?scope=occurrence'));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith({ title: 'Occurrence deleted', description: 'It was deleted for good; nothing went to the bin.' }));
    expect(state.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'Moved to the bin' }));
  });

  it('a deleted series waits in the bin, with Undo', async () => {
    mockServer('caldav', 'FREQ=DAILY');
    const del = vi.spyOn(api, 'delete').mockResolvedValue({ data: { message: 'Event moved to the bin', bin_item_ids: ['bin-series'] } });
    renderPage(<CalendarPage />, '/calendar?event=target');
    const dialog = await screen.findByRole('dialog', { name: 'Edit event' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    const prompt = await screen.findByRole('alertdialog', { name: 'Delete repeating event' });
    fireEvent.click(within(prompt).getByRole('button', { name: 'All events' }));
    await waitFor(() => expect(del).toHaveBeenCalledWith('/calendar/events/target?scope=series'));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Moved to the bin', description: 'The series', action: expect.anything() })));
  });

  it('shows subscription events read-only', async () => {
    mockServer('ics', null);
    renderPage(<CalendarPage />, '/calendar?event=target');
    const dialog = await screen.findByRole('dialog', { name: 'Event' });
    expect(within(dialog).getByText(/This calendar is read-only/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(within(dialog).getByDisplayValue('Selected notification event')).toBeDisabled();
  });
});
