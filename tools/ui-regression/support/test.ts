// The Playwright `test` used by every check: the real built frontend from the
// loopback server, /api answered by the synthetic router, every other network
// request refused and reported as a failure, a fixed clock, pinned fonts and
// reduced motion.
import { test as base, expect, type Locator, type Page } from '@playwright/test';
export type { Page };
import { createApiRouter, EMAILS, FIXED_NOW, USER, MODULES_WITH_CHAT, ALL_LISTS_CALENDARS, ALL_LISTS_TASKS, BOARD_ALL_LISTS_CALENDARS, BOARD_ALL_LISTS_TASKS, BOARD_CALENDARS, BOARD_TASKS, OFFERED_CALENDARS, OUTLOOK_CALENDARS, SHARED_CALENDARS, SHARED_EVENTS, WEEK_EVENTS, TEAM_CALENDARS, TEAM_TASKS, MAIL_ACCOUNT_SETTINGS_WITH_SMIME, MAIL_ACCOUNTS_WITH_SMIME, MAIL_PINNED_FOLDERS, MAIL_SUBFOLDERS, SMIME_ACCOUNT_CERTIFICATES, SMIME_IMPORT, encryptedEmail, signedEmail, smimeRecipients, type ApiRouter } from './fixtures.ts';
import { markBaselineUsed } from './used-baselines.mts';

export type ThemeMode = 'dark' | 'light' | 'system';

interface Options {
  /** Stored theme mode on this device before the first load (next-themes `theme` key). */
  theme: ThemeMode;
  /** The synthetic person is an administrator (the server pages). */
  admin: boolean;
}

interface Fixtures {
  api: ApiRouter;
  /** Opens a path and waits until the page has settled (see `settle`). */
  open: (path: string) => Promise<void>;
  settle: () => Promise<void>;
}

