import { createECDH, randomBytes } from 'node:crypto';
import { test } from '@e2e-dev/web';
import { expect, type Screen } from 'e2e';
import type { Page } from 'playwright-core';
import { people, runId, stack } from '../support/env.ts';
import { ok, pageApi, signIn, type ApiCall } from '../support/api.ts';
import { dbRead } from '../support/db.ts';
import { centreOf, longPressDrag, mouseDrag, onlyOn } from '../support/ui.ts';
import { createGroup, seededId, sweep } from '../organisation/organisation-helpers.ts';
import { makeCalendar, removeCalendars, share } from '../calendar/shared-helpers.ts';
import { secondBrowser, shows } from '../chat/chat-helpers.ts';

// Team tasks: a task or subtask is given to a colleague, who finds it under
// "Assigned to me" and moves it between To do, In progress and Done; a board
// shows one list or all of them by state or by person. Alex is in the test's browser, Blair in
// a second one. Who may do what is proven against the database
// (api/tests/task-assign-mysql-integration.test.cts).

interface Task { id: string; title: string; todo_status: string | null; assignee: { id: string } | null; subtasks: { id: string; title: string; state: string; assignee: { id: string } | null }[] }

const TASKS = '/api/calendar/events?include_todos=true&respect_auto_todo=true';
const taskOf = async (api: ApiCall, id: string) => ok(await api<{ events: Task[] }>('GET', TASKS), 'tasks').events.find((task) => task.id === id);
const newTask = async (api: ApiCall, calendarId: string, title: string) =>
  ok(await api<{ event: Task }>('POST', '/api/calendar/events', { calendar_id: calendarId, title, is_todo_only: true, reminders: null }), title).event;
const blairsBrowser = () => secondBrowser({ email: people.blair.email } as Parameters<typeof secondBrowser>[0]);
const card = (screen: Screen, column: string, title: string) => screen.getByRole('region', column).getByRole('listitem').filter({ hasText: title });
const theirCard = (page: Page, column: string, title: string) => page.getByRole('region', { name: column, exact: true }).getByRole('listitem').filter({ hasText: title });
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

test('[39.1-05] a card is dragged to In progress and moved to Done from its menu, a colleague\'s board follows, and a card dropped on a person is theirs', { session: 'alex', timeout: 360_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const alex: ApiCall = await signIn('alex');
  const blair: ApiCall = await signIn('blair');
  const clean = async () => { await removeCalendars(alex); await sweep(); };
  await clean();
  const other = await blairsBrowser();
  try {
    const run = runId();
    const alexId = await seededId('alex'), blairId = await seededId('blair');
    await createGroup('Board', [alexId, blairId]);
    const list = await makeCalendar(alex, `e2e Board ${run}`);
    await share(alex, list.id, { kind: 'user', id: blairId }, 'read');
    const moved = await newTask(alex, list.id, `Poster ${run}`);
    const given = await newTask(alex, list.id, `Flyer ${run}`);
    const theirs = await newTask(alex, list.id, `Banner ${run}`);
    // Blair holds one card already, so the board by person has a column for her.
    ok(await alex('PUT', `/api/calendar/events/${theirs.id}/assignee`, { assignee_id: blairId }), 'give Blair a task');

    const page = other.page;
    await page.goto(`${stack.url}/todo?view=board&list=${list.id}`);
    await shows(theirCard(page, 'To do', moved.title), 60_000);
    await app.open(`/todo?view=board&list=${list.id}`);
    await expect(card(screen, 'To do', moved.title)).toBeVisible();

    // With the mouse the whole card is the grip.
    await mouseDrag(browser, await centreOf(card(screen, 'To do', moved.title)), await centreOf(screen.getByRole('region', 'In progress')));
    await expect(card(screen, 'In progress', moved.title)).toBeVisible();
    await expect(screen.getByRole('status').filter({ hasText: `${moved.title} moved to In progress.` })).toHaveCount(1);
    await expect.poll(async () => (await taskOf(alex, moved.id))?.todo_status, { timeout: 15_000 }).toBe('in_progress');
    await shows(theirCard(page, 'In progress', moved.title), 30_000);

    // Every move is in the card's menu too.
    await screen.getByRole('button', `More actions for ${moved.title}`).tap();
    await screen.getByRole('menuitem', 'Move to Done', { exact: true }).tap();
    await expect(card(screen, 'Done', moved.title)).toBeVisible();
    await shows(theirCard(page, 'Done', moved.title), 30_000);

    // By person: a card dropped in a colleague's column is theirs.
    await screen.getByRole('radio', 'By person', { exact: true }).tap();
    await expect(card(screen, 'Nobody', given.title)).toBeVisible();
    await mouseDrag(browser, await centreOf(card(screen, 'Nobody', given.title)), await centreOf(card(screen, people.blair.name, theirs.title)));
    await expect(card(screen, people.blair.name, given.title)).toBeVisible();
    await expect.poll(async () => (await taskOf(alex, given.id))?.assignee?.id, { timeout: 15_000 }).toBe(blairId);

    // Blair, who only reads the list, sees it in her column.
    await page.getByRole('radio', { name: 'By person', exact: true }).click();
    await shows(theirCard(page, people.blair.name, given.title), 30_000);
  } finally {
    await other.browser.close();
    await clean();
  }
});

