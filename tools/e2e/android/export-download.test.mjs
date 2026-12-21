// F9 in the app: an export (Settings › Export my data) downloads through
// Android's download manager by an export-archive ticket, without the session
// cookie: the download manager is another app. The stack's nginx log
// (tools/e2e/stack.sh) shows each ticket request and whether a Cookie header
// came. An address needing the session, also the backup download of a page
// from before 0.42, is refused and never fetched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { adb, answerSlowDialogs, deviceScreenshot, openApp, sleep, stackState, ticketLog, ticketOf } from '../support/android.mjs';

const evidence = process.env.UNIHUB_E2E_EVIDENCE ?? `${process.env.TMPDIR ?? '/tmp'}`;

/** The page's own API calls, with its session and CSRF token. */
function api(page, method, path, body) {
  return page.evaluate(async ([method, path, body]) => {
    const { csrfToken } = await (await fetch('/api/auth/me')).json();
    const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }, [method, path, body]);
}

/** What the page's download does in the app (downloadFromServer in src/lib/platform.ts). */
const download = (page, url, name) => page.evaluate(([url, name]) => window.UniHubAndroid.postMessage(JSON.stringify({ type: 'download', url: new URL(url, location.href).href, name })), [url, name]);

const listDownloads = () => adb('shell', 'ls', '/sdcard/Download/').split('\n').map(line => line.trim()).filter(Boolean);

test('[42-E2] an export downloads in the app through its ticket, without the session cookie; an address needing the session is refused', { timeout: 900_000 }, async () => {
  let { device, page } = await openApp();
  // The WebView may replace its page target (a reload) while the case runs:
  // a step that finds it gone takes the current signed-in page and runs again.
  const onPage = async step => {
    for (let attempt = 0; ; attempt++) {
      try { return await step(page); } catch (error) {
        if (attempt >= 4 || !/has been closed/.test(String(error?.message))) throw error;
        await device.close().catch(() => {});
        ({ device, page } = await openApp({ restart: false }));
      }
    }
  };
  const saved = [];
  try {
    // A ready export whose password was shown, as Settings › Export my data leaves it.
    const created = await onPage(current => api(current, 'POST', '/api/export/jobs', { sections: ['contacts'] }));
    assert.equal(created.status, 202, JSON.stringify(created.body));
    const id = created.body.job.id;
    let job = created.body.job;
    for (let attempt = 0; job.status !== 'ready' && attempt < 120; attempt++) {
      await sleep(1000);
      job = (await onPage(current => api(current, 'GET', `/api/export/jobs/${id}`))).body.job;
    }
    assert.equal(job.status, 'ready');
    assert.equal((await onPage(current => api(current, 'POST', `/api/export/jobs/${id}/password`))).status, 200);

    const sessionPath = `/api/backup/jobs/${id}/download`;
    const otherPath = `/api/export/jobs/${id}`;
    const before = listDownloads();
    const accessBefore = readFileSync(`${stackState()}/log/nginx-access.log`, 'utf8').length;
    // Addresses needing the session are refused, an older page's backup download included.
    await onPage(current => download(current, otherPath, `refused-${id}.zip`));
    await onPage(current => download(current, sessionPath, `refused-session-${id}.zip`));

    const ticket = await onPage(current => api(current, 'POST', '/api/files/tickets', { kind: 'export-archive', id }));
    assert.equal(ticket.status, 200, JSON.stringify(ticket.body));
    const prefix = ticketOf(ticket.body.url);
    await onPage(current => download(current, ticket.body.url, ticket.body.filename));

    // The download manager fetches the ticket alone: no Cookie header, the whole archive.
    let requests = [];
    for (let attempt = 0; attempt < 120 && !requests.some(request => request.status === 200 || request.status === 206); attempt++) {
      await sleep(1000);
      requests = ticketLog().filter(request => request.ticket === prefix);
    }
    console.log(`ticket requests: ${JSON.stringify(requests)}`);
    assert.ok(requests.length > 0, 'the download manager used the ticket');
    assert.ok(requests.every(request => request.cookie === 'absent'), 'no request carried the session cookie');
    assert.ok(requests.every(request => request.status === 200 || request.status === 206), 'every request got the archive');

    let file = null;
    for (let attempt = 0; attempt < 120 && !file; attempt++) {
      await answerSlowDialogs();
      file = listDownloads().find(name => !before.includes(name) && !name.startsWith('.pending') && name.startsWith(ticket.body.filename.replace(/\.[^.]+$/, ''))) ?? null;
      if (!file) await sleep(1000);
    }
    assert.ok(file, `the archive is in Downloads (${listDownloads().join(', ')})`);
    saved.push(file);
    let size = 0;
    for (let attempt = 0; attempt < 60 && size !== job.file_size; attempt++) {
      size = Number(adb('shell', 'stat', '-c', '%s', `'/sdcard/Download/${file}'`).trim());
      if (size !== job.file_size) await sleep(1000);
    }
    assert.equal(size, job.file_size, 'the whole archive arrived');
    deviceScreenshot(`${evidence}/android-export-download.png`);
    assert.equal((await onPage(current => api(current, 'DELETE', `/api/export/jobs/${id}`))).status, 200);

    const access = readFileSync(`${stackState()}/log/nginx-access.log`, 'utf8').slice(accessBefore).split('\n');
    for (const path of [sessionPath, otherPath]) assert.ok(!access.some(line => line.includes(`"GET ${path} `)), `the app did not fetch ${path}`);
    assert.ok(!listDownloads().some(name => name.startsWith('refused-')), 'nothing was saved for them');
  } finally {
    for (const name of saved) adb('shell', 'rm', '-f', `'/sdcard/Download/${name}'`);
    await device.close();
  }
});
