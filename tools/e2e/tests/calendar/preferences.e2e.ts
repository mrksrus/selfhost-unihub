import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { setSettings } from '../support/api.ts';
import { isNarrow, onlyOn } from '../support/ui.ts';

const dayName = /^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day \d{1,2} [A-Z][a-z]+/;

// 24-11: Sunday as the week start, a 30-minute default reminder and a 30-minute default length,
// chosen in Settings, are used by the calendar's week and by a new event; a length button moves its end, which then follows the start.
test('[24-11] the calendar uses the chosen week start, default event reminder and default event length', { session: 'admin' }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'android-app');
  await app.open('/settings?section=calendar');
  try {
    await screen.getByLabel('Week starts on', { exact: true }).tap();
    await screen.getByRole('option', 'Sunday', { exact: true }).tap();
    await screen.getByRole('radio', '30 min', { exact: true }).tap();
    await expect(screen.getByLabel('Default length for new events', { exact: true })).toHaveValue('30');
    await screen.getByLabel('Reminder for new events', { exact: true }).tap();
    await screen.getByRole('option', '30 minutes before', { exact: true }).tap();
    await expect(screen.getByLabel('Reminder for new events', { exact: true })).toContainText('30 minutes before');

    await app.open('/calendar');
    await screen.getByRole('radio', 'Week', { exact: true }).tap();
    // A wide window names the days above the week's hours; a phone lists the week as its days under each other.
    const days = screen.getByRole((await isNarrow(browser)) ? 'region' : 'button', dayName);
    await expect(days).toHaveCount(7);
    await expect(days.first()).toHaveAccessibleName(/^Sunday /);
    await expect(days.last()).toHaveAccessibleName(/^Saturday /);

    await screen.getByRole('button', 'New event', { visible: true }).first().tap();
    await expect(screen.getByRole('checkbox', '30 minutes before', { exact: true })).toBeChecked();
    await expect(screen.getByRole('checkbox', 'At event time', { exact: true })).not.toBeChecked();
    const start = await screen.getByLabel('Start', { exact: true }).inputValue();
    const after = (minutes: number) => new Date(Date.parse(`${start}Z`) + minutes * 60_000).toISOString().slice(0, 16);
    await expect(screen.getByLabel('End', { exact: true })).toHaveValue(after(30));
    await expect(screen.getByRole('radio', '30 min', { exact: true })).toBeChecked();
    await screen.getByRole('radio', '2 h', { exact: true }).tap();
    await expect(screen.getByLabel('End', { exact: true })).toHaveValue(after(120));

    // The end stays that long after a start that is moved, over days without times too, until an end is typed.
    const field = (name: string) => screen.getByLabel(name, { exact: true });
    await field('Start').fill('2027-05-10T14:00');
    await expect(field('End')).toHaveValue('2027-05-10T16:00');
    const allDay = screen.getByRole('radio', 'All day', { exact: true });
    await allDay.tap();
    await expect(field('Start')).toHaveValue('2027-05-10');
    await expect(field('End')).toHaveValue('2027-05-10');
    await field('Start').fill('2027-05-12');
    await expect(field('End')).toHaveValue('2027-05-12');
    await allDay.tap();
    await expect(field('Start')).toHaveValue('2027-05-12T14:00');
    await expect(field('End')).toHaveValue('2027-05-12T16:00');
    await field('End').fill('2027-05-12T18:15');
    await field('Start').fill('2027-05-12T15:00');
    await expect(field('End')).toHaveValue('2027-05-12T18:15');
    await screen.getByRole('button', 'Cancel', { exact: true }).tap();
  } finally {
    // Monday, the event-time reminder and one hour are the defaults other tests expect.
    await setSettings(browser, { week_start: 'monday', default_event_reminder: 0, default_event_length: 60 });
  }
});
