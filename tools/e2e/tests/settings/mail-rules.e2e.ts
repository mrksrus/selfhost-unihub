import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { runId } from '../support/env.ts';
import { onlyOn } from '../support/ui.ts';

// A rule for a sender who never wrote, for one account, then paused: it stays under
// "Your rules", where it can be changed and deleted. A second one is refused.
test('every sender rule is listed, also a paused one for one account, and one can be made for any sender', { session: 'alex' }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'phone');
  const sender = `rare-${runId()}@example.org`;
  await app.open('/settings?section=mail-rules');
  const yours = screen.getByRole('region', 'Your rules');
  const dialog = screen.getByRole('dialog');
  const add = async (value: string) => {
    await yours.getByRole('button', 'Add rule…').tap();
    await dialog.getByLabel('Sender or domain').fill(value);
    await dialog.getByLabel('For').selectOption({ label: 'Alex Example' });
    await dialog.getByRole('button', 'Save').tap();
  };
  await add('not a sender');
  await expect(dialog.getByRole('alert')).toHaveText('Enter an email address or a domain.');
  await dialog.getByRole('button', 'Cancel').tap();

  await add(sender);
  await expect(dialog).toBeHidden();
  const row = yours.getByText(sender, { exact: true });
  await expect(row).toBeVisible();
  await expect(yours).toContainText(/Moves to Marketing in alex@/);

  await add(sender);
  await expect(screen.getByText('There is already a rule for this sender.').first()).toBeVisible();
  await dialog.getByRole('button', 'Cancel').tap();

  const edit = () => browser.locator(`xpath=//section[.//h2[normalize-space()="Your rules"]]//*[normalize-space()="${sender}"]/ancestor::div[.//button][1]//button`).tap();
  await edit();
  await dialog.getByRole('switch', 'Active').tap();
  await dialog.getByRole('button', 'Save').tap();
  await expect(dialog).toBeHidden();
  await app.open('/settings?section=mail-rules');
  await expect(row).toBeVisible();
  await expect(yours).toContainText('Rule paused');
  await edit();
  await dialog.getByRole('button', 'Delete rule').tap();
  await expect(row).toHaveCount(0);
});
