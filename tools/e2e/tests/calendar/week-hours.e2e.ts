import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { ok, signIn } from '../support/api.ts';
import { runId } from '../support/env.ts';
import { isNarrow, onlyOn } from '../support/ui.ts';

const HOUR = 3_600_000, DAY = 24 * HOUR;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** How far the zone's clock is ahead of UTC at that moment, in milliseconds. */
function zoneOffset(instant: Date, timeZone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(instant).map((part) => [part.type, Number(part.value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) - instant.getTime();
}

// The week with hours on a wide window: where an event stands says when it is.
// Days and times are those of the account's time zone, which is not the browser's here.
test('the week shows events at their time, two at the same time side by side and an early one at the day\'s edge; a click on an empty place starts an event at that time', { session: 'blair', timeout: 240_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const blair = await signIn('blair');
  const id = runId();
  const zone = ok(await blair<{ user: { timezone: string | null } }>('GET', '/api/auth/me'), 'the account').user.timezone || 'UTC';
  // A day of its own three weeks ahead, where no other flow puts events; `day` is its date, `midnight` when it begins in the account's zone.
  const day = new Date(Date.now() + 21 * DAY);
  day.setUTCHours(0, 0, 0, 0);
  const midnight = day.getTime() - zoneOffset(new Date(day.getTime() + 12 * HOUR), zone);
  const made: string[] = [];
  const event = async (title: string, from: number, to: number) => {
    const body = { title, start_time: new Date(midnight + from * HOUR).toISOString(), end_time: new Date(midnight + to * HOUR).toISOString() };
    made.push(ok(await blair<{ event: { id: string } }>('POST', '/api/calendar/events', body), title).event.id);
    return title;
  };
  try {
    const review = await event(`Review ${id}`, 10, 11), call = await event(`Call ${id}`, 10.5, 11.5), lunch = await event(`Lunch ${id}`, 12, 13), run = await event(`Run ${id}`, 5, 5.5);
    await app.open('/calendar');
    await screen.getByRole('radio', 'Week', { exact: true }).tap();
    // A block is named by its title, its times and its calendar; the picked day's list beside the week starts with the time.
    const block = (title: string) => screen.getByRole('button', new RegExp(`^${title}, `));
    for (let week = 0; week < 6 && !(await expect(block(review)).toBeVisible({ timeout: 4_000 }).then(() => true, () => false)); week++) await screen.getByRole('button', 'Next week').tap();
    await expect(block(review)).toHaveAccessibleName(new RegExp(`^${review}, 10:00 to 11:00, `));
    const box = async (title: string) => (await block(title).boundingBox())!;
    const [first, overlapping, later] = [await box(review), await box(call), await box(lunch)];

    // At its time: an hour is as high as the hour-long block with its 1 px gap, and the event two hours later stands two of them lower.
    expect(Math.abs(later.y - first.y - 2 * (first.height + 1)), 'two hours later stands two hours lower').toBeLessThan(3);
    // Two at the same time stand side by side, the later one lower; an event alone has the day's width.
    expect(overlapping.x, 'beside the first').toBeGreaterThanOrEqual(first.x + first.width - 1);
    expect(overlapping.y, 'half an hour later').toBeGreaterThan(first.y);
    expect(overlapping.y, 'while the first goes on').toBeLessThan(first.y + first.height);
    expect(later.width, 'alone in its hour').toBeGreaterThan(first.width * 1.5);
    // Before the shown hours: named at the day's upper edge, never hidden.
    await expect(screen.getByRole('button', `05:00 ${run}`, { exact: true })).toBeVisible();

    // A click on an empty place of another day, a quarter into the hour from 10:00, starts an event there at 10:00.
    const other = new Date(day.getTime() + (day.getUTCDay() === 0 ? -DAY : DAY));
    const head = (await screen.getByRole('button', new RegExp(`^${WEEKDAYS[other.getUTCDay()]} ${other.getUTCDate()} ${MONTHS[other.getUTCMonth()]}`)).boundingBox())!;
    const mouse = (browser as unknown as { mouse: { move: (x: number, y: number) => Promise<void>; down: () => Promise<void>; up: () => Promise<void> } }).mouse;
    await mouse.move(Math.round(head.x + head.width / 2), Math.round(first.y + first.height / 4));
    await mouse.down();
    await mouse.up();
    const dialog = screen.getByRole('dialog', 'New event');
    await expect(dialog.getByLabel('Start', { exact: true })).toHaveValue(`${other.toISOString().slice(0, 10)}T10:00`);
    await expect(dialog.getByLabel('End', { exact: true })).toHaveValue(`${other.toISOString().slice(0, 10)}T11:00`);
    await dialog.getByRole('button', 'Cancel', { exact: true }).tap();
  } finally {
    for (const eventId of made) await blair('DELETE', `/api/calendar/events/${eventId}`);
  }
});

// The same three days in every view: a fair for whole days, and a trip from the first day's afternoon to the third day's morning.
test('an event over several days stands on each of them in Month, the picked day, Day and Week, and nowhere else', { session: 'blair', timeout: 240_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'phone');
  const blair = await signIn('blair');
  const id = runId();
  const zone = ok(await blair<{ user: { timezone: string | null } }>('GET', '/api/auth/me'), 'the account').user.timezone || 'UTC';
  // Monday to Wednesday of the second week of the month after next: one week shows all three.
  const today = new Date();
  const eighth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 2, 8));
  const day = (offset: number) => new Date(eighth.getTime() + ((8 - eighth.getUTCDay()) % 7 + offset) * DAY);
  const at = (offset: number, hour: number) => new Date(day(offset).getTime() + hour * HOUR - zoneOffset(day(offset), zone)).toISOString();
  const name = (offset: number) => `${WEEKDAYS[day(offset).getUTCDay()]} ${day(offset).getUTCDate()} ${MONTHS[day(offset).getUTCMonth()]}`;
  const make = async (body: object) => ok(await blair<{ event: { id: string } }>('POST', '/api/calendar/events', body), 'an event').event.id;
  const made = [await make({ title: `Fair ${id}`, all_day: true, start_time: at(0, 0), end_time: at(3, 0) }), await make({ title: `Trip ${id}`, start_time: at(0, 14), end_time: at(2, 11) }),
    await make({ title: `Night ${id}`, start_time: at(1, 22), end_time: at(2, 2) })];
  try {
    await app.open(`/calendar?event=${made[0]}`);
    await screen.getByRole('dialog').getByRole('button', 'Cancel', { exact: true }).tap();
    await screen.getByRole('radio', 'Month', { exact: true }).tap();
    const list = (offset: number) => screen.getByRole('region', name(offset), { exact: true });
    const row = (offset: number, title: string) => list(offset).getByRole('button', new RegExp(`${title} ${id}`));
    const short = (offset: number) => WEEKDAYS[day(offset).getUTCDay()].slice(0, 3);
    for (const offset of [0, 1, 2]) {
      await screen.getByRole('button', new RegExp(`^${name(offset)}, \\d+ events$`)).tap();
      await expect(row(offset, 'Fair')).toContainText('All day');
      // A start or an end on another day names it.
      await expect(row(offset, 'Trip')).toContainText(offset === 0 ? '14:00' : `${short(0)} 14:00`);
      await expect(row(offset, 'Trip')).toContainText(offset === 2 ? '11:00' : `${short(2)} 11:00`);
    }
    await screen.getByRole('button', new RegExp(`^${name(3)}(,|$)`)).tap();
    await expect(list(3)).toBeVisible();
    await expect(row(3, 'Fair')).toHaveCount(0);
    await expect(row(3, 'Trip')).toHaveCount(0);

    await screen.getByRole('button', new RegExp(`^${name(1)}, `)).tap();
    await screen.getByRole('radio', 'Day', { exact: true }).tap();
    for (const title of ['Fair', 'Trip']) await expect(screen.getByRole('button', new RegExp(`${title} ${id}`))).toBeVisible();
    await screen.getByRole('radio', 'Week', { exact: true }).tap();
    // A phone lists the week's days; a wide window has a line per day over the hours, and the picked day beside it.
    if (await isNarrow(browser)) await expect(row(1, 'Trip')).toBeVisible();
    else {
      const lines = screen.getByRole('button', new RegExp(`^Trip ${id}, ${name(0).slice(0, 3)} `));
      await expect(lines).toHaveCount(3);
      // Its start time stands on its first day only, as in Month.
      await expect(lines.filter({ hasText: '14:00' })).toHaveCount(1);
      await expect(lines.first()).toContainText('14:00');
      // Before the shown hours of the day after it began, an event is named without the evening's time.
      await expect(screen.getByRole('button', `Night ${id}`, { exact: true })).toBeVisible();
    }
  } finally {
    for (const eventId of made) await blair('DELETE', `/api/calendar/events/${eventId}`);
  }
});
