// Sharing to UniHub from another app (Share.kt, MainActivity, src/pages/SharePage.tsx):
// text and a link open a new email and send nothing; a calendar file shared
// (SEND) and a contact file opened (VIEW) are offered to their imports, which
// run only after the person chooses. The app reads the other app's content://
// address with the permission the intent grants and hands it to the page in
// pieces. The shell user stands in for the other app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PACKAGE, adb, openApp, pushToDownloads, sleep } from '../support/android.mjs';

const run = Date.now().toString(36).slice(-5);
const greenmail = `http://127.0.0.1:${8184 + Number(process.env.UNIHUB_E2E_INSTANCE ?? '1')}`;

/** A synthetic file in the emulator's Downloads, as MediaStore's content:// address. */
async function downloadsFile(name, body) {
  const path = join(mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), 'share-')), name);
  writeFileSync(path, body);
  await pushToDownloads(path);
  const row = adb('shell', 'content', 'query', '--uri', 'content://media/external/file', '--projection', '_id',
    '--where', `_display_name=\\'${name}\\'`);
  const id = /_id=(\d+)/.exec(row)?.[1];
  assert.ok(id, `MediaStore lists ${name}`);
  return `content://media/external/file/${id}`;
}

/** The current page of the app, once `check` passes on it; a new page load may replace the WebView's page target. */
async function pageShows(device, what, check) {
  let last;
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const page = await (await device.webView({ pkg: PACKAGE }, { timeout: 60_000 })).page();
      await check(page);
      return page;
    } catch (error) {
      last = error;
      await sleep(2000);
    }
  }
  throw new Error(`${what}: ${last?.message}`);
}

test('shared text and a link open a new email with them and send nothing', { timeout: 600_000 }, async () => {
  const { device } = await openApp();
  try {
    const subject = `Shared ${run}`;
    const text = `Have a look ${run} https://example.org/${run}`;
    adb('shell', `am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.SUBJECT '${subject}' --es android.intent.extra.TEXT '${text}' ${PACKAGE}`);
    await pageShows(device, 'the composer did not show the shared text', async page => {
      const dialog = page.getByRole('dialog').filter({ has: page.getByLabel('Subject') });
      await dialog.waitFor({ timeout: 10_000 });
      assert.equal(await dialog.locator('input').and(dialog.getByLabel('Subject')).first().inputValue(), subject);
      assert.match(await dialog.innerText(), new RegExp(`Have a look ${run} https://example\\.org/${run}`));
    });
    await sleep(5000);
    const response = await fetch(`${greenmail}/api/user/${encodeURIComponent('admin@mail.test')}/messages`);
    const messages = response.ok ? await response.json() : [];
    assert.equal(messages.filter(message => message.subject === subject).length, 0, 'nothing was sent');
  } finally {
    await device.close();
  }
});

test('two shares right after one another, into a starting and into an open app, are both in the new email', { timeout: 600_000 }, async () => {
  // Signed in; the starting app then takes the shares before anything of the test is attached to it.
  let { device } = await openApp();
  await device.close();
  const share = words => adb('shell', `am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT '${words}' ${PACKAGE}`);
  try {
    for (const state of ['starting', 'open']) {
      if (state === 'starting') {
        adb('shell', 'am', 'force-stop', PACKAGE);
        adb('shell', 'am', 'start', '-n', `${PACKAGE}/.MainActivity`);
      }
      share(`First ${state} ${run}`);
      share(`Second ${state} ${run}`);
      if (state === 'starting') ({ device } = await openApp({ restart: false }));
      await pageShows(device, `the composer did not show both shares (${state})`, async page => {
        const dialog = page.getByRole('dialog').filter({ has: page.getByLabel('Subject') });
        await dialog.waitFor({ timeout: 10_000 });
        assert.match(await dialog.innerText(), new RegExp(`First ${state} ${run}\\s+Second ${state} ${run}`));
      });
    }
  } finally {
    await device.close();
  }
});

