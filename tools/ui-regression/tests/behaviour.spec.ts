// Pinned interface behaviour from PROJECT-PREFERENCES.md, checked in the real
// built frontend: content rows stay in view (P-07), the sidebar folds for
// every page and remembers it, keyboard focus is visible and returns
// (P-12), the theme is painted before the app runs and follows the choice
// (P-02), and touch targets are big enough and never overlap (P-11).
import type { Page } from '@playwright/test';
import { CALL_ANSWERED_AT, CHAT_APPROVAL, CHAT_CALL_THREAD, CHAT_DEVICES_IN_CHAT, CHAT_GROUP_CALL_THREAD, EMAILS, GROUP_CALL_RINGING, groupCall, groupCallGoingOn, POLICIES_EFFECTIVE_TWO_FACTOR, RETENTION_WAITING, RICH_TASK, TASKS } from '../support/fixtures.ts';
import { touchViolations } from '../support/geometry.ts';
import { expectOnlyKnown, KNOWN_DEFECTS } from '../support/known-defects.ts';
import { attachChatFiles, customRepeat, expect, mailPins, outlookColours, pointerIsCoarse, sharedCalendars, silentMicrophone, startWith, teamTasks, test, THEMES, VIEWPORTS, withCall, withChat, importCertificates, withSmime } from '../support/test.ts';

// Synthetic files for the composer's attachments.
const SYNTHETIC_PDF = { name: 'quarterly-report.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 synthetic') };
const SYNTHETIC_JPG = { name: 'site-photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('synthetic jpeg') };

/**
 * Row content the page body cannot show: anything past the body's visible width
 * (cut off, or reachable only by scrolling sideways), and sideways scrolling itself.
 */
async function clippedRows(page: Page, rows: string, name: string) {
  return page.locator(rows).evaluateAll((items, name) => {
    const problems: string[] = [];
    const bodies = new Set<Element>();
    for (const row of items) {
      const body = row.closest('.overflow-y-auto') ?? document.scrollingElement!;
      bodies.add(body);
      const visible = body.getBoundingClientRect();
      const right = Math.min(visible.right, innerWidth);
      const title = row.querySelector('p, h3, span')?.textContent?.trim() ?? '';
      const past = [...row.querySelectorAll('*')].filter(element => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && box.right > right + 1;
      });
      if (past.length) {
        const furthest = Math.max(...past.map(element => element.getBoundingClientRect().right));
        problems.push(`${name} row "${title}": content runs to ${Math.round(furthest)} px, past the visible page edge at ${Math.round(right)} px`);
      }
    }
    for (const body of bodies) {
      if (body.scrollWidth > body.clientWidth + 1) problems.push(`${name} page body scrolls sideways by ${body.scrollWidth - body.clientWidth} px`);
    }
    return problems;
  }, name);
}

