import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { onlyOn } from '../support/ui.ts';

// Settings on a phone: the list is the page, its search narrows it, an entry
// opens its section, and Back (the header's arrow, or the device's) returns to the list
// and from the list to where the person was.
test('Settings on a phone: the list, its search, a section and Back', { session: 'alex', tags: ['smoke'] }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'phone', 'android-app');
  await app.open('/more');
  await screen.getByRole('link', 'Settings', { exact: true }).tap();
  const back = () => (browser as unknown as { evaluate: (fn: () => void) => Promise<void> }).evaluate(() => history.back());
  const list = screen.getByRole('navigation', 'Settings', { exact: true });
  await expect(list.getByRole('link', /^Profile/)).toBeVisible();
  await expect(list.getByRole('link', /^Mail and rules/)).toContainText(/\d+ accounts?/);

  const search = screen.getByRole('searchbox', 'Search settings');
  await search.fill('two-factor');
  await expect(list.getByRole('link')).toHaveCount(1);
  await search.fill('no such setting');
  await expect(screen.getByText('No setting matches “no such setting”.', { exact: true })).toBeVisible();
  await search.fill('recovery codes');
  await list.getByRole('link', /^Security and devices/).tap();
  await expect(browser).toHaveURL(/\/settings\?section=security$/);
  await expect(screen.getByRole('heading', 'Security and devices', { exact: true })).toBeVisible();
  await expect(screen.getByRole('heading', 'Devices', { exact: true })).toBeVisible();

  await screen.getByRole('link', 'Back to Settings', { exact: true }).tap();
  await expect(browser).toHaveURL(/\/settings$/);
  await expect(list.getByRole('link', /^Profile/)).toBeVisible();

  // The list's own strip opens a section the same way: its arrow goes back too.
  await screen.getByRole('list', 'Needs your attention', { exact: true }).getByRole('link', 'Set up', { exact: true }).tap();
  await expect(browser).toHaveURL(/\/settings\?section=security$/);
  await screen.getByRole('link', 'Back to Settings', { exact: true }).tap();
  await expect(browser).toHaveURL(/\/settings$/);

  await list.getByRole('link', /^Appearance/).tap();
  await expect(screen.getByRole('radiogroup', 'Theme', { exact: true })).toBeVisible();
  await back();
  await expect(browser).toHaveURL(/\/settings$/);
  await expect(list.getByRole('link', /^Appearance/)).toBeVisible();
  // The arrow went back and added no step: the list's Back leaves Settings.
  await back();
  await expect(browser).toHaveURL(/\/more$/);
});
