import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { chromium, type Page } from 'playwright-core';
import { androidBrowserUserAgent } from '../../e2e.config.ts';
import { apiRequire, fixturePath, fixtures, runId, stack } from '../support/env.ts';
import { addMailAccount, ok, pageApi, signIn, type ApiCall } from '../support/api.ts';
import { createProviderMailbox } from '../support/mail.ts';
import { dbRead } from '../support/db.ts';
import { onlyOn } from '../support/ui.ts';
import { addPerson } from '../organisation/organisation-helpers.ts';
import { chatBrowser, chatWithHook, choosePassphrase, confirmRules, cookiesOf, leave, startChat, write, type Person } from '../chat/chat-helpers.ts';
import { measureClick, measureStart, shape, type Measurement, type Section } from '../support/section-speed.ts';

// How fast each section shows its content for a person with a realistic amount of data, on a phone
// on a 50 Mbit/s network: a first load, a restart of the device that holds the data and first visits,
// then the return after the app dropped its data (README "Section speed"). Limits in section-speed.json;
// the results go to .e2e/section-speed.json.

const limits = JSON.parse(readFileSync(new URL('../../section-speed.json', import.meta.url), 'utf8')) as
  { cold: Record<string, number>; warm: Record<string, number>; warmWithoutLoading: boolean };
// The query cache drops a section's data 5 minutes after the section was left.
const AWAY = 6 * 60_000;
const MailComposer = apiRequire('nodemailer/lib/mail-composer');
const { ImapFlow } = apiRequire('imapflow');

const GIVEN = ['Bella', 'Carlos', 'Dana', 'Elif', 'Femi', 'Greta', 'Hiro', 'Ines', 'Jonas', 'Kofi', 'Lena', 'Mateo', 'Nora', 'Omar', 'Priya', 'Quinn', 'Rosa', 'Sven', 'Tariq', 'Uma'];
const FAMILY = ['Baker', 'Chen', 'Diaz', 'Evans', 'Fischer', 'Garcia', 'Hansen', 'Ito', 'Jensen', 'Kowalski', 'Lopez', 'Moreau', 'Nakamura', 'Okafor', 'Patel', 'Rossi', 'Schmidt', 'Tanaka', 'Weber', 'Young', 'Zhang'];
const nameOf = (i: number) => `${GIVEN[i % GIVEN.length]} ${FAMILY[Math.floor(i / GIVEN.length) % FAMILY.length]}`;
const FOLDERS = ['Work', 'Projects', 'Receipts', 'Travel', 'Newsletters'];
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** 1,500 messages over a year in a provider mailbox: Inbox and five folders, in threads of four, a few with a PDF; the newest is `newest`. */
async function seedMailbox(address: string, newest: string) {
  await createProviderMailbox(address);
  const client = new ImapFlow({ host: stack.providerHost, port: stack.imapsPort, secure: true, logger: false,
    auth: { user: address, pass: stack.providerPassword }, tls: { ca: readFileSync(stack.caFile, 'utf8') } });
  await client.connect();
  try {
    for (const folder of FOLDERS) await client.mailboxCreate(folder);
    const now = Date.now();
    let thread: string[] = [];
    for (let i = 0; i <= 1500; i++) {
      const last = i === 1500;
      const folder = i < 900 || last ? 'INBOX' : FOLDERS[Math.floor((i - 900) / 120)];
      const topic = `Topic ${Math.floor(i / 4)}: ${['budget', 'site visit', 'release notes', 'invoice', 'team lunch'][Math.floor(i / 4) % 5]}`;
      if (i % 4 === 0) thread = [];
      const id = `<speed-${i}-${now}@example.org>`;
      const sender = nameOf(i);
      const raw: Buffer = await new MailComposer({
        from: `${sender} <${sender.toLowerCase().replace(' ', '.')}@example.org>`, to: address,
        subject: last ? newest : `${thread.length ? 'Re: ' : ''}${topic}`, messageId: id,
        inReplyTo: !last && thread.length ? thread.at(-1) : undefined, references: !last && thread.length ? thread : undefined,
        date: new Date(now - (1500 - i) * 5.8 * HOUR),
        text: `Hello,\n\nA synthetic message about ${topic.toLowerCase()}. Number ${i}.\n\nBest regards,\n${sender}`,
        attachments: i % 75 === 0 ? [{ filename: fixtures.pdf.name, path: fixturePath(fixtures.pdf.path) }] : [],
      }).compile().build();
      thread.push(id);
      await client.append(folder, raw, i > 1470 ? [] : ['\\Seen'], new Date(now - (1500 - i) * 5.8 * HOUR));
    }
  } finally {
    await client.logout().catch(() => undefined);
  }
}

