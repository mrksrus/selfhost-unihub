import { test } from '@e2e-dev/web';
import { expect, credentials } from 'e2e';
import { stack } from '../support/env.ts';
import { ok, signIn } from '../support/api.ts';
import { onlyOn } from '../support/ui.ts';
import { acknowledge } from '../app-lock/app-lock-helpers.ts';

// A second device, recognisable in the list as "Firefox on Linux".
const firefox = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';

// 0-19 / 23-11: Settings → Security lists the signed-in devices (Devices since 0.29);
// signing out another device there, after its confirmation, ends that device's session
// at once (its next request is refused), while this device stays signed in.
test('[0-19 23-11] signing out another device from Devices ends its session', { session: 'blair', tags: ['smoke'] }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'android-app');
  // Earlier runs that stopped half-way may have left such a device; this one is the only one.
  const own = await signIn('blair');
  const { sessions } = ok(await own<{ sessions: { id: string; userAgent: string | null }[] }>('GET', '/api/auth/sessions'), 'list sessions');
  for (const session of sessions.filter((s) => s.userAgent === firefox)) await own('DELETE', `/api/auth/sessions/${session.id}`);
  const other = await signIn('blair', { userAgent: firefox, fresh: true });
  expect((await other('GET', '/api/auth/me')).status).toBe(200);

  await app.open('/settings?section=security');
  await expect(screen.getByRole('heading', 'Devices', { exact: true })).toBeVisible();
  await screen.getByRole('button', 'Sign out Firefox on Linux').tap();
  await screen.getByRole('alertdialog', /^Sign out Firefox on Linux\?/).getByRole('button', 'Sign out', { exact: true }).tap();
  await expect(screen.getByText('Device signed out', { exact: true }).first()).toBeVisible();
  await expect(screen.getByRole('button', 'Sign out Firefox on Linux')).toHaveCount(0);

  expect((await other('GET', '/api/auth/me')).status, 'the signed-out device is refused').toBe(401);
  await app.open('/settings?section=security');
  await expect(screen.getByRole('heading', 'Devices', { exact: true })).toBeVisible();
  expect(new URL(await browser.url()).pathname, 'this device is still signed in').not.toBe('/auth');
});

test('a sign-out whose request does not get through still signs this browser out, and ends the session once it can', { session: 'blair' }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'phone');
  await acknowledge(['blair']);
  // A session of this test's own, so signing it out leaves the shared one alone.
  const own = await signIn('blair', { fresh: true, userAgent: 'UniHub e2e sign-out browser' });
  await browser.setCookies(own.cookie.split('; ').map((pair) => {
    const at = pair.indexOf('=');
    return { name: pair.slice(0, at), value: pair.slice(at + 1), url: stack.url };
  }));
  await app.open('/more');
  await browser.route(/\/api\/auth\/signout$/, (route) => route.abort());
  await screen.getByRole('button', 'Sign out', { exact: true }).tap();
  await expect(browser).toHaveURL(/\/auth/);

  // A new start with the request still cut: the server's session lives, this browser shows the sign-in page.
  await app.open('/more');
  await expect(screen.getByLabel('Password')).toBeVisible({ timeout: 30_000 });
  await expect(browser).toHaveURL(/\/auth/);
  expect((await own('GET', '/api/auth/me')).status, 'the server has not heard of the sign-out').toBe(200);

  await browser.unroute(/\/api\/auth\/signout$/);
  await app.open('/more');
  await expect(screen.getByLabel('Password')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await own('GET', '/api/auth/me')).status, { timeout: 20_000, message: 'the session is ended' }).toBe(401);
  // Nothing waits any more: a sign-in here stays.
  const blair = credentials.user('blair');
  await screen.getByLabel('Email').fill(blair.username);
  await screen.getByLabel('Password').fill(blair.password);
  await screen.getByRole('button', 'Sign in').tap();
  await expect(browser).not.toHaveURL(/\/auth/);
  await app.open('/more');
  await expect(screen.getByRole('button', 'Sign out', { exact: true })).toBeVisible({ timeout: 30_000 });
});
