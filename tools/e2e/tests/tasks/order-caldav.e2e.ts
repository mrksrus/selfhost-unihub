import { test } from '@e2e-dev/web';
import { expect, type Screen } from 'e2e';
import { ok, pageApi } from '../support/api.ts';
import { people, runId } from '../support/env.ts';
import { collectionUrl, icsValue, waitForSummary } from '../support/caldav.ts';
import { boxCentre, dragByHandle, onlyOn } from '../support/ui.ts';

// The hand order of tasks that live in a calendar server's calendar (0.27, D32):
// the order is UniHub's own overlay keyed by the item's UID, so a sync that
// rewrites the rows keeps it, and nothing about order reaches the server.

const mailbox = people.admin.mailbox;
const account = `${people.admin.name} (CalDAV)`;

interface Calendar { id: string; name: string; account_provider: string; auto_todo_enabled: boolean; write_block: string | null }
interface Task { id: string; title: string; sort_rank?: number; hand_ordered?: boolean; calendar_id: string | null }

async function syncCalendar(screen: Screen) {
  await screen.getByRole('button', `Actions for ${account}`, { visible: true }).tap();
  await screen.getByRole('menuitem', 'Sync now').tap();
}

async function tasksOf(browser: unknown, prefix: string) {
  const { events } = ok(await pageApi<{ events: Task[] }>(browser, 'GET', '/api/calendar/events?include_todos=true&respect_auto_todo=true'), 'list tasks');
  return events.filter(task => task.title.startsWith(prefix)).sort((a, b) => (a.sort_rank ?? 0) - (b.sort_rank ?? 0) || a.id.localeCompare(b.id));
}

// 27-01 (server calendar): two dated tasks in the CalDAV calendar with ToDo on are
// ordered by hand; Sync now re-reads the server copies and the order stays, and the
// server's objects carry nothing about it.
test('[27-01 D32] the hand order of tasks in a CalDAV calendar survives a sync and stays in UniHub', { session: 'admin', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const prefix = `Server order ${runId()}`;
  await app.open('/calendar');
  const calendar = ok(await pageApi<{ calendars: Calendar[] }>(browser, 'GET', '/api/calendar/calendars'), 'calendars').calendars
    .find(entry => entry.account_provider === 'caldav' && entry.name === 'Calendar' && !entry.write_block);
  test.skip(!calendar, 'needs the seeded CalDAV calendar');
  const wasTodo = calendar!.auto_todo_enabled;
  ok(await pageApi(browser, 'PUT', `/api/calendar/calendars/${calendar!.id}`, { auto_todo_enabled: true }), 'show the calendar in ToDo');
  const day = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
  const made: Task[] = [];
  try {
    for (const [index, hour] of ['09', '11'].entries()) {
      const { event } = ok(await pageApi<{ event: Task }>(browser, 'POST', '/api/calendar/events', {
        title: `${prefix} ${index + 1}`, calendar_id: calendar!.id, is_todo_only: false, start_time: `${day}T${hour}:00:00.000Z`, end_time: `${day}T${hour}:30:00.000Z`, reminders: null,
      }), `create task ${index + 1}`);
      made.push(event);
    }
    // Both reached the server.
    for (const task of made) await waitForSummary(collectionUrl(mailbox), mailbox, task.title);
    expect((await tasksOf(browser, prefix)).map(task => task.title)).toEqual([`${prefix} 1`, `${prefix} 2`]);

    // Placed by hand: 2 above 1.
    ok(await pageApi(browser, 'PUT', `/api/calendar/events/${made[1].id}/position`, { after: null, before: made[0].id }), 'place');
    expect((await tasksOf(browser, prefix)).map(task => [task.title, task.hand_ordered])).toEqual([[`${prefix} 2`, true], [`${prefix} 1`, false]]);

    // A sync re-reads the server copies; the order is keyed by their UIDs and stays.
    await app.open('/calendar');
    await syncCalendar(screen);
    await expect.poll(async () => (await tasksOf(browser, prefix)).map(task => [task.title, task.hand_ordered]), { timeout: 60_000 })
      .toEqual([[`${prefix} 2`, true], [`${prefix} 1`, false]]);
    await app.open('/todo');
    const rows = screen.getByRole('region', 'Later').getByRole('listitem').filter({ hasText: prefix });
    await expect(rows.first()).toContainText(`${prefix} 2`);

    // Nothing about order was written to the server (D32).
    const stored = await waitForSummary(collectionUrl(mailbox), mailbox, `${prefix} 2`);
    expect(stored.ics).not.toMatch(/SORT-ORDER/i);
  } finally {
    const current = await tasksOf(browser, prefix);
    for (const task of current) await pageApi(browser, 'DELETE', `/api/calendar/events/${task.id}`);
    await pageApi(browser, 'PUT', `/api/calendar/calendars/${calendar!.id}`, { auto_todo_enabled: wasTodo });
  }
});

