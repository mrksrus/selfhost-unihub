import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { ok, pageApi } from '../support/api.ts';
import { runId } from '../support/env.ts';
import { isNarrow, onlyOn } from '../support/ui.ts';

// 0-13: a scheduled task gets two subtasks, one done, and a 15-minute reminder. After a
// reload all of that is still there; marked done, the task moves to Done with its
// subtasks' state kept. (Reminder delivery needs a push device.)
// The mark and a subtask's box have three clicks: to do, in progress, done, and
// a done one opens again; a subtask that starts starts its task.
test('[0-13] a task keeps its subtasks and reminder, and keeps them when done; the mark and a subtask\'s box go through to do, in progress and done', { session: 'admin', timeout: 180_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const title = `Subtasks ${runId()}`;
  const [first, second] = [`First step of ${title}`, `Second step of ${title}`];
  await app.open('/todo');
  await screen.getByRole('button', 'New task', { exact: true }).first().tap();
  await screen.getByLabel('Title', { exact: true }).fill(title);
  await screen.getByLabel('Give it a time in the calendar').tap();
  const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  await screen.getByLabel('Start', { exact: true }).fill(`${day}T10:00`);
  await screen.getByLabel('End', { exact: true }).fill(`${day}T11:00`);
  await screen.getByRole('button', 'Create task', { exact: true }).tap();
  await expect(screen.getByRole('dialog')).toBeHidden();

  let row = screen.getByRole('listitem').filter({ hasText: title });
  await row.getByRole('button', `More actions for ${title}`).tap();
  await screen.getByRole('menuitem', 'Add a subtask', { exact: true }).tap();
  // The closing menu must not take the cursor back to its button: what is typed next is the subtask.
  await expect(screen.getByLabel(`Add a subtask to ${title}`)).toBeFocused();
  for (const subtask of [first, second]) {
    await screen.getByLabel(`Add a subtask to ${title}`).fill(subtask);
    await row.getByRole('button', 'Add', { exact: true }).tap();
    await expect(row.getByRole('checkbox', subtask)).toBeVisible();
  }
  // First click: the subtask is in progress, and so is its task. Second click: done.
  await expect(row.getByRole('button', `Start ${title}`)).toBeVisible();
  await row.getByRole('checkbox', first).tap();
  await expect(row.getByRole('checkbox', first)).toHaveAttribute('aria-checked', 'mixed');
  await expect(row.getByRole('button', `Mark ${title} done`)).toBeVisible();
  await row.getByRole('checkbox', first).tap();
  await expect(row.getByRole('checkbox', first)).toBeChecked();
  await row.getByRole('button', `More actions for ${title}`).tap();
  await screen.getByRole('menuitem', 'Edit', { exact: true }).tap();
  await screen.getByRole('combobox', 'Reminder 1').tap();
  await screen.getByRole('option', '15 minutes before', { exact: true }).tap();
  await screen.getByRole('button', 'Save changes', { exact: true }).tap();
  await expect(screen.getByRole('dialog')).toBeHidden();

  await browser.reload();
  row = screen.getByRole('listitem').filter({ hasText: title });
  await expect(row.getByRole('checkbox', first)).toBeChecked();
  await expect(row.getByRole('checkbox', second)).not.toBeChecked();
  await row.getByRole('button', `More actions for ${title}`).tap();
  await screen.getByRole('menuitem', 'Edit', { exact: true }).tap();
  await expect(screen.getByRole('combobox', 'Reminder 1')).toContainText('15 minutes before');
  await screen.getByRole('button', 'Cancel', { exact: true }).tap();

  await row.getByRole('button', `Mark ${title} done`).tap();
  await app.open('/todo?view=done');
  row = screen.getByRole('listitem').filter({ hasText: title });
  await expect(row.getByRole('button', `Reopen ${title}`)).toBeVisible();
  await expect(row.getByRole('checkbox', first)).toBeChecked();
  await expect(row.getByRole('checkbox', second)).not.toBeChecked();

  // A click on a done task opens it again; the next one starts it, and the row says so.
  await row.getByRole('button', `Reopen ${title}`).tap();
  await expect(row).toHaveCount(0);
  await app.open('/todo');
  row = screen.getByRole('listitem').filter({ hasText: title });
  await row.getByRole('button', `Start ${title}`).tap();
  await expect(row.getByRole('button', `Mark ${title} done`)).toBeVisible();
  await expect(row.getByText('In progress', { exact: true })).toBeVisible();
});

// A result of the search opens the item itself: an event months away in Calendar, a task in ToDo, also one with a date.
test('a search result opens its event in Calendar and its task in ToDo', { session: 'admin', timeout: 180_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'phone');
  const run = runId();
  await app.open('/dashboard');
  const at = (days: number, hour: string) => `${new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)}T${hour}:00.000Z`;
  const make = async (body: Record<string, unknown>) => ok(await pageApi<{ event: { id: string; title: string } }>(browser, 'POST', '/api/calendar/events', { reminders: null, ...body }), 'an item').event;
  const review = await make({ title: `Budget review ${run}`, start_time: at(120, '09:00'), end_time: at(120, '10:00') });
  const toner = await make({ title: `Order toner ${run}`, start_time: at(3, '09:00'), end_time: at(3, '09:30') });
  try {
    ok(await pageApi(browser, 'PUT', `/api/calendar/events/${toner.id}/todo-status`, { todo_status: 'in_progress' }), 'a started task');
    const find = async (title: string) => {
      if (await isNarrow(browser)) await screen.getByRole('button', 'Search', { exact: true }).first().tap();
      else await browser.keyboard.press('Control+K');
      await screen.getByPlaceholder('Search or go to…').fill(title);
      const option = screen.getByRole('option').filter({ hasText: title });
      // The second line is the day and time as elsewhere, never the stored timestamp.
      await expect(option).toContainText(':00');
      await expect(option).not.toContainText('.000Z');
      await option.tap();
    };
    await find(review.title);
    await expect(screen.getByRole('dialog', 'Edit event').getByLabel('Title', { exact: true })).toHaveValue(review.title);
    await screen.getByRole('button', 'Cancel', { exact: true }).tap();
    await find(toner.title);
    await expect(screen.getByRole('listitem').filter({ hasText: toner.title })).toBeVisible();
    expect(new URL(await browser.url()).pathname).toBe('/todo');
  } finally {
    for (const item of [review, toner]) await pageApi(browser, 'DELETE', `/api/calendar/events/${item.id}`);
  }
});
