import { readFileSync } from 'node:fs';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import type { Browser, Page } from 'playwright-core';
import { apiRequire, runId, signInPassword, stack } from '../support/env.ts';
import { ok, pageApi, signIn } from '../support/api.ts';
import { onlyOn } from '../support/ui.ts';
import { PASSPHRASE, chatBrowser, chatRow, leave, messagesOf, secondBrowser, shows, startChat, twoPeople, write, type Person } from './chat-helpers.ts';

// A browser's chat store lasts as long as the session that made it: a session
// that ends without a sign-out (it expired, or an administrator set a new
// password) empties it too, and signing in again starts Chat like a new device.

const OTHER_PASSPHRASE = 'another synthetic chat passphrase';

/** The copies the server keeps for the person of the page, as seqs of the chat. */
async function archived(page: Page, conversationId: string) {
  const { copies } = ok(await pageApi<{ copies: { conversation_id: string; seq: number }[] }>(page, 'GET', '/api/chat/archive?limit=500'), 'the archive');
  return copies.filter((copy) => copy.conversation_id === conversationId).map((copy) => copy.seq);
}

/** Whether the page's browser still has the person's chat store. */
const hasStore = (page: Page, person: Person) => page.evaluate(async (name) => (await indexedDB.databases()).some((item) => item.name === name), `unihub-chat:${person.id}`);

/** Alex writes and Blair answers in her first browser, and both messages are in Blair's archive. */
async function exchanged(alex: Person, blair: Person, opened: { browser: Browser; page: Page }[]) {
  const run = runId();
  const alexSide = await chatBrowser(alex);
  opened.push(alexSide);
  const first = await chatBrowser(blair);
  opened.push(first);
  await startChat(alexSide.page, blair);
  const conversationId = new URL(alexSide.page.url()).searchParams.get('c')!;
  const earlier = [`Earlier ${run}`, `Blair answers ${run}`];
  await write(alexSide.page, blair.name, earlier[0]);
  await chatRow(first.page, alex.name).click({ timeout: 90_000 });
  await shows(messagesOf(first.page, alex.name).getByText(earlier[0], { exact: true }), 90_000);
  await write(first.page, alex.name, earlier[1]);
  await expect.poll(async () => (await archived(first.page, conversationId)).length, { timeout: 60_000 }).toBe(2);
  return { run, alexSide, first, conversationId, earlier };
}

async function startNewKey(page: Page, passphrase: string) {
  await page.getByRole('button', { name: 'Start a new key…' }).click({ timeout: 90_000 });
  const newKey = page.getByRole('dialog', { name: 'Start a new key?' });
  await newKey.getByLabel('Chat passphrase', { exact: true }).fill(passphrase);
  await newKey.getByLabel('Repeat the passphrase', { exact: true }).fill(passphrase);
  await newKey.getByLabel('Your password', { exact: true }).fill(signInPassword);
  await newKey.getByRole('button', { name: 'Start a new key', exact: true }).click();
}

/** Opens the sign-in page, which finds no session, and signs in with the form. */
async function signInAgain(page: Page, person: Person) {
  await page.goto(`${stack.url}/auth`);
  await page.getByLabel('Email', { exact: true }).fill(person.email, { timeout: 60_000 });
  await page.getByLabel('Password', { exact: true }).fill(signInPassword);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/auth'), { timeout: 30_000 });
}

/** The one thing this test writes past the app: the clock of the person's sessions, which cannot be waited out. */
async function sessionsExpire(person: Person) {
  const password = /^APP_PW=(.*)$/m.exec(readFileSync(stack.dbEnvFile, 'utf8'))?.[1];
  const db = await apiRequire('mysql2/promise').createConnection({ host: '127.0.0.1', port: stack.dbPort, user: 'unihub', password, database: 'unihub_dev', timezone: 'Z' });
  try {
    const [result] = await db.execute('UPDATE sessions SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE user_id = ? AND expires_at > UTC_TIMESTAMP()', [person.id]);
    if (!result.affectedRows) throw new Error(`${person.email} has no session to expire`);
  } finally {
    await db.end();
  }
}

const notInChat = (page: Page) => page.getByRole('heading', { name: 'This device is not in Chat yet', exact: true });

test('after a new password and a new chat key on another browser, the first browser signs in again with nothing to save under that key', { timeout: 900_000 }, async ({ browser }) => {
  await onlyOn(browser, 'desktop');
  const [alex, blair] = await twoPeople();
  const opened: { browser: Browser; page: Page }[] = [];
  let passed = false;
  try {
    const { run, alexSide, first, conversationId, earlier } = await exchanged(alex, blair, opened);

    ok(await (await signIn('admin'))('PUT', `/api/admin/users/${blair.id}/password`, { new_password: signInPassword, current_password: signInPassword }), 'set a new password for Blair');
    const other = await secondBrowser(blair, { device: 'other browser' });
    opened.push(other);
    await other.page.goto(`${stack.url}/chat`);
    await startNewKey(other.page, OTHER_PASSPHRASE);
    await shows(chatRow(other.page, alex.name), 90_000);
    expect(await archived(other.page, conversationId), 'the archive after the new key').toEqual([]);

    // The first browser signs in again: it starts Chat as a new device and has nothing to seal.
    await signInAgain(first.page, blair);
    await first.page.goto(`${stack.url}/chat`);
    await expect.poll(async () => await notInChat(first.page).count() + (await archived(other.page, conversationId)).length, { timeout: 90_000 }).toBeGreaterThan(0);
    expect(await archived(other.page, conversationId), 'the archive once the first browser signed in again').toEqual([]);
    await shows(notInChat(first.page));

    // What Alex writes now reaches the other browser; the earlier messages do not.
    const later = `Later ${run}`;
    await write(alexSide.page, blair.name, later);
    await chatRow(other.page, alex.name).click();
    await shows(messagesOf(other.page, alex.name).getByText(later, { exact: true }), 90_000);
    for (const text of earlier) expect(await messagesOf(other.page, alex.name).getByText(text, { exact: true }).count(), `"${text}" on the other browser`).toBe(0);
    passed = true;
  } finally {
    await leave(opened, [alex, blair], passed);
  }
});

test('a session that expires empties the chat store; signed in again, the passphrase brings the history back', { timeout: 900_000 }, async ({ browser }) => {
  await onlyOn(browser, 'desktop');
  const [alex, blair] = await twoPeople();
  const opened: { browser: Browser; page: Page }[] = [];
  let passed = false;
  try {
    const { first, earlier } = await exchanged(alex, blair, opened);

    await sessionsExpire(blair);
    await first.page.goto(`${stack.url}/auth`);
    await shows(first.page.getByLabel('Email', { exact: true }), 60_000);
    await expect.poll(() => hasStore(first.page, blair), { timeout: 30_000 }).toBe(false);

    await signInAgain(first.page, blair);
    await first.page.goto(`${stack.url}/chat`);
    await shows(notInChat(first.page), 90_000);
    await first.page.getByLabel('Chat passphrase', { exact: true }).fill(PASSPHRASE);
    await first.page.getByRole('button', { name: 'Let this device in', exact: true }).click();
    await chatRow(first.page, alex.name).click({ timeout: 90_000 });
    for (const text of earlier) await shows(messagesOf(first.page, alex.name).getByText(text, { exact: true }), 90_000);
    passed = true;
  } finally {
    await leave(opened, [alex, blair], passed);
  }
});
