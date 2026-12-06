import { test } from '@e2e-dev/web';
import type { Screen } from 'e2e';
import { expect } from 'e2e';
import { outside, people, runId, signInPassword } from '../support/env.ts';
import { mailAccounts, ok, signIn } from '../support/api.ts';
import { sendMail } from '../support/mail.ts';
import { onlyOn, waitForRow } from '../support/ui.ts';
import { graphCalendar, graphCalendars, graphEvent, microsoftApp, revokeMicrosoft, routeMicrosoft } from '../../support/microsoft.mjs';

// Microsoft 365 on the stack's made-up Microsoft (README "Microsoft 365"). The
// app runs at 127.0.0.1 and Microsoft sends people back to localhost, so the
// sign-in runs as in a browser without the person's UniHub session: the page
// that names their account, Microsoft, and back to UniHub by hand.

type App = { open: (path?: string) => Promise<unknown> };
const TENANT = 'contoso.example.test';

/** The registration as the server holds it, entered through the API when the test before did not run here. */
async function registered() {
  const admin = await signIn('admin');
  const app = await microsoftApp();
  const stored = ok(await admin('GET', '/api/admin/microsoft'), 'read the registration');
  if (stored.registration?.client_id === app.client_id) return;
  ok(await admin('PUT', '/api/admin/microsoft', { client_id: app.client_id, tenant_id: TENANT, audience: 'organisation', secret: app.secret,
    redirect_origin: stored.origins[0], current_password: signInPassword, confirm_accounts: stored.accounts }), 'enter the registration');
}

/** From UniHub's page that names the account, through Microsoft's sign-in, to UniHub's answer. */
async function throughMicrosoft(screen: Screen, address: string) {
  await expect(screen.getByText(new RegExp(`UniHub account ${people.alex.name} \\(${people.alex.email.replace('.', '\\.')}\\)`))).toBeVisible();
  await screen.getByRole('button', 'Continue to Microsoft').tap();
  await screen.getByLabel('Email').fill(address);
  await screen.getByRole('button', 'Sign in', { exact: true }).tap();
  await expect(screen.getByRole('heading', 'Microsoft mailbox connected')).toBeVisible();
}

/** Waits until an event shows in the week view, syncing the Microsoft calendar meanwhile and looking one week ahead. */
async function waitForEvent(screen: Screen, account: string, title: string, timeout = 120_000) {
  const event = screen.getByText(title, { exact: true, visible: true }).first();
  const end = Date.now() + timeout;
  for (let round = 0; !(await event.isVisible()) && Date.now() < end; round++) {
    if (round === 1) await screen.getByRole('button', 'Next week').tap();
    if (round === 2) await screen.getByRole('button', 'Previous week').tap();
    await screen.getByRole('button', `Actions for ${account}`, { visible: true }).tap();
    await screen.getByRole('menuitem', 'Sync now').tap();
    await expect(event).toBeVisible({ timeout: 10_000 }).catch(() => undefined);
  }
  await expect(event).toBeVisible();
  return event;
}

test('an administrator enters the Microsoft 365 registration and Microsoft accepts it', { session: 'admin', timeout: 240_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const registration = await microsoftApp();
  await app.open('/admin/settings');
  await screen.getByRole('region', 'Mail providers').getByRole('link', /^(Set up|Open)$/).tap();
  // The address to enter at Microsoft: the only origin it accepts here is localhost.
  await expect(screen.getByLabel('Address to enter at Microsoft')).toHaveText(/^http:\/\/localhost(:\d+)?\/api\/oauth\/microsoft\/callback$/);
  await screen.getByLabel('Application (client) ID').fill(registration.client_id);
  await screen.getByLabel('Directory (tenant) ID').fill(TENANT);
  await screen.getByLabel('Client secret').fill(registration.secret);
  await screen.getByLabel('Secret expires on').fill('2028-01-31');
  await screen.getByRole('button', /^Save( changes)?…$/).tap();
  const dialog = screen.getByRole('dialog', 'Save the Microsoft 365 registration?');
  await dialog.getByLabel('Your password', { exact: true }).fill(signInPassword);
  await dialog.getByRole('button', 'Save registration').tap();
  await expect(dialog).toBeHidden();
  // Saved: the secret is not shown again, and the test asks Microsoft with the saved values.
  await expect(screen.getByText('Saved. It is never shown again; leave the field empty to keep it.')).toBeVisible();
  await screen.getByRole('button', 'Test', { exact: true }).tap();
  await expect(screen.getByText('Microsoft accepted the client ID, secret and tenant ID.')).toBeVisible();
});

