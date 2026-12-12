import { test } from '@e2e-dev/web';
import type { Screen } from 'e2e';
import { expect } from 'e2e';
import { outside, people, runId, signInPassword, stack } from '../support/env.ts';
import { mailAccounts, ok, pageApi, signIn } from '../support/api.ts';
import { collectionProps, eventIcs, makeCalendar, putObject, waitForSummary } from '../support/caldav.ts';
import { sendMail } from '../support/mail.ts';
import { onlyOn, waitForRow } from '../support/ui.ts';
import { googleApp, googleCalendarApiOff, revokeGoogle, routeGoogle } from '../../support/google.mjs';

// Google on the stack's made-up Google (README "Google"). The app runs at
// 127.0.0.1 and Google sends people back to localhost, so the sign-in runs as
// in a browser without the person's UniHub session: the page that names their
// account, Google, and back to UniHub by hand. The mailbox's calendars are at
// Radicale behind the front that takes Google's token.

type App = { open: (path?: string) => Promise<unknown> };

/** The registration as the server holds it, entered through the API when the test before did not run here. */
async function registered() {
  const admin = await signIn('admin');
  const app = await googleApp();
  const stored = ok(await admin('GET', '/api/admin/google'), 'read the registration');
  if (stored.registration?.client_id === app.client_id) return;
  ok(await admin('PUT', '/api/admin/google', { client_id: app.client_id, secret: app.secret, redirect_origin: stored.origins[0],
    current_password: signInPassword, confirm_accounts: stored.accounts }), 'enter the registration');
}

/** From UniHub's page that names the account, through Google's sign-in, to UniHub's answer. */
async function throughGoogle(screen: Screen, address: string) {
  await expect(screen.getByText(new RegExp(`UniHub account ${people.alex.name} \\(${people.alex.email.replace('.', '\\.')}\\)`))).toBeVisible();
  await screen.getByRole('button', 'Continue to Google').tap();
  await screen.getByLabel('Email').fill(address);
  await screen.getByRole('button', 'Sign in', { exact: true }).tap();
  await expect(screen.getByRole('heading', 'Google mailbox connected')).toBeVisible();
}

/** Syncs a calendar account from the Calendar page's panel. */
async function syncCalendars(screen: Screen, account: string) {
  await screen.getByRole('button', `Actions for ${account}`, { visible: true }).tap();
  await screen.getByRole('menuitem', 'Sync now').tap();
}

test('an administrator enters the Google registration', { session: 'admin', timeout: 240_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const registration = await googleApp();
  await app.open('/admin/settings');
  await screen.getByRole('link', /^(Set up|Open) Google$/).tap();
  // The address to enter at Google: of the stack's addresses only localhost is under a name, not an IP address.
  await expect(screen.getByLabel('Address to enter at Google')).toHaveText(/^http:\/\/localhost(:\d+)?\/api\/oauth\/google\/callback$/);
  await expect(screen.getByText('External, in production', { exact: true })).toBeVisible();
  await screen.getByLabel('Client ID').fill(registration.client_id);
  await screen.getByLabel('Client secret').fill(registration.secret);
  await screen.getByRole('button', /^Save( changes)?…$/).tap();
  const dialog = screen.getByRole('dialog', 'Save the Google registration?');
  await dialog.getByLabel('Your password', { exact: true }).fill(signInPassword);
  await dialog.getByRole('button', 'Save registration').tap();
  await expect(dialog).toBeHidden();
  // Saved: the secret is not shown again, and the page says how it is tested.
  await expect(screen.getByText('Saved. It is never shown again; leave the field empty to keep it.')).toBeVisible();
  await expect(screen.getByText(/^Connect your own mailbox to test/)).toBeVisible();
});

