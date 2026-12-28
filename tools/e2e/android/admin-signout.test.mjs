// 0.30.0 (30-07, the app's side): an administrator signs out a person's
// Android app from the person's page. The open app is signed out at its next
// request and shows the sign-in form; the person's other device stays signed
// in, and their password still lets them in. The person is the test's own,
// so no seeded session ends. (The browser's side is
// tools/e2e/tests/organisation/admin-devices.e2e.ts.)
//
// And a sign-out the server does not hear of (src/lib/sign-out.ts): the
// app's own parts, the notification connection and the widgets, stop using
// the session at once, though the server still counts it.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { PACKAGE, adb, bridgeMessage, navigate, openApp, signOutApp, sleep } from '../support/android.mjs';
import { PASSWORD, addPerson, ok, people, resetPeople } from '../support/people.mjs';

before(async () => {
  await resetPeople();
  await signOutApp();
});

after(resetPeople);

/** Waits until the app's page shows the sign-in form, looking at whichever page target the WebView has now. */
async function signInFormShown(device, timeoutMs) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      const page = await (await device.webView({ pkg: PACKAGE }, { timeout: 10_000 })).page();
      if (new URL(page.url()).pathname.startsWith('/auth') && await page.getByLabel('Email').isVisible()) return true;
    } catch { /* the target went away mid-check; take the next one */ }
    await sleep(2000);
  }
  return false;
}

test('[30-07 agent part] an administrator signs out the app; the app shows the sign-in form, the other device stays, the password still works', { timeout: 600_000 }, async () => {
  const person = await addPerson('signout');
  const desk = await person.session();
  let { device } = await openApp({ email: person.email });
  try {
    const [admin] = await people();
    const { devices } = await ok(admin('GET', `/api/admin/users/${person.id}/devices`), "the person's devices");
    const app = devices.find(d => d.app_version !== null);
    assert.ok(app, `the app is one of the person's devices: ${JSON.stringify(devices)}`);
    assert.equal(devices.length, 2, 'the app and the test session');

    // Not without the administrator's own password.
    assert.equal((await admin('DELETE', `/api/admin/users/${person.id}/devices/${app.id}`, {})).status, 400);
    await ok(admin('DELETE', `/api/admin/users/${person.id}/devices/${app.id}`, { current_password: PASSWORD }), 'sign out the app');

    assert.ok(await signInFormShown(device, 120_000), 'the app shows the sign-in form');
    const left = (await ok(admin('GET', `/api/admin/users/${person.id}/devices`), "the person's devices")).devices;
    assert.deepEqual(left.map(d => d.id), devices.filter(d => d.id !== app.id).map(d => d.id), 'only the app was signed out');
    assert.equal((await desk('GET', '/api/auth/me')).status, 200, 'the other device stays signed in');
  } finally {
    await device.close();
  }

  // Signed out, not locked out: the app signs in again with the password.
  ({ device } = await openApp({ email: person.email, restart: false }));
  await device.close();
});

test('signed out without the server: the notification connection and the widgets stop with the page, and the next sign-in brings them back', { timeout: 600_000 }, async () => {
  await signOutApp();
  const person = await addPerson('offline-signout');
  const [admin] = await people();
  const appDevices = async () => (await ok(admin('GET', `/api/admin/users/${person.id}/devices`), "the person's devices")).devices.filter(d => d.app_version !== null);
  const connected = () => adb('shell', 'dumpsys', 'activity', 'services', PACKAGE).includes('.NotificationService');
  const widgets = () => adb('shell', `run-as ${PACKAGE} cat shared_prefs/widgets.xml 2>/dev/null; true`);
  const until = async (check, what) => {
    for (const end = Date.now() + 60_000; Date.now() < end; await sleep(1000)) if (check()) return;
    assert.fail(what);
  };
  if (Number(adb('shell', 'getprop', 'ro.build.version.sdk').trim()) >= 33) adb('shell', 'pm', 'grant', PACKAGE, 'android.permission.POST_NOTIFICATIONS');
  adb('shell', 'cmd', 'deviceidle', 'whitelist', `+${PACKAGE}`);
  let { device, page } = await openApp({ email: person.email });
  try {
    const enabled = await bridgeMessage(page, 'notifications', 'enable', {}, { timeoutMs: 120_000 });
    assert.equal(enabled.ok, true, JSON.stringify(enabled));
    await until(connected, 'the notification connection runs');

    // The page's requests about the session fail; the app's own connection works.
    await page.route(/\/api\/auth\/(me|signout)$/, route => route.abort());
    await navigate(page, '/more');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.waitForURL(url => url.pathname.startsWith('/auth'), { timeout: 60_000 });
    await until(() => !connected(), 'the notification connection ended with the page\'s sign-out');
    await until(() => widgets().includes('signed-out'), `the widgets are empty: ${widgets()}`);
    assert.equal((await appDevices()).length, 1, 'the server still counts the session');
    adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
    adb('shell', 'am', 'start', '-n', `${PACKAGE}/.MainActivity`);
    await sleep(5000);
    assert.ok(!connected(), 'coming back does not start it again');
    assert.equal((await appDevices()).length, 1, 'and the server has still not been told');
  } finally {
    await device.close();
  }

  // The next sign-in ends the old session first; the app's own parts work with the new one.
  ({ device, page } = await openApp({ email: person.email }));
  try {
    await until(connected, 'the notification connection is back');
    assert.equal((await appDevices()).length, 1, 'only the new session');
    await bridgeMessage(page, 'notifications', 'disable');
  } finally {
    await device.close();
  }
});