test.describe('P-07 content rows stay in view', () => {
  for (const [width, viewport] of Object.entries(VIEWPORTS)) {
    test.describe(width, () => {
      test.use(viewport);

      test(`ToDo rows show everything they hold (${width})`, async ({ page, open }) => {
        await open('/todo');
        for (const label of ['Overdue', 'Today', 'Later', 'No date']) {
          await expect(page.locator('section').filter({ has: page.getByText(label, { exact: true }) }).first()).toBeVisible();
        }
        for (const task of TASKS) await expect(page.getByText(task.title, { exact: true })).toBeVisible();
        await expect(page.getByText(RICH_TASK.description)).toBeVisible();
        await expect(page.getByText('planning-notes.pdf')).toBeVisible();
        for (const subtask of RICH_TASK.subtasks) await expect(page.getByRole('checkbox', { name: subtask.title })).toBeVisible();
        // Nothing in a row folds: the only disclosure a row may carry is its menu.
        await expect(page.locator('li [aria-expanded]:not([aria-haspopup="menu"])')).toHaveCount(0);
        await expect(page.locator('li details, li [data-state="closed"][aria-controls]:not([aria-haspopup])')).toHaveCount(0);
      });

      test(`ToDo rows fit their list (${width})`, async ({ page, open }) => {
        await open('/todo');
        expectOnlyKnown(await clippedRows(page, 'section > ul > li', 'ToDo'), []);
      });
    });
  }

  test.describe('phone', () => {
    test.use(VIEWPORTS.phone);
    test('Recordings rows show title, details, chords and tags, and fit (phone)', async ({ page, open }) => {
      await open('/recordings');
      await expect(page.getByText('Morning idea about the garden layout')).toBeVisible();
      await expect(page.getByText('Raised beds along the fence, herbs near the door.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'garden', exact: true })).toBeVisible();
      await expect(page.getByText('G  D  Em  C', { exact: false })).toBeVisible();
      const chords = page.locator('pre, [class*="font-mono"]').filter({ hasText: 'Em' }).first();
      await expect(chords).toHaveCSS('font-family', /JetBrains Mono/);
      await expect(page.locator('li [aria-expanded]:not([aria-haspopup="menu"])')).toHaveCount(0);
      expectOnlyKnown(await clippedRows(page, 'ul > li:has(button[aria-label^="Play"])', 'Recordings'), []);
    });

    // The page allows pinch zoom, so anything wider than the screen (even a
    // hidden label) makes the phone's browser widen the layout, and the bottom
    // bar leaves the screen.
    for (const path of ['/todo', '/mail', '/recordings', '/settings', '/settings?section=appearance']) {
      test(`${path} keeps the layout at the screen width (phone)`, async ({ page, open }) => {
        await open(path);
        const { layout, content } = await page.evaluate(() => ({ layout: window.innerWidth, content: document.documentElement.scrollWidth }));
        expect({ layout, content }).toEqual({ layout: VIEWPORTS.phone.viewport.width, content: VIEWPORTS.phone.viewport.width });
      });
    }
  });
});

test.describe('the sidebar folds for every page and remembers it', () => {
  test.use(VIEWPORTS.wide);

  test('the sidebar folds for every page and stays folded after a reload; the lists then open from the scope', async ({ page, open, settle }) => {
    const sidebar = page.getByRole('navigation', { name: 'Main' });
    const mailLists = page.getByRole('complementary', { name: 'Accounts and folders' });
    const scope = page.getByRole('button', { name: 'All accounts', exact: true }).and(page.locator('[aria-haspopup="dialog"]'));
    await open('/mail');
    // The open page's lists stand in the sidebar, under the last page.
    await expect(sidebar.getByRole('complementary', { name: 'Accounts and folders' })).toBeVisible();
    await expect(scope).toHaveCount(0);

    await sidebar.getByRole('button', { name: 'Fold sidebar' }).click();
    await expect(mailLists).toHaveCount(0);
    // P-12: focus stays on the fold button, which now unfolds.
    await expect(sidebar.getByRole('button', { name: 'Unfold sidebar' })).toBeFocused();
    expect((await sidebar.boundingBox())!.width).toBeLessThan(100);

    await page.reload();
    await settle();
    await expect(mailLists).toHaveCount(0);

    await sidebar.getByRole('link', { name: 'Contacts' }).click();
    await settle();
    await expect(page.getByRole('heading', { name: 'Contacts', level: 1 })).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Contact lists' })).toHaveCount(0);

    await sidebar.getByRole('link', { name: /^Mail/ }).click();
    await settle();

    // Folded, the scope button opens the lists as a sheet; closing returns focus to it.
    await scope.click();
    const sheet = page.getByRole('dialog', { name: 'Accounts and folders' });
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(scope).toBeFocused();

    await sidebar.getByRole('button', { name: 'Unfold sidebar' }).click();
    await expect(sidebar.getByRole('complementary', { name: 'Accounts and folders' })).toBeVisible();
    await expect(sidebar.getByRole('button', { name: 'Fold sidebar' })).toBeFocused();
    expect(await page.evaluate(() => localStorage.getItem('unihub:sidebar:folded'))).toBe('false');
  });
});

test.describe('the sidebar on a wide touch screen', () => {
  // Tall enough to show the lists whole: a row cut off by their scrolling area would count as lying over the next entry.
  test.use({ viewport: { width: 1440, height: 1400 }, hasTouch: true, isMobile: true });

  test('its entries and the open page\'s lists are at least 44 px high and do not overlap', async ({ page, open }) => {
    await open('/mail');
    expect(await pointerIsCoarse(page)).toBe(true);
    const low = await page.locator('nav[aria-label="Main"] :is(a, aside button:not([aria-label]))').evaluateAll(entries => entries
      .filter(entry => entry.getBoundingClientRect().height > 0 && entry.getBoundingClientRect().height < 44)
      .map(entry => `${entry.textContent?.trim().slice(0, 40)}: ${Math.round(entry.getBoundingClientRect().height)} px`));
    expect(low).toEqual([]);
    expectOnlyKnown(await touchViolations(page, 'nav[aria-label="Main"]'), []);
  });
});

test.describe('the page itself never scrolls', () => {
  test.use(VIEWPORTS.wide);

  test('Mail with forty folders with unread mail stays one window tall', async ({ page, open, api }) => {
    const labels = Array.from({ length: 40 }, (_, i) => `label-${i}`);
    await page.route(url => url.pathname === '/api/mail/folders', async route => {
      const { folders } = api.handle(new URL(route.request().url()), 'GET', null).body as { folders: object[] };
      await route.fulfill({ json: { folders: [...folders, ...labels.map((slug, i) => ({ id: `f-${slug}`, slug, display_name: `Label ${i}`, is_system: false,
        position: 10 + i, special_use: null, connected_account_ids: ['acct-work'], legacy_count: 0, mail_account_id: 'acct-work', total_count: 3, unread_count: 3 }))] } });
    });
    await page.route(url => url.pathname === '/api/mail/unread-counts', async route => {
      const counts = api.handle(new URL(route.request().url()), 'GET', null).body as { unreadByFolder: Record<string, number> };
      await route.fulfill({ json: { ...counts, unreadByFolder: { ...counts.unreadByFolder, ...Object.fromEntries(labels.map(slug => [slug, 3])) } } });
    });
    await open('/mail');
    const last = page.getByRole('navigation', { name: 'Mail folders' }).getByText('Label 39');
    await expect(last).toBeAttached();
    expect(await page.evaluate(() => document.scrollingElement!.scrollHeight)).toBeLessThanOrEqual(await page.evaluate(() => innerHeight));
    // Keyboard focus on the last folder scrolls the lists to it; the pages above them stay where they are.
    const mail = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Mail/ });
    const before = await mail.boundingBox();
    await last.evaluate(element => element.closest<HTMLElement>('a, button')!.focus());
    await expect(last).toBeInViewport();
    expect(await mail.boundingBox()).toEqual(before);
  });

  test('Mail with three accounts shows its folders in more than a sliver of the sidebar', async ({ page, open, api }) => {
    await page.route(url => url.pathname === '/api/mail/accounts', async route => {
      const { accounts } = api.handle(new URL(route.request().url()), 'GET', null).body as { accounts: object[] };
      await route.fulfill({ json: { accounts: [...accounts, { ...accounts[0], id: 'acct-club', email_address: 'ada@club.example.net', display_name: 'Club' }] } });
    });
    await open('/mail');
    const lists = page.getByRole('complementary', { name: 'Accounts and folders' });
    await expect(lists.getByText('Club', { exact: true })).toBeVisible();
    // What of the lists the window shows before any scrolling.
    const shown = await lists.evaluate(element => {
      const box = element.getBoundingClientRect(), frame = element.closest('nav')!.querySelector(':scope > .overflow-y-auto')!.getBoundingClientRect();
      return Math.min(box.bottom, element.parentElement!.getBoundingClientRect().bottom, frame.bottom) - box.top;
    });
    // The lists start under the last page, so this window has about 290 px for them before any scrolling.
    expect(shown).toBeGreaterThanOrEqual(280);
  });

  // Focusing an invisible input that is placed outside its scrolling area once scrolled the whole app out of the window: a black page.
  const SETTINGS = ['account', 'security', 'ai-access', 'notifications', 'appearance', 'app-lock', 'offline', 'pages', 'mail', 'mail-rules', 'chat', 'calendar', 'export', 'bin', 'delete'].map(section => `/settings?section=${section}`);
  const ADMIN = ['users', 'groups', 'address-books', 'calendars', 'settings', 'policies', 'backups', 'microsoft', 'google', 'server-mail', 'smime', 'security', 'security?tab=networks', 'logs'].map(page => `/admin/${page}`);
  test.describe('as an administrator', () => {
    test.use({ admin: true });

    for (const [name, paths] of [['Settings', SETTINGS], ['Admin', ADMIN]] as const) test(`focus on any control of ${name} brings it into view and leaves the app in place`, async ({ page, open, api }) => {
      test.setTimeout(300_000);
      await page.route('**/api/admin/policies', route => {
        const answer = api.handle(new URL(route.request().url()), 'GET', null).body as { policies: Record<string, object> };
        const outgoing = { value: 'notice', default: 'notice', source: 'default', values: ['notice', 'drafts', 'unmarked'], effect: null };
        return route.fulfill({ json: { ...answer, policies: { ...answer.policies, 'ai.outgoing': outgoing } } });
      });
      for (const path of paths) {
        await open(path);
        await page.locator('main h1').first().waitFor();
        if (path === '/admin/policies') await page.getByText('Let assistants send without UniHub adding a notice.').click();
        const problems = await page.evaluate(() => {
          const frame = document.querySelector('main')!.parentElement!;
          return [...document.querySelectorAll<HTMLElement>('main :is(a[href], button, input, select, textarea, [tabindex])')].flatMap(control => {
            control.focus();
            if (document.activeElement !== control) return [];
            const box = control.getBoundingClientRect(), moved = frame.scrollTop + document.scrollingElement!.scrollTop;
            frame.scrollTop = 0;
            const seen = box.bottom > 0 && box.top < innerHeight;
            return moved || !seen ? [`${control.id || control.getAttribute('aria-label') || control.textContent}: the app moved by ${moved}, the control stands at ${Math.round(box.top)}`] : [];
          });
        });
        expect(problems, path).toEqual([]);
      }
      // Some sections ask for data no picture needs; they show their error there, which is as good for this.
      api.unhandled.length = 0;
    });
  });
});

