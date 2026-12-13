import { readFileSync } from 'node:fs';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { chromium, type Page, type Request } from 'playwright-core';
import { androidBrowserUserAgent } from '../../e2e.config.ts';
import { outside, runId, stack } from '../support/env.ts';
import { addMailAccount, emailsWithSubject, ok, pageApi } from '../support/api.ts';
import { createProviderMailbox, receive, sendMail } from '../support/mail.ts';
import { createContact } from '../support/contacts.ts';
import { onlyOn } from '../support/ui.ts';
import { chatBrowser, chatWithHook, choosePassphrase, cookiesOf, leave, shows, startChat, twoPeople, write } from '../chat/chat-helpers.ts';

// The start budget: what a warm start of each page asks the server and how long
// it blocks a phone's CPU. The limits are in start-budget.json; README "Start budget".

interface Limits { beforeFirstScreen: number; answersBeforeList: number; requests10s: number; bytes10s: number; blockedFirstScreenMs: number; blocked10sMs: number }
const budget = JSON.parse(readFileSync(new URL('../../start-budget.json', import.meta.url), 'utf8')) as Record<string, Limits>;
const WINDOW = 10_000;
// A runner blocks for a few ms where a phone blocks for hundreds, so the margin is at least one long task's 50 ms.
const blockedLimit = (ms: number) => Math.max(ms * 1.5, ms + 50);

// Notes from the document's first moment, for the reload: long tasks, the moment the
// page's list shows (the first frame in which an element with the marker text is visible) and
// whether a service worker controls the page.
function probe() {
  const marker = sessionStorage.getItem('startBudgetMarker');
  if (!marker) return;
  const w = window as unknown as { __budget: { longTasks: [number, number][]; firstScreen: number | null; controlled: boolean } };
  w.__budget = { longTasks: [], firstScreen: null, controlled: !!navigator.serviceWorker?.controller };
  new PerformanceObserver((list) => { for (const e of list.getEntries()) w.__budget.longTasks.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true });
  let pending = false;
  const observer = new MutationObserver(() => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      const found = document.evaluate(`//*[text()[contains(., "${marker}")]]`, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      if (!Array.from({ length: found.snapshotLength }, (_, i) => found.snapshotItem(i) as Element).some((element) => element.checkVisibility())) return;
      w.__budget.firstScreen = performance.now();
      observer.disconnect();
    });
  });
  observer.observe(document, { subtree: true, childList: true, characterData: true });
}

// The live stream stays open for the whole visit; it is not part of a start. A mail sync
// the server starts on its own schedule is polled every few seconds while it runs (30 s
// otherwise), so its status counts once.
const SYNC_STATUS = '/api/mail/sync/status';
function counted<T extends { url: string }>(entries: T[]) {
  return entries.filter((entry, index) => {
    const path = new URL(entry.url).pathname;
    if (!path.startsWith('/api/') || path === '/api/events') return false;
    return path !== SYNC_STATUS || entries.findIndex((other) => new URL(other.url).pathname === SYNC_STATUS) === index;
  });
}
const sentAt = (request: Request, seen: number) => { const start = request.timing().startTime; return start > 0 ? start : seen; };