export const test = base.extend<Options & Fixtures>({
  theme: ['dark', { option: true }],
  admin: [false, { option: true }],
  // Global setup picks a free loopback port after the config has loaded.
  baseURL: async ({}, use) => use(process.env.UNIHUB_UI_ORIGIN),

  api: async ({ context, page, theme, admin }, use) => {
    const origin = process.env.UNIHUB_UI_ORIGIN;
    if (!origin) throw new Error('UNIHUB_UI_ORIGIN is not set; run through playwright.config.ts (global setup starts the server).');
    const router = createApiRouter({ admin });
    const refused: string[] = [];
    const pageErrors: string[] = [];

    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === origin) {
        if (!url.pathname.startsWith('/api/') || url.pathname === '/api/events') return route.continue();
        let body: unknown = null;
        try { body = request.postDataJSON(); } catch { body = request.postData(); }
        let reply = router.handle(url, request.method(), body);
        const patch = startPatches.get(page);
        if (url.pathname === '/api/start' && patch !== undefined) {
          const base = reply.body as Record<string, Record<string, unknown>>;
          reply = patch ? { body: { ...base, ...patch, device: { ...base.device, ...patch.device } } } : { status: 401, body: { error: 'Not signed in' } };
        }
        return route.fulfill({ status: reply.status ?? 200, contentType: 'application/json', body: JSON.stringify(reply.body) });
      }
      refused.push(`${request.method()} ${request.url()}`);
      return route.abort('blockedbyclient');
    });
    // Service workers would answer requests outside page.route; the config blocks them.
    page.on('pageerror', error => pageErrors.push(String(error.stack || error)));

    await page.clock.setFixedTime(FIXED_NOW);
    await page.addInitScript(theme => {
      // A message's sandboxed frame has no storage, and nothing to seed.
      if (window !== window.top) return;
      // Seed only the first load of the tab, so a reload keeps what the test changed.
      if (sessionStorage.getItem('ui-regression:seeded')) return;
      sessionStorage.setItem('ui-regression:seeded', '1');
      localStorage.setItem('theme', theme);
    }, theme);

    await use(router);

    expect(refused, 'requests outside the loopback frontend and the synthetic API were refused').toEqual([]);
    expect(router.unhandled, 'API requests without a synthetic fixture').toEqual([]);
    expect(pageErrors, 'uncaught page errors').toEqual([]);
  },

  settle: async ({ page, api }, use) => {
    await use(async () => {
      await page.waitForLoadState('load');
      // Quiet means no new API request for 300 ms in a row (the router answers synchronously).
      let seen = api.requests;
      let quietSince = Date.now();
      const deadline = Date.now() + 15_000;
      while (Date.now() - quietSince < 300) {
        if (Date.now() > deadline) throw new Error('Page did not settle: it kept sending API requests for 15 s.');
        await page.waitForTimeout(50);
        if (api.requests !== seen) { seen = api.requests; quietSince = Date.now(); }
      }
      // A late layout can ask for another weight after `fonts.ready` resolved; wait until none is loading.
      await expect.poll(() => page.evaluate(async () => {
        await document.fonts.ready;
        return [...document.fonts].filter(face => face.status === 'loading').length;
      }), { message: 'web fonts still loading' }).toBe(0);
      const inter = await page.evaluate(() => [...document.fonts].some(face => face.family.replace(/"/g, '') === 'Inter' && face.status === 'loaded'));
      expect(inter, 'Inter must come from the pinned font files before any capture').toBe(true);
      await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    });
  },

  open: async ({ page, settle }, use) => {
    await use(async path => {
      await page.goto(path);
      await settle();
    });
  },
});

export { expect };

/** The options for a named viewport of docs/UI_ACCEPTANCE.md "Fixed conditions". */
export const VIEWPORTS = {
  wide: { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false },
  phone: { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true },
  low: { viewport: { width: 960, height: 540 }, hasTouch: false, isMobile: false },
} as const;

export const THEMES = ['dark', 'light'] as const;

/** Compares the viewport with an approved baseline (never writes one outside `npm run update`). `hover`: the picture is of what the pointer shows. */
export async function expectBaseline(page: Page, name: string, { hover = false } = {}) {
  markBaselineUsed(name);
  // No hover state in a reference picture: the pointer leaves the page.
  if (!hover) await page.mouse.move(-1, -1);
  await expect(page).toHaveScreenshot(name);
}

const startPatches = new WeakMap<Page, Record<string, any> | null>();
/** Changes this page's start answer (GET /api/start) as a test changes the routes it carries; `null`: signed out. Patches add up. */
export function startWith(page: Page, patch: Record<string, any> | null) {
  const before = startPatches.get(page);
  startPatches.set(page, patch && { ...before, ...patch });
}

/** Answers the calendar list and the events with the calendars others share with the synthetic person (0.32); `offered`: one of them is offered to the person. */
export async function sharedCalendars(page: Page, { offered = false } = {}) {
  const answer = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route(url => url.pathname === '/api/calendar/calendars', route => route.fulfill(answer({ calendars: offered ? OFFERED_CALENDARS : SHARED_CALENDARS })));
  await page.route(url => url.pathname === '/api/calendar/events', route => route.fulfill(answer({ events: SHARED_EVENTS })));
}

/** Answers the events with a full week (15 to 21 June) and opens Calendar on its week, or its work week. */
export async function weekWithHours(page: Page, open: (path: string) => Promise<void>, view: 'Week' | 'Work week' = 'Week') {
  await page.route(url => url.pathname === '/api/calendar/events', route => route.fulfill({ json: { events: WEEK_EVENTS } }));
  await open('/calendar');
  await page.getByRole('radio', { name: view, exact: true }).click();
  await expect(page.getByRole('button', { name: /^Dentist, 14:00 to 15:00, Personal$/ })).toBeVisible();
}

/** Keeps a layout in the browser as Calendar does: one text of calendar ids per strip of the week. */
export async function calendarStrips(page: Page, strips: string[]) {
  await page.addInitScript(([key, layout]) => localStorage.setItem(key, layout), [`calendar_layout:${USER.id}`, JSON.stringify(strips)]);
}

/** Answers the calendar list with Team as a Microsoft 365 calendar, whose colour is one of Outlook's nine. */
export async function outlookColours(page: Page) {
  await page.route(url => url.pathname === '/api/calendar/calendars', route => route.fulfill({ json: { calendars: OUTLOOK_CALENDARS } }));
}

/**
 * Turns Mail's threaded view on: the newest message of Grace Hopper is the unread end of a conversation of three,
 * "Re: Design review" a conversation of five that is all read, every other message stands alone.
 */
export async function mailConversations(page: Page) {
  const settings = { mail_threaded_view: { value: true, source: 'user', locked: false } };
  startWith(page, { settings });
  await page.route(url => url.pathname === '/api/settings/values', route => route.fulfill({ json: { settings } }));
  const grace = { address: 'grace@example.com', name: 'Grace Hopper' }, alan = { address: 'alan@example.net', name: 'Alan Turing' };
  const threads = EMAILS.map((latest, index) => ({
    thread_key: `thread-${latest.id}`, latest, message_count: [3, 5][index] ?? 1, unread_count: latest.is_read ? 0 : 1, total_count: [3, 5][index] ?? 1,
    has_attachments: latest.has_attachments, is_starred: latest.is_starred,
    participants: [[grace, alan], [alan, { address: 'ada@work.example.com', name: 'Ada Example' }]][index] ?? [{ address: latest.from_address, name: latest.from_name }],
  }));
  await page.route(url => url.pathname === '/api/mail/threads', route => route.fulfill({ json: { threads, pagination: { total: null, limit: 50, offset: 0, page: 1, totalPages: null, hasMore: false, next_cursor: null } } }));
  const earlier = (id: string, from: typeof grace, daysAgo: number, body_text: string) => ({
    ...EMAILS[0], id, from_name: from.name, from_address: from.address, is_read: true, has_attachments: false, attachments: [], body_text,
    received_at: new Date(FIXED_NOW.getTime() - daysAgo * 86_400_000).toISOString(),
  });
  const messages = [
    earlier('mail-1a', grace, 3, 'Hi Ada, here are the notes from Thursday. The revised schedule moves the documentation review to July.'),
    earlier('mail-1b', alan, 2, 'Fine with me. One question about who writes the summary for the board this time.'),
    EMAILS[0],
  ];
  await page.route(url => url.pathname === '/api/mail/emails/mail-1/thread', route => route.fulfill({ json: { thread_key: 'thread-mail-1', messages, truncated: false } }));
}

/** Answers the calendar list and the tasks with a list the synthetic person shares, whose tasks and subtasks are given to people (team tasks). */
export async function teamTasks(page: Page, { allLists = false, board = false } = {}) {
  const answer = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  // With `allLists` the calendar server's list shows in ToDo too and holds two tasks; with `board` the list is a group's and holds a second project.
  const calendars = board ? (allLists ? BOARD_ALL_LISTS_CALENDARS : BOARD_CALENDARS) : allLists ? ALL_LISTS_CALENDARS : TEAM_CALENDARS;
  const events = board ? (allLists ? BOARD_ALL_LISTS_TASKS : BOARD_TASKS) : allLists ? ALL_LISTS_TASKS : TEAM_TASKS;
  await page.route(url => url.pathname === '/api/calendar/calendars', route => route.fulfill(answer({ calendars })));
  await page.route(url => url.pathname === '/api/calendar/events', route => route.fulfill(answer({ events })));
}

/**
 * Turns Chat on for the synthetic person, with the fixed engine of
 * src/test/chat-mock-engine.ts in place of the real one (this runner's build
 * swaps the hook that hands it out). `engine` are that mock's options.
 */
export async function withChat(page: Page, engine: Record<string, unknown> = {}) {
  await page.addInitScript(options => { (window as { uiRegressionChat?: unknown }).uiRegressionChat = options; }, engine);
  await page.route(url => url.pathname === '/api/modules', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MODULES_WITH_CHAT) }));
  startWith(page, MODULES_WITH_CHAT);
}