test('a person connects a Google mailbox by signing in, uses its mail and calendar, and signs in again when Google ended the grant', { session: 'alex', timeout: 720_000 }, async ({ app, screen, browser }: { app: App; screen: Screen; browser: unknown }) => {
  await onlyOn(browser, 'desktop');
  await registered();
  await routeGoogle(browser);
  const id = runId();
  const address = `flow-${id}@google.example.test`, name = `Google ${id}`, calendar = `Flow ${id}`;
  const collection = `${stack.caldavUrl}${address}/flow-${id}/`;
  const standup = `Standup ${id}`;

  // Adding the mailbox asks for no address, password or server: only the sign-in at Google.
  await app.open('/mail');
  await screen.getByRole('button', 'Add mail account', { visible: true }).tap();
  const add = screen.getByRole('dialog', 'Add Mail Account');
  await add.getByLabel('Email Provider').tap();
  await screen.getByRole('option', 'Gmail (sign in with Google)').tap();
  await expect(add.getByLabel('Email Address')).toHaveCount(0);
  await expect(add.getByLabel(/^Password/)).toHaveCount(0);
  await add.getByLabel('Display Name').fill(name);
  // The calendar is turned on from the account's settings below, once Google holds one to find.
  await add.getByRole('checkbox', /^Sync the calendar too/).tap();
  await add.getByRole('button', 'Sign in with Google').tap();
  await throughGoogle(screen, address);

  // Back in UniHub the page tells the result, and mail sent to the mailbox arrives.
  await app.open('/mail');
  await expect(screen.getByText('Google mailbox connected', { exact: true }).first()).toBeVisible();
  const account = (await mailAccounts(browser)).find((entry) => entry.email_address === address)!;
  expect(account, 'the mailbox is an account of the person').toBeTruthy();
  const subject = `To Google ${id}`;
  await sendMail({ from: `Sam Sender <${outside.sam}>`, to: [address], subject, text: 'Read through the sign-in at Google.' });
  await app.open('/mail');
  await waitForRow(screen, subject, address);

  // The account's settings have no address or password, and connect the Google calendars with the same sign-in.
  const tomorrow = new Date(Date.now() + 86_400_000);
  tomorrow.setUTCHours(12, 0, 0, 0);
  await makeCalendar(collection, address, calendar);
  await putObject(`${collection}standup-${id}.ics`, address, eventIcs({ uid: `standup-${id}`, summary: standup, start: tomorrow, end: new Date(tomorrow.getTime() + 3_600_000) }));
  await app.open(`/mail?account=${account.id}`);
  const edit = screen.getByRole('dialog', 'Edit Mail Account');
  await expect(edit.getByLabel(/^Password/)).toHaveCount(0);
  await expect(edit).toContainText('Sync the Google calendars of this mailbox.');
  await expect(edit.getByRole('link', 'calendar.google.com/calendar/syncselect')).toBeVisible();
  await edit.getByRole('button', 'Connect calendar').tap();
  await expect(edit).toContainText(calendar, { timeout: 60_000 });
  await edit.getByRole('button', 'Cancel', { exact: true }).tap();

  // Its events are there, and an event made in UniHub reaches Google.
  await app.open('/calendar');
  await screen.getByRole('radio', 'Week', { exact: true }).tap();
  const event = screen.getByText(standup, { exact: true, visible: true }).first();
  for (let round = 0, end = Date.now() + 120_000; !(await event.isVisible()) && Date.now() < end; round++) {
    if (round === 1) await screen.getByRole('button', 'Next week').tap();
    if (round === 2) await screen.getByRole('button', 'Previous week').tap();
    await syncCalendars(screen, name);
    await expect(event).toBeVisible({ timeout: 10_000 }).catch(() => undefined);
  }
  await expect(event).toBeVisible();
  const made = `Made in UniHub ${id}`;
  await screen.getByRole('button', 'New event', { visible: true }).first().tap();
  const dialog = screen.getByRole('dialog', 'New event');
  await dialog.getByLabel('Title', { exact: true }).fill(made);
  await dialog.getByLabel('Calendar', { exact: true }).tap();
  await screen.getByRole('option', new RegExp(`^${calendar}`)).tap();
  await dialog.getByRole('button', 'Create', { exact: true }).tap();
  await expect(dialog).toBeHidden();
  await waitForSummary(collection, address, made);

  // A calendar made in UniHub is made at Google through the Calendar API, and a colour changed in UniHub
  // reaches Google; with the API switched off Google's refusal says what to do.
  const googleCalendars = ok(await pageApi(browser, 'GET', '/api/calendar/accounts'), 'list calendar accounts').accounts
    .find((entry: { mail_account_id: string | null }) => entry.mail_account_id === account.id);
  const allotment = ok(await pageApi(browser, 'POST', '/api/calendar/calendars', { account_id: googleCalendars.id, name: `Allotment ${id}`, color: '#2dd4bf' }),
    'create a calendar at Google').calendar;
  const atGoogle = `${stack.caldavUrl}${address}/${allotment.external_id.split('/').filter(Boolean).pop()}/`;
  expect(await collectionProps(atGoogle, address)).toEqual({ name: `Allotment ${id}`, color: '#2dd4bf' });
  ok(await pageApi(browser, 'PUT', `/api/calendar/calendars/${allotment.id}`, { color: '#f97316' }), 'change its colour');
  expect((await collectionProps(atGoogle, address)).color).toBe('#f97316');
  await googleCalendarApiOff(true);
  const refused = await pageApi(browser, 'POST', '/api/calendar/calendars', { account_id: googleCalendars.id, name: `More ${id}` });
  await googleCalendarApiOff(false);
  expect([refused.status, (refused.data as { code?: string }).code]).toEqual([403, 'GOOGLE_CALENDAR_API_OFF']);

  // Google ends the grant. UniHub finds out when it next asks Google for a token (its own lasts about two
  // minutes here), and the mailbox waits for its owner with its mail kept.
  await revokeGoogle(address);
  const active = async () => !!(await mailAccounts(browser)).find((entry) => entry.id === account.id)?.is_active;
  const waits = async () => !(await active());
  for (const end = Date.now() + 240_000; !(await waits()) && Date.now() < end;) {
    await syncCalendars(screen, name);
    await expect.poll(waits, { timeout: 10_000 }).toBe(true).catch(() => undefined);
  }
  expect(await waits(), 'the mailbox waits for its sign-in').toBe(true);
  await app.open('/mail');
  await expect(screen.getByText('Sign in again · edit the account', { visible: true }).first()).toBeVisible();

  // The notice's link opens the account, which says what waits; signing in again as the same person brings it back.
  await app.open(`/mail?account=${account.id}`);
  await expect(edit).toContainText('waits for you to sign in at Google again');
  await expect(edit).toContainText(`Sign in as ${address}: another account is refused.`);
  await edit.getByRole('button', 'Sign in again').tap();
  await throughGoogle(screen, address);
  await app.open('/mail');
  await expect.poll(active, { timeout: 30_000 }).toBe(true);
  await expect(screen.getByText(subject, { exact: true, visible: true }).first()).toBeVisible();
});
