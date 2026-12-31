import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TodoPage from '@/pages/TodoPage';
import { EditTaskDialog } from '@/components/todo/TaskDialogs';
import type { TaskActions } from '@/hooks/use-task-actions';
import { api } from '@/lib/api';
import type { CalendarEvent } from '@/lib/calendar-api';

const state = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/contexts/useAuth', () => ({ useAuth: () => ({ user: { id: 'owner', timezone: 'UTC' } }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: state.toast }) }));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

const hour = 3600_000;
const iso = (offset: number) => new Date(Date.now() + offset).toISOString();
const task = (id: string, patch: Partial<CalendarEvent>): CalendarEvent => ({
  id, user_id: 'owner', calendar_id: 'calendar-1', title: id, description: null, start_time: iso(hour), end_time: iso(2 * hour),
  all_day: false, location: null, color: '#3b82f6', recurrence: null, reminder_minutes: null, reminders: [0], todo_status: null,
  is_todo_only: false, done_at: null, created_at: iso(-hour), updated_at: iso(-hour), subtasks: [], attendees: [], ...patch,
});
const tasks = [
  task('Car service', { start_time: iso(-48 * hour), end_time: iso(-47 * hour), subtasks: [{ id: 's0', event_id: 'Car service', user_id: 'owner', title: 'Call the garage', is_done: false, position: 0, created_at: iso(-hour), updated_at: iso(-hour) }] }),
  task('Order printer ink', { start_time: iso(72 * hour), end_time: iso(73 * hour) }),
  task('Plan holiday', { is_todo_only: true }),
  task('Filed taxes', { todo_status: 'done', done_at: iso(-hour) }),
];

function mount(path = '/todo') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><TodoPage /></MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  vi.mocked(api.get).mockImplementation(async (path: string) => {
    if (path.startsWith('/calendar/events')) return { data: { events: tasks } };
    if (path === '/calendar/calendars') return { data: { calendars: [] } };
    return { data: { modules: [] } };
  });
  vi.mocked(api.put).mockResolvedValue({ data: { event: tasks[0] } });
  vi.mocked(api.post).mockResolvedValue({ data: { subtask: { id: 's1', title: 'Book a slot', is_done: false, position: 0 } } });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); });

