import { test } from '@e2e-dev/web';
import type { Screen } from 'e2e';
import { expect } from 'e2e';
import { runId, stack } from '../support/env.ts';
import { mailAccounts } from '../support/api.ts';
import { onlyOn } from '../support/ui.ts';
import { changeExchangePassword, exchangeAddress, exchangeEvent, exchangeMailbox, exchangeMailboxState, shareExchangeCalendar } from '../../support/exchange.mjs';

// A mailbox on the stack's made-up Exchange (README "Exchange"): its mail is
// on GreenMail, its calendars at the Exchange address the person types.

type App = { open: (path?: string) => Promise<unknown> };

/** Syncs the mailbox's calendar from its account settings until the dialog shows `text`. */
async function syncUntil(edit: ReturnType<Screen['getByRole']>, text: string | RegExp) {
  for (const end = Date.now() + 120_000; Date.now() < end;) {
    if (await expect(edit).toContainText(text, { timeout: 5_000 }).then(() => true, () => false)) return;
    await edit.getByRole('button', 'Sync now').tap();
  }
  await expect(edit).toContainText(text);
}

test('a person adds an Exchange mailbox with its calendar, adds a colleague\'s calendar, makes an event that reaches Exchange, and reads what to do when Exchange refuses the password', { session: 'alex', timeout: 600_000 }, async ({ app, screen, browser }: { app: App; screen: Screen; browser: unknown }) => {
  await onlyOn(browser, 'desktop');
  const id = runId();
  const address = `flow-${id}@exchange.example.test`, colleague = `lee-${id}@exchange.example.test`, name = `Exchange ${id}`;
  const standup = `Standup ${id}`, review = `Review ${id}`, made = `Made in UniHub ${id}`;
  const password = await exchangeMailbox(address);
  const shared = await shareExchangeCalendar(address, colleague);
  const tomorrow = new Date(Date.now() + 86_400_000);
  tomorrow.setUTCHours(12, 0, 0, 0);
  await exchangeEvent(address, tomorrow.toISOString(), { subject: standup });
  await exchangeEvent(address, new Date(tomorrow.getTime() + 7_200_000).toISOString(), { subject: review }, { folder: shared.id });

  // The preset keeps the mail fields; the calendar takes the Exchange address and says that it is experimental.
  await app.open('/mail');
  await screen.getByRole('button', 'Add mail account', { visible: true }).tap();
  const add = screen.getByRole('dialog', 'Add Mail Account');
  await add.getByLabel('Email Provider').tap();
  await screen.getByRole('option', 'Exchange (on-premises)').tap();
  await add.getByLabel('Email Address').fill(address);
  await add.getByLabel('Display Name').fill(name);
  await add.getByLabel('Username').fill(address);
  await add.getByLabel(/^Password/).fill(password);
  await add.getByLabel('IMAP Server').fill(stack.providerHost);
  await add.getByLabel('IMAP Port').fill(String(stack.imapsPort));
  await add.getByLabel('SMTP Server').fill(stack.providerHost);
  await add.getByLabel('SMTP Port').fill(String(stack.smtpsPort));
  await expect(add.getByRole('checkbox', /^Sync the calendar too/)).toBeChecked();
  await expect(add).toContainText('Exchange calendars are experimental');
  await add.getByLabel('Exchange address').fill(exchangeAddress);
  await add.getByRole('button', 'Add Account').tap();
  await expect(screen.getByText('Exchange calendar connected', { exact: true }).first()).toBeVisible({ timeout: 90_000 });
  const account = (await mailAccounts(browser)).find((entry) => entry.email_address === address)!;
  expect(account, 'the mailbox is an account of the person').toBeTruthy();

  // The account's settings show the calendar on, at the entered address, with the mailbox's own calendars.
  await app.open(`/mail?account=${account.id}`);
  const edit = screen.getByRole('dialog', 'Edit Mail Account');
  await expect(edit).toContainText(`Server: ${new URL(exchangeAddress).host} (entered address)`);
  await expect(edit).toContainText('Calendar, Team');
  await expect(edit.getByLabel('Exchange address')).toHaveValue(exchangeAddress);

  // A colleague's calendar is added by their address and arrives with the next sync, read-only as Exchange says.
  await edit.getByLabel('Calendars of colleagues').fill(colleague);
  await edit.getByRole('button', 'Add', { exact: true }).tap();
  await expect(edit.getByRole('button', `Remove ${colleague}`)).toBeVisible({ timeout: 30_000 });
  await syncUntil(edit, `${colleague} · Calendar · read-only`);
  await edit.getByRole('button', 'Cancel', { exact: true }).tap();

  // Its own event and the colleague's are in the calendar.
  await app.open('/calendar');
  await screen.getByRole('radio', 'Week', { exact: true }).tap();
  const event = screen.getByText(standup, { exact: true, visible: true }).first();
  // Tomorrow can lie in the next week.
  if (!(await expect(event).toBeVisible({ timeout: 20_000 }).then(() => true, () => false))) await screen.getByRole('button', 'Next week').tap();
  await expect(event).toBeVisible({ timeout: 60_000 });
  await expect(screen.getByText(review, { exact: true, visible: true }).first()).toBeVisible({ timeout: 60_000 });

  // An event made in UniHub, in the mailbox's calendar "Team", reaches Exchange.
  await screen.getByRole('button', 'New event', { visible: true }).first().tap();
  const dialog = screen.getByRole('dialog', 'New event');
  await dialog.getByLabel('Title', { exact: true }).fill(made);
  await dialog.getByLabel('Calendar', { exact: true }).tap();
  await screen.getByRole('group', name).getByRole('option', /^Team/).tap();
  await dialog.getByRole('button', 'Create', { exact: true }).tap();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await exchangeMailboxState(address)).events.some((item: { subject: string; folder: string }) => item.subject === made && item.folder === 'own-team'),
    { timeout: 60_000 }).toBe(true);

  // Exchange refuses the password: the calendar says so and what to do, and the mailbox stays.
  await changeExchangePassword(address, `changed-${id}`);
  await app.open(`/mail?account=${account.id}`);
  await edit.getByRole('button', 'Sync now').tap();
  await expect(edit).toContainText('Exchange rejected the login. Update the password of the mail account.', { timeout: 60_000 });
  expect((await mailAccounts(browser)).some((entry) => entry.id === account.id), 'the mailbox is still an account').toBe(true);
});