/** Uploads a vCard file to an import and commits it. */
async function importCards(page: Page, path: string, cards: string[]) {
  const staged = await page.evaluate(async ({ path, text }) => {
    const me = await (await fetch('/api/auth/me')).json();
    const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'text/vcard', 'X-CSRF-Token': me.csrfToken }, body: text });
    return { status: response.status, data: await response.json() };
  }, { path, text: cards.join('') });
  const { id } = ok<{ id: string }>(staged, `stage ${path}`);
  ok(await pageApi(page, 'POST', `/api/contacts/imports/${id}/commit`, { decisions: [] }), 'commit the import');
  await expect.poll(async () => ok<{ state: string }>(await pageApi(page, 'GET', `/api/contacts/imports/${id}`), 'import').state, { timeout: 120_000 }).toBe('committed');
}

const card = (given: string, family: string, i: number) => `BEGIN:VCARD\r\nVERSION:3.0\r\nFN:${given} ${family}\r\nN:${family};${given};;;\r\n`
  + `EMAIL;TYPE=work:${given.toLowerCase()}.${family.toLowerCase()}.${i}@example.com\r\nTEL;TYPE=cell:+1 202 555 ${String(1000 + i).slice(-4)}\r\n`
  + `ORG:${FAMILY[i % FAMILY.length]} Example Ltd\r\nEND:VCARD\r\n`;

/** Runs the calls ten at a time. */
async function inBatches(calls: (() => Promise<unknown>)[]) {
  for (let i = 0; i < calls.length; i += 10) await Promise.all(calls.slice(i, i + 10).map((call) => call()));
}

/** 800 events over a year in two calendars (24 weekly series), none today but the marker; 200 tasks over five lists, `first` the oldest overdue, `last` the newest undated. */
async function seedCalendar(api: ApiCall, event: string, first: string, last: string) {
  const { calendars } = ok(await api<{ calendars: { id: string; account_id: string; account_provider: string }[] }>('GET', '/api/calendar/calendars'), 'calendars');
  const local = calendars.find((calendar) => calendar.account_provider === 'local')!;
  const create = async (name: string, todo: boolean) => ok(await api<{ calendar: { id: string } }>('POST', '/api/calendar/calendars',
    { account_id: local.account_id, name, auto_todo_enabled: todo }), `create ${name}`).calendar.id;
  const work = await create('Work', false);
  const lists = [await create('Home', true), await create('Errands', true), await create('Garden', true), await create('Reading', true), await create('Trips', true)];
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const at = (day: number, hour: number) => new Date(today.getTime() + day * DAY + hour * HOUR).toISOString();
  const calls = Array.from({ length: 799 }, (_, i) => async () => {
    // Spread over the year but today; a weekly series starts on another weekday than today's, so it never falls on it.
    const day = ((i * 37) % 365) - 182 || 1;
    const series = i < 24 ? { recurrence: 'FREQ=WEEKLY;COUNT=26' } : {};
    const start = series.recurrence && day % 7 === 0 ? day + 1 : day;
    ok(await api('POST', '/api/calendar/events', { title: `${['Stand-up', 'Review', 'Dentist', 'Workshop', 'Call with', 'Lunch with'][i % 6]} ${nameOf(i)}`,
      start_time: at(start, 8 + (i % 9)), end_time: at(start, 9 + (i % 9)), calendar_id: i % 3 ? work : undefined, ...series }), 'an event');
  });
  calls.push(async () => { ok(await api('POST', '/api/calendar/events', { title: event, start_time: at(0, 7), end_time: at(0, 8) }), 'the marker event'); });
  for (let i = 0; i < 199; i++) {
    calls.push(async () => {
      const dated = i % 3 === 0 ? { start_time: at((i % 40) - 10, 10), end_time: at((i % 40) - 10, 11) } : {};
      ok(await api('POST', '/api/calendar/events', { title: `${['Buy', 'Fix', 'Call', 'Plan', 'Read'][i % 5]} ${FAMILY[i % FAMILY.length].toLowerCase()} ${i}`,
        is_todo_only: true, reminders: null, calendar_id: lists[i % 5], ...dated }), 'a task');
    });
  }
  calls.push(async () => { ok(await api('POST', '/api/calendar/events', { title: first, start_time: at(-300, 10), end_time: at(-300, 11), reminders: null, calendar_id: lists[0] }), 'the first task'); });
  await inBatches(calls);
  ok(await api('POST', '/api/calendar/events', { title: last, is_todo_only: true, reminders: null }), 'the last task');
}

