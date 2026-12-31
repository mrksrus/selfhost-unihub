import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { EventDialog } from '@/components/calendar/EventDialog';
import CalendarPage from '@/pages/CalendarPage';
import Dashboard from '@/pages/Dashboard';
import { api } from '@/lib/api';

// This device runs 21 hours behind the zone set in Settings.
const deviceZone = vi.hoisted(() => { const before = process.env.TZ; process.env.TZ = 'America/Los_Angeles'; return before; });
afterAll(() => { if (deviceZone === undefined) delete process.env.TZ; else process.env.TZ = deviceZone; });
vi.mock('@/contexts/useAuth', () => ({ useAuth: () => ({ user: { id: 'owner', timezone: 'Pacific/Auckland' } }) }));

const calendar = { id: 'calendar-1', user_id: 'owner', account_id: 'acc-1', name: 'Home', external_id: null, color: '#2563eb', is_visible: true,
  auto_todo_enabled: false, read_only: false, is_primary: false, sync_token: null, created_at: '', updated_at: '' };
const account = { id: 'acc-1', user_id: 'owner', provider: 'local', display_name: 'Home', account_email: null, provider_config: {}, capabilities: {},
  is_active: true, sync_status: 'ok', last_synced_at: null, token_expires_at: null, created_at: '', updated_at: '' };
const event = (id: string, title: string, start: string, end: string, allDay: boolean) => ({
  id, user_id: 'owner', calendar_id: 'calendar-1', title, description: null, start_time: start, end_time: end, all_day: allDay,
  color: '#2563eb', reminders: [], subtasks: [], attendees: [],
});
// 15 December in Auckland: midnight is 11:00 UTC the day before, when it is still 14 December on this device.
const events = [
  event('all-day', 'Whole day in Auckland', '2027-12-14T11:00:00Z', '2027-12-15T11:00:00Z', true),
  event('early', 'Early in Auckland', '2027-12-14T17:00:00Z', '2027-12-14T18:00:00Z', false),
];

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('calendar_view_mode', 'day');
  localStorage.setItem('calendar_current_date', '2027-12-15T12:00:00');
  localStorage.setItem('calendar_selected_date', '2027-12-15T12:00:00');
  localStorage.setItem('calendar_last_seen', String(Date.now()));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});

const answer = () => vi.spyOn(api, 'get').mockImplementation(async endpoint => {
    if (endpoint === '/calendar/accounts') return { data: { accounts: [account] } };
    if (endpoint === '/calendar/calendars') return { data: { calendars: [calendar] } };
    if (!endpoint.startsWith('/calendar/events?')) return { data: {} };
    // Like the server: only events that overlap the asked range.
    const query = new URLSearchParams(endpoint.split('?')[1]);
    const [from, to] = [Date.parse(query.get('range_start')!), Date.parse(query.get('range_end')!)];
    return { data: { events: events.filter(item => Date.parse(item.start_time) <= to && Date.parse(item.end_time) > from) } };
  });
const askedStart = (get: ReturnType<typeof answer>) => {
  const asked = get.mock.calls.map(([endpoint]) => endpoint).find(endpoint => endpoint.startsWith('/calendar/events?'))!;
  return new URLSearchParams(asked.split('?')[1]).get('range_start');
};

it('places and requests a day by the Settings zone, not the device zone', async () => {
  const get = answer();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={['/calendar']}><CalendarPage /></MemoryRouter></QueryClientProvider>);

  expect(await screen.findByText('Whole day in Auckland')).toBeInTheDocument();
  expect(screen.getByText('Early in Auckland')).toBeInTheDocument();
  expect(askedStart(get)).toBe('2027-12-14T11:00:00.000Z');
});

it('opens on today in the Settings zone when this browser kept no day', async () => {
  localStorage.removeItem('calendar_current_date');
  localStorage.removeItem('calendar_selected_date');
  // 06:30 on 15 December in Auckland, still 14 December on this device.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-12-14T17:30:00Z'));
  try {
    const get = answer();
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={['/calendar']}><CalendarPage /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText('Early in Auckland')).toBeInTheDocument();
    expect(askedStart(get)).toBe('2027-12-14T11:00:00.000Z');
  } finally {
    vi.useRealTimers();
  }
});

it('lists an all-day event on Today only on its own date, also when its midnight elsewhere falls on that day, and names the days a longer event starts and ends on', async () => {
  // 06:30 on 15 December in Auckland. Both were written in Berlin, whose midnight is noon in Auckland: the first runs on until noon on the 15th there.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-12-14T17:30:00Z'));
  const written = (id: string, title: string, day: number) => ({ ...event(id, title, `2027-12-${day - 1}T23:00:00Z`, `2027-12-${day}T22:59:00Z`, true), start_date: `2027-12-${day}`, end_date: `2027-12-${day}` });
  try {
    vi.spyOn(api, 'get').mockImplementation(async endpoint => endpoint.startsWith('/calendar/events?') && !endpoint.includes('respect_auto_todo=true')
      ? { data: { events: [written('yesterday', 'Berlin fair', 14), written('today', 'Berlin party', 15), event('retreat', 'Retreat', '2027-12-13T09:00:00Z', '2027-12-15T21:00:00Z', false)] } }
      : endpoint === '/modules' ? { data: { modules: [{ id: 'calendar', enabled: true, visible: true }] } } : { data: {} });
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><Dashboard /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText('Berlin party')).toBeInTheDocument();
    expect(screen.queryByText('Berlin fair')).toBeNull();
    // Monday 22:00 to Thursday 10:00 in Auckland, where it is Wednesday.
    expect(screen.getByRole('link', { name: /Retreat/ })).toHaveTextContent('Mon 22:00RetreatUntil Thu 10:00');
  } finally {
    vi.useRealTimers();
  }
});

