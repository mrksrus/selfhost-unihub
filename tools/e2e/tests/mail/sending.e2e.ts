import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { afterEach, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { outside, people, restartApi, runId, stack } from '../support/env.ts';
import { deliveredWithSubject, receive, sendMail, waitForDelivery } from '../support/mail.ts';
import { emailsWithSubject } from '../support/api.ts';
import { composeDialog, isNarrow, messageBody, onlyOn, openCompose, openMessage, recipientChips, removeAttachment, showSenderRows, typeAtStart } from '../support/ui.ts';

const sendRequest = /\/api\/mail\/(send|drafts\/[^/]+\/send)$/;
type App = { open: (path?: string) => Promise<unknown> };

async function compose(app: App, screen: Parameters<typeof openCompose>[0], subject: string) {
  await app.open('/mail');
  await openCompose(screen, people.admin.mailbox);
  await screen.getByLabel('To').fill(outside.sam);
  await screen.getByLabel('Subject').fill(subject);
  await typeAtStart(screen, 'Sent on a slow path.');
}

// 23-15 (B-02/B-03) and B-28: a saved draft is sent on a slow connection (the request
// takes 10 s to reach the server). While it is on its way the composer shows
// "Sending..." and does not offer Send again; no "Attachment error" appears; the
// message arrives once.
test('[23-15 B-28] a draft sent on a slow connection shows Sending… and arrives once', { session: 'admin', tags: ['smoke'] }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'android-app');
  const subject = `Slow send ${runId()}`;
  const keys: string[] = [];
  await browser.route(sendRequest, async (route) => {
    keys.push(String(route.request.headers['idempotency-key']));
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    await route.fallback();
  });
  await compose(app, screen, subject);
  await screen.getByRole('button', 'Save draft', { visible: true }).tap();
  await expect(screen.getByText(/^Draft saved/).first()).toBeVisible();
  await screen.getByRole('button', 'Send', { visible: true }).tap();
  await expect.poll(() => keys.length, { timeout: 20_000 }).toBe(1);
  await expect(screen.getByRole('button', 'Sending...', { visible: true })).toBeDisabled();
  await expect(screen.getByText('Attachment error')).toHaveCount(0);
  await expect(composeDialog(screen)).toBeHidden({ timeout: 30_000 });
  await receive(outside.sam, subject);
  expect(new Set(keys).size, 'one send, retried under one key at most').toBe(1);
  // A late duplicate would arrive within a few seconds of the first.
  await waitForDelivery(outside.sam, subject, { count: 2, timeout: 10_000 });
  expect((await deliveredWithSubject(outside.sam, subject)).length, 'delivered exactly once').toBe(1);
});

// The connection breaks after the message went out: the app asks what became of it, says that it was sent, and sends nothing more.
test('a send whose answer is lost is said to be sent, and arrives once', { session: 'admin' }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'phone');
  const subject = `Lost answer ${runId()}`;
  let sends = 0;
  await browser.route(sendRequest, async (route) => {
    if (sends++ > 0) return route.fallback();
    // The same request reaches the server on its own; the app's gets no answer.
    const { url, headers } = route.request;
    await browser.evaluate(([to, sent]) => fetch(to as string, { method: 'POST', headers: sent as Record<string, string> }).then((response) => response.status), [url, { ...headers }] as const);
    await route.abort();
  });
  await app.open('/mail');
  await openCompose(screen, people.admin.mailbox);
  await screen.getByLabel('To', { exact: true }).fill(outside.sam);
  await screen.getByLabel('Subject', { exact: true }).fill(subject);
  await typeAtStart(screen, 'Sent on a broken path.');
  await screen.getByRole('button', 'Save draft', { visible: true }).tap();
  await expect(screen.getByText(/^Draft saved/).first()).toBeVisible();
  await screen.getByRole('button', 'Send', { exact: true, visible: true }).tap();
  await expect(composeDialog(screen)).toBeHidden({ timeout: 30_000 });
  await expect(screen.getByText('✓ Email sent successfully').first()).toBeVisible();
  await expect(screen.getByText('Failed to send email')).toHaveCount(0);
  await receive(outside.sam, subject);
  await waitForDelivery(outside.sam, subject, { count: 2, timeout: 5000 });
  expect((await deliveredWithSubject(outside.sam, subject)).length, 'delivered exactly once').toBe(1);
});

