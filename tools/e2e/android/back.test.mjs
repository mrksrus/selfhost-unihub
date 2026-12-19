// Android's own Back (the key the gesture and the three buttons send) walks
// back one layer per press: a dialog, then the open message (the reader is
// the page's state, not a page of its own), then the page visited before,
// and leaves the app only when nothing is left. A browser's history.back()
// cannot show this: the app asks the page first and decides itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adb, deviceScreenshot, dismissFirstRunOffers, navigate, openApp, PACKAGE, sleep, touch } from '../support/android.mjs';
import { addMailAccount, emailsWithSubject, ok, pageApi } from '../tests/support/api.ts';
import { createProviderMailbox, sendMail } from '../tests/support/mail.ts';

const evidence = process.env.UNIHUB_E2E_EVIDENCE ?? `${process.env.TMPDIR ?? '/tmp'}`;
const run = Date.now().toString(36);
const inFront = () => (adb('shell', 'dumpsys', 'activity', 'activities').split('\n').find(line => line.includes('topResumedActivity')) ?? '').includes(PACKAGE);

async function back() {
  await dismissFirstRunOffers();
  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  await sleep(2000);
}

test('Back closes a dialog, then the open message keeping the list, then returns to the page before; the app stays open', { timeout: 900_000 }, async () => {
  const { device, page } = await openApp();
  const mailbox = `back-app-${run}@mail.test`, subject = `Back in the app ${run}`;
  await createProviderMailbox(mailbox);
  await sendMail({ from: 'Sam Sender <sam@example.org>', to: [mailbox], subject, text: 'Synthetic message.' });
  const account = await addMailAccount(page, mailbox);
  const row = page.getByText(subject, { exact: true }).first();
  const reader = page.getByRole('button', { name: /^Back to / });
  try {
    for (const end = Date.now() + 120_000; (await emailsWithSubject(page, 'inbox', subject)).length === 0; await sleep(1000)) {
      assert.ok(Date.now() < end, 'the message arrives');
    }
    await navigate(page, '/settings');
    await navigate(page, '/mail');
    await row.waitFor({ timeout: 60_000 });

    // A dialog over the list closes first.
    await touch(page, page.getByRole('button', { name: 'Compose' }));
    await page.getByRole('dialog').waitFor();
    await back();
    assert.equal(await page.getByRole('dialog').count(), 0, 'Back closed the composer');
    assert.equal(new URL(page.url()).pathname, '/mail');

    // Then the open message: the same list is under it.
    await touch(page, row);
    await reader.waitFor();
    await back();
    assert.equal(await reader.count(), 0, 'Back closed the message');
    assert.ok(await row.isVisible(), 'the list is still there');
    assert.equal(new URL(page.url()).pathname, '/mail');
    assert.ok(inFront(), 'the app is still open');

    // Then the page visited before.
    await back();
    await page.waitForURL(url => url.pathname === '/settings', { timeout: 15_000 });
    assert.ok(inFront(), 'the app is still open on Settings');
  } catch (error) {
    try {
      deviceScreenshot(`${evidence}/android-back.png`);
      console.log(`evidence: ${evidence}/android-back.png`);
    } catch { /* the error itself matters more */ }
    throw error;
  } finally {
    try {
      ok(await pageApi(page, 'DELETE', `/api/mail/accounts/${account.id}?purge=true&disconnect=true&confirm_purge=${encodeURIComponent(mailbox)}`), 'remove the added account');
    } finally {
      await device.close();
    }
  }
});
