import { createECDH, randomBytes } from 'node:crypto';
import { test } from '@e2e-dev/web';
import { expect, type Screen } from 'e2e';
import type { Page } from 'playwright-core';
import { people, runId, stack } from '../support/env.ts';
import { ok, pageApi, signIn, type ApiCall } from '../support/api.ts';
import { dbRead } from '../support/db.ts';
import { centreOf, longPressDrag, mouseDrag, onlyOn } from '../support/ui.ts';
import { createGroup, seededId, sweep } from '../organisation/organisation-helpers.ts';
import { makeCalendar, removeCalendars, removeSharedCalendars, share } from '../calendar/shared-helpers.ts';
import { secondBrowser, shows } from '../chat/chat-helpers.ts';

// Team tasks: a task or subtask is given to a colleague, who finds it under
// "Assigned to me" and moves it between To do, In progress and Done; a board
// shows one list or all of them by project, by state or by person. Alex is in
// the test's browser, Blair in a second one. Who may do what is proven against
// the database (api/tests/task-assign-mysql-integration.test.cts).

interface Task { id: string; title: string; todo_status: string | null; assignee: { id: string } | null; subtasks: { id: string; title: string; state: string; assignee: { id: string } | null }[] }

const TASKS = '/api/calendar/events?include_todos=true&respect_auto_todo=true';
const taskOf = async (api: ApiCall, id: string) => ok(await api<{ events: Task[] }>('GET', TASKS), 'tasks').events.find((task) => task.id === id);
const newTask = async (api: ApiCall, calendarId: string, title: string) =>
  ok(await api<{ event: Task }>('POST', '/api/calendar/events', { calendar_id: calendarId, title, is_todo_only: true, reminders: null }), title).event;
const blairsBrowser = () => secondBrowser({ email: people.blair.email } as Parameters<typeof secondBrowser>[0]);
/** An item's line in a card of the board: a project's, a state's or a person's. */
const line = (screen: Screen, card: string, title: string) => screen.getByRole('region', card).getByRole('listitem').filter({ hasText: title });
const theirLine = (page: Page, card: string, title: string) => page.getByRole('region', { name: card, exact: true }).getByRole('listitem').filter({ hasText: title });
/** What the person was told about an item, newest first: the notices of the task-assigned kind ('assigned', 'done', 'handed_back'). */
const notices = async (userId: string, eventId: string) =>
  (await dbRead<{ payload: unknown }>("SELECT payload FROM notification_events WHERE user_id = ? AND kind = 'task-assigned' AND source_id = ? ORDER BY created_at DESC", [userId, eventId]))
    // The driver may hand the JSON column back parsed.
    .map((row) => ((typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload) as { notice: string }).notice);
/**
 * A notice is stored only for a person with a reachable device: they get a
 * push channel of a synthetic endpoint. The push service refuses it at the
 * first delivery and the server drops it then, so it is made right before
 * the step whose notice a test reads (a new one replaces the helper's last).
 */
