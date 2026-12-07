// A swipe on a message's row in the app's mail list: to the left it marks
// the message read, to the right it moves it to Trash, with Undo. Real
// Android touches (`adb shell input swipe`) through the real WebView, which
// decides itself whether a finger scrolls the list or moves a row: the web
// e2e test (tests/mail/moving.e2e.ts) sends pointer events from inside the
// page and cannot show that. An upward swipe that starts on a row scrolls
// and changes no message, and a swipe from the screen's edge (Android's back
// gesture where the phone has it) acts on no row. How the threshold and the
// tick feel on a real phone stays the maintainer's check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adb, answerSlowDialogs, deviceScreenshot, dismissFirstRunOffers, navigate, openApp, screenPoint, sleep } from '../support/android.mjs';
import { addMailAccount, emailsWithSubject, ok, pageApi } from '../tests/support/api.ts';
import { createProviderFolder, createProviderMailbox, sendMail } from '../tests/support/mail.ts';

const evidence = process.env.UNIHUB_E2E_EVIDENCE ?? `${process.env.TMPDIR ?? '/tmp'}`;
const run = Date.now().toString(36);

async function until(read, expected, what, timeoutMs = 30_000) {
  let last;
  for (const end = Date.now() + timeoutMs; Date.now() < end; await sleep(500)) {
    last = await read();
    if (JSON.stringify(last) === JSON.stringify(expected)) return;
  }
  assert.deepEqual(last, expected, what);
}

test('a swipe left marks a message read and a swipe right moves it to Trash with Undo; a swipe up scrolls and a swipe from the edge acts on no row', { timeout: 900_000 }, async () => {
  const { device, page } = await openApp();
  const mailbox = `swipe-app-${run}@mail.test`, subject = `Swiped in the app ${run}`;
  await createProviderMailbox(mailbox);
  // A Sync account deletes into the mail server's own Trash.
  await createProviderFolder(mailbox, 'Trash');
  await sendMail({ from: 'Sam Sender <sam@example.org>', to: [mailbox], subject, text: 'Synthetic message.' });
  const account = await addMailAccount(page, mailbox);
  const listed = async folder => (await emailsWithSubject(page, folder, subject)).map(email => email.is_read);
  const row = page.getByText(subject, { exact: true }).first();
  const scroller = () => row.evaluate(element => {
    const list = element.closest('ul')?.parentElement;
    return list ? { top: list.scrollTop, room: list.scrollHeight - list.clientHeight } : null;
  });
  const openInbox = async () => {
    await navigate(page, '/mail');
    await row.waitFor({ timeout: 60_000 });
    await row.evaluate(element => element.scrollIntoView({ block: 'center' }));
  };
  const [width, height] = /(\d+)x(\d+)/.exec(adb('shell', 'wm', 'size')).slice(1).map(Number);
  /** A finger put down at `from` of the screen's width on the row's line, moved to `to` and lifted. */
  const swipe = async (from, to, { up = 0 } = {}) => {
    // Android's own dialogs lie over the page and would take the finger.
    await answerSlowDialogs();
    await dismissFirstRunOffers();
    const { y } = await screenPoint(page, row);
    adb('shell', 'input', 'swipe', `${Math.round(width * from)}`, `${y}`, `${Math.round(width * to)}`, `${Math.round(y - height * up)}`, '500');
  };
  adb('logcat', '-c');
  try {
    await until(() => listed('inbox'), [false], 'the message arrives unread', 120_000);
    await openInbox();

    // Upwards from the row: the list scrolls, the row does not act.
    const before = await scroller();
    assert.ok(before && before.room > 0, 'the list is longer than the screen');
    await swipe(0.6, 0.6, { up: 0.3 });
    await sleep(1500);
    assert.ok((await scroller()).top > before.top, 'the list scrolled under the finger');
    assert.deepEqual([await listed('inbox'), await listed('trash')], [[false], []], 'scrolling changed no message');

    // From the screen's edge: Android's back gesture or nothing, never the row.
    // A page to go back to keeps that gesture inside the app.
    await navigate(page, '/todo');
    await openInbox();
    await swipe(0.005, 0.7);
    await sleep(1500);
    assert.deepEqual([await listed('inbox'), await listed('trash')], [[false], []], 'a swipe from the edge changed no message');

    await openInbox();
    await swipe(0.75, 0.15);
    await until(() => listed('inbox'), [true], 'a swipe left marks the message read');

    await openInbox();
    await swipe(0.2, 0.8);
    await until(async () => [await listed('inbox'), await listed('trash')], [[], [true]], 'a swipe right moves the message to Trash');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await until(async () => [await listed('inbox'), await listed('trash')], [[true], []], 'Undo moves it back to the inbox');

    // A long press opens the row's menu and selects none of the row's text.
    await openInbox();
    await answerSlowDialogs();
    await dismissFirstRunOffers();
    const held = await screenPoint(page, row);
    adb('shell', 'input', 'swipe', `${Math.round(width / 2)}`, `${held.y}`, `${Math.round(width / 2)}`, `${held.y}`, '1200');
    const star = page.locator('div.fixed.z-50').getByRole('button', { name: 'Star', exact: true });
    await star.waitFor({ timeout: 15_000 });
    assert.equal(await page.evaluate(() => document.getSelection()?.toString() ?? ''), '', 'a long press selects no text of the row');
  } catch (error) {
    try {
      deviceScreenshot(`${evidence}/android-mail-swipe.png`);
      const { writeFileSync } = await import('node:fs');
      writeFileSync(`${evidence}/android-mail-swipe.logcat.txt`, adb('logcat', '-d', '-t', '2000'));
      console.log(`evidence: ${evidence}/android-mail-swipe.{png,logcat.txt}`);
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
