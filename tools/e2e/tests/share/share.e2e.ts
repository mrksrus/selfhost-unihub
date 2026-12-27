import { test } from '@e2e-dev/web';
import { expect, credentials } from 'e2e';
import { runId } from '../support/env.ts';
import { attachedFile, composeDialog, messageBody, onlyOn } from '../support/ui.ts';

type Page = { evaluate: <R, A>(fn: (arg: A) => R | Promise<R>, arg: A) => Promise<R> };
interface Shared { title?: string; text?: string; url?: string; files: { name: string; type: string; body: string }[] }

/**
 * What a browser does for the installed app's share target (the manifest's
 * share_target): a multipart POST to /share, which the service worker keeps,
 * then the /share page. The share sheet itself belongs to the system.
 */
async function share(app: { open: (path?: string) => Promise<unknown> }, browser: unknown, shared: Shared) {
  const page = browser as Page;
  const controlled = () => page.evaluate(() => !!navigator.serviceWorker.controller, null);
  // The worker the first visit installs controls the pages loaded after it activated.
  await app.open('/help');
  await expect.poll(async () => {
    if (await controlled()) return true;
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true), null);
    await app.open('/help');
    return controlled();
  }, { timeout: 90_000 }).toBe(true);
  const { status, next } = await page.evaluate(async (items: Shared) => {
    const form = new FormData();
    for (const field of ['title', 'text', 'url'] as const) if (items[field]) form.set(field, items[field]!);
    for (const file of items.files) form.append('files', new File([file.body], file.name, { type: file.type }));
    const response = await fetch('/share', { method: 'POST', body: form });
    const { pathname, search } = new URL(response.url);
    return { status: response.status, next: pathname + search };
  }, shared);
  expect(status, 'the redirect to /share was followed').toBe(200);
  await app.open(next);
}

test('a link with a file shared to the installed app opens a new email holding both, and sends nothing', { session: 'admin' }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const run = runId();
  await share(app, browser, { title: `Shared page ${run}`, text: `Worth a read ${run}`, url: `https://example.org/${run}`,
    files: [{ name: `notes-${run}.txt`, type: 'text/plain', body: 'Synthetic notes' }] });
  const dialog = composeDialog(screen);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByRole('textbox', 'Subject')).toHaveValue(`Shared page ${run}`);
  await expect(messageBody(screen)).toContainText(`Worth a read ${run}`);
  await expect(messageBody(screen)).toContainText(`https://example.org/${run}`);
  await expect(attachedFile(screen, `notes-${run}.txt`)).toBeVisible();
  // Taken once: the page has nothing more to offer.
  await app.open('/share');
  await expect(screen.getByText('Nothing was shared')).toBeVisible();
});

test('a calendar file and a contact file shared to the installed app go to their imports after the person chooses', { session: 'alex', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const run = runId();
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//UniHub e2e//EN', `X-WR-CALNAME:Shared ${run}`, 'METHOD:REQUEST', 'BEGIN:VEVENT', `UID:share-${run}@example.org`,
    'DTSTAMP:20270110T090000Z', 'DTSTART:20270115T100000Z', 'DTEND:20270115T110000Z', `SUMMARY:Shared event ${run}`, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
  await share(app, browser, { files: [{ name: `invite-${run}.ics`, type: 'text/calendar', body: ics }] });
  await expect(screen.getByRole('button', 'Attach to a new email')).toBeVisible({ timeout: 30_000 });
  await screen.getByRole('button', 'Add to Calendar').tap();
  await expect(screen.getByText(`Imported 1 into Shared ${run}`, { exact: true })).toBeVisible({ timeout: 30_000 });

  const vcf = ['BEGIN:VCARD', 'VERSION:3.0', `N:Shared;Sasha ${run};;;`, `FN:Sasha ${run} Shared`, `EMAIL:sasha.${run}@example.org`, 'END:VCARD', ''].join('\r\n');
  await share(app, browser, { files: [{ name: `sasha-${run}.vcf`, type: 'text/x-vcard', body: vcf }] });
  await screen.getByRole('button', 'Add to Contacts').tap();
  // The import's own review: nothing is written before the person confirms.
  const dialog = screen.getByRole('dialog', 'Import contacts');
  await expect(dialog.getByRole('button', 'Import 1 contact')).toBeVisible({ timeout: 60_000 });
  await dialog.getByRole('button', 'Import 1 contact').tap();
  await expect(dialog.getByText('Added', { exact: true })).toBeVisible({ timeout: 120_000 });
});

test('nothing shared while nobody is signed in is kept for the next person', async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const run = runId();
  await share(app, browser, { title: `Shared signed out ${run}`, text: `Not for the next person ${run}`, files: [] });
  await expect(screen.getByText('Sign in, then share again')).toBeVisible({ timeout: 30_000 });
  await screen.getByRole('link', 'Sign in').tap();
  const blair = credentials.user('blair');
  await screen.getByLabel('Email').fill(blair.username);
  await screen.getByLabel('Password').fill(blair.password);
  await screen.getByRole('button', 'Sign in').tap();
  await expect(browser).not.toHaveURL(/\/auth/);
  await app.open('/share');
  await expect(screen.getByText('Nothing was shared')).toBeVisible({ timeout: 30_000 });
});
