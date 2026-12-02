import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { people, runId, signInPassword, stack } from '../support/env.ts';
import { ok, pageApi, signIn } from '../support/api.ts';
import { plainText, receive } from '../support/mail.ts';
import { onlyOn } from '../support/ui.ts';
import { dialogPassword, newEmail, personByEmail, sweep } from '../organisation/organisation-helpers.ts';

// Server mail with GreenMail as the organisation's SMTP server: the owner
// enters it on the Server page and the test mail arrives; a person added with
// the mail ticked gets their setup link by mail, on the stored public
// address, and sets their password with it.

test('the owner sets up server mail and its test mail arrives; a person added with the mail ticked opens the mailed setup link and sets their password', { session: 'admin', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'phone');
  await sweep();
  const id = runId();
  const organisation = `Example Works ${id}`, email = newEmail('mailed'), name = `Jordan ${id}`, note = `Welcome to the team, see you on Monday (${id}).`;
  // The page starts as on a new installation, whatever ran here before.
  await (await signIn('admin'))('DELETE', '/api/admin/server-mail', { current_password: signInPassword });
  try {
    await app.open('/admin/settings');
    const row = screen.getByRole('region', 'Mail from UniHub');
    await expect(row.getByText(/^Not set up\./)).toBeVisible();
    await row.getByRole('link', 'Set up', { exact: true }).tap();

    await screen.getByLabel('Host', { exact: true }).fill(stack.providerHost);
    await expect(screen.getByLabel('Port', { exact: true })).toHaveValue(String(stack.smtpsPort));
    await screen.getByLabel('User name', { exact: true }).fill(people.admin.mailbox);
    await screen.getByLabel('Password', { exact: true }).fill(stack.providerPassword);
    await screen.getByLabel('Sender address', { exact: true }).fill('unihub@mail.test');
    await screen.getByLabel('Organisation\'s name', { exact: true }).fill(organisation);
    // The address mailed links start with: the server's own, not the one this browser happens to use.
    const origin = (await screen.getByRole('combobox', 'UniHub\'s address in the links').textContent())!.trim();
    expect(origin).toMatch(/^http:\/\/localhost(:\d+)?$/);
    await screen.getByRole('button', 'Save…', { exact: true }).tap();
    const save = screen.getByRole('dialog', 'Save server mail?');
    await save.getByLabel('Your password', { exact: true }).fill(dialogPassword());
    await save.getByRole('button', 'Save server mail', { exact: true }).tap();
    await expect(save).toBeHidden();
    await expect(screen.getByText('Saved. It is never shown again; leave the field empty to keep it.')).toBeVisible();

    await screen.getByRole('button', 'Send a test mail', { exact: true }).tap();
    await expect(screen.getByText(`Sent to ${people.admin.email}. Look for it in that mailbox.`)).toBeVisible();
    const testMail = await receive(people.admin.email, `UniHub test mail from ${organisation}`);
    expect(testMail.from).toContain('unihub@mail.test');

    await app.open('/admin/users');
    await screen.getByRole('button', 'Add person', { exact: true }).tap();
    const add = screen.getByRole('dialog', 'Add person');
    await add.getByLabel('Email', { exact: true }).fill(email);
    await add.getByLabel('Name', { exact: true }).fill(name);
    await add.getByLabel('Also send the link by email', { exact: true }).tap();
    await add.getByLabel('Note in the mail (optional)', { exact: true }).fill(note);
    await add.getByLabel('Your password', { exact: true }).fill(dialogPassword());
    await add.getByRole('button', 'Add person', { exact: true }).tap();
    // The link stays to copy, and the dialog says the mail went out.
    const shown = screen.getByRole('dialog', `Setup link for ${name}`);
    await expect(shown.getByText(`Sent to ${email} by email.`)).toBeVisible();
    await expect(shown.getByRole('textbox', 'Setup link')).toHaveValue(/\/invite#/);
    await shown.getByRole('button', 'Done', { exact: true }).tap();

    const invitation = plainText(await receive(email, `Your UniHub account at ${organisation}`));
    expect(invitation).toContain(`Hello ${name},`);
    expect(invitation).toContain(`${people.admin.name} has set up a UniHub account for you at ${organisation}.`);
    expect(invitation).toContain(note);
    const link = new URL(invitation.match(/https?:\/\/\S+\/invite#\S+/)![0]);
    expect(link.origin, 'the mailed link is on the stored public address').toBe(origin);

    // The person's own browser: nothing stored, nobody signed in.
    await app.clearState();
    await app.open(`${link.pathname}${link.hash}`);
    await expect(screen.getByRole('heading', 'Set up your UniHub account')).toBeVisible();
    await screen.getByLabel('Password', { exact: true }).fill(signInPassword);
    await screen.getByLabel('Password again', { exact: true }).fill(signInPassword);
    await screen.getByRole('button', 'Set password and sign in').tap();
    await expect(browser).toHaveURL(/\/(mail|dashboard)/);
    expect(ok(await pageApi<{ user: { email: string } }>(browser, 'GET', '/api/auth/me'), 'the new person').user.email).toBe(email);
    expect((await personByEmail(email)).status).toBe('active');
  } finally {
    await sweep();
  }
});
