import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { people, signInPassword, stack } from '../support/env.ts';
import { ok, signIn } from '../support/api.ts';
import { plainText, receive } from '../support/mail.ts';
import { onlyOn } from '../support/ui.ts';
import { addPerson, dialogPassword, passwordSignIn, setRules, sweep } from './organisation-helpers.ts';

// Password reset by mail, with GreenMail as the organisation's SMTP server:
// the owner allows it under Policies; a person of the test's own asks on the
// sign-in page, opens the mailed link, chooses a new password and signs in
// with it. The reset signs nobody in, and the old password stops working.

/** Server mail as the server holds it, entered through the API when the server-mail test did not run here. */
async function serverMail() {
  const admin = await signIn('admin');
  const stored = ok(await admin<{ settings: { host: string } | null; origins: string[] }>('GET', '/api/admin/server-mail'), 'read server mail');
  if (stored.settings?.host === stack.providerHost) return;
  ok(await admin('PUT', '/api/admin/server-mail', { host: stack.providerHost, port: stack.smtpsPort, security: 'tls', username: people.admin.mailbox, password: stack.providerPassword,
    from_address: 'unihub@mail.test', from_name: 'Example Works', public_origin: stored.origins[0], current_password: signInPassword }), 'enter server mail');
}

test('once the owner allows it, a person resets a forgotten password from the sign-in page with the mailed link and signs in with the new one', { session: 'admin', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'phone');
  await sweep();
  await serverMail();
  const person = await addPerson('forgot');
  const newPassword = `${signInPassword}-chosen-anew`;
  try {
    await app.open('/admin/policies');
    await screen.getByRole('combobox', 'Resetting a forgotten password by email').tap();
    await screen.getByRole('option', 'Allowed', { exact: true }).tap();
    await screen.getByRole('button', 'Save changes…').tap();
    const save = screen.getByRole('dialog', 'Save the changed rules?');
    await save.getByLabel('Your password', { exact: true }).fill(dialogPassword());
    await save.getByRole('button', 'Save changes', { exact: true }).tap();
    await expect(save).toBeHidden();

    // The person's own browser: nobody signed in.
    await app.clearState();
    await app.open('/auth');
    await screen.getByRole('button', 'Forgot password?', { exact: true }).tap();
    await screen.getByLabel('Email', { exact: true }).fill(person.email);
    await screen.getByRole('button', 'Send reset link', { exact: true }).tap();
    await expect(screen.getByText('If this address has an account here, a mail with a link is on its way. It works for 60 minutes.')).toBeVisible();

    const mail = plainText(await receive(person.email, 'Reset your UniHub password'));
    const link = new URL(mail.match(/https?:\/\/\S+\/reset-password#\S+/)![0]);
    await app.open(`${link.pathname}${link.hash}`);
    await expect(screen.getByRole('heading', 'Choose a new password')).toBeVisible();
    await expect(screen.getByText(person.email, { exact: true })).toBeVisible();
    // The token left the address bar.
    await expect(browser).toHaveURL(/\/reset-password$/);
    await screen.getByLabel('New password', { exact: true }).fill(newPassword);
    await screen.getByLabel('New password again', { exact: true }).fill(newPassword);
    await screen.getByRole('button', 'Change password', { exact: true }).tap();
    await expect(screen.getByRole('heading', 'Password changed')).toBeVisible();

    // Nobody was signed in by the reset: the person signs in, with the new password.
    await screen.getByRole('link', 'Sign in', { exact: true }).tap();
    await expect(browser).toHaveURL(/\/auth/);
    expect(await passwordSignIn(person.email), 'the old password').toBe(401);
    await screen.getByLabel('Email', { exact: true }).fill(person.email);
    await screen.getByLabel('Password', { exact: true }).fill(newPassword);
    await screen.getByRole('button', 'Sign in', { exact: true }).tap();
    await expect(browser).toHaveURL(/\/(mail|dashboard)/);
  } finally {
    await setRules({ 'auth.password_reset_email': 'forbidden' });
    await sweep();
  }
});