async function reachable(api: ApiCall) {
  const endpoint = `https://fcm.googleapis.com/fcm/send/e2e-team-tasks-${runId()}`;
  const keys = { p256dh: createECDH('prime256v1').generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') };
  ok(await api('POST', '/api/notifications/subscription', { subscription: { endpoint, keys } }), 'push channel');
}

test('[39.1-02 39.1-03] a subtask is given to someone who cannot see the list yet: the list is shared, they start and finish it from "Assigned to me", and the assigner sees the progress and is told', { session: 'alex', timeout: 360_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'phone');
  const alex: ApiCall = await signIn('alex');
  const blair: ApiCall = await signIn('blair');
  const clean = async () => { await removeCalendars(alex); await sweep(); };
  await clean();
  const other = await blairsBrowser();
  try {
    const run = runId();
    const alexId = await seededId('alex'), blairId = await seededId('blair');
    // A member reaches the people of their own groups.
    await createGroup('Launch', [alexId, blairId]);
    const list = await makeCalendar(alex, `e2e Launch ${run}`);
    const project = await newTask(alex, list.id, `Launch ${run}`);
    const step = `Proofread ${run}`;
    const { subtask } = ok(await alex<{ subtask: { id: string } }>('POST', `/api/calendar/events/${project.id}/subtasks`, { title: step }), 'subtask');

    // Alex gives the subtask to Blair, who does not see the list: UniHub asks, then shares and assigns.
    await app.open(`/todo?list=${list.id}`);
    await reachable(blair);
    await screen.getByRole('button', `More actions for ${step}`).tap();
    await screen.getByRole('menuitem', 'Assign…', { exact: true }).tap();
    await screen.getByPlaceholder('Name or email').fill('Blair');
    await screen.getByRole('option').filter({ hasText: people.blair.name }).filter({ hasText: 'Share to assign' }).tap();
    await expect(screen.getByRole('alertdialog').getByText(`Share ${list.name} with ${people.blair.name}?`, { exact: true })).toBeVisible();
    await screen.getByRole('button', 'Share and assign', { exact: true }).tap();
    await expect(screen.getByRole('button', `Given to ${people.blair.name}`)).toBeVisible();
    await expect.poll(async () => (await taskOf(blair, project.id))?.subtasks[0]?.assignee?.id, { timeout: 15_000 }).toBe(blairId);
    await expect.poll(() => notices(blairId, project.id), { timeout: 15_000 }).toEqual(['assigned']);

    // Blair finds it under "Assigned to me" with its project and who gave it, starts it and ticks it.
    const page = other.page;
    await page.goto(`${stack.url}/todo?view=assigned`);
    const mine = page.getByRole('listitem').filter({ hasText: step });
    await shows(mine.getByRole('link', { name: project.title, exact: true }), 60_000);
    await shows(mine.getByText(`from ${people.alex.name}`, { exact: true }));
    await mine.getByRole('button', { name: `More actions for ${step}`, exact: true }).click();
    await page.getByRole('menuitem', { name: 'Start', exact: true }).click();
    await shows(mine.getByText('In progress', { exact: true }));
    await reachable(alex);
    await mine.getByRole('button', { name: `Mark ${step} done`, exact: true }).click();
    await expect.poll(async () => (await taskOf(alex, project.id))?.subtasks[0]?.state, { timeout: 15_000 }).toBe('done');

    // Alex's list follows without a reload, and Alex is told it is done.
    await expect(screen.getByRole('listitem').filter({ hasText: project.title }).getByText('1 of 1 done', { exact: true })).toBeVisible();
    await expect.poll(() => notices(alexId, project.id), { timeout: 15_000 }).toEqual(['done']);
  } finally {
    await other.browser.close();
    await clean();
  }
});

