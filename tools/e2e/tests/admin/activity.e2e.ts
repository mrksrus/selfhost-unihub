import { test } from '@e2e-dev/web';
import { expect, credentials } from 'e2e';
import { outside, people, runId, signInPassword } from '../support/env.ts';
import { addMailAccount, ok, signIn } from '../support/api.ts';
import { createProviderFolder, createProviderMailbox, sendMail } from '../support/mail.ts';
import { boxCentre, centreOf, mouseDrag, onlyOn, waitForRow } from '../support/ui.ts';

// 0.41 the Activity log: an administrator switches it on with their
// password; everyone is told by the rules notice; a person finds what they
// changed under Settings › Security › Your activity, and an administrator
// finds it under Admin › Logs, beside the app log.

const password = credentials.user('admin').password;
const SENTENCE = 'Your administrator keeps a record of your actions.';
const PEOPLE = ['admin', 'alex', 'blair'] as const;
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Switches the log as the administrator; everyone has seen the changed rules afterwards, except `unseen`. */
async function activityLog(to: 'on' | 'off', unseen: readonly (typeof PEOPLE)[number][] = []) {
  const admin = await signIn('admin');
  ok(await admin('PUT', '/api/admin/policies', { values: { 'logs.activity': to }, current_password: signInPassword }), `activity log ${to}`);
  for (const name of PEOPLE.filter((person) => !unseen.includes(person))) {
    const api = await signIn(name);
    const rules = ok(await api<{ revision: number; acknowledged_revision: number }>('GET', '/api/policies/effective'), `${name} rules`);
    if (rules.acknowledged_revision < rules.revision) ok(await api('POST', '/api/policies/acknowledge', { revision: rules.revision }), `${name} confirms the rules`);
  }
}

test('[41-A1] with the Activity log on a person is told by the rules notice, and finds a message they moved under Your activity', { session: 'alex', timeout: 420_000 }, async ({ app, screen, browser }) => {
  const target = await onlyOn(browser, 'desktop', 'phone');
  const id = runId();
  const mailbox = `noted-${id}@mail.test`, folder = `Noted-${id}`, subject = `Noted move ${id}`;
  await createProviderMailbox(mailbox);
  await createProviderFolder(mailbox, folder);
  await sendMail({ from: `Sam Sender <${outside.sam}>`, to: [mailbox], subject, text: 'Synthetic message.' });
  // Off, then on: the change is new to Alex, whatever an earlier run left.
  await activityLog('off');
  await activityLog('on', ['alex']);
  try {
    await app.open('/mail');
    const notice = screen.getByRole('dialog', /^(Your administrator changed the data rules|Rules on this server)$/);
    await expect(notice).toContainText(SENTENCE);
    await notice.getByRole('button', 'OK', { exact: true }).tap();
    await expect(notice).toBeHidden();

    await addMailAccount(browser, mailbox);
    await app.open('/mail');
    if (target === 'desktop') {
      await screen.getByRole('button', new RegExp(`^${escaped(mailbox)}`)).first().tap();
      const row = await waitForRow(screen, subject, mailbox);
      const place = screen.getByRole('navigation', 'Mail folders').getByRole('button', new RegExp(`^${escaped(folder)}`));
      await expect(place).toBeVisible({ timeout: 60_000 });
      await mouseDrag(browser as never, await centreOf(row), await boxCentre(place));
    } else {
      await screen.getByRole('button', 'All accounts', { visible: true }).first().tap();
      await screen.getByRole('button', new RegExp(`^${escaped(mailbox)}`)).first().tap();
      await waitForRow(screen, subject, mailbox);
      await screen.getByRole('button', `Select ${subject}`).tap();
      await screen.getByRole('button', 'Move selected').tap();
      const sheet = screen.getByRole('dialog', 'Move to');
      await sheet.getByPlaceholder('Find a folder').fill(folder.slice(0, 12));
      await sheet.getByRole('option', new RegExp(`^${escaped(folder)}`)).tap();
    }
    await expect(screen.getByText(`Moved to ${folder}`, { exact: true })).toBeVisible();

    await app.open('/settings?section=security');
    const own = screen.getByRole('region', 'Your activity');
    await expect(own).toContainText(SENTENCE);
    await expect(own.getByText(/^Moved an email/).first()).toBeVisible();
    // The info button says what is noted and what never is.
    await own.getByRole('button', 'What is recorded', { exact: true }).tap();
    await expect(screen.getByText('What is never noted', { exact: true })).toBeVisible();
  } finally {
    await activityLog('off');
  }
});

test('[41-A2] an administrator switches the Activity log on with their password, finds a person\'s change under Admin › Logs and opens the app log', { session: 'admin', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  await activityLog('off');
  try {
    await app.open('/admin/logs');
    const toggle = screen.getByRole('switch', 'Note what people change');
    await expect(toggle).not.toBeChecked();
    await toggle.tap();
    const dialog = screen.getByRole('dialog', 'Turn the Activity log on?');
    await expect(dialog).toContainText(SENTENCE);
    await dialog.getByLabel('Your password', { exact: true }).fill(password);
    await dialog.getByRole('button', 'Turn on', { exact: true }).tap();
    await expect(screen.getByText('The Activity log is on', { exact: true }).first()).toBeVisible();
    await expect(toggle).toBeChecked();

    // Everyone is told: the sentence is among Alex's rules. Alex changes a setting, on and back, from another device.
    const alex = await signIn('alex');
    expect(ok(await alex<{ rules: string[] }>('GET', '/api/policies/effective'), 'alex rules').rules).toContain(SENTENCE);
    ok(await alex('PUT', '/api/settings/values', { values: { mail_threaded_view: true } }), 'alex changes a setting');
    ok(await alex('PUT', '/api/settings/values', { values: { mail_threaded_view: false } }), 'alex changes it back');

    await app.open('/admin/logs');
    const entries = screen.getByRole('table', 'Activity');
    await expect(entries.getByText(/^Changed settings · mail_threaded_view: off \(was on\)$/).first()).toBeVisible();
    await expect(entries).toContainText(people.alex.name);

    // The app log: its level and a day's file to download. Its search by day, level, section, provider, person and text is the server's (real-file test).
    await screen.getByRole('link', 'App log', { exact: true }).tap();
    await expect(screen.getByRole('combobox', 'Level', { exact: true })).toBeVisible();
    await expect(screen.getByRole('combobox', 'Download a day', { exact: true })).toBeVisible();
    await expect(screen.getByRole('button', 'Download', { exact: true })).toBeVisible();
  } finally {
    await activityLog('off');
  }
});
