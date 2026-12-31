import { test } from '@e2e-dev/web';
import type { Screen } from 'e2e';
import { expect } from 'e2e';
import { people, runId, stack } from '../support/env.ts';
import { ok, signIn } from '../support/api.ts';
import { collectionProps, deleteObject, editObject, eventIcs, icsValue, makeCalendar, putObject, collectionUrl, waitForSummary, withValue } from '../support/caldav.ts';
import { onlyOn } from '../support/ui.ts';

const mailbox = people.admin.mailbox;
const account = `${people.admin.name} (CalDAV)`;

/** Asks UniHub to sync the CalDAV account now (calendar panel, the account's actions). */
async function syncCalendar(screen: Screen) {
  await screen.getByRole('button', `Actions for ${account}`, { visible: true }).tap();
  await screen.getByRole('menuitem', 'Sync now').tap();
}

/** Waits until an event title shows in the week view, syncing meanwhile and looking one week ahead. */
async function waitForEvent(screen: Screen, title: string, timeout = 90_000) {
  const event = screen.getByText(title, { exact: true, visible: true }).first();
  const end = Date.now() + timeout;
  for (let round = 0; !(await event.isVisible()) && Date.now() < end; round++) {
    if (round === 1) await screen.getByRole('button', 'Next week').tap();
    if (round === 2) await screen.getByRole('button', 'Previous week').tap();
    await syncCalendar(screen);
    await expect(event).toBeVisible({ timeout: 10_000 }).catch(() => undefined);
  }
  await expect(event).toBeVisible();
}

// 0-11 / 23-20: CalDAV both ways with Radicale. An event created in UniHub on the CalDAV
// calendar reaches the server; another client's change to it, and an event another client
// creates, come back to UniHub. Nothing is duplicated.
test('[0-11 23-20] a CalDAV event made in UniHub reaches the server and another client\'s changes come back', { session: 'admin', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const id = runId();
  const title = `CalDAV event ${id}`;
  await app.open('/calendar');
  await screen.getByRole('radio', 'Week', { exact: true }).tap();
  await screen.getByRole('button', 'New event', { visible: true }).first().tap();
  const dialog = screen.getByRole('dialog');
  await dialog.getByLabel('Title', { exact: true }).fill(title);
  await dialog.getByLabel('Calendar', { exact: true }).tap();
  await screen.getByRole('option', 'Calendar', { exact: true }).tap();
  await dialog.getByLabel('Notes', { exact: true }).fill(`Made in UniHub (${id}).`);
  await dialog.getByRole('button', 'Create', { exact: true }).tap();
  await expect(screen.getByRole('dialog')).toBeHidden();

  const calendar = collectionUrl(mailbox);
  const stored = await waitForSummary(calendar, mailbox, title);
  expect(icsValue(stored.ics, 'DESCRIPTION')).toBe(`Made in UniHub (${id}).`);

  // Another client renames it (keeping its UID and replacing only the version it read).
  const renamed = `${title} renamed elsewhere`;
  await editObject(calendar, mailbox, title, (ics) => withValue(ics, 'SUMMARY', renamed));
  // And adds an event of its own, in two days at noon UTC: late in the UTC evening tomorrow is
  // already today in admin's zone, and the week view lists the selected day's events a second time.
  const external = `External event ${id}`;
  const noon = new Date(Date.now() + 2 * 86_400_000);
  noon.setUTCHours(12, 0, 0, 0);
  await putObject(`${calendar}e2e-${id}.ics`, mailbox,
    eventIcs({ uid: `e2e-${id}@example.org`, summary: external, start: noon, end: new Date(noon.getTime() + 3_600_000) }));

  await app.open('/calendar');
  await screen.getByRole('radio', 'Week', { exact: true }).tap();
  await waitForEvent(screen, renamed);
  await expect(screen.getByText(title, { exact: true })).toHaveCount(0);
  await waitForEvent(screen, external);
  await expect(screen.getByText(external, { exact: true })).toHaveCount(1);
  // It has no reminder. Changed in UniHub, it still has none, there and on the server.
  await screen.getByText(external, { exact: true }).tap();
  await expect(screen.getByRole('checkbox', 'At event time')).not.toBeChecked();
  await dialog.getByLabel('Title', { exact: true }).fill(`${external} renamed`);
  await dialog.getByRole('button', 'Save', { exact: true }).tap();
  await expect(screen.getByRole('dialog')).toBeHidden();
  expect((await waitForSummary(calendar, mailbox, `${external} renamed`)).ics).not.toContain('VALARM');
  // The server still has one object for the event made in UniHub.
  expect((await waitForSummary(calendar, mailbox, renamed)).href).toBe(stored.href);
});