test.describe('P-12 keyboard focus is visible and follows the page', () => {
  test.use(VIEWPORTS.wide);

  test('Tab order runs sidebar, header, body, and every stop shows a focus ring', async ({ page, open }) => {
    await open('/mail');
    const regions: number[] = [];
    const missing: string[] = [];
    for (let step = 0; step < 50; step++) {
      await page.keyboard.press('Tab');
      const stop = await page.evaluate(() => {
        const element = document.activeElement as HTMLElement | null;
        if (!element || element === document.body) return null;
        const style = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        const ring = (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== 'none';
        const region = element.closest('nav[aria-label="Main"]') ? 0 : element.closest('header') ? 1 : 2;
        const label = element.getAttribute('aria-label') || element.innerText?.trim().split('\n')[0] || element.getAttribute('placeholder') || element.tagName;
        return { ring, region, label: label.slice(0, 60), inView: box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < innerHeight };
      });
      if (!stop) continue;
      regions.push(stop.region);
      if (!stop.ring) missing.push(`no focus ring on "${stop.label}"`);
      if (!stop.inView) missing.push(`"${stop.label}" is focused outside the visible page`);
    }
    expect(missing).toEqual([]);
    // The sidebar with the open page's lists first, then the page's header, then its body: the order follows the layout.
    expect(regions.length).toBeGreaterThan(40);
    expect(regions).toEqual([...regions].sort((a, b) => a - b));
    expect(new Set(regions)).toEqual(new Set([0, 1, 2]));
  });

  test('Ctrl+K opens search and Escape closes it', async ({ page, open }) => {
    await open('/mail');
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('combobox').or(dialog.getByRole('textbox')).first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    // No trap: Tab moves on through the page afterwards.
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
  });
});

test.describe('a highlighted row keeps its quieter text readable', () => {
  test.use({ ...VIEWPORTS.wide, theme: 'light' });

  test('the highlighted search result shows its second line in the highlight\'s text colour', async ({ page, open }) => {
    await page.route(url => url.pathname === '/api/search', route => route.fulfill({ json: { query: 'garden',
      results: [{ id: 'calendar:task-garden', type: 'todo', title: 'Water the garden', href: '/todo?task=task-garden', entity_id: 'task-garden', date: null, undated: true }] } }));
    await open('/mail');
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox').fill('garden');
    const row = dialog.getByRole('option', { name: /Water the garden/ });
    for (let press = 0; press < 3 && await row.getAttribute('aria-selected') !== 'true'; press++) await page.keyboard.press('ArrowDown');
    await expect(row).toHaveAttribute('aria-selected', 'true');
    const second = row.getByText('No date', { exact: true });
    // The muted grey has under 2:1 on the accent; the accent's own text colour is held at 4.5:1 in every look.
    expect(await second.evaluate(element => getComputedStyle(element).color)).toBe(await row.evaluate(element => getComputedStyle(element).color));
  });
});

test.describe('German texts keep their room', () => {
  test.use({ viewport: { width: 768, height: 1000 }, hasTouch: true, isMobile: true, locale: 'de-DE' });

  test('the folded sidebar and Calendar\'s header at 768 px, an export, a calendar account, the reading view\'s bar and a long Send from address at 360 px show their texts whole', async ({ page, open, settle, api }) => {
    const cut = (selector: string) => page.locator(selector).evaluateAll(elements => elements.filter(element => element.scrollWidth > element.clientWidth + 1).map(element => element.textContent));
    await open('/calendar');
    await page.getByRole('radio', { name: 'Woche', exact: true }).click();
    await settle();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('15. Juni bis 21. Juni 2026');
    expect(await cut('nav span, header h1, header h1 ~ button span')).toEqual([]);

    await page.setViewportSize({ width: 360, height: 780 });
    await page.locator('header button[aria-haspopup="dialog"]').click();
    await expect(page.getByRole('dialog').getByText(/aus einem E-Mail-Konto/)).toBeVisible();
    expect(await cut('[role="dialog"] section p')).toEqual([]);
    await open('/settings?section=export');
    await expect(page.getByText('E-Mail, Kontakte, Kalender und Aufgaben, Aufnahmen und Musik')).toBeVisible();
    expect(await cut('p')).toEqual([]);

    // Send from with no account chosen: the first account's address has a line of its own in the control, from its start, and is whole in the control's title.
    const address = 'katherine.johnson-example@accounting-office.example.com';
    const answer = (path: string) => api.handle(new URL(`http://loopback/api${path}`), 'GET', null).body as Record<string, any>;
    const notChosen = (path: string) => ({ ...answer(path).settings, default_mail_account_id: { ...answer(path).settings.default_mail_account_id, value: '' } });
    startWith(page, { settings: notChosen('/start') });
    await page.route(url => url.pathname === '/api/settings/values', route => route.fulfill({ json: { settings: notChosen('/settings/values') } }));
    await page.route(url => url.pathname === '/api/mail/accounts', route => route.fulfill({ json: { accounts: answer('/mail/accounts').accounts.map((account: object, index: number) => index ? account : { ...account, email_address: address }) } }));
    await open('/settings?section=mail');
    const sendFrom = page.locator('#send-from');
    await expect(sendFrom).toHaveAttribute('title', address);
    await expect(sendFrom).toContainText('Erstes Konto');
    const control = (await sendFrom.boundingBox())!, line = (await sendFrom.getByText(address, { exact: true }).boundingBox())!;
    expect(line.x - control.x).toBeLessThan(20);
    expect(line.x + line.width).toBeLessThan(control.x + control.width);

    // The reading view's bar: the way to the original appearance takes a line of its own instead of running over the edge.
    await withSmime(page, 'unsigned');
    await open('/mail');
    await page.getByRole('button', { name: /^Grace Hopper/ }).click();
    const original = page.getByRole('button', { name: 'Ursprüngliches Aussehen der E-Mail' });
    await expect(original).toBeVisible();
    expect(await original.evaluate(button => button.parentElement!.scrollWidth - button.parentElement!.clientWidth)).toBeLessThanOrEqual(1);
  });
});

test.describe('the search in German', () => {
  test.use({ ...VIEWPORTS.wide, locale: 'de-DE' });

  test('a message\'s second line names a system folder as Mail does and any other folder by its own name', async ({ page, open }) => {
    const mail = (id: string, folder: string, folderName: string) => ({ id: `email:${id}`, type: 'mail', title: `Garden ${id}`, subtitle: `Sam Sender • ${folderName}`,
      sender: 'Sam Sender', folder, folder_name: folderName, href: `/mail?email=${id}`, entity_id: id, date: '2026-06-15T09:00:00.000Z' });
    await page.route(url => url.pathname === '/api/search', route => route.fulfill({ json: { query: 'garden', results: [mail('one', 'inbox', 'Inbox'), mail('two', 'clients_acme', 'Clients/Acme')] } }));
    await open('/mail');
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox').fill('garden');
    await expect(dialog.getByRole('option', { name: /Garden one/ })).toContainText('Sam Sender • Posteingang');
    await expect(dialog.getByRole('option', { name: /Garden two/ })).toContainText('Sam Sender • Clients/Acme');
  });
});

test.describe('P-02 theme is painted before the app runs and follows the choice', () => {
  test.use(VIEWPORTS.wide);
  // The Light Default page colour (src/index.css `--background` of `.light`).
  const LIGHT_PAGE = 'rgb(246, 247, 248)';

  /** Opens a page with the app script held back, to see what the first paint uses. */
  async function firstPaint(page: Page, path: string) {
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route(/\/assets\/index-[^/]+\.js$/, async route => { await held; await route.fallback(); });
    await page.goto(path, { waitUntil: 'commit' });
    await page.waitForFunction(() => document.documentElement.style.backgroundColor !== '');
    const before = await page.evaluate(() => ({
      mode: document.documentElement.classList.contains('light') ? 'light' : document.documentElement.classList.contains('dark') ? 'dark' : 'none',
      background: getComputedStyle(document.documentElement).backgroundColor,
      appMounted: !!document.getElementById('root')?.childElementCount,
    }));
    release();
    return before;
  }
  /** Mode, page colour and whether the browser bar colour (theme-color) matches the page. */
  const chrome = (page: Page) => page.evaluate(() => {
    const background = getComputedStyle(document.documentElement).backgroundColor;
    const hex = document.querySelector('meta[name="theme-color"]')?.getAttribute('content') ?? '';
    const channels = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)?.slice(1).map(part => parseInt(part, 16));
    return {
      mode: document.documentElement.classList.contains('light') ? 'light' : 'dark',
      background,
      barMatchesPage: !!channels && background === `rgb(${channels.join(', ')})`,
    };
  });

  test('Dark is the default and is painted before the app script', async ({ page, settle }) => {
    const before = await firstPaint(page, '/mail');
    expect(before).toEqual({ mode: 'dark', background: 'rgb(0, 0, 0)', appMounted: false });
    await settle();
    expect(await chrome(page)).toEqual({ mode: 'dark', background: 'rgb(0, 0, 0)', barMatchesPage: true });
  });

  test.describe('stored light', () => {
    test.use({ theme: 'light', colorScheme: 'dark' });
    test('a stored Light choice is painted before the app script, whatever the OS prefers', async ({ page, settle }) => {
      // index.html paints #f5f7fa before the stylesheet's own light page colour
      // takes over; the check holds the mode, not the last channel value.
      const before = await firstPaint(page, '/mail');
      expect(before).toEqual({ mode: 'light', background: 'rgb(245, 247, 250)', appMounted: false });
      await settle();
      expect(await chrome(page)).toEqual({ mode: 'light', background: LIGHT_PAGE, barMatchesPage: true });
    });
  });

  test('Settings switches Dark, Light and System, and the choice survives a reload', async ({ page, open, settle }) => {
    await open('/settings?section=appearance');
    const themes = page.getByRole('radiogroup', { name: 'Theme' });

    await themes.getByRole('radio', { name: 'Light' }).click();
    await expect(themes.getByRole('radio', { name: 'Light' })).toHaveAttribute('aria-checked', 'true');
    expect(await chrome(page)).toEqual({ mode: 'light', background: LIGHT_PAGE, barMatchesPage: true });
    await page.reload();
    await settle();
    expect(await chrome(page)).toEqual({ mode: 'light', background: LIGHT_PAGE, barMatchesPage: true });

    // System follows the OS preference, also when it changes while the page is open.
    await page.emulateMedia({ colorScheme: 'light' });
    await themes.getByRole('radio', { name: 'System' }).click();
    expect(await chrome(page)).toEqual({ mode: 'light', background: LIGHT_PAGE, barMatchesPage: true });
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(async () => (await chrome(page)).mode).toBe('dark');
    expect(await chrome(page)).toEqual({ mode: 'dark', background: 'rgb(0, 0, 0)', barMatchesPage: true });

    await themes.getByRole('radio', { name: 'Dark' }).click();
    await page.emulateMedia({ colorScheme: 'light' });
    await page.reload();
    await settle();
    expect(await chrome(page)).toEqual({ mode: 'dark', background: 'rgb(0, 0, 0)', barMatchesPage: true });
  });
});