test('a share whose new email was closed does not come back with the next one', { timeout: 600_000 }, async () => {
  const { device, page: opened } = await openApp();
  const share = words => adb('shell', `am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT '${words}' ${PACKAGE}`);
  const composer = page => page.getByRole('dialog').filter({ has: page.getByLabel('Subject') });
  try {
    share(`Unwanted ${run}`);
    // Closed within the seconds in which a next share still joins: attaching to the page anew takes longer.
    const page = await composer(opened).getByText(`Unwanted ${run}`).waitFor({ timeout: 60_000 }).then(() => opened, () =>
      pageShows(device, 'the composer did not show the shared text', current => composer(current).getByText(`Unwanted ${run}`).waitFor({ timeout: 10_000 })));
    await composer(page).getByRole('button', { name: 'Close' }).click();
    // What was shared counts as written: closing asks, unless the draft was saved by itself meanwhile.
    await page.getByRole('alertdialog').getByRole('button', { name: 'Discard' }).click({ timeout: 5_000 }).catch(() => {});
    await composer(page).waitFor({ state: 'hidden', timeout: 30_000 });
    share(`Wanted ${run}`);
    await pageShows(device, 'the composer did not show the next share', async current => {
      await composer(current).getByText(`Wanted ${run}`).waitFor({ timeout: 10_000 });
      assert.doesNotMatch(await composer(current).innerText(), new RegExp(`Unwanted ${run}`));
    });
  } finally {
    await device.close();
  }
});

test('a shared calendar file and an opened contact file go to their imports once chosen', { timeout: 900_000 }, async () => {
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//UniHub e2e//EN', `X-WR-CALNAME:Phone ${run}`, 'BEGIN:VEVENT', `UID:phone-${run}@example.org`,
    'DTSTAMP:20270110T090000Z', 'DTSTART:20270116T100000Z', 'DTEND:20270116T110000Z', `SUMMARY:Phone event ${run}`, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
  const vcf = ['BEGIN:VCARD', 'VERSION:3.0', `N:Phone;Robin ${run};;;`, `FN:Robin ${run} Phone`, 'TEL:+1 202 555 0117', 'END:VCARD', ''].join('\r\n');
  const calendar = await downloadsFile(`invite-${run}.ics`, ics);
  const contact = await downloadsFile(`robin-${run}.vcf`, vcf);
  const { device } = await openApp();
  try {
    // As a share sheet hands it over: the address with a read grant for UniHub.
    adb('shell', `am start -a android.intent.action.SEND -t text/calendar -d ${calendar} --eu android.intent.extra.STREAM ${calendar} --grant-read-uri-permission ${PACKAGE}`);
    let page = await pageShows(device, 'the calendar file was not offered', async current => {
      await current.getByRole('button', { name: 'Add to Calendar' }).waitFor({ timeout: 10_000 });
    });
    await page.getByRole('button', { name: 'Add to Calendar' }).click();
    await page.getByText(`Imported 1 into Phone ${run}`, { exact: true }).waitFor({ timeout: 60_000 });

    // As the Files app opens a contact file with UniHub.
    adb('shell', `am start -a android.intent.action.VIEW -t text/x-vcard -d ${contact} --grant-read-uri-permission ${PACKAGE}`);
    page = await pageShows(device, 'the contact file was not offered', async current => {
      await current.getByRole('button', { name: 'Add to Contacts' }).waitFor({ timeout: 10_000 });
    });
    await page.getByRole('button', { name: 'Add to Contacts' }).click();
    const dialog = page.getByRole('dialog', { name: 'Import contacts' });
    await dialog.getByRole('button', { name: 'Import 1 contact' }).click({ timeout: 60_000 });
    await dialog.getByText('Added', { exact: true }).waitFor({ timeout: 120_000 });
  } finally {
    await device.close();
  }
});
