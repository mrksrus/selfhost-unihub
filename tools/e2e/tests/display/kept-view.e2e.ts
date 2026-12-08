import { test } from '@e2e-dev/web';
import { expect, credentials } from 'e2e';
import type { Page } from 'playwright-core';
import { outside, people, runId, stack } from '../support/env.ts';
import { sendMail } from '../support/mail.ts';
import { ok, pageApi, signIn } from '../support/api.ts';
import { onlyOn, waitForRow } from '../support/ui.ts';
import { acknowledge } from '../app-lock/app-lock-helpers.ts';

// The records of the kept view (src/lib/kept-view.ts) in this browser's offline database.
const keptRecords = (browser: unknown) => (browser as Page).evaluate(() => new Promise<number>((resolve) => {
  const request = indexedDB.open('unihub-offline-v1', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('snapshot');
  request.onerror = () => resolve(-1);
  request.onsuccess = () => {
    const keys = request.result.transaction('snapshot').objectStore('snapshot').getAllKeys();
    keys.onsuccess = () => { request.result.close(); resolve(keys.result.filter((key) => String(key).startsWith('kept:')).length); };
  };
}));

// Every text the page shows from its first render.
function recordTexts() {
  const w = window as unknown as { __texts: string[] };
  w.__texts = [];
  new MutationObserver(() => { const text = document.getElementById('root')?.innerText ?? ''; if (text && w.__texts.length < 400) w.__texts.push(text); })
    .observe(document, { subtree: true, childList: true, characterData: true });
}

test('a reload shows the last Mail list while its request is held back; it goes at sign-out and the next person sees none of it', { session: 'alex', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'phone');
  await acknowledge(['alex', 'blair']);
  // A session of this test's own, so signing it out leaves the shared one alone.
  const own = await signIn('alex', { fresh: true, userAgent: 'UniHub e2e kept-view browser' });
  await browser.setCookies(own.cookie.split('; ').map((pair) => {
    const at = pair.indexOf('=');
    return { name: pair.slice(0, at), value: pair.slice(at + 1), url: stack.url };
  }));
  const mailbox = people.alex.mailbox;
  const subject = `Kept ${runId()}`;
  await sendMail({ from: `Sam Sender <${outside.sam}>`, to: [mailbox], subject, text: 'A message for the kept view.' });
  await app.open('/mail');
  // The new session's device takes this browser's device key on its first start; kept from the next.
  await expect.poll(async () => ok(await pageApi<{ device: { keyed: boolean } }>(browser, 'GET', '/api/start'), 'start').device.keyed, { timeout: 20_000 }).toBe(true);
  await browser.reload();
  const row = await waitForRow(screen, subject, mailbox);
  // Each list its own record: Mail's accounts and its message list at least.
  await expect.poll(() => keptRecords(browser), { timeout: 30_000, message: 'the lists are kept' }).toBeGreaterThan(1);
  // The kept view is written at most every 10 s, in an idle moment (at most 2 s more): the list with the new message too.
  await new Promise((resolve) => setTimeout(resolve, 13_000));

  let released = false;
  await browser.route(/\/api\/mail\/(emails|conversations)\b/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    released = true;
    await route.fallback();
  });
  await browser.addInitScript(recordTexts);
  await browser.reload();
  await expect(row).toBeVisible({ timeout: 30_000 });
  expect(released, 'the list showed before its request was answered').toBe(false);
  await browser.unroute(/\/api\/mail\/(emails|conversations)\b/);

  await app.open('/more');
  await screen.getByRole('button', 'Sign out', { exact: true }).tap();
  await expect(browser).toHaveURL(/\/auth/);
  await expect.poll(() => keptRecords(browser), { timeout: 20_000, message: 'nothing is kept after sign-out' }).toBe(0);

  const blair = credentials.user('blair');
  await screen.getByLabel('Email').fill(blair.username);
  await screen.getByLabel('Password').fill(blair.password);
  await screen.getByRole('button', 'Sign in').tap();
  await expect(browser).toHaveURL(/\/(mail|dashboard)/);
  const shown = () => (browser as Page).evaluate(() => (window as unknown as { __texts: string[] }).__texts.join('\n'));
  await app.open('/mail');
  await expect(screen.getByRole('navigation', 'Main').first()).toBeVisible();
  expect(await shown(), 'nothing of the first person shows after the sign-in').not.toContain(subject);
  // A start of the page gets the view key: the next person's own lists are kept, and none of the first's show.
  await browser.reload();
  await expect.poll(() => keptRecords(browser), { timeout: 30_000, message: 'the next person\'s own lists are kept' }).toBeGreaterThan(0);
  expect(await shown(), 'nothing of the first person shows at the next start').not.toContain(subject);
});