// Enter in a recipient field completes the address, in Subject it does nothing: with a
// recipient and a text the message is ready, and still only Send sends it.
test('Enter in To, Cc, Bcc or Subject never sends the message', { session: 'admin' }, async ({ app, screen, browser }) => {
  const target = await onlyOn(browser, 'desktop', 'phone');
  const sends: string[] = [];
  await browser.route(sendRequest, async (route) => { sends.push(route.request.url); await route.fulfill({ status: 500, json: { error: 'not wanted' } }); });
  await app.open('/mail');
  await openCompose(screen, people.admin.mailbox);
  await typeAtStart(screen, 'Not finished yet');
  const subject = screen.getByLabel('Subject', { exact: true });
  await subject.fill(`Enter ${runId()}`);
  const to = screen.getByLabel('To', { exact: true });
  await to.pressSequentially(outside.sam);
  await to.press('Enter');
  if (target === 'desktop') await expect(to).toHaveValue(`${outside.sam}, `);
  else expect(await recipientChips(screen, 'To')).toEqual([outside.sam]);
  await to.press('Enter');
  if (target === 'desktop') for (const name of ['Cc', 'Bcc']) await screen.getByRole('button', name, { visible: true }).tap();
  else await showSenderRows(screen);
  for (const name of ['Cc', 'Bcc']) {
    const field = screen.getByLabel(name, { exact: true });
    await field.pressSequentially(outside.carol);
    await field.press('Enter');
  }
  await subject.press('Enter');
  await new Promise((resolve) => setTimeout(resolve, 1000));
  await expect(composeDialog(screen)).toBeVisible();
  expect(sends).toEqual([]);
});

// A forward takes the message's files along, also one with a Content-ID, each removable, and quotes the message with
// its formatting and its own picture; the sender's remote picture stays behind.
test('a forward carries the files, the formatting and the inline picture of the message', { session: 'admin', timeout: 180_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'phone');
  const subject = `Forwarded ${runId()}`;
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await sendMail({ from: `Sam Sender <${outside.sam}>`, to: [people.admin.mailbox], subject, text: 'Plain words',
    html: '<p>The total is <b>due today</b>.</p><img alt="Logo" width="40" src="cid:logo@example.org"><img alt="Remote banner" src="http://images.example.org/open.png">',
    attachments: [{ filename: 'logo.png', content: pixel, cid: 'logo@example.org' }, { filename: 'invoice.txt', content: 'Synthetic invoice', cid: 'invoice@example.org' }, { filename: 'terms.txt', content: 'Synthetic terms' }] });
  await app.open('/mail');
  await openMessage(screen, subject, people.admin.mailbox);
  await screen.getByRole('button', 'Forward', { visible: true }).first().tap();
  const file = (name: string) => screen.getByRole('button', new RegExp(`^${name},`)).or(browser.locator('form').getByText(name, { exact: true })).first();
  await expect(file('invoice.txt')).toBeVisible();
  await expect(messageBody(screen).getByRole('img', 'Logo')).toBeVisible();
  if (await isNarrow(browser)) await removeAttachment(screen, browser, 'terms.txt');
  else await browser.locator('xpath=//form//p[normalize-space()="terms.txt"]/ancestor::div[1]/following-sibling::button[@title="Remove attachment"]').tap();
  await expect(file('terms.txt')).toHaveCount(0);
  await screen.getByLabel('To', { exact: true }).fill(outside.carol);
  await screen.getByRole('button', 'Send', { visible: true }).tap();
  const arrived = await receive(outside.carol, `Fwd: ${subject}`);
  expect(arrived.attachments.map((part) => part.filename).sort()).toEqual(['invoice.txt', 'picture-1.png']);
  expect(String(arrived.html)).toMatch(/<b>due today<\/b>/);
  expect(String(arrived.html)).toContain('Remote banner');
  expect(String(arrived.html)).not.toContain('images.example.org');
  expect(arrived.text).toContain('> The total is due today.');
});