/** Shows a call over the page (src/test/chat-calls-fixture-hook.ts); `call` are the fields that differ from a running call with Blair Example. Chat must be on (withChat). */
export async function withCall(page: Page, call: Record<string, unknown>) {
  await page.addInitScript(view => { (window as { uiRegressionCall?: unknown }).uiRegressionCall = view; }, call);
}

/** Puts two files above the field of the open chat, a picture and a document, and waits for the pictures to be drawn. */
export async function attachChatFiles(page: Page) {
  // The smallest PNG there is: one grey pixel.
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNoAAAAggCBd81ytgAAAABJRU5ErkJggg==', 'base64');
  await page.getByLabel('Choose files to send').setInputFiles([
    { name: 'Rack labels.png', mimeType: 'image/png', buffer: pixel },
    { name: 'Rota week 25.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 synthetic') },
  ]);
  await expect(page.getByRole('list', { name: 'Files to send' }).getByRole('listitem')).toHaveCount(2);
  await chatPicturesDrawn(page);
}

/** Waits until the open chat has drawn its pictures (a preview arrives after the message). */
export async function chatPicturesDrawn(page: Page) {
  await expect.poll(() => page.evaluate(() => { const images = [...document.querySelectorAll<HTMLImageElement>('section img')]; return images.length > 0 && images.every(image => image.complete && image.naturalWidth > 0); }),
    { message: 'pictures still loading' }).toBe(true);
}

/** Answers the microphone with a silent track, so the recorder runs without a device; the fixed clock keeps its time at 0:00. */
export async function silentMicrophone(page: Page) {
  await page.addInitScript(() => { navigator.mediaDevices.getUserMedia = async () => new AudioContext().createMediaStreamDestination().stream; });
}

