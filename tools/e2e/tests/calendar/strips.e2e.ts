import { test } from '@e2e-dev/web';
import { expect, type Screen } from 'e2e';
import { ok, signIn } from '../support/api.ts';
import { people, runId, stack } from '../support/env.ts';
import { mouseDrag, onlyOn } from '../support/ui.ts';
import { secondBrowser, shows } from '../chat/chat-helpers.ts';
import { makeCalendar, removeCalendars } from './shared-helpers.ts';

// The week's strips: the same week once for each stack of calendars. The layout
// belongs to the device; another device of the person can copy it. What a device
// may read of another's layout is the server's rule (api/tests, calendar-shares).

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const strip = (screen: Screen, ...names: string[]) => screen.getByRole('region', new RegExp(`^${names.map(escaped).join(', ')}$`));

/** Puts every calendar back into one strip, whatever an earlier run left on this device. */
async function oneStrip(screen: Screen) {
  await screen.getByRole('button', 'Strips…', { visible: true }).tap();
  const dialog = screen.getByRole('dialog', 'Strips on this device');
  const reset = dialog.getByRole('button', 'One strip for everything', { exact: true });
  if (await reset.isEnabled()) await reset.tap();
  await dialog.getByRole('button', 'Done', { exact: true }).tap();
}

async function shownIn(screen: Screen, calendar: string, choice: string | RegExp) {
  await screen.getByRole('button', `Settings for ${calendar}`, { visible: true }).tap();
  const dialog = screen.getByRole('dialog', calendar);
  await dialog.getByRole('combobox', 'Shown in').tap();
  await screen.getByRole('option', choice).tap();
  await dialog.getByRole('button', 'Done', { exact: true }).tap();
}

test('a calendar gets a strip of its own by menu and by dragging, joins another again, and another browser of the person takes the strips over', { session: 'blair', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const blair = await signIn('blair');
  await removeCalendars(blair);
  const id = runId();
  const home = (await makeCalendar(blair, `e2e Home ${id}`)).name, club = (await makeCalendar(blair, `e2e Club ${id}`)).name;
  let other: Awaited<ReturnType<typeof secondBrowser>> | undefined;
  try {
    await app.open('/calendar');
    await screen.getByRole('radio', 'Week', { exact: true }).tap();
    await oneStrip(screen);
    const all = screen.getByRole('region', new RegExp(escaped(club)));
    await expect(all).toHaveAccessibleName(new RegExp(escaped(home)));

    // By menu: the calendar's settings name the strips; its own strip stands under the one it left.
    await shownIn(screen, club, 'A strip of its own');
    await expect(strip(screen, club)).toBeVisible();
    await expect(screen.getByRole('region', new RegExp(escaped(home)))).not.toHaveAccessibleName(new RegExp(escaped(club)));
    await expect(screen.getByText(/, 2 strips$/)).toBeVisible();

    // Joined again from "Strips…", which lists every strip.
    await screen.getByRole('button', 'Strips…', { exact: true }).tap();
    const strips = screen.getByRole('dialog', 'Strips on this device');
    await strips.getByRole('button', new RegExp(`^More for strip 2, ${escaped(club)}$`)).tap();
    await screen.getByRole('menuitem', 'Join with the strip above', { exact: true }).tap();
    await strips.getByRole('button', 'Done', { exact: true }).tap();
    await expect(strip(screen, club)).toHaveCount(0);
    await expect(all).toHaveAccessibleName(new RegExp(escaped(home)));

    // By dragging: the calendar's row from the list onto the lower edge of the last strip is a strip of its own there.
    const row = (await screen.getByRole('listitem').filter({ hasText: club }).boundingBox())!;
    const week = (await all.boundingBox())!;
    await mouseDrag(browser as never, { x: Math.round(row.x + row.width / 2), y: Math.round(row.y + row.height / 2) }, { x: Math.round(week.x + week.width / 2), y: Math.round(week.y + week.height - 8) });
    await expect(strip(screen, club)).toBeVisible();

    // The device's layout is on the server, where the person's other devices read it (the helper has the browser's session, so its device).
    await expect.poll(async () => ok(await blair<{ settings: { calendar_layout: { value: string[] } } }>('GET', '/api/settings/values/device'), 'the device\'s settings')
      .settings.calendar_layout.value.filter((text) => !text.startsWith('off:')).length, { timeout: 30_000 }).toBe(2);

    // Another browser has no layout yet: Calendar offers the strips of the first, once.
    other = await secondBrowser(people.blair as never, { device: `strips ${id}` });
    await other.page.goto(`${stack.url}/calendar`);
    await other.page.getByRole('radio', { name: 'Week', exact: true }).click();
    const offer = other.page.getByRole('region', { name: 'Strips from another device' });
    await shows(offer.getByText(/ has 2 strips\. Used /), 60_000);
    expect(await other.page.getByRole('region', { name: new RegExp(`^${escaped(club)}$`) }).count(), 'one strip before the copy').toBe(0);
    await offer.getByRole('button', { name: 'Use them here', exact: true }).click();
    await shows(other.page.getByRole('region', { name: new RegExp(`^${escaped(club)}$`) }));
    await offer.waitFor({ state: 'detached', timeout: 30_000 });
  } finally {
    await other?.browser.close();
    await removeCalendars(blair);
  }
});

test('a phone shows one strip at a time: its chip lists only that strip\'s events, "All" every calendar', { session: 'blair', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'phone');
  const blair = await signIn('blair');
  await removeCalendars(blair);
  const id = runId();
  const home = await makeCalendar(blair, `e2e Home ${id}`), club = await makeCalendar(blair, `e2e Club ${id}`);
  // Both today, so the phone's week lists them.
  const at = (hour: number) => { const date = new Date(); date.setUTCHours(hour, 0, 0, 0); return date.toISOString(); };
  const event = async (calendar: { id: string }, title: string) => ok(await blair('POST', '/api/calendar/events', { title, calendar_id: calendar.id, start_time: at(10), end_time: at(11) }), title);
  try {
    await event(home, `Paint ${id}`);
    await event(club, `Match ${id}`);
    await app.open('/calendar');
    await screen.getByRole('radio', 'Week', { exact: true }).tap();
    // A phone has no drag: the strips are made in the calendars' sheet.
    const sheet = screen.getByRole('button', /calendars$/, { visible: true }).first();
    await sheet.tap();
    await oneStrip(screen);
    await sheet.tap();
    await shownIn(screen, club.name, 'A strip of its own');
    await screen.getByRole('dialog', 'Calendars').getByRole('button', 'Close', { exact: true }).tap();

    const chips = screen.getByRole('radiogroup', 'Strip');
    await expect(chips.getByRole('radio', 'All', { exact: true })).toBeChecked();
    await expect(screen.getByText(`Paint ${id}`, { exact: true, visible: true })).toBeVisible();
    await expect(screen.getByText(`Match ${id}`, { exact: true, visible: true })).toBeVisible();
    await chips.getByRole('radio', new RegExp(escaped(club.name))).tap();
    await expect(screen.getByText(`Match ${id}`, { exact: true, visible: true })).toBeVisible();
    await expect(screen.getByText(`Paint ${id}`, { exact: true })).toHaveCount(0);
    await chips.getByRole('radio', 'All', { exact: true }).tap();
    await expect(screen.getByText(`Paint ${id}`, { exact: true, visible: true })).toBeVisible();
  } finally {
    await removeCalendars(blair);
  }
});