// 23-15: the server answered that the send may have been sent (the connection to the
// mail server was lost after hand-over). "Send again" in that notice sends the open
// message once more under a new key; it arrives once and the composer closes.
test('[23-15] "Send again" after a may-have-been-sent answer sends the open message once', { session: 'admin' }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const subject = `Send again ${runId()}`;
  const keys: string[] = [];
  await browser.route(sendRequest, async (route) => {
    keys.push(String(route.request.headers['idempotency-key']));
    if (keys.length === 1) {
      await route.fulfill({ status: 409, contentType: 'application/json', json: { code: 'SEND_OUTCOME_UNKNOWN',
        error: 'The connection to the mail server was lost after the message was handed over, so it may have been sent.' } });
    } else await route.fallback();
  });
  await compose(app, screen, subject);
  await screen.getByRole('button', 'Send', { visible: true }).tap();
  await expect(screen.getByText('The email may have been sent').first()).toBeVisible();
  // B-31: the notice sits outside the modal composer and stays in the accessibility tree.
  await screen.getByRole('button', 'Send again').tap();
  await receive(outside.sam, subject, 30_000);
  expect(keys).toHaveLength(2);
  expect(keys[1], 'under a new key').not.toBe(keys[0]);
  await expect(composeDialog(screen)).toBeHidden();
  expect((await deliveredWithSubject(outside.sam, subject)).length).toBe(1);
});

// The stack's pid files hold "pid start-time".
const greenmailPid = () => readFileSync(`${stack.state}/run/greenmail.pid`, 'utf8').trim().split(/\s+/)[0];
const resumeMail = () => { try { execFileSync('kill', ['-CONT', greenmailPid()]); } catch { /* not paused */ } };
afterEach(async () => { resumeMail(); });

// 23-15 (B-02/B-03) and B-29: the API restarts (as docker stop) while it is inside the
// SMTP session of a saved draft (GreenMail paused, so the hand-over hangs). Nothing is
// delivered twice and the composer stays open. Send is refused as "Still sending" only
// while the interrupted send's key reports it in progress (about 2 minutes, not the 10
// of B-29); then it says the message may have been sent, and Send again sends it once.
test('[23-15 B-29] a send interrupted by an API restart can be sent again soon, once', { session: 'admin', tags: ['slow'], timeout: 420_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const subject = `Restart send ${runId()}`;
  await compose(app, screen, subject);
  await screen.getByRole('button', 'Save draft', { visible: true }).tap();
  await expect(screen.getByText(/^Draft saved/).first()).toBeVisible();
  execFileSync('kill', ['-STOP', greenmailPid()]);
  await screen.getByRole('button', 'Send', { visible: true }).tap();
  await expect(screen.getByRole('button', 'Sending...', { visible: true })).toBeVisible();
  await restartApi();
  resumeMail();
  const interrupted = Date.now();
  await expect(composeDialog(screen)).toBeVisible();
  expect((await deliveredWithSubject(outside.sam, subject)).length, 'nothing delivered by the interrupted send').toBe(0);

  const mayHaveBeenSent = screen.getByText('The email may have been sent').first();
  await expect.poll(async () => {
    if (await mayHaveBeenSent.isVisible()) return true;
    await screen.getByRole('button', 'Send', { visible: true }).tap({ timeout: 30_000 });
    await expect(mayHaveBeenSent.or(screen.getByText('Still sending').first())).toBeVisible({ timeout: 30_000 });
    return mayHaveBeenSent.isVisible();
  }, { timeout: 200_000, intervals: [15_000] }).toBe(true);
  expect(Date.now() - interrupted, 'released within the key\'s window, not the 10-minute stale limit').toBeLessThan(240_000);
  expect((await deliveredWithSubject(outside.sam, subject)).length, 'the same key sent nothing').toBe(0);
  await screen.getByRole('button', 'Send again').tap();
  await receive(outside.sam, subject, 60_000);
  await expect(composeDialog(screen)).toBeHidden();
  await waitForDelivery(outside.sam, subject, { count: 2, timeout: 10_000 });
  expect((await deliveredWithSubject(outside.sam, subject)).length, 'delivered exactly once').toBe(1);
  expect(await emailsWithSubject(browser, 'sent', subject), 'one copy in Sent').toHaveLength(1);
});