/** Opens a new event on the Calendar page and gives it a custom repeat rule, with the dialog scrolled to its top (0.32). */
export async function customRepeat(page: Page) {
  await page.getByRole('button', { name: 'New event' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New event' });
  await dialog.getByLabel('Title').fill('Support stand-up');
  await dialog.getByRole('combobox', { name: 'Repeat' }).click();
  await page.getByRole('option', { name: 'Custom…' }).click();
  const custom = dialog.getByRole('group', { name: 'Custom repeat' });
  await custom.getByRole('spinbutton', { name: 'Every how many' }).fill('2');
  await custom.getByRole('button', { name: 'Wednesday' }).click();
  await custom.getByRole('combobox', { name: 'Ends' }).click();
  await page.getByRole('option', { name: 'After', exact: true }).click();
  // The closed list hands focus back to its control a moment later; the picture shows no focus ring left behind.
  await expect(custom.getByRole('combobox', { name: 'Ends' })).toBeFocused();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  // Focus returning from a closed list may scroll the dialog; the picture is taken from its top.
  await dialog.evaluate(element => element.scrollTo(0, 0));
}

/**
 * The Work account has certificates and signs by default; the message from Grace Hopper is signed (`valid`,
 * `unverified`) or encrypted (`signed`, `unsigned`, `locked`). With `api`, the list's row says it is encrypted too.
 */
export async function withSmime(page: Page, state: 'valid' | 'unverified' | 'signed' | 'unsigned' | 'locked' = 'valid', api?: ApiRouter) {
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route(url => url.pathname === '/api/mail/accounts', route => route.fulfill(json(MAIL_ACCOUNTS_WITH_SMIME)));
  await page.route(url => url.pathname === '/api/mail/accounts/acct-work/certificates', route => route.fulfill(json(SMIME_ACCOUNT_CERTIFICATES)));
  await page.route(url => url.pathname === '/api/settings/values/mail-accounts', route => route.fulfill(json(MAIL_ACCOUNT_SETTINGS_WITH_SMIME)));
  const message = state === 'valid' || state === 'unverified' ? signedEmail(state) : encryptedEmail(state);
  await page.route(url => url.pathname === '/api/mail/emails/mail-1', route => route.fulfill(json({ email: message })));
  await page.route(url => url.pathname === '/api/mail/smime/recipients', route => route.fulfill(json(smimeRecipients(route.request().postDataJSON()))));
  if (api) await page.route(url => url.pathname === '/api/mail/emails', route => {
    const list = api.handle(new URL(route.request().url()), 'GET', null).body as { emails: { id: string }[] };
    return route.fulfill(json({ ...list, emails: list.emails.map(row => row.id === 'mail-1' ? { ...row, smime_encryption: message.smime_encryption } : row) }));
  });
}
/** Mail opens on the Work account, which has folders of its own, two of them pinned; with `tree`, subfolders, "Old clients" folded. */
export async function mailPins(page: Page, { tree = false } = {}) {
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  const fixture = tree ? MAIL_SUBFOLDERS : MAIL_PINNED_FOLDERS;
  await page.addInitScript(() => localStorage.setItem('mail_last_selected_account', 'acct-work'));
  if (tree) await page.addInitScript(() => localStorage.setItem('unihub:mail:folded-folders', '["clients-old-clients"]'));
  await page.route(url => url.pathname === '/api/mail/folders', route => route.fulfill(json({ folders: fixture.folders })));
  await page.route(url => url.pathname === '/api/mail/unread-counts', route => route.fulfill(json(fixture.unread)));
}
/** Server › S/MIME certificates with seven files chosen, installed with the password: the result list and the accounts that wait. */
export async function importCertificates(page: Page) {
  const file = (name: string) => ({ name, mimeType: 'application/x-pkcs12', buffer: Buffer.from('synthetic') });
  await page.getByLabel('Certificate files').setInputFiles(SMIME_IMPORT.results.map(result => file(result.name)));
  await page.getByLabel('Password for all files').fill('synthetic-file-password');
  await page.getByRole('button', { name: 'Install…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Install 7 files?' });
  await dialog.getByLabel('Your password').fill('synthetic-password');
  await dialog.getByRole('button', { name: 'Install', exact: true }).click();
  await expect(page.getByText('Wrong password', { exact: true })).toBeVisible();
}

/** Scrolls the page's own scroller until the element is at its top; the window itself never scrolls. */
export async function scrollToTop(target: Locator) {
  await target.evaluate(node => {
    let scroller = node.parentElement;
    while (scroller && !(scroller.scrollHeight > scroller.clientHeight && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
    if (scroller) scroller.scrollTop += node.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 16;
  });
}

export async function pointerIsCoarse(page: Page) {
  return page.evaluate(() => matchMedia('(pointer: coarse)').matches);
}
