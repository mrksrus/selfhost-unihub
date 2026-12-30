import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { chromium, type Page } from 'playwright-core';
import { runId, stack } from '../support/env.ts';
import { ok, signIn } from '../support/api.ts';
import { onlyOn } from '../support/ui.ts';
import { acknowledge } from '../app-lock/app-lock-helpers.ts';

// The connection drops while UniHub is open: no reload, so the pages have to notice by themselves.
// Alex's seed has mail in Sent, the contact "Ada Sample" and the task "Water the plants".

/** A browser of the test's own (only its context can be taken offline), signed in as alex and with the app's code on the device. */
async function openBrowser() {
  await acknowledge(['alex']);
  const own = await signIn('alex', { userAgent: 'UniHub e2e offline browser' });
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'UTC' });
  await context.addCookies(own.cookie.split('; ').map((pair) => {
    const at = pair.indexOf('=');
    return { name: pair.slice(0, at), value: pair.slice(at + 1), url: stack.url };
  }));
  const page = await context.newPage();
  await page.goto(`${stack.url}/settings?section=offline`);
  // The service worker controls the page from the next load.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 60_000 });
  return { browser, page };
}
// The link's name may go on with a count.
const goTo = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: new RegExp(`^${name}\\b`) }).first().click();
const sees = (page: Page, text: string | RegExp, timeout = 15_000) => page.getByText(text).first().waitFor({ state: 'visible', timeout });

test('a connection lost while UniHub is open shows the saved copy at once, says what cannot be done, and goes on in the same place when it is back', { timeout: 300_000 }, async ({ browser: fixture }) => {
  await onlyOn(fixture, 'desktop');
  const api = await signIn('alex');
  const { browser, page } = await openBrowser();
  let contact: string | undefined;
  try {
    await page.getByRole('button', { name: 'Turn on', exact: true }).click();
    await page.getByRole('button', { name: 'Refresh now', exact: true }).waitFor({ timeout: 30_000 });
    await goTo(page, 'Mail');
    await page.getByRole('list', { name: /^Inbox/ }).waitFor();

    await page.context().setOffline(true);
    await sees(page, 'Offline. Most changes need a connection.');
    await goTo(page, 'Contacts');
    await sees(page, 'Ada Sample');
    await goTo(page, 'ToDo');
    await sees(page, 'Water the plants');
    await goTo(page, 'Recordings');
    await sees(page, 'Could not load recordings');
    await goTo(page, 'Mail');
    await page.getByRole('navigation', { name: 'Mail folders' }).getByRole('button', { name: /^Sent/ }).first().click();
    const sent = page.getByRole('list', { name: /^Sent/ });
    await sent.waitFor({ timeout: 15_000 });
    await sent.getByRole('button', { name: /^(Star|Unstar) / }).first().click();
    await sees(page, /^Offline mode is read-only/);
    await page.getByRole('button', { name: 'Try again', exact: true }).click();
    await sees(page, 'Still no connection to UniHub');
    expect(await sent.isVisible(), 'Try again leaves the folder open').toBe(true);

    // Meanwhile something changes on the server.
    const name = `Back ${runId()}`;
    contact = ok(await api<{ contact: { id: string } }>('POST', '/api/contacts', { name: { given: name } }), 'a new contact').contact.id;
    await page.context().setOffline(false);
    await page.getByText('Offline. Most changes need a connection.').waitFor({ state: 'hidden', timeout: 30_000 });
    expect(await sent.isVisible(), 'the folder is still open').toBe(true);
    await goTo(page, 'Contacts');
    await sees(page, name);
  } finally {
    await browser.close();
    if (contact) await api('DELETE', `/api/contacts/${contact}`);
  }
});

test('without a saved copy a page opened offline says that it cannot be loaded, never that it is empty, and loads by itself afterwards', { timeout: 300_000 }, async ({ browser: fixture }) => {
  await onlyOn(fixture, 'desktop');
  const { browser, page } = await openBrowser();
  try {
    await page.context().setOffline(true);
    await goTo(page, 'Contacts');
    await sees(page, 'Could not load contacts');
    await page.context().setOffline(false);
    await sees(page, 'Ada Sample');
  } finally {
    await browser.close();
  }
});