async function measure(page: Page, path: string, marker: string, list: RegExp) {
  await page.goto(`${stack.url}${path}`);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 60_000 }).toBe(true);
  await shows(page.getByText(marker).filter({ visible: true }).first(), 60_000);
  await page.evaluate((text) => sessionStorage.setItem('startBudgetMarker', text), marker);
  // A running mail sync is polled every few seconds; a start is measured without one.
  await expect.poll(async () => ok(await pageApi<{ accounts: { state: string }[] }>(page, 'GET', '/api/mail/sync/status'), 'sync status').accounts
    .some(({ state }) => state === 'queued' || state === 'running'), { timeout: 120_000 }).toBe(false);
  await page.waitForTimeout(3_000);

  const sent: { url: string; at: number; request: Request }[] = [];
  const onRequest = (request: Request) => { sent.push({ url: request.url(), at: Date.now(), request }); };
  page.on('request', onRequest);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  try {
    await page.reload({ waitUntil: 'commit' });
    // The whole window is always waited out, so a start that has not asked yet cannot pass.
    await expect.poll(() => page.evaluate(() => performance.now()).catch(() => 0), { timeout: 120_000, intervals: [500] }).toBeGreaterThan(WINDOW + 1_000);
  } finally {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    page.off('request', onRequest);
    await cdp.detach();
  }
  const seen = await page.evaluate(() => ({
    ...(window as unknown as { __budget: { longTasks: [number, number][]; firstScreen: number | null; controlled: boolean } }).__budget,
    origin: performance.timeOrigin,
    resources: performance.getEntriesByType('resource').map((e) => ({ url: e.name, start: e.startTime, size: (e as PerformanceResourceTiming).transferSize })),
    marks: Object.fromEntries(performance.getEntriesByType('mark').filter((e) => e.name.startsWith('unihub:')).map((e) => [e.name.slice(7), Math.round(e.startTime)])),
  }));
  expect(seen.controlled, `${path}: the service worker controls the measured start`).toBe(true);
  expect(seen.firstScreen, `${path}: the list showed within the window`).not.toBeNull();
  const firstScreen = seen.origin + seen.firstScreen!;
  const times = counted(sent).map((entry) => ({ ...entry, at: sentAt(entry.request, entry.at) - seen.origin }));
  const listRequest = times.find((entry) => list.test(entry.url));
  expect(listRequest, `${path}: the page asked for its list`).toBeTruthy();
  const foreground = times.filter(({ url }) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname === '/api/calendar/events' && searchParams.has('include_todos')) return list.test(url);
    if (pathname === '/api/calendar/accounts') return path === '/calendar' || path === '/todo';
    if (['/api/mail/accounts', '/api/mail/unread-counts'].includes(pathname)) return path === '/mail';
    if (['/api/chat/account', '/api/chat/conversations', '/api/chat/devices/current'].includes(pathname)) return path === '/chat';
    return ![SYNC_STATUS, '/api/mail/writebacks', '/api/settings/values/calendars', '/api/chat/calls/current',
      '/api/chat/devices/approvals', '/api/contacts/duplicates', '/api/contacts/merges', '/api/bin'].includes(pathname);
  });
  const answered = foreground.filter((entry) => {
    const timing = entry.request.timing();
    return timing.responseEnd > 0 && timing.startTime + timing.responseEnd < seen.origin + listRequest!.at;
  });
  const blocked = (until: number) => Math.round(seen.longTasks.filter(([start]) => start < until).reduce((sum, [, duration]) => sum + Math.max(0, duration - 50), 0));
  return {
    beforeFirstScreen: foreground.filter((entry) => entry.at + seen.origin < firstScreen).length,
    answersBeforeList: answered.length,
    requests10s: times.filter((entry) => entry.at < WINDOW).length,
    bytes10s: counted(seen.resources).filter((entry) => entry.start < WINDOW).reduce((sum, entry) => sum + entry.size, 0),
    blockedFirstScreenMs: blocked(seen.firstScreen!),
    blocked10sMs: blocked(WINDOW),
    firstScreenMs: Math.round(seen.firstScreen!),
    marks: seen.marks,
    requests: times.filter((entry) => entry.at < WINDOW).map((entry) => `${Math.round(entry.at)} ${new URL(entry.url).pathname}${new URL(entry.url).search}`),
  };
}

