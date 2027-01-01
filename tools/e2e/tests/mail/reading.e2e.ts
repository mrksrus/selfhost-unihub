import http from 'node:http';
import zlib from 'node:zlib';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { outside, people, runId, stack } from '../support/env.ts';
import { createProviderFolder, createProviderMailbox, deleteProviderFolder, deliveredWithSubject, moveProviderMessage, providerFlags, receive, sendMail, setProviderFlags, waitForDelivery, waitForProviderFlag } from '../support/mail.ts';
import { addMailAccount, emailsWithSubject, ok, pageApi, setSettings } from '../support/api.ts';
import { dbRead } from '../support/db.ts';
import { isNarrow, onlyOn, openFolder, openMessage, syncNow, typeAtStart } from '../support/ui.ts';

const mailbox = people.admin.mailbox;

// 0-02: a message from outside reaches the inbox, opens with its text, and the reader's
// read and star controls reach the provider, as another mail program sees it.
test('[0-02] a received message opens, and read and star reach the provider', { session: 'admin', tags: ['smoke'] }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'android-app');
  const subject = `Reading ${runId()}`;
  await sendMail({ from: `Sam Sender <${outside.sam}>`, to: [mailbox], subject, text: `Body of ${subject}.` });
  await app.open('/mail');
  await openMessage(screen, subject, mailbox);
  await expect(screen.getByText(`Body of ${subject}.`).first()).toBeVisible();

  // Opening marks it read, here and at the provider.
  await expect(screen.getByRole('button', 'Mark unread')).toBeVisible();
  expect((await waitForProviderFlag(mailbox, subject, '\\Seen', true))?.has('\\Seen'), 'read at the provider').toBe(true);

  await screen.getByRole('button', 'Mark unread').tap();
  await expect(screen.getByRole('button', 'Mark read')).toBeVisible();
  expect((await waitForProviderFlag(mailbox, subject, '\\Seen', false))?.has('\\Seen'), 'unread at the provider').toBe(false);
  // The reader keeps the explicit choice instead of marking it read again.
  await expect(screen.getByRole('button', 'Mark read')).toBeVisible({ timeout: 5_000 });

  await screen.getByRole('button', 'Star message').tap();
  await expect(screen.getByRole('button', 'Unstar message')).toBeVisible();
  expect((await waitForProviderFlag(mailbox, subject, '\\Flagged', true))?.has('\\Flagged'), 'flagged at the provider').toBe(true);

  const [stored] = await emailsWithSubject(browser, 'inbox', subject);
  expect(stored).toMatchObject({ is_read: false, is_starred: true });

  // The search names the folder as Mail does, not by its stored name. On a phone the open message covers the Search button.
  if (!(await isNarrow(browser))) {
    await browser.keyboard.press('Control+K');
    await screen.getByPlaceholder('Search or go to…').fill(subject);
    await expect(screen.getByRole('option').filter({ hasText: subject })).toContainText('Sam Sender • Inbox');
  }
});

// "Mark messages as read": with Manual only, opening leaves a message unread; with On
// reply, sending a reply to it marks it read, here and at the provider.
test('a message stays unread when opened and is read once replied to, as Mark messages as read says', { session: 'admin', timeout: 180_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const subject = `Read on reply ${runId()}`;
  await sendMail({ from: `Sam Sender <${outside.sam}>`, to: [mailbox], subject, text: `Body of ${subject}.` });
  await app.open('/mail');
  await setSettings(browser, { mail_mark_read: 'manual' });
  try {
    await app.open('/mail');
    await openMessage(screen, subject, mailbox);
    await expect(screen.getByText(`Body of ${subject}.`).first()).toBeVisible();
    await expect(screen.getByRole('button', 'Mark read')).toBeVisible();
    expect((await emailsWithSubject(browser, 'inbox', subject))[0]?.is_read, 'unread after opening').toBe(false);

    await setSettings(browser, { mail_mark_read: 'reply' });
    await app.open('/mail');
    await openMessage(screen, subject, mailbox);
    await expect(screen.getByRole('button', 'Mark read')).toBeVisible();
    await screen.getByRole('button', 'Reply', { visible: true }).first().tap();
    await typeAtStart(screen, 'Answered, so it counts as read.');
    await screen.getByRole('button', 'Send', { visible: true }).tap();
    await receive(outside.sam, `Re: ${subject}`);
    expect((await waitForProviderFlag(mailbox, subject, '\\Seen', true))?.has('\\Seen'), 'read at the provider').toBe(true);
    expect((await emailsWithSubject(browser, 'inbox', subject))[0]?.is_read, 'read after the reply').toBe(true);
  } finally {
    await setSettings(browser, { mail_mark_read: 'open' });
  }
});