test('[39.1-05] on a group\'s task list a click on a free item\'s circle takes it and a move back frees it, a colleague\'s board follows, a title is renamed in place, and by person free items are given from a card and by a drop', { session: 'alex', timeout: 420_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const alex: ApiCall = await signIn('alex');
  const admin: ApiCall = await signIn('admin');
  const clean = async () => { await removeSharedCalendars(); await sweep(); };
  await clean();
  const other = await blairsBrowser();
  try {
    const run = runId();
    const alexId = await seededId('alex'), blairId = await seededId('blair');
    const group = await createGroup('Board', [alexId, blairId]);
    // The group's task list: every member edits it, so each may assign.
    const { calendar: list } = ok(await admin<{ calendar: { id: string } }>('POST', '/api/calendar/shared-calendars', { name: `e2e Board ${run}`, group_id: group.id, group_tasks: true }), 'the group\'s task list');
    const project = await newTask(alex, list.id, `Launch ${run}`);
    const point = async (title: string) => ok(await alex<{ subtask: { id: string } }>('POST', `/api/calendar/events/${project.id}/subtasks`, { title }), title).subtask.id;
    const poster = `Poster ${run}`, flyer = `Flyer ${run}`, banner = `Banner ${run}`;
    const posterId = await point(poster), flyerId = await point(flyer), bannerId = await point(banner);
    const sticker = await newTask(alex, list.id, `Sticker ${run}`);
    const leaflet = await newTask(alex, list.id, `Leaflet ${run}`);
    // Blair holds one item already, so the board by person has a card for her.
    ok(await alex('PUT', `/api/calendar/events/${project.id}/subtasks/${bannerId}`, { assignee_id: blairId }), 'give Blair a subtask');
    const pointOf = async (id: string) => (await taskOf(alex, project.id))?.subtasks.find((entry) => entry.id === id);
    const held = async (id: string) => { const found = await pointOf(id); return [found?.state, found?.assignee?.id ?? null]; };

    const page = other.page;
    await page.goto(`${stack.url}/todo?view=board&list=${list.id}`);
    await shows(theirLine(page, project.title, poster), 60_000);
    // The board opens by project: the project is a card that holds its subtasks.
    await app.open(`/todo?view=board&list=${list.id}`);
    await expect(line(screen, project.title, poster)).toBeVisible();

    // The click that starts a free item gives it to the person; Blair's board shows whose it is.
    await screen.getByRole('button', `Start ${poster}`).tap();
    await expect.poll(() => held(posterId), { timeout: 15_000 }).toEqual(['in_progress', alexId]);
    await expect(line(screen, project.title, poster).getByRole('button', `Given to ${people.alex.name}`)).toContainText('You');
    await shows(theirLine(page, project.title, poster).getByRole('button', { name: `Given to ${people.alex.name}`, exact: true }), 30_000);

    // Undo takes back both; so does "Move to To do" after a second start.
    await screen.getByRole('button', 'Undo', { exact: true }).tap();
    await expect.poll(() => held(posterId), { timeout: 15_000 }).toEqual(['open', null]);
    // The board takes a second click on a circle for a double click for half a second.
    const again = () => new Promise((resolve) => setTimeout(resolve, 600));
    await again();
    await screen.getByRole('button', `Start ${poster}`).tap();
    await expect.poll(() => held(posterId), { timeout: 15_000 }).toEqual(['in_progress', alexId]);
    await screen.getByRole('button', `More actions for ${poster}`).tap();
    await screen.getByRole('menuitem', 'Move to To do', { exact: true }).tap();
    await expect.poll(() => held(posterId), { timeout: 15_000 }).toEqual(['open', null]);
    await expect(screen.getByRole('button', `Assign ${poster}`)).toBeVisible();

    // By state it stands in In progress under its project's name, and every move is in its menu.
    await again();
    await screen.getByRole('button', `Start ${poster}`).tap();
    await expect.poll(() => held(posterId), { timeout: 15_000 }).toEqual(['in_progress', alexId]);
    await screen.getByRole('radio', 'By state', { exact: true }).tap();
    await expect(line(screen, 'In progress', poster)).toContainText(project.title);
    await screen.getByRole('button', `More actions for ${poster}`).tap();
    await screen.getByRole('menuitem', 'Move to Done', { exact: true }).tap();
    await expect(line(screen, 'Done', poster)).toBeVisible();
    await expect.poll(() => held(posterId), { timeout: 15_000 }).toEqual(['done', alexId]);

    // A click on a title edits it in place; the new title is the server's.
    const renamed = `Flyer for the fair ${run}`;
    await screen.getByRole('button', `Rename ${flyer}`).tap();
    await screen.getByRole('textbox', `Title of ${flyer}`).fill(renamed);
    await browser.keyboard.press('Enter');
    await expect.poll(async () => (await pointOf(flyerId))?.title, { timeout: 15_000 }).toBe(renamed);
    // Enter closes the field; it must not open again.
    for (const title of [flyer, renamed]) await expect(screen.getByRole('textbox', `Title of ${title}`)).toHaveCount(0);
    await app.open(`/todo?view=board&list=${list.id}&by=person`);
    await expect(line(screen, 'Free to take', renamed)).toBeVisible();

    // By person: "Give a free item" stays open, so the second item is one more click.
    await screen.getByRole('region', people.blair.name).getByRole('button', 'Give a free item', { exact: true }).tap();
    await screen.getByRole('option').filter({ hasText: renamed }).tap();
    await screen.getByRole('option').filter({ hasText: sticker.title }).tap();
    await expect.poll(async () => (await pointOf(flyerId))?.assignee?.id, { timeout: 15_000 }).toBe(blairId);
    await expect.poll(async () => (await taskOf(alex, sticker.id))?.assignee?.id, { timeout: 15_000 }).toBe(blairId);
    await browser.keyboard.press('Escape');
    await expect(line(screen, people.blair.name, sticker.title)).toBeVisible();

    // A line dropped on a person is theirs; its state stays.
    await mouseDrag(browser, await centreOf(line(screen, 'Free to take', leaflet.title)), await centreOf(line(screen, people.blair.name, banner)));
    await expect(line(screen, people.blair.name, leaflet.title)).toBeVisible();
    await expect.poll(async () => { const task = await taskOf(alex, leaflet.id); return [task?.todo_status ?? null, task?.assignee?.id]; }, { timeout: 15_000 }).toEqual([null, blairId]);
  } finally {
    await other.browser.close();
    await clean();
  }
});