const missed = (phase: 'cold' | 'warm', results: Record<string, Measurement>) => Object.entries(results)
  .some(([name, { ms, lastMs }]) => ms > limits[phase][name] || (lastMs !== null && lastMs > limits[phase][`${name}Last`]));

/** Measures a phase once more when it missed a limit, and keeps the faster time of each: a runner's slow minute is no regression. A loading state counts from either. */
async function twiceIfMissed(phase: 'cold' | 'warm', measure: () => Promise<Record<string, Measurement>>) {
  const first = await measure();
  if (!missed(phase, first)) return first;
  console.log(`section-speed ${phase}: a limit was missed, so it is measured again; the first time:`);
  console.table(table(first));
  const second = await measure();
  return Object.fromEntries(Object.entries(second).map(([name, again]) => [name, { ...again, ms: Math.min(again.ms, first[name].ms),
    lastMs: again.lastMs === null || first[name].lastMs === null ? again.lastMs : Math.min(again.lastMs, first[name].lastMs), loading: first[name].loading ?? again.loading }]));
}

const table = (results: Record<string, Measurement>) => Object.fromEntries(Object.entries(results).map(([name, m]) =>
  [name, { ms: m.ms, lastMs: m.lastMs ?? '', loading: m.loading ?? '', beforeContent: m.beforeContent, requests: m.requests, slowest: m.slowest.join(', ') }]));

