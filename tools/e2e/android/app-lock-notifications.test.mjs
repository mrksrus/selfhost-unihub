// Notifications while Mail is locked in the Android app. A mail that arrives
// shows its sender and subject (the person's detail decides, not the app
// lock); tapping it asks for the lock first, then opens the message. A
// notification of no module (the server's test notification) keeps its text.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  PACKAGE, adb, bridgeMessage, enrollFingerprint, openApp, resetAppLock, setDevicePin, shownNotifications, sleep, stackSession, tapNative,
  screenNodes, touch, touchFinger, waitForUnlockPrompt,
} from '../support/android.mjs';

const sdk = Number(adb('shell', 'getprop', 'ro.build.version.sdk').trim());
const stackEnv = Object.fromEntries(execFileSync(new URL('../stack.sh', import.meta.url).pathname, ['env'], { encoding: 'utf8' })
  .trim().split('\n').map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
const nodemailer = createRequire(new URL('../../../api/package.json', import.meta.url))('nodemailer');

/** A synthetic mail from outside to the admin's mailbox, through the provider's SMTPS. */
async function deliver(subject) {
  const transport = nodemailer.createTransport({
    host: stackEnv.UNIHUB_E2E_PROVIDER_HOST, port: Number(stackEnv.UNIHUB_E2E_SMTPS_PORT), secure: true,
    auth: { user: 'sam@example.org', pass: stackEnv.UNIHUB_E2E_PROVIDER_PASSWORD },
    tls: { ca: readFileSync(stackEnv.UNIHUB_E2E_CA) },
  });
  try {
    await transport.sendMail({ from: 'Sam Example <sam@example.org>', to: 'admin@mail.test', subject, text: 'Synthetic message for the app lock test.' });
  } finally {
    transport.close();
  }
}

async function waitForNotification(arrived, timeoutMs = 240_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const shown = shownNotifications().filter(n => n.title !== '' && !/^Connected to/.test(n.title));
    const found = shown.find(arrived);
    if (found) return { found, shown };
    await sleep(3000);
  }
  throw new Error(`no such notification: ${JSON.stringify(shownNotifications())}`);
}

// Whatever an earlier file or test left, and nothing for the next file:
// the Mail lock set here lives with the app's device on the server.
before(async () => {
  await resetAppLock();
  setDevicePin();
  await enrollFingerprint();
  if (sdk >= 33) adb('shell', 'pm', 'grant', PACKAGE, 'android.permission.POST_NOTIFICATIONS');
  adb('shell', 'cmd', 'deviceidle', 'whitelist', `+${PACKAGE}`);
});

after(resetAppLock);

test('[29-05] with Mail locked, a new mail shows its sender and subject; the tap asks first, then opens it; other notifications keep their text', { timeout: 1_200_000 }, async () => {
  const api = await stackSession();
  const { device, page } = await openApp();
  try {
    const enabled = await bridgeMessage(page, 'notifications', 'enable', {}, { timeoutMs: 120_000 });
    assert.equal(enabled.ok, true, JSON.stringify(enabled));

    // Settings → App lock: Mail only, every time UniHub opens.
    await page.goto(new URL('/settings?section=app-lock', page.url()).href);
    // The row is the tap target; its input is drawn by the row (RadioRow).
    await touch(page, page.getByText('Chosen modules', { exact: true }));
    await touch(page, page.getByRole('checkbox', { name: 'Mail' }));
    await waitForUnlockPrompt();
    await touchFinger(1);
    await page.getByLabel('Ask again').selectOption({ label: 'Every time UniHub opens' }, { timeout: 5000 }).catch(async () => {
      await touch(page, page.getByRole('combobox', { name: 'Ask again' }));
      await touch(page, page.getByRole('option', { name: 'Every time UniHub opens' }));
    });
    await sleep(2000);
    adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
    await sleep(3000);

    const subject = `Locked mail ${Date.now().toString(36)}`;
    await deliver(subject);
    const { found } = await waitForNotification(n => n.title === 'New Email');
    assert.equal(found.text, `Sam Example: ${subject}`, 'the detail setting decides, not the app lock');

    // Not Mail: the server's test notification keeps its text.
    const sent = await api('POST', '/api/notifications/test', { endpoint: enabled.state.endpoint });
    assert.equal(sent.status, 200, JSON.stringify(sent.data));
    await waitForNotification(n => n.title === 'UniHub notifications are working');

    // The tap: the lock first, then the message.
    adb('shell', 'cmd', 'statusbar', 'expand-notifications');
    await tapNative(/^New Email$/);
    await page.getByText('Mail is locked', { exact: true }).waitFor({ timeout: 60_000 }).catch(() => {});
    await waitForUnlockPrompt();
    await touchFinger(1);
    await page.getByText(subject).first().waitFor({ timeout: 60_000 });
  } finally {
    await bridgeMessage(page, 'notifications', 'disable').catch(() => {});
    await device.close();
  }
});

test('several notifications fold into one line: a tap on it opens UniHub and clears none; the line goes with the last of them', { timeout: 900_000 }, async () => {
  await resetAppLock();
  const { device, page } = await openApp();
  try {
    const enabled = await bridgeMessage(page, 'notifications', 'enable', {}, { timeoutMs: 120_000 });
    assert.equal(enabled.ok, true, JSON.stringify(enabled));
    adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
    await sleep(3000);
    await deliver(`Folded ${Date.now().toString(36)}`);
    await waitForNotification(n => n.title === 'New Email');
    const sent = await (await stackSession())('POST', '/api/notifications/test', { endpoint: enabled.state.endpoint });
    assert.equal(sent.status, 200, JSON.stringify(sent.data));
    const test = 'UniHub notifications are working';
    await waitForNotification(n => n.title === test);

    const titles = () => shownNotifications().map(n => n.title).filter(title => !/^Connected to/.test(title)).sort();
    const left = async expected => {
      for (let i = 0; i < 20 && titles().join() !== expected.join(); i++) await sleep(1000);
      assert.deepEqual(titles(), expected);
    };
    // Android folds them once the newest has alerted; a folded line's title has an id of its own.
    const line = async (title, folded) => {
      for (let i = 0; i < 30; i++) {
        adb('shell', 'cmd', 'statusbar', 'expand-notifications');
        await sleep(2000);
        const nodes = screenNodes(), node = nodes.find(n => n.text === title && n.id.endsWith('/notification_title') === folded);
        if (node) return { node, nodes };
        adb('shell', 'cmd', 'statusbar', 'collapse');
        await sleep(2000);
      }
      throw new Error(`"${title}" is not ${folded ? 'folded' : 'unfolded'} in the shade`);
    };
    const tap = ({ x, y }) => adb('shell', 'input', 'tap', `${x}`, `${y}`);

    tap((await line('New Email', true)).node);
    await sleep(3000);
    await left(['New Email', 'UniHub', test]);

    // Unfolded, each opens its own and takes only itself away.
    const { node, nodes } = await line('New Email', true);
    tap(nodes.filter(n => n.id.endsWith('/expand_button')).sort((a, b) => Math.abs(a.y - node.y) - Math.abs(b.y - node.y))[0]);
    tap((await line('New Email', false)).node);
    await page.waitForURL(url => url.pathname === '/mail', { timeout: 60_000 });
    await left(['UniHub', test]);
    tap((await line(test, false)).node);
    await left([]);
  } finally {
    adb('shell', 'cmd', 'statusbar', 'collapse');
    await bridgeMessage(page, 'notifications', 'disable').catch(() => {});
    await device.close();
  }
});