// Below "Can edit" the server takes only a start that takes the task, so Today's circle has to send what ToDo's does.
test('on Today the circle takes a free task of the group\'s list, and is greyed with the reason on a list the person only reads', { session: 'alex', timeout: 240_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'phone');
  const alex: ApiCall = await signIn('alex'), blair: ApiCall = await signIn('blair'), admin: ApiCall = await signIn('admin');
  const clean = async () => { await removeCalendars(blair); await removeSharedCalendars(); await sweep(); };
  await clean();
  try {
    const run = runId();
    const alexId = await seededId('alex');
    const group = await createGroup('Garden', [alexId, await seededId('blair')]);
    const { calendar: rota } = ok(await admin<{ calendar: { id: string } }>('POST', '/api/calendar/shared-calendars', { name: `e2e Garden ${run}`, group_id: group.id, group_tasks: true }), 'the group\'s task list');
    await share(admin, rota.id, { kind: 'group', id: group.id }, 'contribute');
    const own = await makeCalendar(blair, `e2e Blair's ${run}`);
    await share(blair, own.id, { kind: 'user', id: alexId }, 'read');
    // Long overdue, so both stand among the six tasks Today shows.
    const old = { start_time: '2020-01-01T09:00:00.000Z', end_time: '2020-01-01T10:00:00.000Z', reminders: null };
    const water = ok(await admin<{ event: Task }>('POST', '/api/calendar/events', { ...old, calendar_id: rota.id, title: `Water the plants ${run}` }), 'a free task').event;
    const taxes = ok(await blair<{ event: Task }>('POST', '/api/calendar/events', { ...old, calendar_id: own.id, title: `File taxes ${run}` }), 'a task only read').event;

    await app.open('/dashboard');
    await expect(screen.getByRole('button', `Start ${taxes.title}`)).toBeDisabled();
    await expect(screen.getByRole('button', `Start ${taxes.title}`)).toHaveAttribute('title', 'Only people who can edit this list, or the person a task is given to, tick it');
    await screen.getByRole('button', `Start ${water.title}`).tap();
    await expect(screen.getByRole('button', `Mark ${water.title} done`)).toBeVisible();
    await expect.poll(async () => { const task = await taskOf(alex, water.id); return [task?.todo_status, task?.assignee?.id]; }, { timeout: 15_000 }).toEqual(['in_progress', alexId]);
  } finally {
    await clean();
  }
});