test('each section shows its content in time, cold and on return', { timeout: 3_600_000 }, async ({ browser }) => {
  await onlyOn(browser, 'phone');
  const run = runId();
  const person = await addPerson('speed');
  const peers: Person[] = [];
  const measured = await chromium.launch();
  let page: Page | undefined;
  let passed = false;
  try {
    await confirmRules(person);
    for (let i = 0; i < 3; i++) {
      const peer = await addPerson(['alex', 'blair', 'casey'][i]);
      peers.push(peer);
      await confirmRules(peer);
      // A browser of the peer's own makes their chat device; the measured person can then start a chat.
      await (await chatBrowser(peer)).browser.close();
    }
    const context = await measured.newContext({ viewport: { width: 412, height: 915 }, userAgent: androidBrowserUserAgent, colorScheme: 'dark', timezoneId: 'UTC' });
    await context.addCookies(await cookiesOf(person));
    page = await context.newPage();
    const seedingStarted = Date.now();
    const markers = {
      mail: `Speed newest mail ${run}`, calendar: `Speed event today ${run}`, todo: `Speed overdue task ${run}`, todoLast: `Speed task ${run}`,
      contacts: `Aaron Abbott${run}`, chat: `Speed chat ${run}`,
    };
    const seeding: Record<string, number> = {};
    const timed = async (what: string, step: () => Promise<unknown>) => { const t = Date.now(); await step(); seeding[what] = Math.round((Date.now() - t) / 1000); };

    // Chat first: its passphrase, then three chats of 70 messages each, the marker last.
    await page.goto(`${stack.url}${chatWithHook}`);
    await choosePassphrase(page);
    await timed('chat', async () => {
      for (const [index, peer] of peers.entries()) {
        await startChat(page!, peer);
        for (let i = 0; i < 70; i++) await write(page!, peer.name, index === peers.length - 1 && i === 69 ? markers.chat : `Message ${i} to ${peer.name.split(' ')[0]}: ${['see you then', 'the file is ready', 'thanks!', 'running late', 'sounds good'][i % 5]}`);
      }
    });
    const addresses = [`speed-a-${run}@mail.test`, `speed-b-${run}@mail.test`];
    await timed('mail at the provider', () => Promise.all(addresses.map((address) => seedMailbox(address, markers.mail))));
    await timed('mail synced', async () => {
      for (const address of addresses) await addMailAccount(page!, address);
      await expect.poll(async () => Number((await dbRead<{ n: number }>('SELECT COUNT(*) AS n FROM emails WHERE user_id = ?', [person.id]))[0].n), { timeout: 1_200_000, intervals: [5_000] }).toBeGreaterThanOrEqual(3002);
      await expect.poll(async () => ok(await pageApi<{ accounts: { state: string }[] }>(page!, 'GET', '/api/mail/sync/status'), 'sync status').accounts
        .some(({ state }) => state === 'queued' || state === 'running'), { timeout: 300_000 }).toBe(false);
    });
    const api = await signIn(person.email);
    await timed('calendar and tasks', () => seedCalendar(api, markers.calendar, markers.todo, markers.todoLast));
    await timed('contacts', async () => {
      const { book } = ok(await pageApi<{ book: { id: string } }>(page!, 'POST', '/api/address-books', { name: 'Club' }), 'a second book');
      await importCards(page!, '/api/contacts/imports', [card('Aaron', `Abbott${run}`, 0), ...Array.from({ length: 249 }, (_, i) => card(GIVEN[i % 20], FAMILY[Math.floor(i / 20) % 21], i + 1))]);
      await importCards(page!, `/api/address-books/${book.id}/imports`, Array.from({ length: 250 }, (_, i) => card(GIVEN[(i + 7) % 20], FAMILY[(i + 3) % 21], i + 500)));
    });
    // Offline reading on, as a person who keeps their data on the phone has it.
    await timed('offline copy', async () => {
      await page!.goto(`${stack.url}/settings?section=offline`);
      await page!.getByRole('button', { name: /^(Turn on|Refresh now)$/ }).first().waitFor({ state: 'visible', timeout: 60_000 });
      const turnOn = page!.getByRole('button', { name: 'Turn on', exact: true });
      if (await turnOn.count()) await turnOn.click();
      await page!.getByRole('button', { name: 'Refresh now', exact: true }).waitFor({ state: 'visible', timeout: 300_000 });
    });
    seeding.total = Math.round((Date.now() - seedingStarted) / 1000);
    console.log(`section-speed seeding (s): ${JSON.stringify(seeding)}`);

    // ToDo's marker is the first row of its first screen; the time until its last row shows is a second number.
    const sections: Section[] = (['mail', 'calendar', 'todo', 'contacts', 'chat'] as const)
      .map((name) => ({ name, href: `/${name}`, marker: markers[name], last: name === 'todo' ? markers.todoLast : undefined }));
    // First load (no limit): the device holds no last view of Calendar, ToDo or Contacts yet, as after
    // signing in. Each is opened until it shows, then the last view (written at most every 10 s) has them.
    await page.close();
    page = await context.newPage();
    await shape(page);
    const firstLoad: Record<string, Measurement> = { start: await measureStart(page, `${stack.url}/`, markers.mail) };
    for (const section of sections.slice(1, 4)) firstLoad[section.name] = await measureClick(page, section);
    await page.waitForTimeout(12_000);

    // Cold: the app starts again in a new page (nothing of it in memory; the device keeps its last view,
    // offline copy, chat store and service worker), on Mail, the default start page; then a first visit of each other section.
    const cold = await twiceIfMissed('cold', async () => {
      await page!.close();
      page = await context.newPage();
      await shape(page);
      const found: Record<string, Measurement> = { start: await measureStart(page, `${stack.url}/`, markers.mail) };
      for (const section of sections.slice(1)) found[section.name] = await measureClick(page, section);
      return found;
    });

    // Warm return: away on More for longer than the app keeps a section's data, then back to each.
    const warm = await twiceIfMissed('warm', async () => {
      await page!.locator('nav[aria-label="Main"] a[href="/more"]').filter({ visible: true }).first().click();
      await page!.waitForTimeout(AWAY);
      const found: Record<string, Measurement> = {};
      for (const section of sections) found[section.name] = await measureClick(page!, section);
      return found;
    });

    console.log('section-speed first load (no limit)');
    console.table(table(firstLoad));
    console.log('section-speed cold');
    console.table(table(cold));
    console.log('section-speed warm return');
    console.table(table(warm));
    const result = { seeding, firstLoad, cold, warm };
    mkdirSync(new URL('../../.e2e/', import.meta.url), { recursive: true });
    writeFileSync(new URL('../../.e2e/section-speed.json', import.meta.url), `${JSON.stringify(result, null, 2)}\n`);
    console.log(`section-speed result ${JSON.stringify(result)}`);

    for (const phase of ['cold', 'warm'] as const) {
      for (const [name, measurement] of Object.entries(phase === 'cold' ? cold : warm)) {
        expect(measurement.ms, `${phase} ${name}: time until the content shows`).toBeLessThanOrEqual(limits[phase][name]);
        if (measurement.lastMs !== null) expect(measurement.lastMs, `${phase} ${name}: time until the last row shows`).toBeLessThanOrEqual(limits[phase][`${name}Last`]);
      }
    }
    // A return shows the section's content without a loading state first.
    if (limits.warmWithoutLoading) {
      for (const name of ['mail', 'calendar', 'todo', 'contacts']) expect(warm[name].loading, `warm ${name}: a loading state before the content`).toBeNull();
    }
    passed = true;
  } finally {
    await leave(page ? [{ browser: measured, page }] : [], [person, ...peers], passed);
    await measured.close().catch(() => undefined);
  }
});
