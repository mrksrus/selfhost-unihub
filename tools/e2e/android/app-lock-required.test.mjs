// 0.29.0 app lock under the administrator's policies, in the Android app:
// - a required lock shows the "required" prompt, and turning it on opens Mail
// - blocked screenshots make the app's window secure
// Every policy change is acknowledged for all three people first (the rules
// notice is due for everyone, setPolicies).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_LOCK_POLICIES_OFF as OFF, enrollFingerprint, navigate, openApp, resetAppLock, screenShare, setDevicePin, setPolicies, sleep,
  touch, touchFinger, waitForUnlockPrompt, windowIsSecure,
} from '../support/android.mjs';

// Whatever an earlier file or test left, and nothing for the next file.
before(async () => {
  await resetAppLock();
  setDevicePin();
  await enrollFingerprint();
});

after(resetAppLock);

test('[29-08] a required whole-app lock asks to turn it on; with the finger, Mail opens', { timeout: 900_000 }, async () => {
  await setPolicies({ ...OFF, 'app_lock.required': ['app'] });
  const { device, page } = await openApp();
  try {
    await page.getByText('Your administrator requires the app lock', { exact: true }).waitFor({ timeout: 60_000 });
    await touch(page, page.getByRole('button', { name: 'Turn on the app lock' }));
    await waitForUnlockPrompt();
    await touchFinger(1);
    await page.getByText('Your administrator requires the app lock', { exact: true }).waitFor({ state: 'hidden' });
    await navigate(page, '/mail');
    await page.getByRole('button', { name: 'Compose' }).filter({ visible: true }).first().waitFor({ timeout: 60_000 });
    // The server now takes the device's word that it locks: Mail answers.
    const inbox = await page.evaluate(async () => (await fetch('/api/mail/accounts', { credentials: 'include' })).status);
    assert.equal(inbox, 200);
  } finally {
    await device.close();
    await setPolicies(OFF);
  }
});

test('[29-12] blocked screenshots make the app\'s window secure, also without a lock; allowed again, it is not', { timeout: 600_000 }, async () => {
  await setPolicies({ ...OFF, 'app_lock.screenshots': 'forbidden' });
  let { device, page } = await openApp();
  try {
    for (let i = 0; i < 30 && !windowIsSecure(); i++) await sleep(1000);
    assert.equal(windowIsSecure(), true, 'FLAG_SECURE under the policy');
    const capture = screenShare([255, 255, 255]);
    assert.ok(capture.empty || capture.black > 0.95, `a black or refused capture: ${JSON.stringify(capture)}`);
  } finally {
    await device.close();
    // At once: FLAG_SECURE blanks the failure screenshots of what follows.
    await setPolicies(OFF);
  }
  ({ device, page } = await openApp());
  try {
    for (let i = 0; i < 30 && windowIsSecure(); i++) await sleep(1000);
    assert.equal(windowIsSecure(), false);
    assert.ok(await page.evaluate(() => document.title !== undefined));
  } finally {
    await device.close();
  }
});