// A real picture the browser can draw: width x height grey pixels.
function png(width: number, height: number) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const frame = Buffer.alloc(8 + data.length + 4);
    frame.writeUInt32BE(data.length, 0);
    body.copy(frame, 4);
    frame.writeUInt32BE(zlib.crc32(body), 8 + data.length);
    return frame;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = 2;
  const rows = Buffer.alloc((width * 3 + 1) * height, 0x80);
  for (let y = 0; y < height; y++) rows[y * (width * 3 + 1)] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

// Remote images come through UniHub: the reader's browser asks only UniHub, the
// sender's server hears only UniHub's server, a 1 x 1 pixel is not loaded, and
// with Remote images set to Block nothing is asked for.
test('remote images load through UniHub, a 1 x 1 pixel is not loaded, and Block loads none', { session: 'blair' }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const requests: { path: string; agent: string | undefined; fetchMode: string | undefined }[] = [];
  const pixel = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  const server = http.createServer((req, res) => {
    requests.push({ path: req.url!, agent: req.headers['user-agent'], fetchMode: req.headers['sec-fetch-mode'] as string | undefined });
    if (req.url!.startsWith('/team.png')) { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(png(40, 30)); }
    else if (req.url!.startsWith('/dot.gif')) { res.writeHead(200, { 'Content-Type': 'image/gif' }); res.end(pixel); }
    else { res.writeHead(404); res.end(); }
  });
  // The made-up provider's address, which the stack lets UniHub fetch images from.
  await new Promise<void>(resolve => server.listen(0, stack.providerHost, resolve));
  const origin = `http://${stack.providerHost}:${(server.address() as import('node:net').AddressInfo).port}`;
  const settings = (values: Record<string, string>) => pageApi(browser, 'PUT', '/api/settings/values', { values });
  const frameSources = () => browser.evaluate(() => {
    const doc = new DOMParser().parseFromString(document.querySelector('iframe[title^="email-"]')?.getAttribute('srcdoc') || '', 'text/html');
    return Array.from(doc.querySelectorAll('img'), image => image.getAttribute('src') || '');
  }) as Promise<string[]>;
  try {
    await app.open('/mail');
    ok(await settings({ reading_format: 'original', mail_remote_images: 'except_trackers' }), 'open messages in their original appearance, images except trackers');
    const subject = `Pictures ${runId()}`;
    await sendMail({ from: `Sam Sender <${outside.sam}>`, to: [people.blair.mailbox], subject, text: `Pictures of ${subject}.`,
      html: `<p>Pictures of ${subject}.</p><img src="${origin}/team.png?m=${subject.replace(/\s/g, '')}" alt="Team photo"><img src="${origin}/dot.gif" alt="">` });
    await app.open('/mail');
    await openMessage(screen, subject, people.blair.mailbox);
    await expect(screen.getByText(/Remote images are loaded through UniHub for this email/)).toBeVisible();

    // The frame names only UniHub's address; the sender's server is never in it.
    await expect.poll(async () => (await frameSources()).length, { message: 'the frame has both images', timeout: 30_000 }).toBe(2);
    const sources = await frameSources();
    const unihub = await browser.evaluate(() => location.origin) as string;
    for (const source of sources) expect(source.startsWith(`${unihub}/api/mail/remote-image?ticket=`), source).toBe(true);
    // UniHub's server fetched both, the browser neither: no browser fetch headers, UniHub's own agent.
    await expect.poll(() => requests.map(item => item.path.split('?')[0]).sort(), { message: 'UniHub fetched both images', timeout: 30_000 }).toEqual(['/dot.gif', '/team.png']);
    expect(requests.every(item => item.agent === 'Mozilla/5.0' && item.fetchMode === undefined), JSON.stringify(requests)).toBe(true);
    // The picture is served; the 1 x 1 pixel is refused once its size is known.
    const answers = await browser.evaluate(async (urls: string[]) => Promise.all(urls.map(async url => {
      const response = await fetch(url, { credentials: 'omit' });
      return { status: response.status, type: response.headers.get('content-type') };
    })), sources) as { status: number; type: string | null }[];
    expect(answers).toEqual([{ status: 200, type: 'image/png' }, { status: 422, type: 'application/json' }]);

    // Block: the message opens with its images blocked and nothing is fetched.
    ok(await settings({ mail_remote_images: 'blocked' }), 'remote images blocked');
    const before = requests.length;
    await app.open('/mail');
    await openMessage(screen, subject, people.blair.mailbox);
    await expect(screen.getByText(/Remote images are blocked for this email/)).toBeVisible();
    await expect(screen.getByRole('button', 'Load remote images')).toBeVisible();
    expect((await frameSources()).filter(source => source.includes('remote-image') || source.includes(stack.providerHost))).toEqual([]);
    expect(requests.length).toBe(before);
  } finally {
    ok(await settings({ reading_format: 'theme', mail_remote_images: 'except_trackers' }), 'settings back to their defaults');
    await new Promise(resolve => server.close(resolve));
  }
});