test('a warm start of each page stays within the start budget', { timeout: 900_000 }, async ({ browser }) => {
  await onlyOn(browser, 'phone');
  const run = runId();
  // A person of the test's own with mail, an event, a task, a contact and a chat. The
  // test's browser has no request events or CDP, so a browser of its own with the phone target's settings measures.
  const [person, peer] = await twoPeople();
  const other = await chatBrowser(peer);
  const measured = await chromium.launch();
  const context = await measured.newContext({ viewport: { width: 412, height: 915 }, userAgent: androidBrowserUserAgent, colorScheme: 'dark', timezoneId: 'UTC' });
  await context.addCookies(await cookiesOf(person));
  const page = await context.newPage();
  let passed = false;
  try {
    await page.goto(`${stack.url}${chatWithHook}`);
    await choosePassphrase(page);
    await startChat(page, peer);
    await write(page, peer.name, `Hello ${run}`);

    const address = `budget-${run}@mail.test`;
    const subject = `Budget mail ${run}`;
    await createProviderMailbox(address);
    await sendMail({ from: outside.sam, to: [address], subject, text: 'A message for the start budget.' });
    await receive(address, subject);
    await addMailAccount(page, address);
    const added = Date.now();
    await expect.poll(async () => (await emailsWithSubject(page, 'inbox', subject)).length, { timeout: 120_000 }).toBeGreaterThan(0);
    const event = `Budget event ${run}`;
    const noon = new Date(); noon.setUTCHours(12, 0, 0, 0);
    ok(await pageApi(page, 'POST', '/api/calendar/events', { title: event, start_time: noon.toISOString(), end_time: new Date(noon.getTime() + 3_600_000).toISOString() }), 'an event');
    const task = `Budget task ${run}`;
    ok(await pageApi(page, 'POST', '/api/calendar/events', { title: task, is_todo_only: true, reminders: null }), 'a task');
    const family = `Budget ${run}`;
    await createContact(page, { name: { given: 'Rowan', family }, emails: [`rowan.${run}@example.com`] });
    // The server's 30-second mail check reloads the mail list once after a new account; let it pass before measuring.
    await page.waitForTimeout(Math.max(0, added + 40_000 - Date.now()));

    await page.addInitScript(probe);
    const pages = {
      mail: { path: '/mail', marker: subject, list: /\/api\/mail\/(emails|conversations)\b/ },
      calendar: { path: '/calendar', marker: event, list: /\/api\/calendar\/events\?(?!.*include_todos)/ },
      todo: { path: '/todo', marker: task, list: /\/api\/calendar\/events\?.*respect_auto_todo/ },
      contacts: { path: '/contacts', marker: family, list: /\/api\/contacts\?/ },
      chat: { path: '/chat', marker: peer.name, list: /\/api\/chat\/conversations$/ },
    };
    const results: Record<string, Awaited<ReturnType<typeof measure>>> = {};
    for (const [name, { path, marker, list }] of Object.entries(pages)) {
      results[name] = await measure(page, path, marker, list);
      console.log(`start-budget ${name} requests: ${JSON.stringify(results[name].requests)}`);
    }
    const table = Object.fromEntries(Object.entries(results).map(([name, { requests: _requests, ...numbers }]) => [name, numbers]));
    console.table(table);
    console.log(`start-budget result ${JSON.stringify(table)}`);

    for (const [name, result] of Object.entries(results)) {
      const limit = budget[name];
      expect(result.beforeFirstScreen, `${name}: requests before the first screen`).toBeLessThanOrEqual(limit.beforeFirstScreen + 1);
      expect(result.answersBeforeList, `${name}: answers before the list is asked for`).toBeLessThanOrEqual(limit.answersBeforeList);
      expect(result.requests10s, `${name}: requests in the first 10 s`).toBeLessThanOrEqual(limit.requests10s + 2);
      expect(result.bytes10s, `${name}: API bytes in the first 10 s`).toBeLessThanOrEqual(limit.bytes10s * 1.25);
      expect(result.blockedFirstScreenMs, `${name}: blocked until the first screen`).toBeLessThanOrEqual(blockedLimit(limit.blockedFirstScreenMs));
      expect(result.blocked10sMs, `${name}: blocked in the first 10 s`).toBeLessThanOrEqual(blockedLimit(limit.blocked10sMs));
    }
    passed = true;
  } finally {
    await leave([other, { browser: measured, page }], [person, peer], passed);
  }
});
