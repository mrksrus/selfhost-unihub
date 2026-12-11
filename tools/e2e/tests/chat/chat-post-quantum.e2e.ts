import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import type { Page } from 'playwright-core';
import { apiRequire, runId, stack } from '../support/env.ts';
import { dbRead } from '../support/db.ts';
import { onlyOn } from '../support/ui.ts';
import { unwrapBackup, xwingKey } from '../../support/chat-keys.mjs';
import { PASSPHRASE, chatBrowser, chatRow, chatWithHook, leave, messagesOf, secondBrowser, shows, startChat, twoPeople, write, type Person } from './chat-helpers.ts';

// Chat's move to post-quantum keys, through the real engine, the MLS module
// and the server: a person whose history is still sealed to the old P-256
// key upgrades with the passphrase, and the sealing again of the old copies
// is continued by another browser; a chat stays classical while one of its
// devices has only classical key packages. The state from before the server
// update is written past the app, as no page makes it any more.

/** Runs statements on this instance's own database. */
async function writeDb(statements: (db: { execute(sql: string, params: unknown[]): Promise<unknown> }) => Promise<void>) {
  const password = /^APP_PW=(.*)$/m.exec(readFileSync(stack.dbEnvFile, 'utf8'))?.[1];
  const db = await apiRequire('mysql2/promise').createConnection({ host: '127.0.0.1', port: stack.dbPort, user: 'unihub', password, database: 'unihub_dev', timezone: 'Z' });
  try { await statements(db); } finally { await db.end(); }
}

/**
 * The person's account back on a P-256 history key, as on a server from
 * before the upgrade: its backup (format 1) under the same passphrase, and
 * each archive copy opened with the X-Wing key and sealed again to the P-256
 * one (format 1, the Web Push encryption the server used for it).
 */
async function asBeforeTheUpgrade(person: Person) {
  const [account] = await dbRead<{ key_backup: string; backup_salt: string; backup_rounds: number }>('SELECT key_backup, backup_salt, backup_rounds FROM chat_accounts WHERE user_id = ?', [person.id]);
  const history = xwingKey(unwrapBackup({ wrapped: account.key_backup, salt: account.backup_salt, rounds: account.backup_rounds }, PASSPHRASE));
  const copies = await dbRead<{ message_id: string; sealed: string }>('SELECT message_id, sealed FROM chat_archive WHERE user_id = ?', [person.id]);
  const old = crypto.createECDH('prime256v1');
  const publicKey = old.generateKeys();
  const jwk = { kty: 'EC', crv: 'P-256', x: publicKey.subarray(1, 33).toString('base64url'), y: publicKey.subarray(33).toString('base64url'), d: old.getPrivateKey().toString('base64url') };
  const [salt, iv] = [crypto.randomBytes(16), crypto.randomBytes(12)];
  const cipher = crypto.createCipheriv('aes-256-gcm', crypto.pbkdf2Sync(PASSPHRASE, salt, 600000, 32, 'sha256'), iv);
  const wrapped = Buffer.concat([iv, cipher.update(JSON.stringify(jwk)), cipher.final(), cipher.getAuthTag()]);
  const webPush = apiRequire('web-push');
  await writeDb(async db => {
    for (const copy of copies) {
      const sealed = webPush.encrypt(publicKey.toString('base64url'), Buffer.alloc(16).toString('base64url'), history.open(copy.sealed, 'archive'), 'aes128gcm').cipherText;
      await db.execute('UPDATE chat_archive SET sealed = ?, format = 1 WHERE user_id = ? AND message_id = ?', [Buffer.from(sealed).toString('base64url'), person.id, copy.message_id]);
    }
    await db.execute(`UPDATE chat_accounts SET history_public = ?, key_backup = ?, backup_salt = ?, backup_rounds = 600000, backup_format = 1, upgraded_at = NULL,
      history_old_public = NULL, history_old_sealed = NULL WHERE user_id = ?`, [publicKey.toString('base64url'), wrapped.toString('base64url'), salt.toString('base64url'), person.id]);
  });
}

const copies = async (person: Person, format: number) =>
  Number((await dbRead<{ n: number }>('SELECT COUNT(*) AS n FROM chat_archive WHERE user_id = ? AND format = ?', [person.id, format]))[0].n);

/** Enters the passphrase where Chat asks for it, through the page's test hook; answers the state Chat was in. */
async function enterPassphrase(page: Page) {
  await page.goto(`${stack.url}${chatWithHook}`);
  await expect.poll(() => page.evaluate(() => 'chatTest' in window), { timeout: 60_000 }).toBe(true);
  return page.evaluate(passphrase => (window as unknown as { chatTest: { passphrase(value: string): Promise<string> } }).chatTest.passphrase(passphrase), PASSPHRASE);
}