// A message with very many lines opens in the dark reading view and in its original appearance.
test('a message of very many lines opens in either reading format', { session: 'blair' }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const subject = `Long ${runId()}`;
  const lines = 'line<br>'.repeat(120_000);
  await sendMail({ from: `Sam Sender <${outside.sam}>`, to: [people.blair.mailbox], subject,
    html: `<p>Start of ${subject}.</p><table><tr><td><div>${lines}</div></td></tr></table><x-wrap>${lines}</x-wrap>` });
  await app.open('/mail');
  await openMessage(screen, subject, people.blair.mailbox);
  await expect(screen.getByText(new RegExp(`Start of ${subject}\\.`)).first()).toBeVisible({ timeout: 30_000 });
  await screen.getByRole('button', 'Original email appearance').tap();
  await expect.poll(() => browser.evaluate(() => document.querySelector('iframe[title^="email-"]')?.getAttribute('srcdoc')?.includes('line<br>line') ?? false),
    { message: 'the original appearance holds the lines', timeout: 30_000 }).toBe(true);
});

// B-35: a Download account takes read and star from the provider once, at import.
// After that what the person set in UniHub stays, also when another mail program
// changes the message at the provider and a later sweep (here the history sweep
// that follows every import) observes it. The list does not show when that sweep
// has run, so the test waits on the account's own engine state: the history
// checkpoint past both messages and the provider flags it recorded there.
test('[B-35 R3] a Download account keeps read and star set in UniHub when another mail program changes them, and deletes from its Trash only here', { session: 'alex', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'phone');
  const id = runId();
  const mailbox = `download-${id}@mail.test`;
  const readHere = `Read here ${id}`, starredHere = `Starred here ${id}`;
  await createProviderMailbox(mailbox);
  await app.open('/mail');
  const account = await addMailAccount(browser, mailbox, mailbox, { syncMode: 'download' });
  try {
    expect(account.sync_mode).toBe('download');
    const inbox = async () => (await dbRead<{ recent: number | null; history: number | null; busy: number }>(`SELECT
        (SELECT c.covered_through FROM mail_engine_cursors c WHERE c.mailbox_id = m.id AND c.uidvalidity = m.uidvalidity AND c.stream = 'recent') AS recent,
        (SELECT c.covered_through FROM mail_engine_cursors c WHERE c.mailbox_id = m.id AND c.uidvalidity = m.uidvalidity AND c.stream = 'history') AS history,
        (SELECT COUNT(*) FROM mail_engine_jobs j WHERE j.mail_account_id = m.mail_account_id AND j.state IN ('queued','running')) AS busy
      FROM mail_remote_mailboxes m WHERE m.mail_account_id = ? AND m.remote_name = 'INBOX'`, [account.id]))[0];
    const messages = async () => Object.fromEntries((await dbRead<{ subject: string; remote_uid: number; observed_flags: string | string[] | null }>(
      `SELECT e.subject, e.remote_uid, o.observed_flags FROM emails e JOIN mail_remote_occurrences o ON o.email_id = e.id AND o.user_id = e.user_id
       WHERE e.mail_account_id = ?`, [account.id])).map((row) => [row.subject, { uid: Number(row.remote_uid),
      provider: (typeof row.observed_flags === 'string' ? JSON.parse(row.observed_flags) : row.observed_flags ?? []) as string[] }]));
    const stored = async (subject: string) => {
      const [email] = await emailsWithSubject(browser, 'inbox', subject);
      return email && { read: email.is_read, starred: email.is_starred };
    };

    // The account's first pass over its empty INBOX is done, so the mail below arrives
    // as new mail: imported by the recent stream, not yet revisited by history.
    await expect.poll(async () => { const box = await inbox(); return !!box && box.recent !== null && Number(box.busy) === 0; },
      { message: 'first pass of the new account finished', timeout: 90_000, interval: 2_000 }).toBe(true);
    for (const subject of [readHere, starredHere]) {
      await sendMail({ from: `Sam Sender <${outside.sam}>`, to: [mailbox], subject, text: `Body of ${subject}.` });
      await waitForDelivery(mailbox, subject);
    }
    // No manual sync here: that would run the history sweep before the person's change.
    await expect.poll(async () => [await stored(readHere), await stored(starredHere)],
      { message: 'imported unread and not starred', timeout: 120_000, interval: 2_000 })
      .toEqual([{ read: false, starred: false }, { read: false, starred: false }]);

    // The person marks one read and stars the other, in the list.
    await app.open('/mail');
    const readRow = screen.getByRole('listitem').filter({ hasText: readHere });
    const starRow = screen.getByRole('listitem').filter({ hasText: starredHere });
    await readRow.getByRole('button', `Select ${readHere}`).tap();
    await screen.getByRole('button', 'Mark selected as read', { visible: true }).tap();
    await starRow.getByRole('button', `Star ${starredHere}`).tap();
    await expect(starRow.getByRole('button', `Unstar ${starredHere}`)).toBeVisible();
    await expect.poll(async () => [await stored(readHere), await stored(starredHere)], { message: 'saved in UniHub', timeout: 30_000 })
      .toEqual([{ read: true, starred: false }, { read: false, starred: true }]);
    const uids = Object.values(await messages()).map((message) => message.uid);
    expect(uids).toHaveLength(2);
    expect(Number((await inbox()).history ?? 0), 'the history sweep has not reached the messages yet').toBeLessThan(Math.max(...uids));

    // Another mail program changes both at the provider: the read one is now unread
    // and flagged there, the starred one read and not flagged.
    await setProviderFlags(mailbox, readHere, ['\\Flagged']);
    await setProviderFlags(mailbox, starredHere, ['\\Seen']);
    expect([...await providerFlags(mailbox, readHere) ?? []]).toEqual(['\\Flagged']);
    expect([...await providerFlags(mailbox, starredHere) ?? []]).toEqual(['\\Seen']);

    // Sync now; the sweep has seen the change once its checkpoint covers both
    // messages and it recorded the provider's new flags on them.
    await syncNow(screen, mailbox);
    await expect.poll(async () => {
      const box = await inbox(), seen = await messages();
      return Number(box.history ?? 0) >= Math.max(...uids) && seen[readHere]?.provider.includes('\\Flagged') && seen[starredHere]?.provider.includes('\\Seen');
    }, { message: 'the history sweep observed the provider\'s change', timeout: 120_000, interval: 2_000 }).toBe(true);

    // UniHub keeps the person's choices.
    await app.open('/mail');
    await expect(readRow.getByRole('button', `Star ${readHere}`)).toBeVisible();
    await expect(readRow.getByText('(unread)')).toHaveCount(0);
    await expect(starRow.getByRole('button', `Unstar ${starredHere}`)).toBeVisible();
    await expect(starRow.getByText('(unread)')).toHaveCount(1);
    expect([await stored(readHere), await stored(starredHere)]).toEqual([{ read: true, starred: false }, { read: false, starred: true }]);

    // R3: in UniHub's Trash, Delete for good asks first and removes UniHub's copy only.
    await readRow.getByRole('button', `Select ${readHere}`).tap();
    await screen.getByRole('button', 'Delete selected', { visible: true }).tap();
    await expect.poll(async () => (await emailsWithSubject(browser, 'trash', readHere)).length, { message: 'moved to Trash', timeout: 30_000 }).toBe(1);
    await openFolder(app, screen, browser, 'Trash');
    const trashRow = screen.getByRole('listitem').filter({ hasText: readHere });
    await trashRow.getByRole('button', `Select ${readHere}`).tap();
    await screen.getByRole('button', 'Delete selected for good', { visible: true }).tap();
    await screen.getByRole('alertdialog', 'Delete this message for good?').getByRole('button', 'Delete for good').tap();
    await expect(trashRow).toHaveCount(0);
    expect(await emailsWithSubject(browser, 'trash', readHere)).toEqual([]);
    expect(await deliveredWithSubject(mailbox, readHere), 'the provider keeps its copy').toHaveLength(1);
  } finally {
    ok(await pageApi(browser, 'DELETE', `/api/mail/accounts/${account.id}?purge=true&disconnect=true&confirm_purge=${encodeURIComponent(mailbox)}`), 'remove the added account');
  }
});

