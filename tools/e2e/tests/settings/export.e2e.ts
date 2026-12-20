import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { stack } from '../support/env.ts';
import { ok, pageApi } from '../support/api.ts';
import { onlyOn } from '../support/ui.ts';

// Settings › Export my data: Alex exports their contacts, sees the password
// once (the dialog holds until it is saved), downloads the archive through a
// ticket that needs no session, and deletes the export. The archive's
// contents are the server's real-database test.

interface Job { id: string; status: string; sections: string[]; file_size: number | null; password_available: boolean }
const jobs = async (browser: unknown) => ok(await pageApi<{ jobs: Job[] }>(browser, 'GET', '/api/export/jobs'), 'exports').jobs;

test('[42-E1] Export my data: create, the password once, download, delete', { session: 'alex', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'phone');
  await app.open('/settings?section=export');
  const known = new Set((await jobs(browser)).map((job) => job.id));
  // Contacts only: the other sections are taken out.
  for (const section of ['Mail', 'Calendar and ToDo', 'Recordings and Music']) await screen.getByRole('button', section, { exact: true }).tap();
  await expect(screen.getByRole('button', 'Contacts', { exact: true })).toHaveAttribute('aria-pressed', 'true');
  // Provider copies are off unless ticked, and with no mail or calendar chosen the tick waits.
  await expect(screen.getByRole('switch', 'Include mail and calendar entries my providers also hold')).toBeDisabled();
  await screen.getByRole('button', 'Create export').tap();
  await expect(screen.getByRole('status').filter({ hasText: 'Export started' })).toHaveCount(1);
  let made: Job | undefined;
  await expect.poll(async () => (made = (await jobs(browser)).find((job) => !known.has(job.id)))?.status, { timeout: 180_000 }).toBe('ready');
  expect(made!.sections).toEqual(['contacts']);
  await browser.reload();

  await screen.getByRole('button', 'Download Contacts').first().tap();
  const dialog = screen.getByRole('dialog', 'Export password');
  await dialog.getByRole('button', 'Show the password').tap();
  await expect(dialog.getByLabel('Export password')).toHaveText(/\S{12,}/);
  // Shown once: the server keeps no copy after this answer.
  expect((await pageApi(browser, 'POST', `/api/export/jobs/${made!.id}/password`)).status).toBe(410);
  const download = dialog.getByRole('button', 'Download export');
  await expect(download).toBeDisabled();
  await browser.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('checkbox', 'I have saved the password.').tap();
  // The page hands the ticket to the browser; it is caught here and fetched from Node, without the session.
  await browser.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { downloads: string[] }).downloads = seen;
    HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) { seen.push(this.href); };
  });
  await download.tap();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await browser.evaluate(() => (window as unknown as { downloads: string[] }).downloads)).length).toBe(1);
  const [url] = await browser.evaluate(() => (window as unknown as { downloads: string[] }).downloads);
  const response = await fetch(new URL(url, stack.url));
  expect(response.status, 'the ticket answers without a session').toBe(200);
  const bytes = new Uint8Array(await response.arrayBuffer());
  expect(bytes.byteLength).toBe(made!.file_size);
  expect(String.fromCharCode(bytes[0], bytes[1]), 'a ZIP file').toBe('PK');

  await screen.getByRole('button', 'Delete Contacts').first().tap();
  await expect(screen.getByRole('status').filter({ hasText: 'Export deleted' })).toHaveCount(1);
  await expect.poll(async () => (await jobs(browser)).some((job) => job.id === made!.id)).toBe(false);
});
