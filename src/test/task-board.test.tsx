import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TodoPage from '@/pages/TodoPage';
import { AuthContext } from '@/contexts/auth-context';
import { api } from '@/lib/api';
import { normalizeCalendar, type CalendarCalendar, type CalendarEvent } from '@/lib/calendar-api';
import { SessionScopeContext } from '@/lib/session-scope';

// What only the browser holds on a board: a line shown where it was moved
// before the server answers, an answer that arrives after the list or the
// account changed, a title while it is a field, where focus goes, and what a
// screen reader is told. Who may move what is the server's
// (api/tests/task-assign-mysql-integration).

const state = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/contexts/useAuth', () => ({ useAuth: () => ({ user: { id: 'ada', timezone: 'UTC' } }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: state.toast }) }));
vi.mock('@/hooks/use-modules', () => ({ useModules: () => ({ isPending: false, isEnabled: () => true, canAccess: () => true, modules: [], pages: [] }) }));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

const STAMP = '2026-06-15T10:00:00.000Z';
const task = (id: string, patch: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id, user_id: 'ada', calendar_id: 'team', title: id, description: null, start_time: STAMP, end_time: STAMP, all_day: false, location: null, color: '#3b82f6',
  recurrence: null, reminder_minutes: null, reminders: null, todo_status: null, is_todo_only: true, done_at: null, created_at: STAMP, updated_at: STAMP,
  subtasks: [], attendees: [], assignee: null, assigned_by_name: null, ...patch,
});
const list = (id: string, name: string): CalendarCalendar => normalizeCalendar({
  id, name, user_id: 'ada', account_id: 'local', external_id: null, color: '#3b82f6', is_visible: true, auto_todo_enabled: true, read_only: false, is_primary: false,
  sync_token: null, account_provider: 'local', account_display_name: null, account_email: null, created_at: STAMP, updated_at: STAMP, takes_assignees: true,
});
const tasks = [
  task('Write copy', { sort_rank: 100 }), task('Order prints', { sort_rank: 200 }),
  task('Design poster', { sort_rank: 300, todo_status: 'in_progress' }), task('Buy milk', { calendar_id: 'home', sort_rank: 400 }),
];

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
// By state has a region per state, which the checks of where a line stands read.
const BY_STATE = '/todo?view=board&list=team&by=state';
const mount = (scope = { ended: false }, path = BY_STATE, me?: string, client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })) => {
  return render(
    <SessionScopeContext.Provider value={scope}>
      <AuthContext.Provider value={me ? { user: { id: me, email: `${me}@example.com`, full_name: 'Ada Example' } } as never : undefined}>
        <QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><TodoPage /></MemoryRouter></QueryClientProvider>
      </AuthContext.Provider>
    </SessionScopeContext.Provider>,
  );
};
const column = (name: string) => screen.findByRole('region', { name });
const NOTHING = ['Nothing in progress', 'Nothing done yet'];
const cards = async (name: string) => within(await column(name)).queryAllByRole('listitem').map(item => item.textContent).filter(text => !NOTHING.includes(text ?? ''));
const fromMenu = async (card: string, entry: string) => {
  fireEvent.pointerDown(await screen.findByRole('button', { name: `More actions for ${card}` }), { button: 0, ctrlKey: false });
  fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: entry }));
};

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {};
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  vi.mocked(api.get).mockImplementation(async (path: string) => {
    if (path.startsWith('/calendar/events')) return { data: { events: tasks } };
    if (path === '/calendar/calendars') return { data: { calendars: [list('team', 'Team'), list('home', 'Home')] } };
    if (path.includes('/assignees')) return { data: { people: [{ id: 'ben', full_name: 'Ben Example', email: 'ben@example.com', sees: true, offer: null }] } };
    return { data: {} };
  });
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe('the board', () => {
  // dnd-kit measures groups and lines; jsdom reports no sizes, so each gets a box from its outermost card (a state's panel, a person's card) and its place in its group.
  // To do stands first here, where the copy under the pointer is measured.
  const STATES: Record<string, number> = { 'To do': 0, 'In progress': 1, Done: 2 };
  const measured = () => {
    const original = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      const element = this as Element;
      let section = element.closest('section');
      for (let outer = section?.parentElement?.closest('section'); outer; outer = outer.parentElement?.closest('section')) section = outer;
      const left = (STATES[section?.getAttribute('aria-label') ?? ''] ?? (section?.parentElement ? Array.from(section.parentElement.children).indexOf(section) : 0)) * 300;
      // The copy under the pointer is measured by its list, which stands where the first card does.
      const card = element.closest('li') ?? (section ? null : element.querySelector('li'));
      const top = card?.parentElement ? 40 + Array.from(card.parentElement.children).indexOf(card) * 60 : 0;
      const height = card ? 50 : 400;
      return { x: left, y: top, top, left, width: 280, height, right: left + 280, bottom: top + height, toJSON() { return this; } } as DOMRect;
    };
    return () => { Element.prototype.getBoundingClientRect = original; };
  };

  it('moves a line to In progress with the keyboard, says each step, and puts it back with the server\'s words when the move is refused', async () => {
    const restore = measured();
    try {
      const answer = deferred<{ error: string; code: string; status: number }>();
      vi.mocked(api.put).mockReturnValue(answer.promise as never);
      mount();
      expect(await cards('To do')).toEqual(['Write copy', 'Order prints']);
      const handle = screen.getByRole('button', { name: 'Move Write copy' });
      handle.focus();
      await act(async () => { fireEvent.keyDown(handle, { code: 'Space', key: ' ' }); });
      await waitFor(() => expect(screen.getByText('Picked up Write copy, position 1 of 2 in To do.')).toBeInTheDocument());
      await act(async () => { fireEvent.keyDown(handle, { code: 'ArrowRight', key: 'ArrowRight' }); });
      await waitFor(() => expect(screen.getByText('Write copy is over In progress.')).toBeInTheDocument());
      await act(async () => { fireEvent.keyDown(handle, { code: 'Space', key: ' ' }); });
      await waitFor(() => expect(screen.getByText('Write copy moved to In progress.')).toBeInTheDocument());
      expect(api.put).toHaveBeenCalledWith('/calendar/events/Write copy/todo-status', expect.objectContaining({ todo_status: 'in_progress' }));
      // Shown where it was dropped while the server has not answered.
      expect(await cards('In progress')).toEqual(['Write copy', 'Design poster']);
      // The line is a new element in its new place; its handle has the focus the old one held.
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Move Write copy' })));
      await act(async () => { answer.resolve({ error: 'You cannot change this calendar.', code: 'CALENDAR_FORBIDDEN', status: 403 }); });
      await waitFor(async () => expect(await cards('To do')).toEqual(['Write copy', 'Order prints']));
      expect(await cards('In progress')).toEqual(['Design poster']);
      expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'You cannot change this calendar.' }));
      // Back in its old place it is a new element again, and its handle takes the focus there too.
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Move Write copy' })));
    } finally { restore(); }
  });

  it('keeps focus on a line moved from its menu when the move is refused, and follows a ticked line to Done', async () => {
    const answer = deferred<{ error: string; code: string; status: number }>();
    vi.mocked(api.put).mockReturnValueOnce(answer.promise as never);
    mount();
    await fromMenu('Write copy', 'Move to In progress');
    expect(await cards('In progress')).toEqual(['Write copy', 'Design poster']);
    await act(async () => { answer.resolve({ error: 'You cannot change this calendar.', code: 'CALENDAR_FORBIDDEN', status: 403 }); });
    await waitFor(async () => expect(await cards('To do')).toEqual(['Write copy', 'Order prints']));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'More actions for Write copy' })));

    // The server keeps the tick, so the lists fetched after it show it too.
    const done = task('Design poster', { todo_status: 'done', done_at: STAMP });
    vi.mocked(api.get).mockImplementation(async (path: string) => path === '/calendar/calendars'
      ? { data: { calendars: [list('team', 'Team')] } } : { data: { events: tasks.map(entry => entry.id === done.id ? done : entry) } });
    vi.mocked(api.put).mockResolvedValueOnce({ data: { event: done } });
    const circle = screen.getByRole('button', { name: 'Mark Design poster done' });
    circle.focus();
    fireEvent.click(circle);
    await waitFor(async () => expect(await cards('Done')).toEqual([expect.stringContaining('Design poster')]));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Reopen Design poster' })));
  });

  it('ignores a second click on a circle within half a second of a move, and sends later clicks one after the other so the server keeps the last', async () => {
    const answers = [deferred<{ data: { event: CalendarEvent } }>(), deferred<{ data: { event: CalendarEvent } }>(), deferred<{ data: { event: CalendarEvent } }>()];
    for (const answer of answers) vi.mocked(api.put).mockReturnValueOnce(answer.promise as never);
    const clock = vi.spyOn(Date, 'now');
    try {
      clock.mockReturnValue(10_000);
      mount();
      expect(await cards('To do')).toEqual(['Write copy', 'Order prints']);
      // The lists fetched after each answer never arrive here, so only the answers themselves decide what shows.
      vi.mocked(api.get).mockImplementation(() => new Promise(() => {}));
      const sent = () => vi.mocked(api.put).mock.calls.map(([, body]) => (body as { todo_status: string | null }).todo_status);
      fireEvent.click(await screen.findByRole('button', { name: 'Start Write copy' }));
      // The line moved, so another circle may stand under the pointer: the second half of a double click does nothing.
      clock.mockReturnValue(10_300);
      fireEvent.click(await screen.findByRole('button', { name: 'Mark Write copy done' }));
      fireEvent.click(screen.getByRole('button', { name: 'Start Order prints' }));
      expect(await cards('In progress')).toEqual(['Write copy', 'Design poster']);
      // Later clicks each show at once; their writes wait for the one before.
      clock.mockReturnValue(11_000);
      fireEvent.click(screen.getByRole('button', { name: 'Mark Write copy done' }));
      clock.mockReturnValue(12_000);
      fireEvent.click(await screen.findByRole('button', { name: 'Reopen Write copy' }));
      expect(await cards('To do')).toEqual(['Write copy', 'Order prints']);
      await waitFor(() => expect(sent()).toEqual(['in_progress']));
      await act(async () => { answers[0].resolve({ data: { event: task('Write copy', { sort_rank: 100, todo_status: 'in_progress' }) } }); });
      await waitFor(() => expect(sent()).toEqual(['in_progress', 'done']));
      await act(async () => { answers[1].resolve({ data: { event: task('Write copy', { sort_rank: 100, todo_status: 'done', done_at: STAMP }) } }); });
      await waitFor(() => expect(sent()).toEqual(['in_progress', 'done', null]));
      await act(async () => { answers[2].resolve({ data: { event: task('Write copy', { sort_rank: 100 }) } }); });
      expect(await cards('To do')).toEqual(['Write copy', 'Order prints']);
      expect(await cards('In progress')).toEqual(['Design poster']);
      expect(await cards('Done')).toEqual([]);
    } finally { clock.mockRestore(); }
  });

  it('keeps focus on the handle of a line dropped with the keyboard on another person', async () => {
    const restore = measured();
    try {
      const ben = { id: 'ben', name: 'Ben Example', sees: true };
      let events = [task('Write copy'), task('Order prints', { assignee: ben })];
      vi.mocked(api.get).mockImplementation(async (path: string) => path === '/calendar/calendars'
        ? { data: { calendars: [list('team', 'Team')] } } : { data: { events } });
      vi.mocked(api.put).mockImplementation(async () => {
        events = [task('Write copy', { assignee: ben }), events[1]];
        return { data: { event: events[0] } };
      });
      mount(undefined, '/todo?view=board&list=team&by=person');
      const handle = await screen.findByRole('button', { name: 'Move Write copy' });
      handle.focus();
      await act(async () => { fireEvent.keyDown(handle, { code: 'Space', key: ' ' }); });
      await waitFor(() => expect(screen.getByText('Picked up Write copy, position 1 of 1 in Free to take.')).toBeInTheDocument());
      await act(async () => { fireEvent.keyDown(handle, { code: 'ArrowRight', key: 'ArrowRight' }); });
      await act(async () => { fireEvent.keyDown(handle, { code: 'Space', key: ' ' }); });
      await waitFor(() => expect(screen.getByText('Write copy moved to Ben Example.')).toBeInTheDocument());
      await waitFor(async () => expect(await cards('Ben Example')).toEqual(expect.arrayContaining([expect.stringContaining('Write copy')])));
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Move Write copy' })));
    } finally { restore(); }
  });

  it('gives the focus back to the line after a choice from its assign icon, also where the line moves to another card, and after its dialog closes', { timeout: 20_000 }, async () => {
    const ben = { id: 'ben', name: 'Ben Example', sees: true };
    let events = tasks;
    vi.mocked(api.get).mockImplementation(async (path: string) => path === '/calendar/calendars' ? { data: { calendars: [list('team', 'Team')] } }
      : path.includes('/assignees') ? { data: { people: [{ id: 'ben', full_name: 'Ben Example', email: 'ben@example.com', sees: true, offer: null }] } } : { data: { events } });
    vi.mocked(api.put).mockImplementation(async () => { events = events.map(entry => entry.id === 'Write copy' ? { ...entry, assignee: ben } : entry); return { data: { event: events[0] } }; });
    const menuOf = (title: string) => screen.getByRole('button', { name: `More actions for ${title}` });
    for (const path of ['/todo?view=board&list=team', '/todo?view=board&list=team&by=person']) {
      events = tasks;
      mount(undefined, path);
      const assign = await screen.findByRole('button', { name: 'Assign Write copy' });
      assign.focus();
      fireEvent.click(assign);
      fireEvent.click(await screen.findByRole('option', { name: /Ben Example/ }));
      await screen.findByRole('button', { name: 'Given to Ben Example' });
      await waitFor(() => expect(document.activeElement).toBe(menuOf('Write copy')));
      await fromMenu('Order prints', 'Open task');
      fireEvent.click(within(await screen.findByRole('dialog', { name: 'Edit task' })).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(document.activeElement).toBe(menuOf('Order prints')));
      cleanup();
    }
  });

  it('offers the list being looked at for a new task, and the default where all lists are shown or the list takes no task without a date', async () => {
    vi.mocked(api.get).mockImplementation(async (path: string) => path === '/calendar/calendars'
      ? { data: { calendars: [{ ...list('team', 'Team'), default_for_tasks: true }, list('home', 'Home'), { ...list('work', 'Work'), account_provider: 'caldav', takes_undated_tasks: false }] } }
      : { data: { events: [...tasks, task('Send report', { calendar_id: 'work' })] } });
    for (const [chosen, offered] of [['&list=home', 'Home'], ['', 'Team'], ['&list=work', 'Team']]) {
      mount(undefined, `/todo?view=board${chosen}`);
      fireEvent.click(await screen.findByRole('button', { name: 'Add a task' }));
      const dialog = await screen.findByRole('dialog', { name: 'New task' });
      await waitFor(() => expect(within(dialog).getByRole('combobox', { name: 'List' })).toHaveTextContent(offered));
      expect(within(dialog).queryByRole('status')).toBeNull();
      cleanup();
    }
  });

  it('gives nobody a free line that a refresh shows with someone else while it is held over a person', async () => {
    const restore = measured();
    try {
      const ben = { id: 'ben', name: 'Ben Example', sees: true }, cara = { id: 'cara', name: 'Cara Example', sees: true };
      let events = [task('Write copy'), task('Order prints', { assignee: ben }), task('Send invites', { assignee: cara })];
      vi.mocked(api.get).mockImplementation(async (path: string) => path === '/calendar/calendars'
        ? { data: { calendars: [list('team', 'Team')] } } : { data: { events } });
      const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
      mount(undefined, '/todo?view=board&list=team&by=person', undefined, client);
      const handle = await screen.findByRole('button', { name: 'Move Write copy' });
      handle.focus();
      await act(async () => { fireEvent.keyDown(handle, { code: 'Space', key: ' ' }); });
      await waitFor(() => expect(screen.getByText('Picked up Write copy, position 1 of 1 in Free to take.')).toBeInTheDocument());
      await act(async () => { fireEvent.keyDown(handle, { code: 'ArrowRight', key: 'ArrowRight' }); });
      await waitFor(() => expect(screen.getByText('Write copy is over Ben Example.')).toBeInTheDocument());
      // Cara takes it on her own device; this board learns it before the line is let go.
      events = [task('Write copy', { assignee: cara }), events[1], events[2]];
      await act(async () => { await client.invalidateQueries(); });
      await waitFor(async () => expect(await cards('Cara Example')).toEqual(expect.arrayContaining([expect.stringContaining('Write copy')])));
      await act(async () => { fireEvent.keyDown(screen.getByRole('button', { name: 'Move Write copy' }), { code: 'Space', key: ' ' }); });
      await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Changed in the meantime' })));
      expect(api.put).not.toHaveBeenCalled();
    } finally { restore(); }
  });

  it('says a move made from the menu, and an answer that arrives after another list was chosen moves nothing there', async () => {
    const answer = deferred<{ data: { event: CalendarEvent } }>();
    vi.mocked(api.put).mockReturnValue(answer.promise as never);
    mount();
    await fromMenu('Write copy', 'Move to In progress');
    expect(await screen.findByText('Write copy moved to In progress.')).toHaveAttribute('role', 'status');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'More actions for Write copy' })));
    fireEvent.click(screen.getByRole('radio', { name: /^Home/ }));
    expect(await cards('To do')).toEqual(['Buy milk']);
    await act(async () => { answer.resolve({ data: { event: task('Write copy', { todo_status: 'in_progress' }) } }); });
    expect(await cards('To do')).toEqual(['Buy milk']);
    expect(await cards('In progress')).toEqual([]);
  });

  it('shows a member\'s start of a free item as "You" at once, puts it back free in To do on a refusal, offers them no Done for it, and gives a claim and a release the opposite Undo', async () => {
    const ada = { id: 'ada', name: 'Ada Example', sees: true };
    const groupList = { ...list('team', 'Team'), user_id: null, owner_kind: 'group', group: { id: 'crew', name: 'Crew', member: true }, permission: 'contribute' };
    vi.mocked(api.get).mockImplementation(async (path: string) => path === '/calendar/calendars'
      ? { data: { calendars: [groupList] } } : { data: { events: [task('Write copy'), task('Order prints', { todo_status: 'in_progress', assignee: ada })] } });
    const answer = deferred<{ error: string; code: string; status: number }>();
    vi.mocked(api.put).mockReturnValueOnce(answer.promise as never);
    // The second start of the same item comes well after the first.
    const clock = vi.spyOn(Date, 'now').mockReturnValue(10_000);
    mount(undefined, BY_STATE, 'ada');
    const circle = await screen.findByRole('button', { name: 'Start Write copy' });
    expect(circle).toHaveAttribute('title', 'Move to In progress and take it');
    fireEvent.click(circle);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/calendar/events/Write copy/todo-status', expect.objectContaining({ todo_status: 'in_progress', claim: true })));
    const mark = async () => within(await column('In progress')).queryAllByRole('img', { name: /Ada Example/ }).map(person => person.textContent);
    await waitFor(async () => expect(await cards('In progress')).toEqual(expect.arrayContaining([expect.stringContaining('Write copy')])));
    expect(await mark()).toEqual(['You', 'You']);
    await act(async () => { answer.resolve({ error: 'This task has been taken or closed. Refresh the board.', code: 'TASK_UNAVAILABLE', status: 409 }); });
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Changed in the meantime' })));
    expect(await cards('To do')).toEqual(['Write copy']);
    expect(await mark()).toEqual(['You']);
    // Someone who only adds subtasks here may take a free item by starting it; finishing it is for whoever holds or edits it.
    fireEvent.pointerDown(screen.getByRole('button', { name: 'More actions for Write copy' }), { button: 0, ctrlKey: false });
    const entries = within(await screen.findByRole('menu'));
    expect(entries.getByRole('menuitem', { name: 'Move to Done' })).toHaveAttribute('aria-disabled', 'true');
    expect(entries.getByRole('menuitem', { name: 'Move to In progress' })).not.toHaveAttribute('aria-disabled');
    expect(entries.queryByRole('menuitem', { name: 'Move to In progress, keep it free' })).toBeNull();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());

    // Each notice's Undo sends the opposite flag: a claim is undone by a release, a release by a claim.
    const undo = (title: string) => act(async () => { state.toast.mock.calls.find(([notice]) => notice.title === title)![0].action.props.onClick(); });
    vi.mocked(api.put).mockResolvedValue({ data: { event: task('Write copy', { todo_status: 'in_progress', assignee: ada }) } });
    clock.mockReturnValue(20_000);
    fireEvent.click(await screen.findByRole('button', { name: 'Start Write copy' }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'In progress and yours' })));
    await undo('In progress and yours');
    await waitFor(() => expect(api.put).toHaveBeenLastCalledWith('/calendar/events/Write copy/todo-status', expect.objectContaining({ todo_status: null, release: true })));
    await fromMenu('Order prints', 'Move to To do');
    await waitFor(() => expect(api.put).toHaveBeenLastCalledWith('/calendar/events/Order prints/todo-status', expect.objectContaining({ todo_status: null, release: true })));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Back in To do and free again' })));
    await undo('Back in To do and free again');
    await waitFor(() => expect(api.put).toHaveBeenLastCalledWith('/calendar/events/Order prints/todo-status', expect.objectContaining({ todo_status: 'in_progress', claim: true })));
    clock.mockRestore();
  });

  it('moves a subtask of a project only between its states for someone who cannot edit the list: the shared order is not theirs', async () => {
    const restore = measured();
    try {
      const subtask = (id: string) => ({ id, event_id: 'Launch', user_id: 'ben', title: id, is_done: false, position: 0, created_at: STAMP, updated_at: STAMP, assignee: { id: 'ada', name: 'Ada Example', sees: true } });
      vi.mocked(api.get).mockImplementation(async (path: string) => path === '/calendar/calendars'
        ? { data: { calendars: [{ ...list('team', 'Team'), user_id: 'ben', permission: 'read' }] } }
        : { data: { events: [task('Launch', { user_id: 'ben', subtasks: [subtask('Book room'), subtask('Send invites')] })] } });
      mount(undefined, '/todo?view=board&project=Launch', 'ada');
      const handle = await screen.findByRole('button', { name: 'Move Book room' });
      handle.focus();
      await act(async () => { fireEvent.keyDown(handle, { code: 'Space', key: ' ' }); });
      await waitFor(() => expect(screen.getByText('Picked up Book room, position 1 of 2 in To do.')).toBeInTheDocument());
      await act(async () => { fireEvent.keyDown(handle, { code: 'ArrowDown', key: 'ArrowDown' }); });
      await act(async () => { fireEvent.keyDown(handle, { code: 'Space', key: ' ' }); });
      await waitFor(() => expect(screen.getByText('Book room stays in To do.')).toBeInTheDocument());
      expect(api.post).not.toHaveBeenCalled();
    } finally { restore(); }
  });

  it('goes back from a project opened on the board of all lists to all lists', async () => {
    const point = { id: 'Book room', event_id: 'Launch', user_id: 'ada', title: 'Book room', is_done: false, position: 0, created_at: STAMP, updated_at: STAMP, assignee: null };
    vi.mocked(api.get).mockImplementation(async (path: string) => path === '/calendar/calendars'
      ? { data: { calendars: [list('team', 'Team'), list('home', 'Home')] } }
      : { data: { events: [task('Launch', { subtasks: [point] }), task('Buy milk', { calendar_id: 'home' })] } });
    mount(undefined, '/todo?view=board&project=Launch');
    expect(await screen.findByRole('link', { name: 'Back to all lists' })).toHaveAttribute('href', '/todo?view=board');
  });

  it('shows every list when the address names one the person does not have', async () => {
    mount(undefined, '/todo?list=gone');
    expect(await screen.findByText('Buy milk')).toBeInTheDocument();
    expect(screen.getByText('Write copy')).toBeInTheDocument();
  });

  it('shows nothing of an answer that arrives after the account changed', async () => {
    const scope = { ended: false }, answer = deferred<{ error: string; code: string; status: number }>();
    vi.mocked(api.put).mockReturnValue(answer.promise as never);
    const first = mount(scope);
    await fromMenu('Write copy', 'Move to Done');
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    // Signed out and in as someone else: a new session with its own lists.
    scope.ended = true;
    first.unmount();
    mount();
    expect(await cards('To do')).toEqual(['Write copy', 'Order prints']);
    const fetched = vi.mocked(api.get).mock.calls.length;
    await act(async () => { answer.resolve({ error: 'Task not found', code: 'TASK_NOT_FOUND', status: 404 }); });
    expect(state.toast).not.toHaveBeenCalled();
    expect(vi.mocked(api.get).mock.calls.length).toBe(fetched);
    expect(await cards('To do')).toEqual(['Write copy', 'Order prints']);
  });

  it('opens a task from its menu in the dialog, also on a wide window', async () => {
    mount();
    await fromMenu('Write copy', 'Open task');
    expect(await screen.findByRole('dialog', { name: 'Edit task' })).toBeInTheDocument();
  });

  it('edits a title in place: Enter and leaving the field save, Escape and an emptied title keep the old one', async () => {
    const answer = deferred<{ data: { event: CalendarEvent } }>();
    vi.mocked(api.put).mockReturnValue(answer.promise as never);
    mount();
    const field = async (typed: string) => {
      fireEvent.click(await screen.findByRole('button', { name: 'Rename Write copy' }));
      const input = screen.getByRole('textbox', { name: 'Title of Write copy' });
      fireEvent.change(input, { target: { value: typed } });
      return input;
    };
    fireEvent.keyDown(await field('Write the leaflet'), { key: 'Escape' });
    fireEvent.keyDown(await field('   '), { key: 'Enter' });
    expect(api.put).not.toHaveBeenCalled();
    // Enter and Escape leave the focus on the title.
    expect(screen.getByRole('button', { name: 'Rename Write copy' })).toHaveFocus();
    fireEvent.keyDown(await field('Write the copy'), { key: 'Enter' });
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/calendar/events/Write copy', { title: 'Write the copy' }));
    // What was typed stands on the line while the server has not answered.
    expect(await cards('To do')).toEqual(['Write the copy', 'Order prints']);
    await act(async () => { answer.resolve({ data: { event: task('Write copy', { sort_rank: 100, title: 'Write the copy' }) } }); });
    fireEvent.click(await screen.findByRole('button', { name: 'Rename Order prints' }));
    const other = screen.getByRole('textbox', { name: 'Title of Order prints' });
    fireEvent.change(other, { target: { value: 'Order the prints' } });
    fireEvent.blur(other);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/calendar/events/Order prints', { title: 'Order the prints' }));
  });

  it('gives a line from a picker opened while it was free only while it is free, even after a refresh shows someone else', async () => {
    const cara = { id: 'cara', name: 'Cara Example', sees: true };
    let events = [task('Order prints')];
    vi.mocked(api.get).mockImplementation(async (path: string) => path === '/calendar/calendars' ? { data: { calendars: [list('team', 'Team')] } }
      : path.includes('/assignees') ? { data: { people: [{ id: 'ben', full_name: 'Ben Example', email: 'ben@example.com', sees: true, offer: null }] } } : { data: { events } });
    vi.mocked(api.put).mockResolvedValue({ data: {} });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    mount(undefined, BY_STATE, undefined, client);
    await fromMenu('Order prints', 'Assign…');
    await screen.findByPlaceholderText('Name or email');
    // Cara takes it on her own device while the picker is open.
    events = [task('Order prints', { assignee: cara })];
    await act(async () => { await client.invalidateQueries(); });
    fireEvent.click(await screen.findByText('Ben Example'));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ assignee_id: 'ben', if_free: true })));
  });

  it('returns focus from the assignee picker to the control that opened it', async () => {
    mount();
    await fromMenu('Order prints', 'Assign…');
    const search = await screen.findByPlaceholderText('Name or email');
    expect(await screen.findByText('Ben Example')).toBeInTheDocument();
    fireEvent.keyDown(search, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByPlaceholderText('Name or email')).not.toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'More actions for Order prints' })));
  });
});