// A task of a calendar server's calendar dropped on Today is due today at the
// server too (the date is written back before UniHub keeps it). No date is
// not offered: the menu greys it with the server's reason.
test('a task of a CalDAV calendar dropped on Today has the new date at the calendar server; No date is refused with its reason', { session: 'admin', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const prefix = `Server day ${runId()}`;
  await app.open('/todo');
  const calendar = ok(await pageApi<{ calendars: Calendar[] }>(browser, 'GET', '/api/calendar/calendars'), 'calendars').calendars
    .find(entry => entry.account_provider === 'caldav' && entry.name === 'Calendar' && !entry.write_block);
  test.skip(!calendar, 'needs the seeded CalDAV calendar');
  const wasTodo = calendar!.auto_todo_enabled;
  ok(await pageApi(browser, 'PUT', `/api/calendar/calendars/${calendar!.id}`, { auto_todo_enabled: true }), 'show the calendar in ToDo');
  const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  const { user } = ok(await pageApi<{ user: { timezone: string | null } }>(browser, 'GET', '/api/auth/me'), 'who am I');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: user.timezone ?? undefined }).format(new Date()).replaceAll('-', '');
  const made: Task[] = [];
  try {
    for (const [index, hour] of ['09', '11'].entries()) {
      const { event } = ok(await pageApi<{ event: Task }>(browser, 'POST', '/api/calendar/events', {
        title: `${prefix} ${index + 1}`, calendar_id: calendar!.id, is_todo_only: false, start_time: `${day}T${hour}:00:00.000Z`, end_time: `${day}T${hour}:30:00.000Z`, reminders: null,
      }), `create task ${index + 1}`);
      made.push(event);
    }
    await waitForSummary(collectionUrl(mailbox), mailbox, `${prefix} 1`);
    // The calendar shown alone: the account's other tasks would push Today off the screen.
    await app.open(`/todo?list=${calendar!.id}`);
    const row = (title: string, section: string) => screen.getByRole('region', section).getByRole('listitem').filter({ hasText: title });
    await expect(row(`${prefix} 2`, 'Later')).toBeVisible();

    // No date is greyed with the reason in the row's menu.
    await row(`${prefix} 1`, 'Later').getByRole('button', `More actions for ${prefix} 1`).tap();
    await expect(screen.getByRole('menuitem', 'No date', { exact: true })).toHaveAttribute('aria-disabled', 'true');
    await expect(screen.getByRole('menuitem', 'Tasks without a date stay in UniHub', { exact: true })).toBeVisible();
    await browser.keyboard.press('Escape');
    // The page takes the pointer again only once the menu has closed.
    await expect(screen.getByRole('menu')).toBeHidden();

    // Dropped on Today (on the empty drop card, or on a task there): due today at the server.
    await row(`${prefix} 1`, 'Later').hover();
    await dragByHandle(browser, screen, `${prefix} 1`, () => boxCentre(screen.getByRole('region', 'Today').getByRole('listitem').first()));
    await expect(row(`${prefix} 1`, 'Today')).toBeVisible();
    await expect.poll(async () => icsValue((await waitForSummary(collectionUrl(mailbox), mailbox, `${prefix} 1`)).ics, 'DTSTART')?.slice(0, 8), { timeout: 60_000 }).toBe(today);

    // Due today the sun is lit and would take the date away: greyed here, with the menu's reason.
    await row(`${prefix} 1`, 'Today').hover();
    const sun = screen.getByRole('button', `Take the date of ${prefix} 1 away`);
    await expect(sun).toHaveAttribute('aria-disabled', 'true');
    await expect(sun).toHaveAttribute('title', 'Tasks without a date stay in UniHub');
  } finally {
    const current = await tasksOf(browser, prefix);
    for (const task of current) await pageApi(browser, 'DELETE', `/api/calendar/events/${task.id}`);
    await pageApi(browser, 'PUT', `/api/calendar/calendars/${calendar!.id}`, { auto_todo_enabled: wasTodo });
  }
});
