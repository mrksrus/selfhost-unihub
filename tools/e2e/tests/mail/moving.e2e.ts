import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { outside, runId } from '../support/env.ts';
import { addMailAccount } from '../support/api.ts';
import { createProviderFolder, createProviderMailbox, sendMail, waitForImap } from '../support/mail.ts';
import { boxCentre, centreOf, mouseDrag, onlyOn, waitForRow } from '../support/ui.ts';

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A message dragged with the mouse onto a folder in the sidebar moves there,
// on a Sync account at the mail server too. The notice's Undo is a second
// move back, which the server orders after the first; the notice says it is
// waiting for the server rather than that the message is back.
test('a message of a Sync account dragged onto a folder moves there at the mail server, and Undo moves it back', { session: 'alex', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const id = runId();
  const mailbox = `moving-${id}@mail.test`, folder = `Projects-${id}`, subject = `Filed by drag ${id}`;
  await createProviderMailbox(mailbox);
  await createProviderFolder(mailbox, folder);
  await sendMail({ from: `Sam Sender <${outside.sam}>`, to: [mailbox], subject, text: 'Synthetic message.' });
  await app.open('/mail');
  await addMailAccount(browser, mailbox);
  await app.open('/mail');
  // The account's own folders are its move targets.
  await screen.getByRole('button', new RegExp(`^${escaped(mailbox)}`)).first().tap();
  const row = await waitForRow(screen, subject, mailbox);
  const target = screen.getByRole('navigation', 'Mail folders').getByRole('button', new RegExp(`^${escaped(folder)}`));
  await expect(target).toBeVisible({ timeout: 60_000 });

  await mouseDrag(browser as never, await centreOf(row), await boxCentre(target));
  await expect(screen.getByText(`Moved to ${folder}`, { exact: true })).toBeVisible();
  await expect(row).toBeHidden();
  expect(await waitForImap(mailbox, subject, () => true, { folder, timeout: 90_000 }), 'at the mail server, in the folder').not.toBeNull();

  await screen.getByRole('button', 'Undo', { exact: true }).tap();
  await expect(screen.getByText(/^Mov(ing|ed) back$/)).toBeVisible();
  await expect(screen.getByText(subject, { exact: true, visible: true }).first()).toBeVisible({ timeout: 30_000 });
  expect(await waitForImap(mailbox, subject, () => true, { timeout: 90_000 }), 'back in the inbox at the mail server').not.toBeNull();
});

// On a phone the ticked message moves through the "Move to" sheet: the
// account's folders with a search field, one tap to move.
test('on a phone a ticked message moves through the "Move to" sheet, found by the folder\'s name', { session: 'alex', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'phone', 'android-app');
  const id = runId();
  const mailbox = `sheet-${id}@mail.test`, folder = `Receipts-${id}`, subject = `Filed by sheet ${id}`;
  await createProviderMailbox(mailbox);
  await createProviderFolder(mailbox, folder);
  await sendMail({ from: `Sam Sender <${outside.sam}>`, to: [mailbox], subject, text: 'Synthetic message.' });
  await app.open('/mail');
  await addMailAccount(browser, mailbox);
  await app.open('/mail');
  await screen.getByRole('button', 'All accounts', { visible: true }).first().tap();
  await screen.getByRole('button', new RegExp(`^${escaped(mailbox)}`)).first().tap();
  const row = await waitForRow(screen, subject, mailbox);

  await screen.getByRole('button', `Select ${subject}`).tap();
  await screen.getByRole('button', 'Move selected').tap();
  const sheet = screen.getByRole('dialog', 'Move to');
  await expect(sheet).toContainText(subject);
  await expect(sheet.getByRole('option', /^Inbox/)).toHaveAttribute('aria-disabled', 'true');
  await sheet.getByPlaceholder('Find a folder').fill(folder.slice(0, 12));
  await expect(sheet.getByRole('option')).toHaveCount(1);
  await sheet.getByRole('option', new RegExp(`^${escaped(folder)}`)).tap();
  await expect(sheet).toBeHidden();
  await expect(screen.getByText(`Moved to ${folder}`, { exact: true })).toBeVisible();
  await expect(row).toBeHidden();
  expect(await waitForImap(mailbox, subject, () => true, { folder, timeout: 90_000 }), 'at the mail server, in the folder').not.toBeNull();
});