test.describe('P-11 touch targets are big enough and never overlap', () => {
  test.use(VIEWPORTS.phone);

  test('the phone layout is measured with a coarse pointer', async ({ page, open }) => {
    await open('/todo');
    expect(await pointerIsCoarse(page)).toBe(true);
  });

  test('ToDo', async ({ page, open }) => {
    await open('/todo');
    expectOnlyKnown(await touchViolations(page), []);
  });

  test('the bottom bar has five targets of at least 44 px that do not overlap', async ({ page, open }) => {
    await open('/todo');
    const boxes = await page.locator('nav[aria-label="Main"].fixed a').evaluateAll(links => links.map(link => { const box = link.getBoundingClientRect(); return [Math.round(box.width), Math.round(box.height)]; }));
    expect(boxes).toHaveLength(5);
    for (const [width, height] of boxes) expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
    expectOnlyKnown(await touchViolations(page, 'nav[aria-label="Main"].fixed'), []);
  });

  // Mail's own list: the conversation view with a second page, whose "Next" stands at the right edge.
  for (const [name, screen, paths] of [['a short phone', { viewport: { width: 412, height: 560 } }, ['/recordings', '/mail']], ['a wide window', VIEWPORTS.wide, ['/mail']]] as const) {
    test.describe(`at the end of a list, ${name}`, () => {
      // A short screen, so the list runs under the floating action and has to end clear of it.
      test.use(screen);
      for (const path of paths) {
        test(`the floating action covers no control of the last row (${path}, ${name})`, async ({ page, open }) => {
          if (path === '/mail') {
            const settings = { mail_threaded_view: { value: true, source: 'user', locked: false } };
            startWith(page, { settings });
            await page.route(url => url.pathname === '/api/settings/values', route => route.fulfill({ json: { settings } }));
            const threads = Array.from({ length: 50 }, (_, i) => ({ thread_key: `t${i}`, latest: { ...EMAILS[i % EMAILS.length], id: `conversation-${i}`, thread_key: `t${i}` },
              message_count: 1, unread_count: 0, total_count: 1, has_attachments: true, is_starred: false, participants: [{ address: 'grace@example.com', name: 'Grace Hopper' }] }));
            await page.route(url => url.pathname === '/api/mail/threads', route => route.fulfill({ json: { threads, pagination: { total: null, limit: 50, offset: 0, page: 1, totalPages: null, hasMore: true, next_cursor: 'next' } } }));
          }
          await open(path);
          if (path === '/mail') await expect(page.getByRole('navigation', { name: 'Conversation pages' })).toBeAttached();
          const overlaps = await page.evaluate(() => {
            const action = document.querySelector('[data-floating-action] > *')!.getBoundingClientRect();
            const body = [...document.querySelectorAll('main .overflow-y-auto, main .overflow-auto')].find(list => list.scrollHeight > list.clientHeight);
            if (!body) return ['the list does not reach the floating action'];
            body.scrollTop = body.scrollHeight;
            return [...body.querySelectorAll('button, a[href], svg[aria-label]')].filter(control => {
              const box = control.getBoundingClientRect();
              return box.width > 0 && box.right > action.left && box.left < action.right && box.bottom > action.top && box.top < action.bottom;
            }).map(control => control.getAttribute('aria-label') || control.textContent || control.tagName);
          });
          expect(overlaps).toEqual([]);
        });
      }
    });
  }

  // Team tasks: the circle, the title, the initials or the assign icon and the menu of a board's line and of a row, and the picker's sheet.
  for (const [name, path] of [['a board', '/todo?view=board&list=cal-launch'], ['a board by state', '/todo?view=board&list=cal-launch&by=state'], ['a board by person', '/todo?view=board&list=cal-launch&by=person'],
    ['a project\'s board by person', '/todo?view=board&project=team-checklist&by=person'],
    ['Assigned to me', '/todo?view=assigned'], ['a list with tasks given to people', '/todo?list=cal-launch']] as const) {
    test(`ToDo, ${name}`, async ({ page, open }) => {
      await teamTasks(page, { board: path.includes('view=board') });
      await open(path);
      expectOnlyKnown(await touchViolations(page), []);
    });
  }

  // A parent's twist is a target of its own at the row's left edge; the row and its pin keep theirs.
  test('Mail, the folders sheet with subfolders', async ({ page, open }) => {
    await mailPins(page, { tree: true });
    await open('/mail');
    await page.locator('h1 + button[aria-haspopup="dialog"]').click();
    await expect(page.getByRole('button', { name: 'Subfolders of Clients', exact: true })).toBeVisible();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
  });

  test('Mail, the "Move to" sheet', async ({ page, open }) => {
    await open('/mail');
    await page.getByRole('button', { name: /^Select Re: Design review/ }).click();
    await page.getByRole('button', { name: 'Move selected' }).click();
    const sheet = page.getByRole('dialog', { name: 'Move to' });
    const heights = await sheet.getByRole('option').evaluateAll(rows => rows.map(row => Math.round(row.getBoundingClientRect().height)));
    expect(heights.length).toBeGreaterThan(3);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
  });

  test('ToDo, the assignee picker', async ({ page, open, settle }) => {
    await teamTasks(page, { board: true });
    await open('/todo?view=board&list=cal-launch');
    await page.getByRole('button', { name: 'More actions for Collect quotes from three print shops' }).click();
    await page.getByRole('menuitem', { name: 'Assign…' }).click();
    await page.getByPlaceholder('Name or email').pressSequentially('ex');
    await expect(page.getByText('Share to assign').first()).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
  });

  test('Mail list', async ({ page, open }) => {
    await open('/mail');
    expectOnlyKnown(await touchViolations(page), []);
  });

  test('Composer', async ({ page, open, settle }) => {
    await open('/mail');
    await page.getByRole('button', { name: 'Compose', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    // With files attached: their chips share the message's toolbar row.
    await page.locator('#compose-attachments-dialog').setInputFiles([SYNTHETIC_PDF, SYNTHETIC_JPG]);
    await expect(page.getByRole('list', { name: 'Attachments' }).getByRole('button')).toHaveCount(2);
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);

    // The question on closing, asked while the change is not saved yet: its three buttons stand apart by one gap.
    await page.route(url => url.pathname.startsWith('/api/mail/drafts'), () => {});
    await page.getByLabel('Subject').fill('Lamps');
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).first().click();
    const buttons = await page.getByRole('alertdialog').getByRole('button').evaluateAll(all => all.map(button => button.getBoundingClientRect()).map(box => [box.top, box.bottom]).sort((a, b) => a[0] - b[0]));
    expect(buttons.slice(1).map(([top], index) => Math.round(top - buttons[index][1]))).toEqual([8, 8]);
  });

  test('Recordings', async ({ page, open }) => {
    await open('/recordings');
    expectOnlyKnown(await touchViolations(page), []);
  });

  test('Contacts list and detail', async ({ page, open }) => {
    await open('/contacts');
    expectOnlyKnown(await touchViolations(page), []);
    await open('/contacts?contact=c-1');
    expectOnlyKnown(await touchViolations(page), []);
  });

  test('Chat: the list and a chat with every kind of message', async ({ page, open, settle }) => {
    await withChat(page);
    await open('/chat');
    await expect(page.getByRole('list', { name: 'Chats' })).toBeVisible();
    expectOnlyKnown(await touchViolations(page), []);
    // An open chat lies over the page and its bottom bar: only the chat is measured.
    await open('/chat?c=chat-blair');
    await expect(page.getByText('And the holiday list?')).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page, 'section[aria-label="Chat with Blair Example"]'), []);
  });

  test('Chat: a group chat, its people and a new group chat', async ({ page, open, settle }) => {
    await withChat(page);
    await open('/chat?c=chat-planning');
    await expect(page.getByText('@Ada Example', { exact: true })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page, 'section[aria-label="Chat with Warehouse planning"]'), []);
    await page.getByRole('button', { name: 'People in this chat' }).click();
    await expect(page.getByRole('button', { name: 'Leave chat' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
    await open('/chat');
    await page.getByRole('button', { name: 'New group' }).click();
    await expect(page.getByRole('checkbox', { name: /^Blair Example/ })).toBeVisible();
    // The dialog has grown to its size: a button measured while it opens is a hair under 40 px.
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
  });

  test('Calls: the dialog while someone calls, the call\'s screen and the calls in a chat', async ({ page, open, settle }) => {
    await withChat(page, { threads: CHAT_CALL_THREAD });
    await withCall(page, { incoming: true, state: 'ringing', here: false });
    await open('/chat');
    await expect(page.getByRole('alertdialog', { name: 'Blair Example is calling' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="alertdialog"]'), []);
    // A second tap meant for "Answer" must not hang up: once answered, "Hang up" is not where "Answer" was.
    const answer = (await page.getByRole('button', { name: 'Answer' }).boundingBox())!;
    await withCall(page, { incoming: true, state: 'connecting' });
    await open('/chat');
    const hangUp = (await page.getByRole('button', { name: 'Hang up' }).boundingBox())!;
    expect(hangUp.x + hangUp.width <= answer.x || hangUp.x >= answer.x + answer.width || hangUp.y + hangUp.height <= answer.y || hangUp.y >= answer.y + answer.height).toBe(true);
    await withCall(page, { state: 'active', answered_at: CALL_ANSWERED_AT, silenced: true });
    await open('/chat?c=chat-blair');
    await expect(page.getByRole('dialog', { name: 'Blair Example' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
    // Put aside, the call leaves the chat and its entries to be measured, each with "Call back".
    await page.getByRole('button', { name: 'Hide' }).click();
    await expect(page.getByRole('button', { name: 'Back to the call with Blair Example' })).toBeVisible();
    expectOnlyKnown(await touchViolations(page, 'section[aria-label="Chat with Blair Example"]'), []);
  });

  test('Calls: a group call\'s ring, its screen with eight people where "Leave" is not where "Answer" was, and the bar with "Join" in the chat', async ({ page, open, settle }) => {
    await withChat(page, { threads: CHAT_GROUP_CALL_THREAD, groupCalls: groupCallGoingOn(3) });
    await withCall(page, GROUP_CALL_RINGING);
    await open('/chat');
    await expect(page.getByRole('alertdialog', { name: 'Blair Example is calling' })).toContainText('Voice call in Warehouse planning');
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="alertdialog"]'), []);
    const answer = (await page.getByRole('button', { name: 'Answer' }).boundingBox())!;
    await withCall(page, groupCall(8));
    await open('/chat');
    await expect(page.getByRole('dialog', { name: 'Warehouse planning' }).getByRole('listitem')).toHaveCount(8);
    await settle();
    const leave = (await page.getByRole('button', { name: 'Leave' }).boundingBox())!;
    expect(leave.x + leave.width <= answer.x || leave.x >= answer.x + answer.width || leave.y + leave.height <= answer.y || leave.y >= answer.y + answer.height).toBe(true);
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
    // Not in the call: the chat offers it, and each earlier call "Call back".
    await page.addInitScript(() => { delete (window as { uiRegressionCall?: unknown }).uiRegressionCall; });
    await open('/chat?c=chat-planning');
    await expect(page.getByRole('button', { name: 'Join', exact: true })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page, 'section[aria-label="Chat with Warehouse planning"]'), []);
  });

  test('Calls: on the app\'s call screen at 360 px the sound button keeps one row, and "Hang up" is not where "Answer" was', async ({ page, open, settle }) => {
    await withChat(page, { threads: CHAT_CALL_THREAD });
    // The app's call screen: its user agent, and a bridge that names two routes and answers every question.
    await page.addInitScript(() => {
      const agent = `${navigator.userAgent} UniHubAndroid/0.35.0 (35000) UniHubBridge/5 UniHubCallScreen`;
      Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => agent });
      const routes = [{ id: 'earpiece', kind: 'earpiece', name: 'Earpiece', active: true }, { id: 'speaker', kind: 'speaker', name: 'Speaker', active: false }];
      const listeners = new Set<(event: { data: string }) => void>();
      const tell = (data: unknown) => listeners.forEach(listener => listener({ data: JSON.stringify(data) }));
      (window as unknown as { UniHubAndroid: unknown }).UniHubAndroid = {
        postMessage: (raw: string) => { const { id } = JSON.parse(raw); if (id) setTimeout(() => tell({ id, ok: true, due: false })); },
        addEventListener: (_type: string, listener: (event: { data: string }) => void) => { listeners.add(listener); setTimeout(() => tell({ type: 'call', routes })); },
        removeEventListener: (_type: string, listener: (event: { data: string }) => void) => { listeners.delete(listener); },
      };
    });
    await page.setViewportSize({ width: 360, height: 780 });
    await withCall(page, { incoming: true, state: 'ringing', here: false });
    await open('/call?id=call-1');
    const answer = (await page.getByRole('button', { name: 'Answer' }).boundingBox())!;
    await withCall(page, { incoming: true, state: 'connecting' });
    await open('/call?id=call-1');
    await expect(page.getByRole('button', { name: 'Sound: Earpiece' })).toBeVisible();
    await settle();
    const [hangUp, mute, sound] = await Promise.all(['Hang up', 'Mute', 'Sound: Earpiece'].map(async name => (await page.getByRole('button', { name }).boundingBox())!));
    expect(new Set([hangUp.y, mute.y, sound.y]).size, 'one row').toBe(1);
    expect(hangUp.x + hangUp.width <= answer.x || hangUp.x >= answer.x + answer.width || hangUp.y + hangUp.height <= answer.y || hangUp.y >= answer.y + answer.height).toBe(true);
    expectOnlyKnown(await touchViolations(page, 'main'), []);
  });

  test('Chat: files in a chat with two waiting to be sent, the recorder and search results', async ({ page, open, settle }) => {
    await withChat(page);
    await silentMicrophone(page);
    await open('/chat?c=chat-finley');
    await attachChatFiles(page);
    await settle();
    expectOnlyKnown(await touchViolations(page, 'section[aria-label="Chat with Finley Example"]'), []);
    await page.getByRole('button', { name: 'Record a voice message' }).click();
    await expect(page.getByRole('timer')).toHaveText('0:00');
    expectOnlyKnown(await touchViolations(page, 'section[aria-label="Chat with Finley Example"]'), []);
    await open('/chat');
    await page.getByRole('searchbox', { name: 'Search chats and messages' }).fill('plan');
    await expect(page.getByRole('region', { name: 'Search results' })).toBeVisible();
    expectOnlyKnown(await touchViolations(page), []);
  });

  test('Chat: the passphrase chosen and entered, the new-key dialog and Settings › Chat', async ({ page, open, settle }) => {
    await withChat(page, { readiness: { state: 'enter-passphrase' } });
    await open('/chat');
    await expect(page.getByRole('button', { name: 'Start a new key…' })).toBeVisible();
    expectOnlyKnown(await touchViolations(page), []);
    await page.getByRole('button', { name: 'Start a new key…' }).click();
    await expect(page.getByRole('dialog', { name: 'Start a new key?' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
    await open('/settings?section=chat');
    await expect(page.getByRole('switch', { name: 'Read receipts' })).toBeVisible();
    expectOnlyKnown(await touchViolations(page), []);
  });

  test('Chat: a device that is not in Chat yet, with a code, and the dialog that approves one', async ({ page, open, settle }) => {
    await withChat(page, { readiness: { state: 'waiting', approvers: CHAT_DEVICES_IN_CHAT, code: '481516234', code_expires_at: '2026-06-15T09:38:20.000Z' }, approvals: [CHAT_APPROVAL] });
    await open('/chat');
    // The fixed engine hands out both at once: the dialog is measured first, then the screen under it.
    const dialog = page.getByRole('dialog', { name: 'A device asks to join your chats' });
    await expect(dialog.getByRole('button', { name: 'Approve' })).toBeVisible();
    await expect(dialog).toBeFocused();
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
    await dialog.getByRole('button', { name: 'This was not me' }).click();
    await expect(page.getByRole('dialog', { name: 'The request was removed' }).getByRole('button', { name: 'Sign that device out' })).toBeVisible();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Ask again' })).toBeVisible();
    expectOnlyKnown(await touchViolations(page), []);
  });

  test('A shared book, its bin, its share dialog and a company entry', async ({ page, open, settle }) => {
    await open('/contacts?book=book-suppliers');
    await expect(page.getByRole('button', { name: /^Maria Okafor/ })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page), []);
    await page.getByRole('radio', { name: /^Deleted/ }).click();
    await expect(page.getByRole('list', { name: 'Deleted items' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page), []);
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    await expect(page.getByRole('list', { name: 'People and groups to add' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
    await open('/contacts?book=company');
    await expect(page.getByRole('button', { name: /^Katherine/ })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page), []);
    await page.getByRole('button', { name: /^Katherine/ }).click();
    await expect(page.getByRole('region', { name: 'Groups' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page), []);
  });

  test('Shared calendars: the panel, a calendar\'s settings, its share dialog and an event a contributor reads', async ({ page, open, settle }) => {
    await sharedCalendars(page);
    await open('/calendar');
    await page.getByRole('button', { name: /calendars$/ }).first().click();
    await expect(page.getByRole('region', { name: 'Shared with me' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), [KNOWN_DEFECTS.calendarCheckboxes]);
    await page.getByRole('button', { name: 'Settings for Personal' }).click();
    await expect(page.getByRole('dialog', { name: 'Personal' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
    await page.getByRole('dialog', { name: 'Personal' }).getByRole('button', { name: 'Share', exact: true }).click();
    await expect(page.getByRole('list', { name: 'People and groups to add' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
    await open('/calendar');
    await page.getByRole('button', { name: /Weekly support meeting/ }).click();
    await expect(page.getByRole('dialog', { name: 'Event' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
  });

  test('Calendar: an offered calendar in the panel, the hand-over dialog and a custom repeat', async ({ page, open, settle }) => {
    await sharedCalendars(page, { offered: true });
    await open('/calendar');
    await page.getByRole('button', { name: /calendars$/ }).first().click();
    await expect(page.getByRole('region', { name: 'Offer of Support rota' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), [KNOWN_DEFECTS.calendarCheckboxes]);
    await page.getByRole('button', { name: 'Settings for Personal' }).click();
    await page.getByRole('dialog', { name: 'Personal' }).getByRole('button', { name: 'Hand over…' }).click();
    await expect(page.getByRole('radio', { name: /Blair Example/ })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]:has(#hand-over-search)'), []);
    await open('/calendar');
    await customRepeat(page);
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
  });

  test('Calendar: the calendars of an account and Outlook\'s nine colours', async ({ page, open, settle }) => {
    await outlookColours(page);
    await open('/calendar');
    await page.getByRole('button', { name: /calendars$/ }).first().click();
    await page.getByRole('button', { name: 'Actions for Work' }).click();
    await page.getByRole('menuitem', { name: 'Calendars of this account…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Calendars of Work' });
    await expect(dialog.getByRole('switch', { name: 'Team in UniHub' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
    await dialog.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: 'Settings for Team' }).click();
    await expect(page.getByRole('radiogroup', { name: 'Colour' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
  });

  test('Contact editor', async ({ page, open, settle }) => {
    await open('/contacts?contact=c-1');
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Edit contact' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
  });

  test('Merge review', async ({ page, open, settle }) => {
    await open('/contacts?view=duplicates');
    expectOnlyKnown(await touchViolations(page), []);
    await page.getByRole('region', { name: /Group of 2, high confidence/ }).first().getByRole('button', { name: 'Review and merge' }).click();
    await expect(page.getByRole('dialog', { name: 'Merge 2 contacts into one' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
  });

  test('Settings, Mail', async ({ page, open }) => {
    await open('/settings?section=mail');
    await expect(page.getByRole('heading', { name: 'Signatures' })).toBeVisible();
    expectOnlyKnown(await touchViolations(page), []);
  });

  test('Settings, Mail at the Swipe section', async ({ page, open }) => {
    await open('/settings?section=mail');
    await page.getByRole('heading', { name: 'Swipe' }).scrollIntoViewIfNeeded();
    const heights = await page.getByRole('region', { name: 'Swipe' }).getByRole('combobox').evaluateAll(rows => rows.map(row => Math.round(row.getBoundingClientRect().height)));
    expect(heights).toHaveLength(2);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
    expectOnlyKnown(await touchViolations(page), []);
  });

  // The export rows' Download, Stop and Delete; the bin rows' Restore and menu.
  test('Settings, Export my data', async ({ page, open, settle }) => {
    await open('/settings?section=export');
    await expect(page.getByRole('button', { name: 'Create export' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page), []);
  });

  test('Settings, Bin', async ({ page, open, settle }) => {
    await open('/settings?section=bin');
    await expect(page.getByRole('list', { name: 'Deleted items' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page), []);
  });

  // A long template must not push the dialog's buttons off the screen.
  test('Settings, App lock', async ({ page, open, settle }) => {
    await open('/settings?section=app-lock');
    await expect(page.getByRole('radio', { name: 'Off' })).toBeVisible();
    // The row is the tap target; its input is drawn by the row (RadioRow).
    await page.getByText('Chosen modules', { exact: true }).tap();
    await expect(page.getByRole('list', { name: 'Locked modules' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page), []);
  });

  test('Settings, the list with what waits', async ({ page, open, settle }) => {
    await open('/settings');
    await expect(page.getByRole('link', { name: /^Security and devices/ })).toContainText('devices');
    await settle();
    expectOnlyKnown(await touchViolations(page), []);
  });

  test('Settings, Security with Devices', async ({ page, open, settle }) => {
    await open('/settings?section=security');
    await expect(page.getByText('UniHub app 0.29.0 on Android')).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page), []);
  });

  // S/MIME: the reader's badge with its details, and the certificates in Settings › Mail.
  test('A signed message and Settings › Mail › Signing', async ({ page, open, settle }) => {
    await withSmime(page);
    await open('/mail');
    await page.getByRole('button', { name: /^Grace Hopper/ }).click();
    await page.getByRole('button', { name: 'Signed', exact: true }).click();
    await settle();
    // The reader covers the list on a phone: only what it shows is measured.
    expectOnlyKnown(await touchViolations(page, 'div:has(> [aria-label="Reader width"])'), []);
    await open('/settings?section=mail');
    await expect(page.getByRole('list', { name: 'Certificates of ada@work.example.com' }).getByRole('listitem')).toHaveCount(2);
    await settle();
    expectOnlyKnown(await touchViolations(page), []);
  });

  // The lock of a message no installed certificate opens, with its link to the certificates.
  test('An encrypted message that cannot be opened', async ({ page, open, settle }) => {
    await withSmime(page, 'locked');
    await open('/mail');
    await page.getByRole('button', { name: /^Grace Hopper/ }).click();
    await expect(page.getByRole('link', { name: 'Certificates in Settings' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page, 'div:has(> [aria-label="Reader width"])'), []);
  });

  // 0.30: the organisation's pages in a phone's hand.
  test.describe('as an administrator', () => {
    test.use({ admin: true });

    test('Server, S/MIME certificates with the result of an import', async ({ page, open, settle }) => {
      await open('/admin/smime');
      await importCertificates(page);
      await settle();
      expectOnlyKnown(await touchViolations(page), []);
    });

    // Security and logs: the two buttons of a flagged item, the tabs, a table's rows as blocks, the labels' buttons.
    for (const [name, path, shows] of [['Security, Review', '/admin/security', 'Acknowledge all (3)'], ['Security, Networks', '/admin/security?tab=networks', 'Add label'],
      ['Security, Checks', '/admin/security?tab=checks', 'Trust 172.20.0.8'], ['Logs, Activity', '/admin/logs', 'Find'], ['Logs, App log', '/admin/logs?tab=app', 'Load more'],
      ['Backups', '/admin/backups', 'Back up now']] as const) {
      test(`Server, ${name}`, async ({ page, open, settle }) => {
        await open(path);
        await expect(page.getByRole('button', { name: shows, exact: true })).toBeVisible();
        await settle();
        expectOnlyKnown(await touchViolations(page), []);
      });
    }

    test('Server, People', async ({ page, open, settle }) => {
      await open('/admin/users');
      await expect(page.getByRole('link', { name: 'Alex Example' })).toBeVisible();
      await settle();
      expectOnlyKnown(await touchViolations(page), []);
    });

    test('Server, a person', async ({ page, open, settle }) => {
      await open('/admin/users/user-alex');
      await expect(page.getByRole('link', { name: 'Edit: Groups and rules' })).toBeVisible();
      await settle();
      expectOnlyKnown(await touchViolations(page), []);
      // On a narrow phone the area title beside Back stays whole; the "People · name" pill gives way.
      await page.setViewportSize({ width: 360, height: 800 });
      expect(await page.getByRole('heading', { level: 1, name: 'Admin' }).evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      await page.setViewportSize(VIEWPORTS.phone.viewport);
      await page.getByRole('link', { name: 'Groups and rules', exact: true }).click();
      await expect(page.getByRole('switch', { name: 'Support: manager' })).toBeVisible();
      await settle();
      expectOnlyKnown(await touchViolations(page), []);
    });

    test('Server, Shared books', async ({ page, open, settle }) => {
      await open('/admin/address-books');
      await expect(page.getByRole('button', { name: 'Restore Trade fair 2025' })).toBeVisible();
      await settle();
      expectOnlyKnown(await touchViolations(page), []);
    });

    test('Server, Calendars and a calendar\'s menu', async ({ page, open, settle }) => {
      await open('/admin/calendars');
      await expect(page.getByRole('button', { name: 'Restore Summer party 2025' })).toBeVisible();
      await settle();
      expectOnlyKnown(await touchViolations(page), []);
      await page.getByRole('button', { name: 'Actions for Team meetings' }).click();
      await expect(page.getByRole('menuitem', { name: 'Hand over…' })).toBeVisible();
      await settle();
      expectOnlyKnown(await touchViolations(page, '[role="menu"]'), []);
    });

    test('Server, Policies: a chat retention that waits and the dialog of a shorter one', async ({ page, open, settle }) => {
      await page.route('**/api/admin/chat/retention-preview', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(RETENTION_WAITING) }));
      await open('/admin/policies');
      await page.getByRole('button', { name: 'Apply now…' }).scrollIntoViewIfNeeded();
      await settle();
      expectOnlyKnown(await touchViolations(page, '[data-testid="retention-pending"]'), []);
      await page.getByRole('combobox', { name: 'Delete chat messages after' }).click();
      await page.getByRole('option', { name: '30 days' }).click();
      await page.getByRole('button', { name: 'Save changes…' }).click();
      const dialog = page.getByRole('dialog', { name: 'Save the changed rules?' });
      await expect(dialog.getByText(/^128 messages and 9 files in 6 chats/)).toBeVisible();
      // The typed word comes first, then the password, then the buttons.
      await expect(dialog.getByLabel('Type DELETE to confirm')).toBeFocused();
      await settle();
      expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
    });

    test('Server, a group and its Add people dialog', async ({ page, open, settle }) => {
      await open('/admin/groups/grp-support');
      await expect(page.getByRole('switch', { name: 'Blair Example: manager' })).toBeVisible();
      await settle();
      expectOnlyKnown(await touchViolations(page), []);
      await page.getByRole('button', { name: 'Add people' }).click();
      await expect(page.getByRole('list', { name: 'People to add' })).toBeVisible();
      await settle();
      expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
    });
  });

  test('the two-factor reminder', async ({ page, open, settle }) => {
    const policies = { ...POLICIES_EFFECTIVE_TWO_FACTOR, two_factor: { required: true, grace_ends_at: '2026-06-20T09:00:00.000Z' } };
    await page.route('**/api/policies/effective', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(policies) }));
    startWith(page, { policies });
    await open('/todo');
    await expect(page.getByRole('button', { name: 'Set up now' })).toBeVisible();
    await settle();
    expectOnlyKnown(await touchViolations(page), []);
  });

  test('a long template keeps Save on screen', async ({ page, open, settle }) => {
    await open('/settings?section=mail');
    await page.getByRole('button', { name: 'New template' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Name').fill('Long');
    await dialog.getByRole('textbox', { name: 'Text' }).click();
    await page.keyboard.type('Line\n'.repeat(50));
    await settle();
    const save = dialog.getByRole('button', { name: 'Save' });
    await save.scrollIntoViewIfNeeded();
    const box = (await save.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
  });
});

// A chat on a phone takes the visible area, so with the keyboard open (a page
// about 560 px tall) the line being written and the newest message stay on
// screen, under the chat's own header.
test.describe('a chat keeps its composer and newest message above the keyboard', () => {
  test.use({ ...VIEWPORTS.phone, viewport: { width: 412, height: 560 } });

  test('typing in a chat at 412×560', async ({ page, open, settle }) => {
    await withChat(page);
    await open('/chat?c=chat-blair');
    const field = page.getByRole('textbox', { name: 'Message to Blair Example' });
    await field.click();
    await page.keyboard.type('One line\nand a second');
    await settle();
    const height = page.viewportSize()!.height;
    for (const control of [field, page.getByRole('button', { name: 'Send' }), page.getByRole('link', { name: 'Back to chats' })]) {
      const box = (await control.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
    }
    await expect(page.getByText('And the holiday list?')).toBeInViewport({ ratio: 1 });
    expect((await page.getByText('And the holiday list?').boundingBox())!.y).toBeLessThan((await field.boundingBox())!.y);
  });
});

// With the keyboard open the Android app's page is only about 560 to 600 px
// tall. The phone composer fills the screen from the very top, and typing the
// first line of the message must leave the message most of that screen: the
// field rows scroll away, the message keeps the room between the title bar and
// the toolbar pinned above the button bar (0.24.1, the maintainer's Android
// report; toolbar placement from 0.25.0).
test.describe('the phone composer leaves the message room with the keyboard open', () => {
  for (const [width, height] of [[412, 560], [450, 600]] as const) {
    test.describe(`${width}×${height}`, () => {
      test.use({ ...VIEWPORTS.phone, viewport: { width, height } });

      test(`typing one line shows at least 240 px of the message (${width}×${height})`, async ({ page, open, settle }) => {
        await open('/mail');
        await page.getByRole('button', { name: 'Compose', exact: true }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();
        await settle();
        // A file attached first: its chip stays in the toolbar row, not below the message.
        await page.locator('#compose-attachments-dialog').setInputFiles(SYNTHETIC_PDF);
        const editor = page.locator('#compose-body');
        await editor.click();
        await page.keyboard.type('Hello');
        await settle();
        const chip = page.getByRole('list', { name: 'Attachments' }).getByRole('button');
        await expect(chip).toHaveText('.pdf');
        // Autosave stores the file with the draft, and the chip says so.
        await expect(chip).toHaveAccessibleName(/^quarterly-report\.pdf, .*, Saved with the draft$/);
        // On screen: in the toolbar row pinned between the message and the button bar (0.25.0).
        const room = await dialog.evaluate(element => {
          const form = element.querySelector('form')!;
          return { top: form.firstElementChild!.getBoundingClientRect().bottom - 1, bottom: form.lastElementChild!.getBoundingClientRect().top + 1 };
        });
        for (const control of [chip, dialog.getByRole('button', { name: 'Attach files' })]) {
          const box = (await control.boundingBox())!;
          expect(box.y).toBeGreaterThanOrEqual(room.top);
          expect(box.y + box.height).toBeLessThanOrEqual(room.bottom);
        }
        // The part of the editor that is on screen: clipped by every scrolling or
        // clipping box around it, and above the dialog's button bar.
        const visible = await editor.evaluate(element => {
          let { top, bottom } = element.getBoundingClientRect();
          for (let box = element.parentElement; box; box = box.parentElement) {
            const { overflowY } = getComputedStyle(box);
            if (overflowY === 'visible') continue;
            const rect = box.getBoundingClientRect();
            top = Math.max(top, rect.top); bottom = Math.min(bottom, rect.bottom);
          }
          // The toolbar and the buttons are pinned below the scroller.
          const form = element.closest('form')!;
          const pinned = form.children[1]!.getBoundingClientRect();
          return Math.min(bottom, pinned.top, window.innerHeight) - top;
        });
        expect(visible).toBeGreaterThanOrEqual(240);
        // The typed line is on screen too, not hidden under the title bar.
        const caretLine = await editor.evaluate(element => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const rect = range.getBoundingClientRect();
          return { top: rect.top, bottom: rect.bottom };
        });
        expect(caretLine.top).toBeGreaterThanOrEqual(0);
        expect(caretLine.bottom).toBeLessThanOrEqual(height);
        // Full screen: the composer starts at the very top and spans the width.
        const frame = (await dialog.boundingBox())!;
        expect({ x: frame.x, y: frame.y, width: frame.width }).toEqual({ x: 0, y: 0, width });
      });
    });
  }
});

// The notice of the data rules with every rule in force, on a small
// phone (360×640). The dialog stays inside the viewport, its rules scroll and
// the title and OK can be read and tapped; no control of it is cut off.
const EVERY_RULE = [
  'Your administrator does not allow Download mode for new mail accounts.',
  'Your administrator does not allow Sync mode for new mail accounts.',
  'New mail accounts use Download mode and delete mail at the provider.',
  'Your administrator requires mail to be deleted at the provider once it is downloaded.',
  'Your backups always include downloaded mail.',
  'Your administrator does not allow creating backups.',
  'Your administrator does not allow restoring backups.',
  'Your administrator does not allow deleting backups.',
  'Your backups are kept at least 365 days: until then nobody can delete them.',
  'Your administrator does not allow adding mail or calendar accounts.',
  'Your administrator does not allow removing mail or calendar accounts.',
  'Your administrator does not allow resetting an account\'s data.',
  'Your administrator does not allow deleting your account.',
  'Your administrator does not allow deleting all data of a page.',
  'Your administrator does not allow deleting items from the bin for good.',
];
const SMALL_PHONE = { viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true } as const;

test.describe('the full rules notice fits a small phone', () => {
  test.use(SMALL_PHONE);
  for (const theme of THEMES) {
    test.describe(theme, () => {
      test.use({ theme });

      test(`every rule, 360×640 (${theme})`, async ({ page, open, settle, api }) => {
        // The person's rules: the synthetic answer with every rule in force and not yet confirmed (a page route answers before the context's router).
        const base = api.handle(new URL(`${process.env.UNIHUB_UI_ORIGIN}/api/policies/effective`), 'GET', null).body as Record<string, unknown>;
        const policies = { ...base, revision: 3, acknowledged_revision: 2, rules: EVERY_RULE };
        await page.route('**/api/policies/effective', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(policies) }));
        startWith(page, { policies });
        await page.route('**/api/policies/acknowledge', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ acknowledged_revision: 3 }) }));
        await open('/todo');
        const dialog = page.getByRole('dialog', { name: 'Your administrator changed the data rules' });
        await expect(dialog).toBeVisible();
        await settle();
        const { width, height } = SMALL_PHONE.viewport;
        const inside = (box: { x: number; y: number; width: number; height: number } | null, what: string) => {
          expect(box, `${what} has a box`).not.toBeNull();
          expect(box!.y, `${what} starts below the top edge`).toBeGreaterThanOrEqual(0);
          expect(box!.x, `${what} starts right of the left edge`).toBeGreaterThanOrEqual(0);
          expect(box!.y + box!.height, `${what} ends above the bottom edge`).toBeLessThanOrEqual(height + 0.5);
          expect(box!.x + box!.width, `${what} ends left of the right edge`).toBeLessThanOrEqual(width + 0.5);
        };
        inside(await dialog.boundingBox(), 'the dialog');
        inside(await dialog.getByRole('heading', { name: 'Your administrator changed the data rules' }).boundingBox(), 'the title');
        const ok = dialog.getByRole('button', { name: 'OK' });
        inside(await ok.boundingBox(), 'OK');
        await expect(ok).toBeFocused();
        // The rules scroll inside the dialog: the last one comes into view without moving title or OK.
        const body = dialog.getByTestId('notice-body');
        expect(await body.evaluate(element => element.scrollHeight - element.clientHeight)).toBeGreaterThan(40);
        const items = dialog.getByRole('list', { name: 'Rules in force' }).getByRole('listitem');
        await expect(items).toHaveCount(EVERY_RULE.length);
        const okBefore = await ok.boundingBox();
        // Without a pointer: Tab reaches the rules (OK, Close, then the rules, as the focus loop wraps), the keys scroll them
        // until the last one is readable, and Tab goes on to the footer; Shift+Tab comes back.
        await page.keyboard.press('Tab');
        await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(body).toBeFocused();
        await page.keyboard.press('PageDown');
        await expect.poll(() => body.evaluate(element => element.scrollTop), { message: 'PageDown scrolls the rules' }).toBeGreaterThan(100);
        for (let step = 0; step < 12 && (await body.evaluate(element => element.scrollTop + element.clientHeight < element.scrollHeight - 1)); step++) await page.keyboard.press('ArrowDown');
        inside(await items.last().boundingBox(), 'the last rule, after the keys');
        expect(await ok.boundingBox()).toEqual(okBefore);
        await page.keyboard.press('Tab');
        await expect(dialog.getByRole('link', { name: 'Open Settings › Profile' })).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(ok).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Shift+Tab');
        await expect(body).toBeFocused();
        // A visible focus ring from the tokens on the region.
        expect(await body.evaluate(element => getComputedStyle(element).boxShadow)).not.toBe('none');
        expectOnlyKnown(await touchViolations(page, '[role="dialog"]'), []);
        await ok.tap();
        await expect(dialog).toBeHidden();
      });
    });
  }
});

// An Undo notice and the page's main button: on a wide window the notice stands
// above the button; on a phone above the bottom bar, with the button above it.
test.describe('a notice stands clear of the page\'s main button', () => {
  const placement = (page: Page) => page.evaluate(() => {
    const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    const [notice, action, bar] = [box('li[data-state="open"]'), box('[data-floating-action] > *'), document.querySelector('nav[aria-label="Main"].fixed')?.getBoundingClientRect()];
    const problems: string[] = [];
    if (notice.right > action.left && notice.left < action.right && notice.bottom > action.top && notice.top < action.bottom) problems.push('the notice and the button overlap');
    if (bar?.height) {
      if (notice.bottom > bar.top + 0.5) problems.push(`the notice ends at ${Math.round(notice.bottom)} px, below the bottom bar's top at ${Math.round(bar.top)} px`);
      if (action.bottom > notice.top + 0.5) problems.push('the button is not above the notice');
    } else if (notice.bottom > action.top + 0.5) problems.push('the notice is not above the button');
    return problems;
  });

  test.describe('Wide', () => {
    test.use(VIEWPORTS.wide);
    test('ToDo: the notice of a started task stands above New task (Wide)', async ({ page, open }) => {
      const [first] = TASKS;
      await page.route(url => url.pathname === `/api/calendar/events/${first.id}/todo-status`, route => route.fulfill({ json: { event: { ...first, todo_status: 'in_progress' } } }));
      await open('/todo');
      await page.getByRole('button', { name: `Start ${first.title}` }).click();
      await expect(page.locator('li[data-state="open"]')).toContainText('Undo');
      await expect.poll(() => placement(page)).toEqual([]);
    });
  });

  test.describe('Phone', () => {
    test.use(VIEWPORTS.phone);
    test('Mail: the notice of a message moved to Trash stands above the bottom bar, Compose above it (Phone)', async ({ page, open }) => {
      await page.route(url => url.pathname === '/api/mail/emails/bulk-delete', route => route.fulfill({ json: { sync_pending: false } }));
      await open('/mail');
      await page.getByRole('button', { name: /^Select Re: Design review/ }).click();
      await page.getByRole('button', { name: 'Delete selected' }).click();
      await expect(page.locator('li[data-state="open"]')).toContainText('Undo');
      await expect.poll(() => placement(page)).toEqual([]);
    });

    test('Sign in: with no bottom bar the notice stands at the bottom of the screen (Phone)', async ({ page, open }) => {
      await page.route('**/api/auth/me', route => route.fulfill({ status: 401, json: { error: 'Not signed in' } }));
      await page.route('**/api/auth/signup-mode', route => route.fulfill({ json: { signup_mode: 'open' } }));
      await page.route('**/api/auth/signin', route => route.fulfill({ status: 401, json: { error: 'Invalid login credentials' } }));
      startWith(page, null);
      await open('/auth');
      await page.getByLabel('Email').fill('ada@example.com');
      await page.getByLabel('Password').fill('not the password');
      await page.getByRole('button', { name: 'Sign in' }).click();
      const notice = page.locator('li[data-state="open"]');
      await expect(notice).toContainText('Sign in failed');
      await expect.poll(() => notice.evaluate(element => innerHeight - element.getBoundingClientRect().bottom)).toBe(16);
    });
  });
});