test('a person whose history is under the old key upgrades with the passphrase; another browser goes on sealing it again and shows all of it', { timeout: 900_000 }, async ({ browser }) => {
  await onlyOn(browser, 'desktop');
  const run = runId();
  const [alex, blair] = await twoPeople();
  const opened: { browser: import('playwright-core').Browser; page: Page }[] = [];
  let passed = false;
  try {
    const alexes = await chatBrowser(alex);
    const first = await chatBrowser(blair);
    opened.push(alexes, first);
    await startChat(alexes.page, blair);
    const texts = ['one', 'two', 'three'].map(text => `${text} ${run}`);
    for (const text of texts) await write(alexes.page, blair.name, text);
    await chatRow(first.page, alex.name).click();
    for (const text of texts) await shows(messagesOf(first.page, alex.name).getByText(text, { exact: true }), 60_000);
    await expect.poll(() => copies(blair, 2), { timeout: 60_000 }).toBe(3);
    await asBeforeTheUpgrade(blair);

    // Her first browser asks for the passphrase and upgrades; the connection then lets nothing be sealed again from there.
    await first.page.route('**/api/chat/archive**', route => route.request().method() === 'POST' || new URL(route.request().url()).searchParams.get('format') === '1'
      ? route.abort() : route.continue());
    await first.page.goto(`${stack.url}${chatWithHook}`);
    // The prompt says why it asks, and this one cannot be put off.
    await shows(first.page.getByRole('heading', { name: 'Chat\'s encryption is being strengthened' }), 60_000);
    expect(await first.page.getByRole('button', { name: 'Not now' }).count()).toBe(0);
    expect(await enterPassphrase(first.page)).toBe('enter-passphrase');
    expect(await dbRead('SELECT backup_format, history_old_public IS NOT NULL AS kept FROM chat_accounts WHERE user_id = ?', [blair.id])).toEqual([{ backup_format: 2, kept: 1 }]);
    expect(await copies(blair, 1)).toBe(3);
    await first.browser.close();

    // A new browser with the passphrase opens the old copies with the old key the upgrade left sealed to the new one, and seals them again; then the old key goes.
    const second = await secondBrowser(blair, { device: 'laptop' });
    opened.push(second);
    expect(await enterPassphrase(second.page)).toBe('waiting');
    await expect.poll(() => copies(blair, 1), { timeout: 120_000 }).toBe(0);
    expect(await copies(blair, 2)).toBe(3);
    await expect.poll(async () => (await dbRead<{ gone: number }>('SELECT history_old_public IS NULL AS gone FROM chat_accounts WHERE user_id = ?', [blair.id]))[0].gone,
      { timeout: 60_000 }).toBe(1);
    await chatRow(second.page, alex.name).click();
    for (const text of texts) await shows(messagesOf(second.page, alex.name).getByText(text, { exact: true }), 60_000);
    passed = true;
  } finally {
    await leave(opened, [alex, blair], passed);
  }
});

test('a chat with a device that has only classical key packages stays classical, and turns post-quantum once that device starts again', { timeout: 600_000 }, async ({ browser }) => {
  await onlyOn(browser, 'desktop');
  const run = runId();
  const [alex, blair] = await twoPeople();
  const opened: { browser: import('playwright-core').Browser; page: Page }[] = [];
  let passed = false;
  const suite = async (conversationId: string) => Number((await dbRead<{ suite: number }>(
    'SELECT g.suite FROM chat_conversations c JOIN chat_groups g ON g.id = c.current_group_id WHERE c.id = ?', [conversationId]))[0]?.suite);
  try {
    const alexes = await chatBrowser(alex);
    const blairs = await chatBrowser(blair);
    opened.push(alexes, blairs);
    // Blair's browser as one that has not opened UniHub since the update: no post-quantum key packages.
    await writeDb(db => db.execute('DELETE k FROM chat_key_packages k JOIN chat_devices d ON d.id = k.chat_device_id WHERE d.user_id = ? AND k.suite = 82', [blair.id]).then(() => undefined));
    await startChat(alexes.page, blair);
    const conversation = new URL(alexes.page.url()).searchParams.get('c')!;
    const classical = `classical ${run}`;
    await write(alexes.page, blair.name, classical);
    // The message shows while it is sent: the group is the server's once it took it.
    await expect.poll(() => suite(conversation), { timeout: 60_000 }).toBe(1);

    // Started again, it adds them, and the next message is in a post-quantum group.
    await blairs.page.reload();
    await expect.poll(async () => Number((await dbRead<{ n: number }>(`SELECT COUNT(*) AS n FROM chat_key_packages k JOIN chat_devices d ON d.id = k.chat_device_id
      WHERE d.user_id = ? AND d.device_id IS NOT NULL AND k.suite = 82`, [blair.id]))[0].n), { timeout: 120_000 }).toBeGreaterThan(0);
    const hybrid = `post-quantum ${run}`;
    await write(alexes.page, blair.name, hybrid);
    await expect.poll(() => suite(conversation), { timeout: 60_000 }).toBe(82);
    await chatRow(blairs.page, alex.name).click();
    for (const text of [classical, hybrid]) await shows(messagesOf(blairs.page, alex.name).getByText(text, { exact: true }), 60_000);
    // The chat says once that it switched: on the device that made the group and on the one that joined it.
    const switched = 'Messages here are now also protected against quantum computers';
    await shows(messagesOf(alexes.page, blair.name).getByText(switched), 60_000);
    await shows(messagesOf(blairs.page, alex.name).getByText(switched), 60_000);
    passed = true;
  } finally {
    await leave(opened, [alex, blair], passed);
  }
});