// A card's title opens its task: beside the board on a wide window, where each value saves at once, and in the dialog on a phone.
test('a board card opens its task beside the board on a wide window and in the dialog on a phone', { session: 'alex', timeout: 240_000 }, async ({ app, screen, browser }) => {
  const target = await onlyOn(browser, 'desktop', 'phone');
  const alex: ApiCall = await signIn('alex');
  await removeCalendars(alex);
  try {
    const list = await makeCalendar(alex, `e2e Beside ${runId()}`);
    const task = await newTask(alex, list.id, `Banner ${runId()}`);
    await app.open(`/todo?view=board&list=${list.id}`);
    await card(screen, 'To do', task.title).getByRole('button', task.title, { exact: true }).tap();
    if (target === 'phone') {
      await expect(screen.getByRole('dialog', 'Edit task')).toBeVisible();
      return;
    }
    const beside = screen.getByRole('complementary', task.title);
    await expect(beside).toBeVisible();
    await beside.getByRole('button', 'State: To do').tap();
    await screen.getByRole('menuitem', 'Move to In progress', { exact: true }).tap();
    await expect(card(screen, 'In progress', task.title)).toBeVisible();
    await expect.poll(async () => (await taskOf(alex, task.id))?.todo_status, { timeout: 15_000 }).toBe('in_progress');
    await expect(beside.getByRole('button', 'State: In progress')).toBeVisible();
    await beside.getByRole('button', 'Close the task').tap();
    await expect(beside).toBeHidden();
    await expect(card(screen, 'In progress', task.title).getByRole('button', task.title, { exact: true })).toBeFocused();
  } finally {
    await removeCalendars(alex);
  }
});

test('[39.1-04] on a phone a card is picked up by its handle after a hold and dropped in the next column', { session: 'alex', timeout: 240_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'phone', 'android-app');
  const alex: ApiCall = await signIn('alex');
  await removeCalendars(alex);
  try {
    const list = await makeCalendar(alex, `e2e Phone board ${runId()}`);
    const task = await newTask(alex, list.id, `Sticker ${runId()}`);
    await app.open(`/todo?view=board&list=${list.id}`);
    await expect(card(screen, 'To do', task.title)).toBeVisible();
    // The columns stand under each other; the handle needs the hold, as in the list.
    await longPressDrag(browser, await centreOf(screen.getByRole('button', `Move ${task.title}`)), await centreOf(screen.getByRole('region', 'In progress')));
    await expect(card(screen, 'In progress', task.title)).toBeVisible();
    await expect.poll(async () => (await taskOf(alex, task.id))?.todo_status, { timeout: 15_000 }).toBe('in_progress');
  } finally {
    await removeCalendars(alex);
  }
});

// One board for every list shown in ToDo: a task of a calendar server's list stands beside UniHub's own.
test('the board of all lists holds a calendar server\'s task: its card names its list, a click on its mark starts it, and Assign is greyed with the reason', { session: 'admin', timeout: 300_000 }, async ({ app, screen, browser }) => {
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

    await app.open('/todo?view=board');
    await expect(card(screen, 'To do', own.title).getByText(ownList.name, { exact: true })).toBeVisible();
    await expect(card(screen, 'To do', theirs.title).getByText(server!.name, { exact: true })).toBeVisible();

    // In progress is a note kept in UniHub, for a calendar server's task too.
    await card(screen, 'To do', theirs.title).getByRole('button', `Start ${theirs.title}`).tap();
    await expect(card(screen, 'In progress', theirs.title)).toBeVisible();
    await expect.poll(async () => (await taskOf((method, path, body) => pageApi(browser, method, path, body), theirs.id))?.todo_status, { timeout: 15_000 }).toBe('in_progress');

    // It cannot be given away: the entry is greyed under the reason, and by person it stands under Nobody.
    await screen.getByRole('button', `More actions for ${theirs.title}`).tap();
    await expect(screen.getByRole('menuitem', "Assignees and due dates are for UniHub's own task lists.")).toBeVisible();
    expect(await screen.getByRole('menuitem', 'Assign…', { exact: true }).getAttribute('aria-disabled')).toBe('true');
    await browser.keyboard.press('Escape');
    await screen.getByRole('radio', 'By person', { exact: true }).tap();
    await expect(card(screen, 'Nobody', theirs.title)).toBeVisible();
    await expect(card(screen, 'Nobody', own.title)).toBeVisible();
  } finally {
    for (const task of made) await pageApi(browser, 'DELETE', `/api/calendar/events/${task.id}`);
    await pageApi(browser, 'PUT', `/api/calendar/calendars/${server!.id}`, { auto_todo_enabled: wasTodo });
  }
});
