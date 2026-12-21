import { test } from '@e2e-dev/web';
import { expect, credentials } from 'e2e';
import { signInPassword, stack } from '../support/env.ts';
import { ok, pageApi, signIn } from '../support/api.ts';
import { onlyOn } from '../support/ui.ts';

// Admin › Backups: the generated key is saved once (the dialog holds until
// "I have saved the key"), Back up now writes a backup, and its download asks
// for the password and hands over a ticket that fetches the file without the
// session. On a stack whose backup folder cannot be used, the page says Off
// and Back up now waits. The schedule is set with the administrator's password.

interface Run { id: string; status: string; file_name: string | null; size_bytes: number | null; downloadable: boolean }
interface Status { enabled: boolean; running: boolean; key_source: 'environment' | 'generated' | null; key_shown: boolean; last_run: Run | null; runs: Run[]; time_utc: string; keep: number; scheduled: boolean; include_synced_mail: boolean; schedule_defaults?: { time_utc: string; keep: number } }
// The handle for the form; the plain value for request bodies made from Node.
const password = credentials.user('admin').password;
const apiPassword = signInPassword;
const status = async (browser: unknown) => ok(await pageApi<Status>(browser, 'GET', '/api/admin/instance-backup'), 'status');

test('[42-B1] Admin › Backups: save the key, back up now, and the download asks the password and arrives', { session: 'admin', timeout: 400_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  await app.open('/admin/backups');
  const before = await status(browser);
  if (!before.enabled) {
    await expect(screen.getByText('Off', { exact: true })).toBeVisible();
    await expect(screen.getByRole('button', 'Back up now')).toBeDisabled();
    const alex = await signIn('alex');
    expect((await alex('GET', '/api/admin/instance-backup')).status).toBe(403);
    return;
  }
  // The key a server made is shown once, behind the password, and the card goes once it was.
  if (before.key_source === 'generated' && !before.key_shown) {
    await screen.getByRole('region', 'Save the backup key').getByRole('button', 'Show the key…').tap();
    const ask = screen.getByRole('dialog', 'Show the backup key?');
    await ask.getByLabel('Your password', { exact: true }).fill(password);
    await ask.getByRole('button', 'Show the key', { exact: true }).tap();
    const shown = screen.getByRole('dialog', 'The backup key');
    await expect(shown.getByLabel('Backup key')).toHaveText(/^[A-Za-z0-9+/=]{40,}$/);
    await expect(shown.getByRole('button', 'Close', { exact: true }).first()).toBeDisabled();
    await shown.getByRole('checkbox', 'I have saved the key.').tap();
    await shown.getByRole('button', 'Close', { exact: true }).first().tap();
    await expect(screen.getByRole('region', 'Save the backup key')).toHaveCount(0);
    expect((await status(browser)).key_shown).toBe(true);
    // Shown once: the server refuses a second time.
    expect((await pageApi(browser, 'POST', '/api/admin/instance-backup/key/reveal', { current_password: apiPassword })).status).toBe(409);
  }

  await screen.getByRole('button', 'Back up now').tap();
  await expect(screen.getByText('Backup started', { exact: true })).toBeVisible();
  await expect.poll(async () => (await status(browser)).last_run?.status, { timeout: 300_000 }).toBe('succeeded');
  const made = (await status(browser)).last_run!;
  await browser.reload();
  await expect(screen.getByText(/Succeeded · /).first()).toBeVisible();

  // The page hands the ticket to the browser; it is caught here and fetched from Node, without the session.
  await browser.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { downloads: string[] }).downloads = seen;
    HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) { seen.push(this.href); };
  });
  await screen.getByRole('button', `Download ${made.file_name}`).tap();
  const dialog = screen.getByRole('dialog', 'Download this backup?');
  await expect(dialog).toContainText('recorded in the security log');
  await dialog.getByLabel('Your password', { exact: true }).fill(password);
  await dialog.getByRole('button', 'Download', { exact: true }).tap();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await browser.evaluate(() => (window as unknown as { downloads: string[] }).downloads)).length).toBe(1);
  const [url] = await browser.evaluate(() => (window as unknown as { downloads: string[] }).downloads);
  const response = await fetch(new URL(url, stack.url));
  expect(response.status, 'the ticket answers without a session').toBe(200);
  expect((await response.arrayBuffer()).byteLength).toBe(made.size_bytes);

  const log = ok(await (await signIn('admin'))<{ entries: { action: string }[] }>('GET', '/api/admin/audit'), 'audit');
  expect(log.entries.some((entry) => entry.action === 'admin.instance_backup_downloaded'), 'the download is in the security log').toBe(true);
});

test('[28-06] the admin sets the daily backup, its time and how many to keep with their password; the folder stays read-only', { session: 'admin', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'phone');
  await app.open('/admin/backups');
  const before = await status(browser);
  const restore = { ...before.schedule_defaults ?? { time_utc: before.time_utc, keep: before.keep }, scheduled: before.scheduled, include_synced_mail: before.include_synced_mail };
  try {
    await screen.getByRole('button', 'Change schedule…').tap();
    const dialog = screen.getByRole('dialog', 'Change the backup settings?');
    if (!before.scheduled) await dialog.getByRole('switch', 'Daily backup').tap();
    await dialog.getByLabel('Time (UTC)').fill('04:45');
    await dialog.getByLabel('Backups kept').fill('7');
    const save = dialog.getByRole('button', 'Save', { exact: true });
    await expect(save).toBeDisabled();
    await dialog.getByLabel('Your password', { exact: true }).fill(password);
    await save.tap();
    await expect(screen.getByText('Settings saved', { exact: true })).toBeVisible();
    await expect(screen.getByText('04:45 UTC', { exact: true })).toBeVisible();
    await browser.reload();
    await expect(screen.getByText('04:45 UTC', { exact: true })).toBeVisible();
    // The folder and the key have no input: they come from the server.
    await expect(screen.getByRole('textbox')).toHaveCount(0);
    const after = await status(browser);
    expect(after.time_utc).toBe('04:45');
    expect(after.keep).toBe(7);
    expect(after.scheduled).toBe(true);
    await expect(screen.getByText('On.', { exact: true })).toBeVisible();
    // A wrong password changes nothing; so does a non-admin.
    expect((await pageApi(browser, 'PUT', '/api/admin/instance-backup/settings', { time_utc: '05:00', keep: 3, current_password: 'not-the-admin-password' })).status).toBe(403);
    const alex = await signIn('alex');
    expect((await alex('PUT', '/api/admin/instance-backup/settings', { time_utc: '05:00', keep: 3, current_password: apiPassword })).status).toBe(403);
    expect((await status(browser)).time_utc).toBe('04:45');
    const log = ok(await (await signIn('admin'))<{ entries: { action: string }[] }>('GET', '/api/admin/audit'), 'audit');
    expect(log.entries.some((entry) => entry.action === 'admin.instance_backup_settings_changed'), 'recorded').toBe(true);
  } finally {
    ok(await (await signIn('admin'))('PUT', '/api/admin/instance-backup/settings', { ...restore, current_password: apiPassword }), 'restore schedule');
  }
});