test('[39.1-04] on a phone a line is picked up after a hold, without a handle, and dropped on In progress', { session: 'alex', timeout: 240_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'phone', 'android-app');
  const alex: ApiCall = await signIn('alex');
  await removeCalendars(alex);
  try {
    const list = await makeCalendar(alex, `e2e Phone board ${runId()}`);
    const task = await newTask(alex, list.id, `Sticker ${runId()}`);
    await app.open(`/todo?view=board&list=${list.id}&by=state`);
    await expect(line(screen, 'To do', task.title)).toBeVisible();
    // The states stand under each other; the finger holds the line itself.
    await longPressDrag(browser, await centreOf(line(screen, 'To do', task.title)), await centreOf(screen.getByRole('region', 'In progress')));
    await expect(line(screen, 'In progress', task.title)).toBeVisible();
    await expect.poll(async () => (await taskOf(alex, task.id))?.todo_status, { timeout: 15_000 }).toBe('in_progress');
  } finally {
    await removeCalendars(alex);
  }
});

// One board for every list shown in ToDo: a task of a calendar server's list stands beside UniHub's own.
test('the board of all lists holds a calendar server\'s task: it names its list, a click on its mark starts it, and Assign is greyed with the reason', { session: 'admin', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  interface Calendar { id: string; name: string; account_provider: string; auto_todo_enabled: boolean; write_block: string | null }
  const run = runId();
  await app.open('/todo');
  const { calendars } = ok(await pageApi<{ calendars: Calendar[] }>(browser, 'GET', '/api/calendar/calendars'), 'calendars');
  const server = calendars.find((entry) => entry.account_provider === 'caldav' && entry.name === 'Calendar' && !entry.write_block);
  test.skip(!server, 'needs the seeded CalDAV calendar');
  const wasTodo = server!.auto_todo_enabled;
  ok(await pageApi(browser, 'PUT', `/api/calendar/calendars/${server!.id}`, { auto_todo_enabled: true }), 'show the calendar in ToDo');
  const day = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
  const made: { id: string; title: string; calendar_id: string | null }[] = [];
  try {
    made.push(ok(await pageApi(browser, 'POST', '/api/calendar/events', { title: `Own list ${run}`, is_todo_only: true, reminders: null }), 'a task in UniHub\'s list').event);
    made.push(ok(await pageApi(browser, 'POST', '/api/calendar/events', {
      title: `Server list ${run}`, calendar_id: server!.id, is_todo_only: false, start_time: `${day}T09:00:00.000Z`, end_time: `${day}T09:30:00.000Z`, reminders: null,
    }), 'a task in the server\'s calendar').event);
    const [own, theirs] = made;
    const ownList = calendars.find((entry) => entry.id === own.calendar_id)!;

    await app.open('/todo?view=board&by=state');
    await expect(line(screen, 'To do', own.title).getByText(ownList.name, { exact: true })).toBeVisible();
    await expect(line(screen, 'To do', theirs.title).getByText(server!.name, { exact: true })).toBeVisible();

    // In progress is a note kept in UniHub, for a calendar server's task too.
    await line(screen, 'To do', theirs.title).getByRole('button', `Start ${theirs.title}`).tap();
    await expect(line(screen, 'In progress', theirs.title)).toBeVisible();
    await expect.poll(async () => (await taskOf((method, path, body) => pageApi(browser, method, path, body), theirs.id))?.todo_status, { timeout: 15_000 }).toBe('in_progress');

    // It cannot be given away: the entry is greyed under the reason, and by person it stands with what nobody has.
    await screen.getByRole('button', `More actions for ${theirs.title}`).tap();
    await expect(screen.getByRole('menuitem', "Assignees and due dates are for UniHub's own task lists.")).toBeVisible();
    expect(await screen.getByRole('menuitem', 'Assign…', { exact: true }).getAttribute('aria-disabled')).toBe('true');
    await browser.keyboard.press('Escape');
    await screen.getByRole('radio', 'By person', { exact: true }).tap();
    await expect(line(screen, 'Free to take', theirs.title)).toBeVisible();
    await expect(line(screen, 'Free to take', own.title)).toBeVisible();
  } finally {
    for (const task of made) await pageApi(browser, 'DELETE', `/api/calendar/events/${task.id}`);
    await pageApi(browser, 'PUT', `/api/calendar/calendars/${server!.id}`, { auto_todo_enabled: wasTodo });
  }
});