// B-14: a message another mail program moves out of the inbox leaves UniHub's
// inbox within seconds of the server's IDLE notice, also right after a sweep,
// when the 15-minute presence throttle would otherwise hold it there.
test('[B-14] a message another mail program moves away leaves the inbox within seconds', { session: 'alex', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const id = runId();
  const mailbox = people.alex.mailbox, subject = `Moved away ${id}`, folder = `Elsewhere-${id}`;
  await createProviderFolder(mailbox, folder);
  try {
    await sendMail({ from: `Sam Sender <${outside.sam}>`, to: [mailbox], subject, text: `Body of ${subject}.` });
    await waitForDelivery(mailbox, subject);
    await app.open('/mail');
    await syncNow(screen, mailbox);
    await expect(screen.getByRole('listitem').filter({ hasText: subject })).toBeVisible({ timeout: 120_000 });
    // The INBOX presence sweep has just finished, so its throttle is on.
    const sweptRecently = async () => (await dbRead<{ swept: number; busy: number }>(`SELECT
        (SELECT COUNT(*) FROM mail_engine_cursors c WHERE c.mailbox_id = m.id AND c.uidvalidity = m.uidvalidity AND c.stream = 'presence'
          AND c.covered_through > 0 AND c.covered_through >= CAST(JSON_UNQUOTE(JSON_EXTRACT(c.coverage_json, '$.upper')) AS UNSIGNED)
          AND c.last_covered_at >= UTC_TIMESTAMP() - INTERVAL 10 MINUTE) AS swept,
        (SELECT COUNT(*) FROM mail_engine_jobs j WHERE j.mail_account_id = m.mail_account_id AND j.state IN ('queued','running')) AS busy
      FROM mail_remote_mailboxes m JOIN mail_accounts a ON a.id = m.mail_account_id
      WHERE a.email_address = ? AND m.remote_name = 'INBOX' AND m.state = 'active'`, [mailbox]))[0];
    await expect.poll(async () => { const box = await sweptRecently(); return Number(box?.swept) === 1 && Number(box?.busy) === 0; },
      { message: 'the INBOX presence sweep finished', timeout: 120_000, interval: 2_000 }).toBe(true);

    await moveProviderMessage(mailbox, subject, folder);
    const moved = Date.now();
    await expect.poll(async () => (await emailsWithSubject(browser, 'inbox', subject)).length,
      { message: 'gone from the inbox', timeout: 60_000, interval: 500 }).toBe(0);
    console.log(`[B-14] the moved message left the inbox after ${((Date.now() - moved) / 1000).toFixed(1)} s`);
    await expect(screen.getByRole('listitem').filter({ hasText: subject })).toHaveCount(0, { timeout: 15_000 });
  } finally {
    await deleteProviderFolder(mailbox, folder).catch(() => undefined);
  }
});