test('a person connects a Microsoft 365 mailbox by signing in, uses its mail and calendar, and signs in again when Microsoft ended the grant', { session: 'alex', timeout: 600_000 }, async ({ app, screen, browser }: { app: App; screen: Screen; browser: unknown }) => {
  await onlyOn(browser, 'desktop');
  await registered();
  await routeMicrosoft(browser);
  const id = runId();
  const address = `flow-${id}@${TENANT}`, name = `Contoso ${id}`, calendar = `Flow ${id}`;
  const standup = `Standup ${id}`, review = `Review ${id}`, join = `https://meet.example.test/join/${id}`;
  const tomorrow = new Date(Date.now() + 86_400_000);
  tomorrow.setUTCHours(12, 0, 0, 0);
  const calendarId = await graphCalendar(calendar);
  await graphEvent(calendarId, tomorrow.toISOString(), { subject: standup });
  await graphEvent(calendarId, new Date(tomorrow.getTime() + 7_200_000).toISOString(),
    { subject: review, attendees: [{ emailAddress: { address: `blair@${TENANT}` } }], isOrganizer: false, onlineMeeting: { joinUrl: join } });

  // Adding the mailbox asks for no address, password or server: only the sign-in at Microsoft.
  await app.open('/mail');
  await screen.getByRole('button', 'Add mail account', { visible: true }).tap();
  const add = screen.getByRole('dialog', 'Add Mail Account');
  await add.getByLabel('Email Provider').tap();
  await screen.getByRole('option', /^Microsoft 365/).tap();
  await expect(add.getByLabel('Email Address')).toHaveCount(0);
  await expect(add.getByLabel(/^Password/)).toHaveCount(0);
  await add.getByLabel('Display Name').fill(name);
  await add.getByRole('button', 'Sign in with Microsoft').tap();
  await throughMicrosoft(screen, address);

  // Back in UniHub the page tells the result, and mail sent to the mailbox arrives.
  await app.open('/mail');
  await expect(screen.getByText('Microsoft mailbox connected', { exact: true }).first()).toBeVisible();
  const account = (await mailAccounts(browser)).find((entry) => entry.email_address === address)!;
  expect(account, 'the mailbox is an account of the person').toBeTruthy();
  const subject = `To Contoso ${id}`;
  await sendMail({ from: `Sam Sender <${outside.sam}>`, to: [address], subject, text: 'Read through the sign-in at Microsoft.' });
  await app.open('/mail');
  await waitForRow(screen, subject, address);

  // "Sync the calendar too" was ticked: its Microsoft calendars are there, a meeting read-only with its link.
  await app.open('/calendar');
  await screen.getByRole('radio', 'Week', { exact: true }).tap();
  await waitForEvent(screen, name, standup);
  await screen.getByText(review, { exact: true, visible: true }).first().tap();
  const meeting = screen.getByRole('dialog', 'Event');
  await expect(meeting).toContainText('Meetings are changed in Outlook.');
  await expect(meeting.getByLabel('Title', { exact: true })).toBeDisabled();
  await expect(meeting.getByRole('link', join)).toHaveAttribute('href', join);
  await expect(meeting.getByRole('button', 'Save', { exact: true })).toHaveCount(0);
  await meeting.getByRole('button', 'Close', { exact: true }).first().tap();

  // An event made in UniHub reaches Microsoft.
  const made = `Made in UniHub ${id}`;
  await screen.getByRole('button', 'New event', { visible: true }).first().tap();
  const event = screen.getByRole('dialog', 'New event');
  await event.getByLabel('Title', { exact: true }).fill(made);
  await event.getByLabel('Calendar', { exact: true }).tap();
  await screen.getByRole('option', new RegExp(`^${calendar}`)).tap();
  await expect(event).toContainText('Reminder (Microsoft 365 keeps one)');
  await event.getByRole('button', 'Create', { exact: true }).tap();
  await expect(event).toBeHidden();
  await expect.poll(async () => (await graphCalendars()).find((entry: { id: string }) => entry.id === calendarId).events.map((entry: { subject: string }) => entry.subject), { timeout: 60_000 }).toContain(made);

  // Microsoft ends the grant. A mail connection that is open outlives it; the calendar asks Microsoft at every
  // sync, so the next one finds out, and the mailbox waits for its owner with its mail kept.
  await revokeMicrosoft(address);
  const active = async () => !!(await mailAccounts(browser)).find((entry) => entry.id === account.id)?.is_active;
  const waits = async () => !(await active());
  for (const end = Date.now() + 120_000; !(await waits()) && Date.now() < end;) {
    await screen.getByRole('button', `Actions for ${name}`, { visible: true }).tap();
    await screen.getByRole('menuitem', 'Sync now').tap();
    await expect.poll(waits, { timeout: 10_000 }).toBe(true).catch(() => undefined);
  }
  expect(await waits(), 'the mailbox waits for its sign-in').toBe(true);
  await app.open('/mail');
  await expect(screen.getByText('Sign in again · edit the account', { visible: true }).first()).toBeVisible();

  // The notice's link opens the account, which says what waits; signing in again as the same person brings it back.
  await app.open(`/mail?account=${account.id}`);
  const edit = screen.getByRole('dialog', 'Edit Mail Account');
  // The dialog can open before the account's waiting state and the sign-in check reach it.
  await expect(edit).toContainText('waits for you to sign in at Microsoft again', { timeout: 30_000 });
  await expect(edit).toContainText(`Sign in as ${address}: another account is refused.`);
  await edit.getByRole('button', 'Sign in again').tap();
  await throughMicrosoft(screen, address);
  await app.open('/mail');
  await expect.poll(active, { timeout: 30_000 }).toBe(true);
  await expect(screen.getByText(subject, { exact: true, visible: true }).first()).toBeVisible();
});
