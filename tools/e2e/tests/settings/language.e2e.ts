import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { chromium, type Browser } from 'playwright-core';
import { signInPassword, stack } from '../support/env.ts';
import { authenticatorCode, ok, signIn } from '../support/api.ts';
import { onlyOn } from '../support/ui.ts';
import { acknowledge, addPerson, sweep } from '../organisation/organisation-helpers.ts';

// The language a page is shown in: the person's own choice, else the device's
// when that is English or German, else the installation's default. The devices
// are plain Playwright browsers with a locale of their own; the person is the
// test's own, so nobody else's language or sign-in record changes.

const TIMEOUT = 60_000;
const setDefault = async (language: 'en' | 'de') => ok(await (await signIn('admin'))('PUT', '/api/admin/settings/language', { language }), `default language ${language}`);

test('the default language reaches a device set to neither language, a person\'s own choice wins, and a German device is German by itself', { session: 'admin', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  await sweep();
  let device: Browser | undefined;
  try {
    const person = await addPerson('language');
    const api = await signIn(person.email);
    const rules = ok(await api<{ revision: number; acknowledged_revision: number }>('GET', '/api/policies/effective'), 'rules');
    if (rules.acknowledged_revision < rules.revision) ok(await api('POST', '/api/policies/acknowledge', { revision: rules.revision }), 'confirm the rules');
    await acknowledge();

    // The administrator chooses German for the installation; their own page follows their device.
    await setDefault('en');
    await app.open('/admin/settings');
    await screen.getByLabel('Default language', { exact: true }).tap();
    await screen.getByRole('option', 'Deutsch', { exact: true }).tap();
    await expect(screen.getByText('Default language changed', { exact: true })).toBeVisible();

    // A device set to French: the sign-in page and its refusal are German.
    device = await chromium.launch();
    const french = await (await device.newContext({ locale: 'fr-FR', viewport: { width: 1440, height: 900 }, colorScheme: 'dark', timezoneId: 'UTC' })).newPage();
    await french.goto(`${stack.url}/auth`);
    const signInButton = french.getByRole('button', { name: 'Anmelden', exact: true });
    await signInButton.waitFor({ timeout: TIMEOUT });
    await french.getByLabel('E-Mail', { exact: true }).fill(person.email);
    await french.getByLabel('Passwort', { exact: true }).fill('not-the-synthetic-password');
    await signInButton.click();
    await french.getByText('E-Mail-Adresse oder Passwort ist falsch. Versuche es erneut.', { exact: true }).waitFor({ timeout: TIMEOUT });

    // Signed in, the navigation is German.
    await french.getByLabel('Passwort', { exact: true }).fill(signInPassword);
    await signInButton.click();
    await french.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: /^Kalender/ }).first().waitFor({ timeout: TIMEOUT });

    // The week's label beside the all-day events is whole in German too; the strip carries the built-in calendar's German name.
    const day = new Date().toISOString().slice(0, 10);
    ok(await api('POST', '/api/calendar/events', { title: 'Betriebsausflug', all_day: true, start_time: `${day}T00:00:00.000Z`, end_time: `${day}T23:59:00.000Z` }), 'an all-day event');
    await french.goto(`${stack.url}/calendar`);
    await french.getByRole('radio', { name: 'Woche', exact: true }).click();
    const label = french.getByRole('region', { name: 'Standard' }).getByText('Ganztägig', { exact: true });
    await label.waitFor({ timeout: TIMEOUT });
    expect(await label.evaluate(element => {
      const text = document.createRange();
      text.selectNodeContents(element);
      const word = text.getBoundingClientRect(), space = element.parentElement!.getBoundingClientRect();
      return word.left > space.left && word.right < space.right - 1;
    }), 'the word stands inside its column').toBe(true);

    // The person chooses English under Settings › Profile: the page comes back in English.
    await french.goto(`${stack.url}/settings?section=account`);
    await french.getByLabel('Sprache', { exact: true }).click();
    await french.getByRole('option', { name: 'English', exact: true }).click();
    await french.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Calendar/ }).first().waitFor({ timeout: TIMEOUT });
    await expect.poll(() => french.getByLabel('Language', { exact: true }).textContent(), { timeout: TIMEOUT }).toContain('English');

    // Signing in with a recovery code on an English page reloads it into German, and the notice about the used code shows there.
    ok(await api('PUT', '/api/settings/values', { values: { language: 'de' } }), 'German again');
    const { secret } = ok(await api<{ secret: string }>('POST', '/api/auth/2fa/setup/start', {}), 'start two-factor set-up');
    const { recoveryCodes } = ok(await api<{ recoveryCodes: string[] }>('POST', '/api/auth/2fa/setup/confirm', { secret, code: authenticatorCode(secret), current_password: signInPassword }), 'turn two-factor authentication on');
    const english = await (await device.newContext({ locale: 'en-GB', viewport: { width: 1440, height: 900 }, colorScheme: 'dark', timezoneId: 'UTC' })).newPage();
    await english.goto(`${stack.url}/auth`);
    await english.getByLabel('Email', { exact: true }).fill(person.email);
    await english.getByLabel('Password', { exact: true }).fill(signInPassword);
    await english.getByRole('button', { name: 'Sign in', exact: true }).click();
    await english.getByPlaceholder('123456 or recovery code').fill(recoveryCodes[0]);
    await english.getByRole('button', { name: 'Verify and sign in', exact: true }).click();
    await english.getByText('Wiederherstellungscode verwendet', { exact: true }).first().waitFor({ timeout: TIMEOUT });

    // An English installation again: a device set to German is German by itself.
    await setDefault('en');
    const german = await (await device.newContext({ locale: 'de-DE', viewport: { width: 1440, height: 900 }, colorScheme: 'dark', timezoneId: 'UTC' })).newPage();
    await german.goto(`${stack.url}/auth`);
    await german.getByRole('button', { name: 'Anmelden', exact: true }).waitFor({ timeout: TIMEOUT });
  } finally {
    await device?.close();
    await setDefault('en');
    await sweep();
  }
});