// The calendars of an account: one the server has is taken out of UniHub after the question (UniHub
// added a subtask to its event) and put back; a new one is made at the server; its colour is written there.
test('the calendars of a CalDAV account: one out and back in, a new one at the server, its colour', { session: 'admin', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const id = runId();
  const api = await signIn('admin');
  const calendars = async () => ok(await api<{ calendars: { id: string; name: string; external_id: string }[] }>('GET', '/api/calendar/calendars'), 'calendars').calendars;
  const { accounts } = ok(await api<{ accounts: { id: string; display_name: string }[] }>('GET', '/api/calendar/accounts'), 'calendar accounts');
  const accountId = accounts.find((entry) => entry.display_name === account)!.id;

  // Another client's calendar with one event, synced, and a subtask UniHub adds to that event.
  const out = `e2e out ${id}`;
  const outUrl = `${stack.caldavUrl}${mailbox}/e2e-out-${id}/`;
  await makeCalendar(outUrl, mailbox, out);
  const noon = new Date(Date.now() + 86_400_000);
  noon.setUTCHours(12, 0, 0, 0);
  await putObject(`${outUrl}e2e-${id}.ics`, mailbox, eventIcs({ uid: `e2e-out-${id}@example.org`, summary: `Out event ${id}`, start: noon, end: new Date(noon.getTime() + 3_600_000) }));
  ok(await api('POST', `/api/calendar/accounts/${accountId}/sync`), 'sync');
  const copy = (await calendars()).find((entry) => entry.name === out)!;
  const { events } = ok(await api<{ events: { id: string }[] }>('GET', `/api/calendar/events?calendar_ids=${copy.id}`), 'events');
  expect(events).toHaveLength(1);
  ok(await api('POST', `/api/calendar/events/${events[0].id}/subtasks`, { title: 'Added in UniHub' }), 'subtask');

  await app.open('/calendar');
  await screen.getByRole('button', `Actions for ${account}`, { visible: true }).tap();
  await screen.getByRole('menuitem', 'Calendars of this account…').tap();
  const dialog = screen.getByRole('dialog', `Calendars of ${account}`);
  const inUniHub = dialog.getByRole('switch', `${out} in UniHub`);
  await expect(inUniHub).toBeChecked();

  // Out: the question names what UniHub added; the calendar stays at the server.
  await inUniHub.tap();
  await expect(screen.getByText(`Take ${out} out of UniHub?`)).toBeVisible();
  await expect(screen.getByText(/Its event stays at the calendar server\. What UniHub added to it/)).toBeVisible();
  await screen.getByRole('button', 'Take out').tap();
  await expect(inUniHub).not.toBeChecked();
  expect((await calendars()).some((entry) => entry.name === out)).toBe(false);
  expect((await collectionProps(outUrl, mailbox)).name).toBe(out);

  // Back in: it returns with the sync that starts.
  await inUniHub.tap();
  await expect(inUniHub).toBeChecked();
  await expect.poll(async () => (await calendars()).some((entry) => entry.name === out), { timeout: 60_000 }).toBe(true);

  // A new calendar, made at the server and listed from there.
  const made = `e2e made ${id}`;
  await dialog.getByLabel('New calendar at the calendar server', { exact: true }).fill(made);
  await dialog.getByRole('button', 'Create', { exact: true }).tap();
  await expect(dialog.getByRole('switch', `${made} in UniHub`)).toBeChecked();
  await dialog.getByRole('button', 'Done', { exact: true }).tap();
  const madeUrl = new URL((await calendars()).find((entry) => entry.name === made)!.external_id, stack.caldavUrl).href;
  expect((await collectionProps(madeUrl, mailbox)).name).toBe(made);

  // Its colour, changed in UniHub, is the server's.
  await screen.getByRole('button', `Settings for ${made}`, { visible: true }).tap();
  const settings = screen.getByRole('dialog', made);
  await expect(settings.getByText(/^The same colour at the calendar server and on every device\./)).toBeVisible();
  const colour = settings.getByLabel('Colour', { exact: true });
  await colour.fill('#22c55e');
  await colour.press('Tab');
  await expect.poll(async () => (await collectionProps(madeUrl, mailbox)).color?.slice(0, 7).toLowerCase(), { timeout: 30_000 }).toBe('#22c55e');
  await expect(settings.getByText(/^The same colour at the calendar server/)).toBeVisible();

  await deleteObject(outUrl, mailbox);
  await deleteObject(madeUrl, mailbox);
});