it('on a night the clocks change, a length button sets that much time, shows itself as chosen and is saved so', () => {
  const update = vi.fn();
  const actions = { create: {}, update: { mutate: update }, remove: {}, invite: {}, cancelMove: {} } as never;
  const open = (start: string, end: string) => {
    const { unmount } = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
      <EventDialog target={{ kind: 'edit', event: event('night', 'Night shift', start, end, false) as never }} onClose={() => {}} calendars={[calendar] as never} accounts={[account] as never} actions={actions} timezone="Europe/Berlin" />
    </MemoryRouter></QueryClientProvider>);
    return unmount;
  };
  // 01:30 in winter time; 02:00 to 03:00 does not exist that night.
  let close = open('2027-03-28T00:30:00.000Z', '2027-03-28T00:45:00.000Z');
  fireEvent.click(screen.getByRole('radio', { name: '1 h' }));
  expect(screen.getByLabelText('End')).toHaveValue('2027-03-28T03:30');
  expect(screen.getByRole('radio', { name: '1 h' })).toBeChecked();
  close();
  // 01:30 in summer time; 02:30 comes twice that night, and two hours later is the second one.
  close = open('2027-10-30T23:30:00.000Z', '2027-10-30T23:45:00.000Z');
  fireEvent.click(screen.getByRole('radio', { name: '2 h' }));
  expect(screen.getByLabelText('End')).toHaveValue('2027-10-31T02:30');
  expect(screen.getByRole('radio', { name: '2 h' })).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(update.mock.calls[0][0].event).toMatchObject({ start_time: '2027-10-30T23:30:00.000Z', end_time: '2027-10-31T01:30:00.000Z' });
  close();
  open('2027-10-30T23:30:00.000Z', '2027-10-31T01:30:00.000Z');
  expect(screen.getByRole('radio', { name: '2 h' })).toBeChecked();
});

it('an opened event keeps its length when its Start is changed, until an End is typed', () => {
  const actions = { create: {}, update: {}, remove: {}, invite: {}, cancelMove: {} } as never;
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
    <EventDialog target={{ kind: 'edit', event: event('talk', 'Talk', '2027-05-10T08:00:00.000Z', '2027-05-10T09:30:00.000Z', false) as never }} onClose={() => {}} calendars={[calendar] as never} accounts={[account] as never} actions={actions} timezone="Europe/Berlin" />
  </MemoryRouter></QueryClientProvider>);
  fireEvent.change(screen.getByLabelText('Start'), { target: { value: '2027-05-11T14:00' } });
  expect(screen.getByLabelText('End')).toHaveValue('2027-05-11T15:30');
  fireEvent.change(screen.getByLabelText('End'), { target: { value: '2027-05-11T18:00' } });
  fireEvent.change(screen.getByLabelText('Start'), { target: { value: '2027-05-11T15:00' } });
  expect(screen.getByLabelText('End')).toHaveValue('2027-05-11T18:00');
});

it('an all-day event keeps its number of days over a clock change, also where the clocks skip midnight', () => {
  const update = vi.fn();
  const actions = { create: {}, update: { mutate: update }, remove: {}, invite: {}, cancelMove: {} } as never;
  const open = (timezone: string, start: string, end: string, allDay: boolean) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
    <EventDialog target={{ kind: 'edit', event: event('fair', 'Fair', start, end, allDay) as never }} onClose={() => {}} calendars={[calendar] as never} accounts={[account] as never} actions={actions} timezone={timezone} />
  </MemoryRouter></QueryClientProvider>).unmount;
  // 23:30 to 23:30 two days later in Berlin, made all day and moved to the days before the clocks go forward.
  let close = open('Europe/Berlin', '2027-05-10T21:30:00.000Z', '2027-05-12T21:30:00.000Z', false);
  fireEvent.click(screen.getByRole('radio', { name: 'All day' }));
  fireEvent.change(screen.getByLabelText('Start'), { target: { value: '2027-03-26' } });
  expect(screen.getByLabelText('End')).toHaveValue('2027-03-28');
  close();
  // The one day that begins at 01:00 in Santiago is saved as that day, from its first moment.
  close = open('America/Santiago', '2027-09-07T03:00:00.000Z', '2027-09-08T02:59:00.000Z', true);
  fireEvent.change(screen.getByLabelText('Start'), { target: { value: '2027-09-05' } });
  fireEvent.change(screen.getByLabelText('End'), { target: { value: '2027-09-05' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(update.mock.calls[0][0].event).toMatchObject({ start_time: '2027-09-05T04:00:00.000Z', end_time: '2027-09-06T02:59:00.000Z', time_zone: 'America/Santiago' });
  close();
});

it('an event with more reminders than the dialog offers keeps them all when something else is changed', () => {
  const update = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
    <EventDialog target={{ kind: 'edit', event: { ...event('fair', 'Fair', '2027-05-10T08:00:00.000Z', '2027-05-10T09:00:00.000Z', false), reminders: [0, 5, 10, 30, 60] } as never }} onClose={() => {}}
      calendars={[calendar] as never} accounts={[account] as never} actions={{ create: {}, update: { mutate: update }, remove: {}, invite: {}, cancelMove: {} } as never} timezone="Europe/Berlin" />
  </MemoryRouter></QueryClientProvider>);
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Book fair' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(update.mock.calls[0][0].event).toMatchObject({ title: 'Book fair' });
  expect(update.mock.calls[0][0].event).not.toHaveProperty('reminders');
});