describe('ToDo', () => {
  it('groups open tasks by when they are due and keeps done tasks out of the open view', async () => {
    mount();
    const overdue = await screen.findByRole('region', { name: 'Overdue' });
    expect(within(overdue).getByText('Car service')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Later' })).getByText('Order printer ink')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'No date' })).getByText('Plan holiday')).toBeInTheDocument();
    expect(screen.queryByText('Filed taxes')).not.toBeInTheDocument();
  });

  it('edits a task without a reminder as one: none shown, none sent', async () => {
    const plain = task('Water', { reminders: null });
    const update = vi.fn();
    render(<EditTaskDialog task={plain} onClose={() => {}} actions={{ update: { mutate: update, isPending: false } } as unknown as TaskActions} timezone="UTC" />);
    expect(screen.queryByRole('combobox', { name: 'Reminder 1' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Water the plants' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(update.mock.calls[0][0].update).toMatchObject({ title: 'Water the plants' });
    expect(update.mock.calls[0][0].update).not.toHaveProperty('reminders');
  });

  it('opens a view from the panel and from the address, with reopen for done tasks', async () => {
    mount('/todo?view=done');
    fireEvent.click(await screen.findByRole('button', { name: 'Reopen Filed taxes' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/calendar/events/Filed taxes/todo-status', expect.objectContaining({ todo_status: null })));
    fireEvent.click(screen.getByRole('radio', { name: /^Overdue/ }));
    expect(await screen.findByText('Car service')).toBeInTheDocument();
    expect(screen.queryByText('Order printer ink')).not.toBeInTheDocument();
  });

  it('lists only calendars that show in ToDo, and an open list switched off falls back to all lists', async () => {
    const list = (id: string, name: string, shown: boolean) => ({ id, user_id: 'owner', name, color: '#2563eb', is_visible: true, auto_todo_enabled: shown, read_only: false, permission: 'manage' });
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path.startsWith('/calendar/events')) return { data: { events: tasks } };
      if (path === '/calendar/calendars') return { data: { calendars: [list('calendar-1', 'Personal', true), list('calendar-2', 'Errands', true), list('calendar-3', 'Office hours', false)] } };
      return { data: { modules: [] } };
    });
    mount('/todo?list=calendar-3');
    expect(await screen.findByRole('radio', { name: /^Errands/ })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /^Office hours/ })).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'All lists' })).toBeChecked();
  });

  it('scrolls to the task a link names, and to the next date of a repeating task for one of its later dates', async () => {
    const scrolled: string[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function () { scrolled.push((this as Element).id); };
    try {
      const watering = (id: string, days: number) => task(id, { series_key: 'watering', start_time: iso(days * 24 * hour), end_time: iso(days * 24 * hour + hour) });
      vi.mocked(api.get).mockImplementation(async (path: string) => path.startsWith('/calendar/events') ? { data: { events: [...tasks, watering('week-1', 7), watering('week-2', 14)] } } : { data: { calendars: [], modules: [] } });
      mount('/todo?task=Plan holiday');
      await waitFor(() => expect(scrolled).toEqual(['task-Plan holiday']));
      cleanup();
      mount('/todo?task=week-2');
      await waitFor(() => expect(scrolled).toEqual(['task-Plan holiday', 'task-week-1']));
    } finally { Element.prototype.scrollIntoView = original; }
  });

  it('ticks a subtask nobody holds without a notice, and one given to someone with its Undo', async () => {
    const point = (id: string, extra = {}) => ({ id, event_id: 'Move house', user_id: 'owner', title: id, is_done: false, position: 0, created_at: iso(-hour), updated_at: iso(-hour), ...extra });
    const points = [point('Pack books'), point('Rent a van', { assignee: { id: 'ben', name: 'Ben Example', sees: true } })];
    vi.mocked(api.get).mockImplementation(async (path: string) => path.startsWith('/calendar/events') ? { data: { events: [task('Move house', { is_todo_only: true, subtasks: points })] } } : { data: { calendars: [], modules: [] } });
    vi.mocked(api.put).mockImplementation(async (path: string) => ({ data: { subtask: { ...points.find(entry => path.endsWith(entry.id)), state: 'in_progress' } } }));
    mount();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Rent a van' }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Moved to In progress', action: expect.anything() })));
    state.toast.mockClear();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pack books' }));
    await waitFor(() => expect(api.put).toHaveBeenLastCalledWith('/calendar/events/Move house/subtasks/Pack books', expect.objectContaining({ state: 'in_progress' })));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
    expect(state.toast).not.toHaveBeenCalled();
  });

  it('gives the focus back to the task\'s menu after its dialog closes, also where the new date moved it to another section', { timeout: 20_000 }, async () => {
    let events = tasks;
    vi.mocked(api.get).mockImplementation(async (path: string) => path.startsWith('/calendar/events') ? { data: { events } } : { data: { calendars: [], modules: [] } });
    vi.mocked(api.put).mockImplementation(async () => { events = tasks.map(entry => entry.id === 'Car service' ? { ...entry, start_time: iso(72 * hour), end_time: iso(73 * hour) } : entry); return { data: { event: events[0] } }; });
    mount();
    for (const [answer, section] of [['Cancel', 'Overdue'], ['Save changes', 'Later']]) {
      fireEvent.pointerDown(await screen.findByRole('button', { name: 'More actions for Car service' }), { button: 0, ctrlKey: false });
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
      fireEvent.click(within(await screen.findByRole('dialog', { name: 'Edit task' })).getByRole('button', { name: answer }));
      await waitFor(() => expect(within(screen.getByRole('region', { name: section })).getByRole('button', { name: 'More actions for Car service' })).toHaveFocus());
    }
  });

  // Coming back to the window asks for the list again, as a return to the page does.
  const askAgain = () => act(() => { focusManager.setFocused(false); focusManager.setFocused(true); });
  const eventsAnswer = (answer: () => Promise<{ data: unknown }>) => vi.mocked(api.get).mockImplementation(async (path: string) =>
    path.startsWith('/calendar/events') ? answer() : { data: { calendars: [], modules: [] } });

  it('keeps the tasks when a refresh fails, and says how old they are', async () => {
    mount();
    await screen.findByText('Car service');
    eventsAnswer(() => Promise.reject(new Error('Server unreachable')));
    askAgain();
    expect(await screen.findByText(/Showing the list from \d\d:\d\d/)).toHaveTextContent('Could not update.');
    expect(screen.getByText('Car service')).toBeInTheDocument();
    expect(screen.queryByText('Could not load tasks')).not.toBeInTheDocument();

    eventsAnswer(async () => ({ data: { events: tasks } }));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByText(/Could not update/)).not.toBeInTheDocument());
    expect(screen.getByText('Car service')).toBeInTheDocument();
  });

  it('shows no updating line while a refresh behind the list takes its time', async () => {
    mount();
    await screen.findByText('Car service');
    const asked = () => vi.mocked(api.get).mock.calls.filter(([path]) => path.startsWith('/calendar/events')).length;
    const before = asked();
    vi.useFakeTimers();
    eventsAnswer(() => new Promise(() => {}));
    askAgain();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(asked()).toBe(before + 1);
    expect(screen.queryByText('Updating…')).not.toBeInTheDocument();
    expect(screen.getByText('Car service')).toBeInTheDocument();
  });
});
