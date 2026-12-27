import { cleanup, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import type { CalendarEvent } from '@/lib/calendar-api';
import { DEFAULT_CALENDAR_SETTINGS, defaultsResolved, type UserSettingValues } from '@/lib/settings-api';
import { showNotification } from '@/utils/service-worker';
import { useCalendarNotifications } from '@/hooks/use-calendar-notifications';
import { userSettingsAnswer } from './settings-fixtures';
import { AppLockContext, type AppLockValue } from '@/hooks/use-app-lock';
import { fakeAppLock } from './helpers/app-lock';

// The in-page reminder fallback (an offline page that is still open) must
// show no more than the server's reminders would: the person's reminder
// level and each calendar's switch apply to it too.
const state = vi.hoisted(() => ({ detail: 'full' as UserSettingValues['reminder_notification_detail'], push: true }));
vi.mock('@/contexts/useAuth', () => ({ useAuth: () => ({ user: { id: 'owner' } }) }));
vi.mock('@/hooks/use-modules', () => ({ useModules: () => ({ modules: [{ id: 'calendar', enabled: true, background: true }] }) }));
vi.mock('@/lib/platform', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/platform')>()), isOnline: () => false }));
vi.mock('@/utils/service-worker', () => ({ pushEnabledForUser: () => state.push, showNotification: vi.fn(async () => true) }));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));

// Reminders due a minute ago, so the timers fire at once.
const start = new Date(Date.now() - 60000).toISOString();
const event = (id: string, calendar_id: string, title: string, todo = false): CalendarEvent => ({
  id, user_id: 'owner', calendar_id, title, description: null, start_time: start, end_time: start, all_day: false, location: null, color: '#2563eb',
  recurrence: null, reminder_minutes: 0, reminders: [0], todo_status: null, is_todo_only: todo, done_at: null, created_at: start, updated_at: start, subtasks: [], attendees: [],
});
const events = [event('e-1', 'cal-on', 'Dentist at 10'), event('e-2', 'cal-off', 'Private appointment'), event('e-3', 'cal-on', 'Buy milk', true)];

function Host() { useCalendarNotifications(); return null; }
function mount(lock: AppLockValue = fakeAppLock()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><AppLockContext.Provider value={lock}><Host /></AppLockContext.Provider></QueryClientProvider>);
}

beforeEach(() => {
  state.detail = 'full';
  state.push = true;
  vi.mocked(api.get).mockImplementation(async (path: string) => {
    if (path.startsWith('/calendar/events')) return { data: { events } };
    if (path === '/settings/values/calendars') return { data: { calendars: { 'cal-off': defaultsResolved({ ...DEFAULT_CALENDAR_SETTINGS, notify_enabled: false }) } } };
    if (path === '/settings/values') return userSettingsAnswer({ reminder_notification_detail: state.detail });
    return { data: {} };
  });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const eventRequests = () => vi.mocked(api.get).mock.calls.map(([path]) => String(path)).filter(path => path.startsWith('/calendar/events'));

describe('local calendar reminders', () => {
  it('loads no events while notifications are off on this device, and otherwise only the coming days', async () => {
    state.push = false;
    mount();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/settings/values/calendars', expect.anything()));
    expect(eventRequests()).toEqual([]);
    cleanup();
    state.push = true;
    mount();
    await waitFor(() => expect(eventRequests()).toHaveLength(1));
    const asked = new URLSearchParams(eventRequests()[0].split('?')[1]);
    const [from, to] = [asked.get('range_start'), asked.get('range_end')].map(value => Date.parse(value ?? ''));
    expect(from).toBeLessThanOrEqual(Date.now());
    expect(to).toBeGreaterThanOrEqual(Date.now() + 8 * 86400000);
    expect(to - from).toBeLessThanOrEqual(9 * 86400000);
  });

  it('skips a calendar whose notifications are off and otherwise shows the title', async () => {
    mount();
    await waitFor(() => expect(showNotification).toHaveBeenCalledTimes(2));
    expect(showNotification).toHaveBeenCalledWith('Dentist at 10', expect.objectContaining({ body: 'Event is starting now', data: expect.objectContaining({ eventId: 'e-1', url: '/calendar' }) }));
    expect(showNotification).toHaveBeenCalledWith('Buy milk', expect.objectContaining({ data: expect.objectContaining({ eventId: 'e-3', url: '/todo' }) }));
    expect(vi.mocked(showNotification).mock.calls.some(([title]) => title === 'Private appointment')).toBe(false);
  });

  it('at level none shows only that a reminder is due, as the server does', async () => {
    state.detail = 'none';
    mount();
    await waitFor(() => expect(showNotification).toHaveBeenCalledTimes(2));
    expect(showNotification).toHaveBeenCalledWith('Event reminder', expect.objectContaining({ body: '', data: expect.objectContaining({ eventId: 'e-1' }) }));
    expect(showNotification).toHaveBeenCalledWith('ToDo reminder', expect.objectContaining({ body: '', data: expect.objectContaining({ eventId: 'e-3' }) }));
    for (const [title, options] of vi.mocked(showNotification).mock.calls) {
      expect(`${title} ${options?.body ?? ''}`).not.toMatch(/Dentist|milk|Private/);
    }
  });

  it('while the app lock covers Calendar, still shows what the reminder level allows', async () => {
    mount(fakeAppLock({ status: 'locked', scope: ['calendar'] }));
    await waitFor(() => expect(showNotification).toHaveBeenCalledTimes(2));
    expect(showNotification).toHaveBeenCalledWith('Dentist at 10', expect.objectContaining({ body: 'Event is starting now', data: expect.objectContaining({ eventId: 'e-1', module: 'calendar' }) }));
  });
});
