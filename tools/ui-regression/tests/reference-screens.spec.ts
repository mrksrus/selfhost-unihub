// The reference screens of docs/UI_ACCEPTANCE.md "Baselines and approval":
// Mail with a message open (Wide), ToDo (Wide and Phone), Recordings library
// (Phone), Settings -> Appearance (Wide), the composer (Phone), since 0.26.0
// the contact detail, the contact editor and the merge review (Wide and
// Phone), and since 0.27.0 a ToDo row picked up by its handle, the new-task
// dialog with its list chooser open (Wide and Phone) and Settings -> Pages
// (Wide), and since 0.28.0 the bin
// (Wide and Phone) and Server settings -> Policies (Wide), and since 0.29.0
// Settings -> App lock (Wide and Phone), the whole-app lock screen (Phone), a
// module's lock screen (Wide), the required-by-your-administrator prompt
// (Phone), the Policies page at its App lock group (Wide) and Settings ->
// Security with Devices (Wide), and since 0.30.0 Server -> People, a person,
// Groups and a group's rules (Wide), the setup link page and the required
// two-factor set-up (Phone), and since 0.31.0 a shared address book with a
// contact open and its share dialog (Wide), the book's list and a company
// directory entry (Phone) and Server -> Shared books (Wide), and since 0.32.0
// the calendars others share and a calendar's share dialog (Wide), an event
// as a contributor reads it (Phone), an offered calendar, the hand-over
// dialog, Server -> Calendars and the calendars of a leaving person (Wide)
// and a custom repeat rule (Phone), and Chat with an open chat at
// its newest and at its first messages (Wide), the list and an open chat
// (Phone), and the chat passphrase chosen and entered and Settings -> Chat
// (Wide and Phone), and a group chat and its people, files in a chat, the
// voice recorder and chat search (Wide and Phone), and the save dialog of a
// shorter chat retention and a retention that waits on Server -> Policies
// (Wide and Phone), and Chat on a device that is not in it yet (as it
// opens, with the code of a request, and with no other device in Chat) and
// the dialog that approves such a device (Wide and Phone), each in Dark
// Default and Light Default.
// And the Microsoft 365 registration and "Sign in with Microsoft" in the add
// dialog (Wide) and a mailbox that waits for its sign-in (Phone).
// And the Google registration and "Sign in with Google" in the add dialog
// (Wide) and a connected Google mailbox with its calendars (Phone).
// And a list's board by project, by state and by person (Wide and Phone),
// "Assigned to me" (Phone) and the assignee picker with its share offer (Wide).
// And S/MIME: the administrator's page (Wide and Phone), Settings -> Mail ->
// Signing and the composer's Security button (Wide) and the reader's badge
// (Wide and Phone).
// And ToDo in every other look and the folded sidebar (Wide).
// And a task's row under the mouse, a task open beside its board and the
// list of keyboard shortcuts (Wide), and the "Move to" sheet, a task from
// an email given to someone, a message swiped far enough to delete it and
// Settings -> Mail at its Swipe section (Phone).
// And ToDo while its list is asked for again (Phone) and after that failed (Wide).
// And a conversation in Mail's list and reader, and Mail with pinned folders (Wide).
// And Admin -> Backups with and without the key card, Settings -> Export my
// data and the first-run page of a new installation (Wide and Phone).
// See docs/UI_BASELINES.md.
import { calendarStrips, chatPicturesDrawn, customRepeat, expect, expectBaseline, mailConversations, mailPins, outlookColours, sharedCalendars, silentMicrophone, startWith, teamTasks, test, THEMES, VIEWPORTS, weekWithHours, withCall, withChat, importCertificates, scrollToTop, withSmime, type Page } from '../support/test.ts';
import { MAIL_ACCOUNTS_WITH_EXCHANGE, MAIL_ACCOUNTS_WITH_GOOGLE, MAIL_ACCOUNTS_WITH_MICROSOFT, CALL_ANSWERED_AT, CHAT_APPROVAL, CHAT_CALL_THREAD, CHAT_DEVICES_IN_CHAT, CHAT_GROUP_CALL_THREAD, GROUP_CALL_RINGING, groupCall, groupCallGoingOn, CURRENT_DEVICE_LOCKED, POLICIES_ADMIN_APP_LOCK, POLICIES_ADMIN_RETENTION, POLICIES_EFFECTIVE_APP_LOCK, POLICIES_EFFECTIVE_TWO_FACTOR, RETENTION_WAITING, USER, ACTIVITY_ENTRIES, ACTIVITY_NOTICE, SIGN_INS, INSTANCE_BACKUP } from '../support/fixtures.ts';

// The app lock's state is this browser's (a PIN record in IndexedDB
// `unihub-lock-v1`, as src/lib/app-lock/pin.ts keeps it) plus the server's
// answer for this device. A PIN record without a timeline asks at start; the
// pictures never unlock, so the hash is arbitrary.
async function seedPin(page: Page) {
  await page.addInitScript((userId: string) => {
    const request = indexedDB.open('unihub-lock-v1', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('pins')) db.createObjectStore('pins', { keyPath: 'userId' });
      if (!db.objectStoreNames.contains('timeline')) db.createObjectStore('timeline', { keyPath: 'userId' });
    };
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(['pins'], 'readwrite');
      tx.objectStore('pins').put({ v: 1, userId, salt: new Uint8Array(16), iterations: 1000, hash: new Uint8Array(32), failures: 0, waitUntil: null, createdAt: Date.now() });
      tx.oncomplete = () => db.close();
    };
  }, USER.id);
}
/** This device locks Mail and Contacts under the administrator's rule; `scope` overrides what it locks, `meets` whether it has a method. */
async function lockedDevice(page: Page, { scope = CURRENT_DEVICE_LOCKED.settings.app_lock_scope.value, meets = true }: { scope?: string[]; meets?: boolean } = {}) {
  // A device short of the requirement reports no lock yet (otherwise its PIN would count as lost, not missing).
  const body = { ...CURRENT_DEVICE_LOCKED, device: { ...CURRENT_DEVICE_LOCKED.device, lock: meets ? CURRENT_DEVICE_LOCKED.device.lock : null },
    settings: { ...CURRENT_DEVICE_LOCKED.settings, app_lock_scope: { ...CURRENT_DEVICE_LOCKED.settings.app_lock_scope, value: scope } }, compliance: { ...CURRENT_DEVICE_LOCKED.compliance, meets } };
  await page.route('**/api/devices/current', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }));
  await page.route('**/api/settings/values/device', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ device_id: body.device.id, settings: body.settings }) }));
  // The rules that put the floors there, with the server's reasons beside the greyed choices.
  await page.route('**/api/policies/effective', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(POLICIES_EFFECTIVE_APP_LOCK) }));
  startWith(page, { device: body, policies: POLICIES_EFFECTIVE_APP_LOCK });
}

/** A setup link's token as the address carries it; synthetic, the fixture router accepts any. */
const INVITE_TOKEN = 'c3ludGhldGljLXNldHVwLWxpbmstdG9rZW4tMDEyMzQ1Njc4OQ';

// A row picked up with the keyboard (P-29, D29/D31): Space on the ≡ handle
// lifts the row with everything it holds; the picture shows that state.
async function pickUpRow(page: Page, title: string) {
  const handle = page.getByRole('button', { name: `Reorder ${title}` });
  await handle.focus();
  await page.keyboard.press('Space');
  await expect(handle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('status').filter({ hasText: `Picked up ${title}` })).toHaveCount(1);
}

// A folder of the Work account picked up and held over the middle of another, which takes the ring: with the mouse, or
// with a finger after the hold. It is not let go; `release` ends the drag without a move.
async function holdFolderOnto(page: Page, name: string, onto: string, touch: boolean) {
  const row = (text: string) => page.getByRole('button', { name: text, exact: true });
  const from = (await row(name).boundingBox())!, to = (await row(onto).boundingBox())!;
  // Gripped at its left and held further right, the copy under the pointer leaves the other folder's name in view.
  const start = { x: from.x + 40, y: from.y + from.height / 2 }, end = { x: to.x + 150, y: to.y + to.height / 2 };
  const steps = [1, 2, 3, 4, 5, 6].map(step => ({ x: start.x + (end.x - start.x) * step / 6, y: start.y + (end.y - start.y) * step / 6 }));
  if (touch) await page.evaluate(async ({ start, steps }) => {
    const target = document.elementFromPoint(start.x, start.y)!;
    const send = (type: string, point: { x: number; y: number }) => {
      const finger = new Touch({ identifier: 7, target, clientX: point.x, clientY: point.y, radiusX: 2, radiusY: 2, force: 1 });
      target.dispatchEvent(new TouchEvent(type, { touches: [finger], targetTouches: [finger], changedTouches: [finger], bubbles: true, cancelable: true, composed: true }));
    };
    send('touchstart', start);
    await new Promise(resolve => setTimeout(resolve, 400));
    for (const point of steps) { send('touchmove', point); await new Promise(resolve => setTimeout(resolve, 30)); }
  }, { start, steps });
  else {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    // The copy under the pointer takes no hover, so the picture does not depend on when the browser notices it there.
    await page.addStyleTag({ content: 'nav :has(> ul > li.cursor-grabbing) { pointer-events: none; }' });
    for (const point of steps) await page.mouse.move(point.x, point.y);
  }
  await expect(page.locator('nav[aria-label="Mail folders"] li.ring-2')).toHaveCount(1);
}

// Manage folders with one folder's Move open: the folder it stands inside is chosen. The list stands with that row at its top.
async function moveInManageFolders(page: Page, path: string) {
  await page.getByRole('button', { name: 'Manage folders' }).click();
  const dialog = page.getByRole('dialog', { name: 'Mail folders' });
  await dialog.getByRole('button', { name: `Move ${path}`, exact: true }).click();
  const chooser = dialog.getByRole('combobox', { name: `Move ${path} inside` });
  await expect(chooser).toBeVisible();
  await chooser.evaluate(node => {
    let list = node.parentElement!;
    while (!/auto|scroll/.test(getComputedStyle(list).overflowY)) list = list.parentElement!;
    list.scrollTop += node.closest('.rounded-row')!.getBoundingClientRect().top - list.getBoundingClientRect().top;
  });
}

// The new-task dialog with its chooser open: the lists grouped by account,
// the server calendar greyed out for a task without a date.
// The tasks are asked for again behind the list (coming back to the window does it), and the answer fails.
async function refreshTasks(page: Page) {
  await page.route(url => url.pathname === '/api/calendar/events', route => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Synthetic failure' }) }));
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
}

async function openNewTaskChooser(page: Page) {
  await page.getByRole('button', { name: 'New task', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New task' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('combobox', { name: 'List' }).click();
  await expect(page.getByRole('option', { name: /Team/ })).toBeVisible();
}

// The chat passphrase where it is chosen (first Chat open) and entered (a new device), and Settings -> Chat.
function chatPassphraseAndSettings(viewport: 'wide' | 'phone', theme: string) {
  test.describe(`chat passphrase and settings (${viewport}, ${theme})`, () => {
    test.use(VIEWPORTS[viewport]);

    test(`choose the chat passphrase (${viewport}, ${theme})`, async ({ page, open, settle }) => {
      await withChat(page, { readiness: { state: 'choose-passphrase' } });
      await open('/chat');
      // Long enough and of two kinds, so the hint under the field reads "Strong."
      await page.getByLabel('Chat passphrase').fill('correct horse battery');
      await expect(page.getByText('Strong.')).toBeVisible();
      await settle();
      await expectBaseline(page, `chat-passphrase-choose-${viewport}-${theme}.png`);
    });

    test(`enter the chat passphrase (${viewport}, ${theme})`, async ({ page, open, settle }) => {
      await withChat(page, { readiness: { state: 'enter-passphrase' } });
      await open('/chat');
      await expect(page.getByRole('button', { name: 'Start a new key…' })).toBeVisible();
      await settle();
      await expectBaseline(page, `chat-passphrase-enter-${viewport}-${theme}.png`);
    });

    // After the update, on a device that holds the history: why the passphrase is asked, that any device will do, and no "Not now".
    test(`the chat passphrase while the encryption is strengthened (${viewport}, ${theme})`, async ({ page, open, settle }) => {
      await withChat(page, { readiness: { state: 'enter-passphrase', upgrade: true }, holdsHistoryKey: true });
      await open('/chat');
      await expect(page.getByRole('button', { name: 'I forgot it…' })).toBeVisible();
      await settle();
      await expectBaseline(page, `chat-passphrase-upgrade-${viewport}-${theme}.png`);
    });

    // A device that is not in Chat yet: the two ways in and why a new key cannot be started; the code of a request; no other device in Chat.
    for (const [name, waiting, shows] of [
      ['chat-waiting', { approvers: CHAT_DEVICES_IN_CHAT, code: null, code_expires_at: null }, 'Ask for approval'],
      ['chat-waiting-code', { approvers: CHAT_DEVICES_IN_CHAT, code: '481516234', code_expires_at: '2026-06-15T09:38:20.000Z' }, 'Ask again'],
      ['chat-waiting-alone', { approvers: [], code: null, code_expires_at: null }, 'Start a new key…'],
    ] as const) {
      test(`${name} (${viewport}, ${theme})`, async ({ page, open, settle }) => {
        await withChat(page, { readiness: { state: 'waiting', ...waiting } });
        await open('/chat');
        await expect(page.getByRole('button', { name: shows })).toBeVisible();
        await settle();
        await expectBaseline(page, `${name}-${viewport}-${theme}.png`);
      });
    }

    test(`a device asks to join the chats (${viewport}, ${theme})`, async ({ page, open, settle }) => {
      await withChat(page, { approvals: [CHAT_APPROVAL] });
      await open('/chat');
      await expect(page.getByRole('dialog', { name: 'A device asks to join your chats' }).getByRole('button', { name: 'Approve' })).toBeVisible();
      await settle();
      await expectBaseline(page, `chat-approval-${viewport}-${theme}.png`);
    });

    test(`settings chat (${viewport}, ${theme})`, async ({ page, open, settle }) => {
      await withChat(page);
      await open('/settings?section=chat');
      await expect(page.getByRole('button', { name: 'Set a new passphrase…' })).toBeVisible();
      await settle();
      await expectBaseline(page, `settings-chat-${viewport}-${theme}.png`);
    });
  });
}

// A call over the page: the dialog while someone calls, the call's screen in four of its states, and the calls' entries in the chat.
function calls(viewport: 'wide' | 'phone', theme: string) {
  test.describe(`calls (${viewport}, ${theme})`, () => {
    test.use(VIEWPORTS[viewport]);

    for (const [name, call, shows] of [
      ['call-ringing', { incoming: true, state: 'ringing', here: false }, 'Answer'],
      ['call-calling', { state: 'calling' }, 'Hang up'],
      ['call-active', { state: 'active', answered_at: CALL_ANSWERED_AT, through_server: true }, 'Hang up'],
      ['call-reconnecting', { state: 'reconnecting', answered_at: CALL_ANSWERED_AT, muted: true }, 'Hang up'],
      ['call-ended', { state: 'ended', ended: 'failed', answered_at: CALL_ANSWERED_AT, cause: 'proxy' }, 'Close'],
      // A group chat's call: the ring names who started it and the chat; then its people, two, five (two still rung, the own microphone off) and eight.
      ['call-group-ringing', GROUP_CALL_RINGING, 'Answer'],
      ['call-group-2', groupCall(2), 'Leave'],
      ['call-group-5', groupCall(5, { muted: true }), 'Leave'],
      ['call-group-8', groupCall(8), 'Leave'],
    ] as const) {
      test(`${name} (${viewport}, ${theme})`, async ({ page, open, settle }) => {
        await withChat(page);
        await withCall(page, call);
        await open('/chat');
        await expect(page.getByRole('button', { name: shows, exact: true })).toBeVisible();
        await settle();
        await expectBaseline(page, `${name}-${viewport}-${theme}.png`);
      });
    }

    // The call alone, as a notification of a call opens it and as the Android app's call screen loads it.
    if (viewport === 'phone') test(`call page (${viewport}, ${theme})`, async ({ page, open, settle }) => {
      await withChat(page);
      await withCall(page, { incoming: true, state: 'ringing', here: false });
      await open('/call?id=call-1');
      await expect(page.getByRole('button', { name: 'Answer', exact: true })).toBeVisible();
      await settle();
      await expectBaseline(page, `call-page-${viewport}-${theme}.png`);
    });

    test.describe('as an administrator', () => {
      test.use({ admin: true });
      test(`server settings with the calls' check (${viewport}, ${theme})`, async ({ page, open, settle }) => {
        await open('/admin/settings');
        await expect(page.getByText('Calls between networks: blocked by the reverse proxy', { exact: true })).toBeVisible();
        await settle();
        await expectBaseline(page, `server-settings-${viewport}-${theme}.png`);
      });
    });

    test(`calls in a chat (${viewport}, ${theme})`, async ({ page, open, settle }) => {
      await withChat(page, { threads: CHAT_CALL_THREAD });
      await open('/chat?c=chat-blair');
      await expect(page.getByText('Voice call, 5 min')).toBeVisible();
      await settle();
      await expectBaseline(page, `chat-calls-${viewport}-${theme}.png`);
    });

    // A group chat while its call goes on without the person: the bar with "Join" over the chat's earlier calls, and the bar of a full call.
    for (const [name, people, shows] of [['chat-call-bar', 3, '3 people are in it.'], ['chat-call-bar-full', 8, 'The call is full: 8 people are in it.']] as const) {
      test(`${name} (${viewport}, ${theme})`, async ({ page, open, settle }) => {
        await withChat(page, { threads: CHAT_GROUP_CALL_THREAD, groupCalls: groupCallGoingOn(people) });
        await open('/chat?c=chat-planning');
        await expect(page.getByText(shows, { exact: true })).toBeVisible();
        await expect(page.getByText('Voice call, 4 people, 12 min')).toBeVisible();
        await settle();
        await expectBaseline(page, `${name}-${viewport}-${theme}.png`);
      });
    }
  });
}

// Chat retention on Server -> Policies as the owner: the save dialog of a
// shorter time with the server's count, and the change that waits its 24 hours.
function chatRetention(viewport: 'wide' | 'phone', theme: string) {
  test.describe(`chat retention (${viewport}, ${theme})`, () => {
    test.use({ ...VIEWPORTS[viewport], admin: true });

    test(`the save dialog of a shorter chat retention (${viewport}, ${theme})`, async ({ page, open, settle }) => {
      await open('/admin/policies');
      await page.getByRole('combobox', { name: 'Delete chat messages after' }).click();
      await page.getByRole('option', { name: '30 days' }).click();
      await page.getByRole('button', { name: 'Save changes…' }).click();
      await expect(page.getByText(/^128 messages and 9 files in 6 chats/)).toBeVisible();
      await settle();
      await expectBaseline(page, `chat-retention-dialog-${viewport}-${theme}.png`);
    });

    test(`a chat retention that waits (${viewport}, ${theme})`, async ({ page, open, settle }) => {
      const answer = (body: unknown) => (route: { fulfill(response: object): Promise<void> }) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      await page.route('**/api/admin/policies', answer(POLICIES_ADMIN_RETENTION));
      await page.route('**/api/admin/chat/retention-preview', answer(RETENTION_WAITING));
      await open('/admin/policies');
      // From the row above, so that the rule shows whole with the two rules after it.
      await page.getByText('Read receipts', { exact: true }).evaluate(element => element.scrollIntoView({ block: 'start' }));
      await expect(page.getByRole('button', { name: 'Apply now…' })).toBeVisible();
      await settle();
      await expectBaseline(page, `chat-retention-pending-${viewport}-${theme}.png`);
    });
  });
}

// S/MIME: the administrator's page after an import and at its installed
// certificates (Wide) and the result list in a phone's hand, Settings › Mail ›
// Signing and the composer's Security button (Wide), and the reader's badge
// with its details open (Wide: signed; Phone: sender not confirmed).
function smime(theme: typeof THEMES[number]) {
  test.describe('S/MIME, wide', () => {
    test.use(VIEWPORTS.wide);

    test(`a signed message (wide, ${theme})`, async ({ page, open, settle }) => {
      await withSmime(page);
      await open('/mail');
      await page.getByRole('button', { name: /^Grace Hopper/ }).click();
      await page.getByRole('button', { name: 'Signed', exact: true }).click();
      await expect(page.getByText('Example Corp Issuing CA')).toBeVisible();
      await settle();
      await expectBaseline(page, `mail-signed-wide-${theme}.png`);
    });

    test(`settings, mail signing (wide, ${theme})`, async ({ page, open, settle }) => {
      await withSmime(page);
      await open('/settings?section=mail');
      await expect(page.getByRole('list', { name: 'Certificates of ada@work.example.com' }).getByRole('listitem')).toHaveCount(2);
      await scrollToTop(page.getByRole('heading', { name: 'Signing and encryption (S/MIME)' }));
      await settle();
      await expectBaseline(page, `settings-mail-signing-wide-${theme}.png`);
    });

    test(`the composer's Security button (wide, ${theme})`, async ({ page, open, settle }) => {
      await withSmime(page);
      await open('/mail');
      await page.getByRole('button', { name: 'Compose', exact: true }).click();
      await page.getByRole('button', { name: 'Security: this message is signed' }).click();
      await expect(page.getByRole('switch', { name: 'Sign this message' })).toBeChecked();
      await settle();
      await expectBaseline(page, `composer-security-wide-${theme}.png`);
    });

    test(`an encrypted message with a signature inside (wide, ${theme})`, async ({ page, api, open, settle }) => {
      await withSmime(page, 'signed', api);
      await open('/mail');
      await expect(page.getByLabel('Encrypted', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: /^Grace Hopper/ }).click();
      await page.getByRole('button', { name: 'Signed', exact: true }).click();
      await expect(page.getByText('Example Corp Issuing CA')).toBeVisible();
      await settle();
      await expectBaseline(page, `mail-encrypted-wide-${theme}.png`);
    });

    test(`the composer's Security button with recipients that have no certificate (wide, ${theme})`, async ({ page, open, settle }) => {
      await withSmime(page);
      await open('/mail');
      await page.getByRole('button', { name: 'Compose', exact: true }).click();
      await page.getByLabel('To', { exact: true }).fill('Grace Hopper <grace@example.com>, dana.reed@example.org, lee@partner.example.com');
      await page.getByRole('button', { name: 'Security: this message is signed' }).click();
      await page.getByRole('switch', { name: 'Encrypt this message' }).click();
      await expect(page.getByRole('button', { name: 'Send signed, not encrypted' })).toBeVisible();
      // The typed recipients are saved as a draft a moment later, which adds a line to the header.
      await expect(page.getByText(/^Draft saved/)).toBeVisible();
      await settle();
      await expectBaseline(page, `composer-encrypt-wide-${theme}.png`);
    });

    test.describe('as an administrator', () => {
      test.use({ admin: true });

      test(`S/MIME certificates after an import (wide, ${theme})`, async ({ page, open, settle }) => {
        await open('/admin/smime');
        await importCertificates(page);
        await settle();
        await expectBaseline(page, `admin-smime-wide-${theme}.png`);
      });

      test(`S/MIME certificates, the accounts that wait (wide, ${theme})`, async ({ page, open, settle }) => {
        await open('/admin/smime');
        await importCertificates(page);
        const waiting = page.getByRole('region', { name: 'Address not confirmed' });
        await waiting.getByRole('checkbox', { name: 'Select all' }).click();
        await waiting.getByRole('checkbox', { name: 'Robin Example, dana@example.org' }).click();
        await expect(waiting.getByText('4 of 5 selected')).toBeVisible();
        await scrollToTop(waiting.getByRole('heading', { name: 'Address not confirmed' }));
        await settle();
        await expectBaseline(page, `admin-smime-confirm-wide-${theme}.png`);
      });

      test(`S/MIME certificates, installed and trusted (wide, ${theme})`, async ({ page, open, settle }) => {
        await open('/admin/smime');
        const installed = page.getByRole('region', { name: 'Installed certificates' });
        await installed.getByRole('checkbox', { name: 'Casey Example, casey@example.com' }).click();
        await installed.getByRole('checkbox', { name: 'Alex Example, alex@example.com' }).first().click();
        await scrollToTop(page.getByRole('heading', { name: 'Installed certificates' }));
        await settle();
        await expectBaseline(page, `admin-smime-installed-wide-${theme}.png`);
      });
    });
  });

  test.describe('S/MIME, phone', () => {
    test.use(VIEWPORTS.phone);

    test(`a signed message whose issuer is not known (phone, ${theme})`, async ({ page, open, settle }) => {
      await withSmime(page, 'unverified');
      await open('/mail');
      await page.getByRole('button', { name: /^Grace Hopper/ }).click();
      await page.getByRole('button', { name: 'Signed, sender not confirmed' }).click();
      await expect(page.getByText('Hopper Family CA', { exact: true })).toBeVisible();
      await settle();
      await expectBaseline(page, `mail-signed-phone-${theme}.png`);
    });

    test(`an encrypted message that no installed certificate opens (phone, ${theme})`, async ({ page, open, settle }) => {
      await withSmime(page, 'locked');
      await open('/mail');
      await page.getByRole('button', { name: /^Grace Hopper/ }).click();
      await expect(page.getByRole('link', { name: 'Certificates in Settings' })).toBeVisible();
      await settle();
      await expectBaseline(page, `mail-encrypted-locked-phone-${theme}.png`);
    });

    test(`an encrypted message without a signature inside (phone, ${theme})`, async ({ page, open, settle }) => {
      await withSmime(page, 'unsigned');
      await open('/mail');
      await page.getByRole('button', { name: /^Grace Hopper/ }).click();
      await expect(page.getByText('Not signed: its content could have been changed on the way.')).toBeVisible();
      // The dark theme opens mail in its reading view; the notice about pictures belongs to the original appearance.
      const original = page.getByRole('button', { name: 'Original email appearance' });
      if (await original.isVisible()) await original.click();
      await expect(page.getByText(/^Remote images stay blocked/)).toBeVisible();
      await expect(page.getByRole('button', { name: /remote images/i })).toHaveCount(0);
      await settle();
      await expectBaseline(page, `mail-encrypted-unsigned-phone-${theme}.png`);
    });

    test.describe('as an administrator', () => {
      test.use({ admin: true });

      test(`the result of an import (phone, ${theme})`, async ({ page, open, settle }) => {
        await open('/admin/smime');
        await importCertificates(page);
        await scrollToTop(page.getByRole('heading', { name: 'Result' }));
        await settle();
        await expectBaseline(page, `admin-smime-phone-${theme}.png`);
      });

      test(`the accounts that waited, after "Install for selected" (phone, ${theme})`, async ({ page, open, settle }) => {
        await open('/admin/smime');
        await importCertificates(page);
        const waiting = page.getByRole('region', { name: 'Address not confirmed' });
        await waiting.getByRole('checkbox', { name: 'Select all' }).click();
        await waiting.getByRole('checkbox', { name: 'Robin Example, dana@example.org' }).click();
        await waiting.getByRole('button', { name: 'Install for selected…' }).click();
        const dialog = page.getByRole('dialog', { name: 'Install for 4 accounts?' });
        await dialog.getByLabel('Your password').fill('synthetic-password');
        await dialog.getByRole('button', { name: 'Install', exact: true }).click();
        await expect(waiting.getByText('0 of 1 selected')).toBeVisible();
        await scrollToTop(waiting.getByRole('heading', { name: 'Address not confirmed' }));
        await settle();
        await expectBaseline(page, `admin-smime-confirm-phone-${theme}.png`);
      });
    });
  });
}

// One screen in every look that is not its mode's default: cards told from the page, borders in both High contrast looks.
for (const [theme, look] of [['dark', 'oled'], ['dark', 'dim'], ['dark', 'contrast'], ['dark', 'colour-safe'], ['dark', 'neon'], ['light', 'paper'], ['light', 'contrast'], ['light', 'colour-safe']] as const) {
  test.describe(`${theme} ${look}`, () => {
    test.use({ ...VIEWPORTS.wide, theme, colorScheme: theme });

    test(`todo (wide, ${theme} ${look})`, async ({ page, open }) => {
      await page.addInitScript(([mode, id]) => localStorage.setItem(`unihub:theme:${mode}`, id), [theme, look]);
      await open('/todo');
      await expectBaseline(page, `todo-wide-${theme}-${look}.png`);
    });
  });
}

// Admin › Security at Review and Admin › Logs at Activity, and Settings › Security with the sign-ins and the person's own activity.
function securityAndLogs(viewport: 'wide' | 'phone', theme: (typeof THEMES)[number]) {
  test.describe(`security and logs, ${viewport}`, () => {
    test.use({ ...VIEWPORTS[viewport], admin: true });

    test(`security review (${viewport}, ${theme})`, async ({ page, open, settle }) => {
      startWith(page, { security: { activity: true, new_sign_ins: { count: 0, latest: null }, findings: 3 } });
      await open('/admin/security');
      await expect(page.getByRole('button', { name: 'Acknowledge all (3)' })).toBeVisible();
      await settle();
      await expectBaseline(page, `admin-security-review-${viewport}-${theme}.png`);
    });

    test(`activity log (${viewport}, ${theme})`, async ({ page, open, settle }) => {
      startWith(page, { security: { activity: true, new_sign_ins: { count: 0, latest: null }, findings: 0 } });
      await open('/admin/logs');
      await expect(page.getByText('Moved 3 emails · from Inbox to Archive')).toBeVisible();
      await settle();
      await expectBaseline(page, `admin-logs-activity-${viewport}-${theme}.png`);
    });

    test(`recent sign-ins and your activity (${viewport}, ${theme})`, async ({ page, open, settle }) => {
      startWith(page, { security: { activity: true, new_sign_ins: { count: 1, latest: SIGN_INS[1].created_at }, findings: 0 } });
      const own = ACTIVITY_ENTRIES.slice(0, 4).map(entry => entry.actor ? { ...entry, actor: USER, owner: USER } : { ...entry, owner: USER });
      await page.route(url => url.pathname === '/api/activity', route => route.fulfill({ json: { on: true, entries: own, more: false, notice: ACTIVITY_NOTICE } }));
      await open('/settings?section=security');
      await expect(page.getByRole('button', { name: /^That wasn't me: Chrome on Windows/ })).toBeVisible();
      await expect(page.getByRole('button', { name: 'What is recorded' })).toBeVisible();
      await page.getByRole('heading', { name: 'Recent sign-ins', exact: true }).evaluate(heading => heading.scrollIntoView({ block: 'start' }));
      await settle();
      await expectBaseline(page, `settings-sign-ins-${viewport}-${theme}.png`);
    });
  });
}

// Admin › Backups with the key card and without, Settings › Export my data, and a new installation's first run.
function backupsAndExport(viewport: 'wide' | 'phone', theme: (typeof THEMES)[number]) {
  test.describe(`backups and export, ${viewport}`, () => {
    test.use({ ...VIEWPORTS[viewport], admin: true });

    test(`backups with the key card (${viewport}, ${theme})`, async ({ page, open, settle }) => {
      await page.route(url => url.pathname === '/api/admin/instance-backup', route => route.fulfill({ json: { ...INSTANCE_BACKUP, key_shown: false } }));
      await open('/admin/backups');
      await expect(page.getByRole('button', { name: 'Show the key…' })).toBeVisible();
      await settle();
      await expectBaseline(page, `admin-backups-key-${viewport}-${theme}.png`);
    });

    test(`backups (${viewport}, ${theme})`, async ({ page, open, settle }) => {
      await open('/admin/backups');
      await expect(page.getByText('Needs the earlier key')).toBeVisible();
      await settle();
      await expectBaseline(page, `admin-backups-${viewport}-${theme}.png`);
    });

    test(`export my data (${viewport}, ${theme})`, async ({ page, open, settle }) => {
      await open('/settings?section=export');
      await expect(page.getByRole('button', { name: 'Create export' })).toBeVisible();
      await expect(page.getByText(/^Collecting 35%/)).toBeVisible();
      await settle();
      await expectBaseline(page, `settings-export-${viewport}-${theme}.png`);
    });

    test(`first run (${viewport}, ${theme})`, async ({ page, open, settle }) => {
      startWith(page, { first_run: true });
      const candidate = (day: string, version: string, restorable = true) => ({ file_name: `unihub-instance-202606${day}T033000Z-${version}.uhib`, created_at: `2026-06-${day}T03:30:00.000Z`,
        app_version: version, key_fingerprint: '3f9a12c477e0a1b2', size_bytes: 412_000_000, restorable });
      await page.route(url => url.pathname === '/api/admin/instance-backup/restore', route => route.fulfill({ json: {
        candidates: [candidate('16', '0.43.0', false), candidate('15', '0.42.0'), candidate('14', '0.42.0')], state: 'idle', error: null, last_restore: null } }));
      await open('/dashboard');
      await expect(page.getByRole('button', { name: 'Restore and restart' })).toBeVisible();
      await settle();
      await expectBaseline(page, `first-run-${viewport}-${theme}.png`);
    });
  });
}

for (const theme of THEMES) {
  test.describe(`${theme} default`, () => {
    test.use({ theme, colorScheme: theme });
    smime(theme);
    for (const viewport of ['wide', 'phone'] as const) chatPassphraseAndSettings(viewport, theme);
    for (const viewport of ['wide', 'phone'] as const) calls(viewport, theme);
    for (const viewport of ['wide', 'phone'] as const) chatRetention(viewport, theme);
    for (const viewport of ['wide', 'phone'] as const) securityAndLogs(viewport, theme);
    for (const viewport of ['wide', 'phone'] as const) backupsAndExport(viewport, theme);

    test.describe('wide', () => {
      test.use(VIEWPORTS.wide);

      test(`mail reader (wide, ${theme})`, async ({ page, open, settle }) => {
        await open('/mail');
        await page.getByRole('button', { name: /^Grace Hopper/ }).click();
        await expect(page.getByRole('heading', { name: /Quarterly planning notes/ })).toBeVisible();
        await settle();
        await expectBaseline(page, `mail-reader-wide-${theme}.png`);
      });

      // A conversation in the list (its count filled while unread, soft once read) and in the reader: the subject, the earlier messages as rows, the open one marked.
      test(`mail conversation (wide, ${theme})`, async ({ page, open, settle }) => {
        await mailConversations(page);
        await open('/mail');
        await page.getByRole('button', { name: /^Grace Hopper, Alan Turing/ }).click();
        await expect(page.getByText('Conversation of 3 messages')).toBeVisible();
        await settle();
        await expectBaseline(page, `mail-conversation-wide-${theme}.png`);
      });

      // The pinned folders in the person's order above "More folders", each pin left of the unread count; the pin of a folder under the mouse.
      test(`mail with pinned folders (wide, ${theme})`, async ({ page, open }) => {
        await mailPins(page);
        await open('/mail');
        await page.getByRole('button', { name: 'School', exact: true }).hover();
        await expectBaseline(page, `mail-pins-wide-${theme}.png`, { hover: true });
      });

      // Subfolders under their parent: a pinned one with its whole name, a folded parent, a level that only holds folders.
      test(`mail with subfolders (wide, ${theme})`, async ({ page, open }) => {
        await mailPins(page, { tree: true });
        await open('/mail');
        await page.getByRole('button', { name: 'School', exact: true }).scrollIntoViewIfNeeded();
        await expect(page.getByRole('button', { name: 'Subfolders of Clients', exact: true })).toBeVisible();
        await expectBaseline(page, `mail-subfolders-wide-${theme}.png`);
      });

      test(`a mail folder held onto another (wide, ${theme})`, async ({ page, open }) => {
        await mailPins(page, { tree: true });
        await open('/mail');
        await page.getByRole('button', { name: 'School', exact: true }).scrollIntoViewIfNeeded();
        await holdFolderOnto(page, 'Receipts', 'Garden club', false);
        await expectBaseline(page, `mail-folder-onto-wide-${theme}.png`, { hover: true });
        await page.keyboard.press('Escape');
      });

      test(`manage folders with a folder's Move open (wide, ${theme})`, async ({ page, open }) => {
        await mailPins(page, { tree: true });
        await open('/mail');
        await moveInManageFolders(page, 'Clients › Birchwood');
        await expectBaseline(page, `mail-folder-move-wide-${theme}.png`);
      });

      test(`todo (wide, ${theme})`, async ({ page, open }) => {
        await open('/todo');
        await expectBaseline(page, `todo-wide-${theme}.png`);
      });

      test(`todo with a failed refresh (wide, ${theme})`, async ({ page, open }) => {
        await open('/todo');
        await refreshTasks(page);
        // The request is tried again a few times before it counts as failed.
        await expect(page.getByText('Could not update.')).toBeVisible({ timeout: 20_000 });
        await expectBaseline(page, `todo-not-updated-wide-${theme}.png`);
      });

      test(`the folded sidebar (wide, ${theme})`, async ({ page, open }) => {
        await page.addInitScript(() => localStorage.setItem('unihub:sidebar:folded', 'true'));
        await open('/mail');
        await expectBaseline(page, `sidebar-folded-wide-${theme}.png`);
      });

      test(`todo row picked up (wide, ${theme})`, async ({ page, open, settle }) => {
        await open('/todo');
        await pickUpRow(page, 'Confirm the documentation review dates');
        await settle();
        await expectBaseline(page, `todo-drag-wide-${theme}.png`);
      });

      test(`new task with the list chooser (wide, ${theme})`, async ({ page, open, settle }) => {
        await open('/todo');
        await openNewTaskChooser(page);
        await settle();
        await expectBaseline(page, `new-task-wide-${theme}.png`);
      });

      // The board of a group's task list by project, its default view; by state and by person follow.
      for (const [name, by, file] of [['', '', 'todo-board'], [' by state', '&by=state', 'todo-board-state'], [' by person', '&by=person', 'todo-board-person']]) {
        test(`board of a list${name} (wide, ${theme})`, async ({ page, open }) => {
          await teamTasks(page, { board: true });
          await open(`/todo?view=board&list=cal-launch${by}`);
          await expect(page.getByText('Collect quotes from three print shops')).toBeVisible();
          await expectBaseline(page, `${file}-wide-${theme}.png`);
        });
      }

      // Every list shown in ToDo on one board, a calendar server's included: each project and single task names its list.
      test(`board of all lists (wide, ${theme})`, async ({ page, open }) => {
        await teamTasks(page, { allLists: true, board: true });
        await open('/todo?view=board');
        await expect(page.getByText('Send the rota for July to the team')).toBeVisible();
        await expectBaseline(page, `todo-board-all-wide-${theme}.png`);
      });

      test(`task row under the mouse (wide, ${theme})`, async ({ page, open }) => {
        await open('/todo');
        await page.getByText('Send the signed lease renewal back to the property office').hover();
        await expect(page.getByRole('button', { name: 'Do Send the signed lease renewal back to the property office today' })).toBeVisible();
        await expectBaseline(page, `todo-row-actions-wide-${theme}.png`, { hover: true });
      });

      test(`a task beside its board (wide, ${theme})`, async ({ page, open, settle }) => {
        await teamTasks(page, { board: true });
        await open('/todo?view=board&list=cal-launch');
        await page.getByRole('button', { name: 'More actions for Prepare the launch checklist' }).click();
        await page.getByRole('menuitem', { name: 'Open task' }).click();
        await expect(page.getByRole('complementary', { name: 'Prepare the launch checklist' })).toBeFocused();
        await settle();
        await expectBaseline(page, `todo-board-task-wide-${theme}.png`);
      });

      test(`keyboard shortcuts (wide, ${theme})`, async ({ page, open }) => {
        await open('/todo');
        await page.keyboard.press('?');
        await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
        await expectBaseline(page, `shortcuts-wide-${theme}.png`);
      });

      test(`assignee picker with a share offer (wide, ${theme})`, async ({ page, open, settle }) => {
        await teamTasks(page, { board: true });
        await open('/todo?view=board&list=cal-launch');
        await page.getByRole('button', { name: 'More actions for Collect quotes from three print shops' }).click();
        await page.getByRole('menuitem', { name: 'Assign…' }).click();
        await page.getByPlaceholder('Name or email').pressSequentially('ex');
        await expect(page.getByText('Share to assign').first()).toBeVisible();
        await settle();
        await expectBaseline(page, `todo-assignee-picker-wide-${theme}.png`);
      });

      test(`settings pages (wide, ${theme})`, async ({ page, open }) => {
        await open('/settings?section=pages');
        await expect(page.getByRole('button', { name: 'Reorder Mail' })).toBeVisible();
        await expectBaseline(page, `settings-pages-wide-${theme}.png`);
      });

      // 0.28 (P-29, D29): the bin and the policies page.
      test(`bin (wide, ${theme})`, async ({ page, open, settle }) => {
        await open('/settings?section=bin');
        await expect(page.getByRole('list', { name: 'Deleted items' })).toBeVisible();
        await settle();
        await expectBaseline(page, `bin-wide-${theme}.png`);
      });

      // Chat with the fixed engine: the conversations beside the open one, at its newest messages and at its first.
      test(`chat (wide, ${theme})`, async ({ page, open, settle }) => {
        await withChat(page);
        await open('/chat?c=chat-blair');
        await expect(page.getByText('And the holiday list?')).toBeVisible();
        await settle();
        await expectBaseline(page, `chat-wide-${theme}.png`);
      });

      test(`chat, earlier messages (wide, ${theme})`, async ({ page, open, settle }) => {
        await withChat(page);
        await open('/chat?c=chat-blair');
        await page.getByRole('list', { name: 'Messages with Blair Example' }).evaluate(list => list.parentElement!.scrollTo(0, 0));
        await expect(page.getByText('Blair Example added a device')).toBeInViewport();
        await settle();
        await expectBaseline(page, `chat-earlier-wide-${theme}.png`);
      });

      // A group chat with the fixed engine: names and initials, a former colleague, mentions, who read and the lines; then its people.
      test(`chat group (wide, ${theme})`, async ({ page, open, settle }) => {
        await withChat(page);
        await open('/chat?c=chat-planning');
        await expect(page.getByText('@Ada Example', { exact: true })).toBeVisible();
        await settle();
        await expectBaseline(page, `chat-group-wide-${theme}.png`);
      });

      test(`chat people (wide, ${theme})`, async ({ page, open, settle }) => {
        await withChat(page);
        await open('/chat?c=chat-planning');
        await page.getByRole('button', { name: 'People in this chat' }).click();
        await expect(page.getByRole('dialog', { name: 'Warehouse planning' }).getByRole('button', { name: 'Leave chat' })).toBeVisible();
        await settle();
        await expectBaseline(page, `chat-people-wide-${theme}.png`);
      });

      // Files in a chat with the fixed engine: a picture by its preview, a PDF and another file, a voice message and an own file on its way with Cancel.
      test(`chat files (wide, ${theme})`, async ({ page, open, settle }) => {
        await withChat(page);
        await open('/chat?c=chat-finley');
        await chatPicturesDrawn(page);
        await settle();
        await expectBaseline(page, `chat-files-wide-${theme}.png`);
      });

      test(`chat recorder (wide, ${theme})`, async ({ page, open, settle }) => {
        await withChat(page);
        await silentMicrophone(page);
        await open('/chat?c=chat-finley');
        await page.getByRole('button', { name: 'Record a voice message' }).click();
        await expect(page.getByRole('timer')).toHaveText('0:00');
        await settle();
        await expectBaseline(page, `chat-recorder-wide-${theme}.png`);
      });

      // What the device finds for "plan": a chat by its name, then messages by their text, the newest first.
      test(`chat search (wide, ${theme})`, async ({ page, open, settle }) => {
        await withChat(page);
        await open('/chat?c=chat-planning');
        await page.getByRole('searchbox', { name: 'Search chats and messages' }).fill('plan');
        await expect(page.getByRole('region', { name: 'Search results' })).toBeVisible();
        await settle();
        await expectBaseline(page, `chat-search-wide-${theme}.png`);
      });

      // 0.31: a shared address book the person manages, with a contact open, and its share dialog.
      test(`shared book (wide, ${theme})`, async ({ page, open, settle }) => {
        await open('/contacts?book=book-suppliers&contact=bc-1');
        await expect(page.getByRole('article', { name: 'Maria Okafor' })).toBeVisible();
        await settle();
        await expectBaseline(page, `book-wide-${theme}.png`);
      });

      test(`shared book, share dialog (wide, ${theme})`, async ({ page, open, settle }) => {
        await open('/contacts?book=book-suppliers');
        await page.getByRole('button', { name: 'Share', exact: true }).click();
        await expect(page.getByRole('list', { name: 'People and groups to add' })).toBeVisible();
        await settle();
        await expectBaseline(page, `book-share-wide-${theme}.png`);
      });

      // 0.32: the calendars others share, in the panel and the month, and a calendar's share dialog with the five levels.
      test(`shared calendars (wide, ${theme})`, async ({ page, open, settle }) => {
        await sharedCalendars(page);
        await open('/calendar');
        await expect(page.getByRole('region', { name: 'Shared with me' })).toBeVisible();
        await settle();
        await expectBaseline(page, `calendar-shared-wide-${theme}.png`);
      });

      test(`calendar, share dialog (wide, ${theme})`, async ({ page, open, settle }) => {
        await sharedCalendars(page);
        await open('/calendar');
        await page.getByRole('button', { name: 'Settings for Personal' }).click();
        await page.getByRole('dialog', { name: 'Personal' }).getByRole('button', { name: 'Share', exact: true }).click();
        await expect(page.getByRole('list', { name: 'People and groups to add' })).toBeVisible();
        await settle();
        await expectBaseline(page, `calendar-share-wide-${theme}.png`);
      });

      // 0.32: a calendar offered to the person, in the panel, and the owner handing one of their own to a colleague.
      test(`calendar offered to the person (wide, ${theme})`, async ({ page, open, settle }) => {
        await sharedCalendars(page, { offered: true });
        await open('/calendar');
        await expect(page.getByRole('region', { name: 'Offer of Support rota' })).toBeVisible();
        await settle();
        await expectBaseline(page, `calendar-offer-wide-${theme}.png`);
      });

      test(`calendar, hand-over dialog (wide, ${theme})`, async ({ page, open, settle }) => {
        await sharedCalendars(page);
        await open('/calendar');
        await page.getByRole('button', { name: 'Settings for Personal' }).click();
        await page.getByRole('dialog', { name: 'Personal' }).getByRole('button', { name: 'Hand over…' }).click();
        await page.getByRole('dialog', { name: 'Hand over Personal' }).getByText('Blair Example', { exact: true }).click();
        await settle();
        await expectBaseline(page, `calendar-hand-over-wide-${theme}.png`);
      });

      // The week with hours: events at their time and side by side, the all-day row, an early and two late events
      // named at the day's edge, the line for now on Monday, the picked day's list beside it and New event under that.
      test(`calendar, week with hours (wide, ${theme})`, async ({ page, open, settle }) => {
        await weekWithHours(page, open);
        await settle();
        await expectBaseline(page, `calendar-week-wide-${theme}.png`);
      });

      // The work week: Monday to Friday with their hours, Saturday's and Sunday's events as lines in one narrow column.
      test(`calendar, work week (wide, ${theme})`, async ({ page, open, settle }) => {
        await weekWithHours(page, open, 'Work week');
        await settle();
        await expectBaseline(page, `calendar-work-week-wide-${theme}.png`);
      });

      // Three strips of the same week, one calendar each: every strip names its calendar in its edge and has the same hours,
      // an event of a strip stands only there, and the header counts the strips.
      test(`calendar, week in three strips (wide, ${theme})`, async ({ page, open, settle }) => {
        await calendarStrips(page, ['cal-personal', 'cal-work', 'cal-team']);
        await weekWithHours(page, open);
        await settle();
        await expectBaseline(page, `calendar-strips-wide-${theme}.png`);
      });

      // What an account's server lists, each calendar in UniHub or taken out, and a new one made at the server.
      test(`calendars of an account (wide, ${theme})`, async ({ page, open, settle }) => {
        await open('/calendar');
        await page.getByRole('button', { name: 'Actions for Work' }).click();
        await page.getByRole('menuitem', { name: 'Calendars of this account…' }).click();
        await expect(page.getByRole('switch', { name: 'Team in UniHub' })).toBeVisible();
        await settle();
        await expectBaseline(page, `calendar-account-calendars-wide-${theme}.png`);
      });

      // Outlook's nine colours in place of the free picker, the colour Microsoft answers first when it is none of them.
      test(`a Microsoft 365 calendar's colour (wide, ${theme})`, async ({ page, open, settle }) => {
        await outlookColours(page);
        await open('/calendar');
        await page.getByRole('button', { name: 'Settings for Team' }).click();
        await expect(page.getByRole('radiogroup', { name: 'Colour' })).toBeVisible();
        await settle();
        await expectBaseline(page, `calendar-colour-wide-${theme}.png`);
      });

      // A Microsoft 365 mailbox is added by signing in at Microsoft: no address, password or server fields.
      test(`add a mailbox with Microsoft (wide, ${theme})`, async ({ page, open, settle }) => {
        await open('/mail');
        await page.getByRole('button', { name: 'Add mail account' }).click();
        const dialog = page.getByRole('dialog', { name: 'Add Mail Account' });
        await dialog.getByRole('combobox', { name: 'Email Provider' }).click();
        await page.getByRole('option', { name: /^Microsoft 365/ }).click();
        await expect(dialog.getByRole('button', { name: 'Sign in with Microsoft' })).toBeEnabled();
        await settle();
        // The form got shorter under the chosen provider: where the dialog is scrolled to then depends on timing.
        await dialog.evaluate(node => { node.scrollTop = 0; });
        await expectBaseline(page, `mail-microsoft-add-wide-${theme}.png`);
      });

      // A Gmail or Google Workspace mailbox is added the same way, by signing in at Google.
      test(`add a mailbox with Google (wide, ${theme})`, async ({ page, open, settle }) => {
        await open('/mail');
        await page.getByRole('button', { name: 'Add mail account' }).click();
        const dialog = page.getByRole('dialog', { name: 'Add Mail Account' });
        await dialog.getByRole('combobox', { name: 'Email Provider' }).click();
        await page.getByRole('option', { name: 'Gmail (sign in with Google)' }).click();
        await expect(dialog.getByRole('button', { name: 'Sign in with Google' })).toBeEnabled();
        await settle();
        await dialog.evaluate(node => { node.scrollTop = 0; });
        await expectBaseline(page, `mail-google-add-wide-${theme}.png`);
      });

      // A mailbox on a company's own Exchange keeps its address, password and server fields; its calendar takes the Exchange address.
      test(`add a mailbox on Exchange (wide, ${theme})`, async ({ page, open, settle }) => {
        await open('/mail');
        await page.getByRole('button', { name: 'Add mail account' }).click();
        const dialog = page.getByRole('dialog', { name: 'Add Mail Account' });
        await dialog.getByRole('combobox', { name: 'Email Provider' }).click();
        await page.getByRole('option', { name: 'Exchange (on-premises)' }).click();
        await dialog.getByLabel('IMAP Server').fill('mail.northwind.example');
        const address = dialog.getByLabel('Exchange address');
        await expect(address).toHaveAttribute('placeholder', 'https://mail.northwind.example/EWS/Exchange.asmx');
        await settle();
        // The calendar choice lies below the fold of the form: the picture is taken with it in the middle, and no field focused.
        await address.evaluate(node => { (document.activeElement as HTMLElement | null)?.blur(); node.scrollIntoView({ block: 'center' }); });
        await expectBaseline(page, `mail-exchange-add-wide-${theme}.png`);
      });

      test.describe('as an administrator', () => {
        test.use({ admin: true });

      // 0.32: Server -> Calendars, and the calendars a leaving person shares in the Deactivate dialog.
      test(`calendars of the server (wide, ${theme})`, async ({ page, open, settle }) => {
        await open('/admin/calendars');
        await expect(page.getByRole('button', { name: 'Restore Summer party 2025' })).toBeVisible();
        await settle();
        await expectBaseline(page, `server-calendars-wide-${theme}.png`);
      });

      test(`deactivate a person who shares calendars (wide, ${theme})`, async ({ page, open, settle }) => {
        await open('/admin/users/user-blair?tab=account');
        await page.getByRole('button', { name: 'Deactivate', exact: true }).click();
        await expect(page.getByRole('combobox', { name: /^Support rota/ })).toBeVisible();
        await settle();
        await expectBaseline(page, `person-leaving-calendars-wide-${theme}.png`);
      });

      test(`shared books of the server (wide, ${theme})`, async ({ page, open, settle }) => {
        await open('/admin/address-books');
        await expect(page.getByRole('button', { name: 'Restore Trade fair 2025' })).toBeVisible();
        await settle();
        await expectBaseline(page, `shared-books-wide-${theme}.png`);
      });
        test(`admin policies (wide, ${theme})`, async ({ page, open, settle }) => {
          await open('/admin/policies');
          await expect(page.getByRole('combobox', { name: 'Settings › Export my data' })).toBeVisible();
          await settle();
          await expectBaseline(page, `admin-policies-wide-${theme}.png`);
        });

        // The Microsoft 365 app registration, saved and with mailboxes connected: the redirect address to copy, the fields, the test and the state.
        test(`the Microsoft 365 registration (wide, ${theme})`, async ({ page, open, settle }) => {
          await open('/admin/microsoft');
          await expect(page.getByRole('button', { name: 'Test', exact: true })).toBeEnabled();
          await settle();
          await expectBaseline(page, `admin-microsoft-wide-${theme}.png`);
        });

        // The Google registration, saved and with mailboxes connected: who can connect by the kind of app, the redirect address, the client and the state.
        test(`the Google registration (wide, ${theme})`, async ({ page, open, settle }) => {
          await open('/admin/google');
          await expect(page.getByRole('button', { name: 'Remove…' })).toBeVisible();
          await settle();
          await expectBaseline(page, `admin-google-wide-${theme}.png`);
        });

        // Server mail, set up: the mail server, what the mails say, then the test mail and Remove.
        test(`server mail (wide, ${theme})`, async ({ page, open, settle }) => {
          await open('/admin/server-mail');
          await expect(page.getByRole('button', { name: 'Send a test mail', exact: true })).toBeEnabled();
          await settle();
          await expectBaseline(page, `admin-server-mail-wide-${theme}.png`);
        });

        test(`admin policies, the App lock group (wide, ${theme})`, async ({ page, open, settle }) => {
          await page.route('**/api/admin/policies', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(POLICIES_ADMIN_APP_LOCK) }));
          await open('/admin/policies');
          await expect(page.getByRole('combobox', { name: 'App lock required' })).toHaveText('Chosen modules');
          await page.getByRole('combobox', { name: 'Screenshots in the Android app' }).scrollIntoViewIfNeeded();
          await settle();
          await expectBaseline(page, `admin-policies-app-lock-wide-${theme}.png`);
        });

        // 0.30 (P-29): the organisation's pages. The administrator of the fixtures is the owner, so every control shows.
        test(`people (wide, ${theme})`, async ({ page, open, settle }) => {
          await open('/admin/users');
          await expect(page.getByRole('link', { name: 'Alex Example' })).toBeVisible();
          await settle();
          await expectBaseline(page, `people-wide-${theme}.png`);
        });

        test(`a person, the overview (wide, ${theme})`, async ({ page, open, settle }) => {
          await open('/admin/users/user-alex');
          await expect(page.getByRole('region', { name: 'Devices' }).getByText('UniHub app 0.29.0 on Android')).toBeVisible();
          await expect(page.getByRole('region', { name: 'Accounts and data' }).getByText(/in the bin$/)).toBeVisible();
          await settle();
          await expectBaseline(page, `person-overview-wide-${theme}.png`);
        });

        test(`a person, sign-in and devices (wide, ${theme})`, async ({ page, open, settle }) => {
          await open('/admin/users/user-alex?tab=sign-in');
          await expect(page.getByRole('button', { name: 'Sign out UniHub app 0.29.0 on Android' })).toBeVisible();
          await settle();
          await expectBaseline(page, `person-wide-${theme}.png`);
        });

        test(`groups (wide, ${theme})`, async ({ page, open, settle }) => {
          await open('/admin/groups');
          await expect(page.getByRole('link', { name: /^Support/ })).toBeVisible();
          await settle();
          await expectBaseline(page, `groups-wide-${theme}.png`);
        });

        test(`a group's rules (wide, ${theme})`, async ({ page, open, settle }) => {
          await open('/admin/groups/grp-support?view=rules');
          await expect(page.getByRole('combobox', { name: 'Two-factor authentication' })).toHaveText('Required');
          await settle();
          await expectBaseline(page, `group-policies-wide-${theme}.png`);
        });
      });

      // 0.29 (P-29): the app lock and the devices.
      test(`settings app lock (wide, ${theme})`, async ({ page, open, settle }) => {
        await seedPin(page);
        await lockedDevice(page);
        await open('/settings?section=app-lock');
        await expect(page.getByRole('checkbox', { name: /^Mail/ })).toBeDisabled();
        await settle();
        await expectBaseline(page, `settings-app-lock-wide-${theme}.png`);
      });

      test(`module lock screen (wide, ${theme})`, async ({ page, open, settle }) => {
        await seedPin(page);
        await lockedDevice(page);
        await open('/mail');
        await expect(page.getByRole('heading', { name: 'Mail is locked' })).toBeVisible();
        await settle();
        await expectBaseline(page, `lock-module-wide-${theme}.png`);
      });

      test(`devices (wide, ${theme})`, async ({ page, open, settle }) => {
        await open('/settings?section=security');
        await expect(page.getByText('UniHub app 0.29.0 on Android')).toBeVisible();
        await page.getByRole('heading', { name: 'Devices', exact: true }).scrollIntoViewIfNeeded();
        await settle();
        await expectBaseline(page, `devices-wide-${theme}.png`);
      });

      test(`settings appearance (wide, ${theme})`, async ({ page, open }) => {
        await open('/settings?section=appearance');
        await expect(page.getByRole('heading', { name: 'Theme', exact: true })).toBeVisible();
        await expectBaseline(page, `settings-appearance-wide-${theme}.png`);
      });

      test(`contact detail (wide, ${theme})`, async ({ page, open }) => {
        await open('/contacts?contact=c-1');
        await expect(page.getByRole('article', { name: 'Grace Brewster Hopper' })).toBeVisible();
        await expectBaseline(page, `contact-detail-wide-${theme}.png`);
      });

      test(`contact editor (wide, ${theme})`, async ({ page, open, settle }) => {
        await open('/contacts?contact=c-1');
        await page.getByRole('button', { name: 'Edit', exact: true }).click();
        await expect(page.getByRole('dialog', { name: 'Edit contact' })).toBeVisible();
        await settle();
        await expectBaseline(page, `contact-editor-wide-${theme}.png`);
      });

      test(`merge review (wide, ${theme})`, async ({ page, open, settle }) => {
        await open('/contacts?view=duplicates');
        await page.getByRole('region', { name: /Group of 2, high confidence/ }).first().getByRole('button', { name: 'Review and merge' }).click();
        await expect(page.getByRole('dialog', { name: 'Merge 2 contacts into one' })).toBeVisible();
        await settle();
        await expectBaseline(page, `merge-review-wide-${theme}.png`);
      });
    });

    // A 1080p laptop at 200 %: the week keeps its hours, from 08 to 20 with a line every 2 hours, takes the whole width, and New event stands in the header.
    test.describe('low', () => {
      test.use(VIEWPORTS.low);

      test(`calendar, week with hours (low, ${theme})`, async ({ page, open, settle }) => {
        await weekWithHours(page, open);
        await settle();
        await expectBaseline(page, `calendar-week-low-${theme}.png`);
      });

      // Two strips in the same window: both keep their hours, with fewer lines.
      test(`calendar, week in two strips (low, ${theme})`, async ({ page, open, settle }) => {
        await calendarStrips(page, ['cal-personal', 'cal-work,cal-team']);
        await weekWithHours(page, open);
        await settle();
        await expectBaseline(page, `calendar-strips-low-${theme}.png`);
      });
    });

    test.describe('phone', () => {
      test.use(VIEWPORTS.phone);

      // A Microsoft 365 mailbox whose sign-in ended, opened from its notice: what waits, "Sign in again", and its calendars waiting with it.
      test(`a mailbox waits for its sign-in at Microsoft (phone, ${theme})`, async ({ page, open, settle }) => {
        await page.route(url => url.pathname === '/api/mail/accounts', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MAIL_ACCOUNTS_WITH_MICROSOFT) }));
        await open('/mail?account=acct-contoso');
        await expect(page.getByRole('dialog', { name: 'Edit Mail Account' }).getByRole('button', { name: 'Sign in again' })).toBeVisible();
        await settle();
        await expectBaseline(page, `mail-microsoft-sign-in-again-phone-${theme}.png`);
      });

      // A connected Google mailbox: no address, password or server fields, and its Google calendars with the note on shared ones.
      test(`a Google mailbox and its calendars (phone, ${theme})`, async ({ page, open, settle }) => {
        await page.route(url => url.pathname === '/api/mail/accounts', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MAIL_ACCOUNTS_WITH_GOOGLE) }));
        await open('/mail?account=acct-google');
        await expect(page.getByRole('dialog', { name: 'Edit Mail Account' }).getByRole('button', { name: 'Sync now' })).toBeVisible();
        await settle();
        await expectBaseline(page, `mail-google-account-phone-${theme}.png`);
      });

      // An Exchange mailbox's calendar in its on state: the entered address, its calendars, and the calendars of colleagues.
      test(`an Exchange mailbox and its calendars (phone, ${theme})`, async ({ page, open, settle }) => {
        await page.route(url => url.pathname === '/api/mail/accounts', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MAIL_ACCOUNTS_WITH_EXCHANGE) }));
        await open('/mail?account=acct-exchange');
        const calendar = page.getByRole('dialog', { name: 'Edit Mail Account' }).getByRole('region', { name: 'Calendar' });
        await expect(calendar.getByLabel('Calendars of colleagues')).toBeVisible();
        await settle();
        // The section lies below the fold of the form: the picture starts at its top.
        await calendar.evaluate(node => node.scrollIntoView({ block: 'start' }));
        await expectBaseline(page, `mail-exchange-account-phone-${theme}.png`);
      });

      test(`move to (phone, ${theme})`, async ({ page, open }) => {
        await open('/mail');
        await page.getByRole('button', { name: /^Select Re: Design review/ }).click();
        await page.getByRole('button', { name: 'Move selected' }).click();
        await expect(page.getByRole('dialog', { name: 'Move to' })).toBeVisible();
        await expectBaseline(page, `mail-move-sheet-phone-${theme}.png`);
      });

      // The phone's folders sheet with subfolders: each twist has a finger's room left of its row.
      test(`mail folders with subfolders (phone, ${theme})`, async ({ page, open }) => {
        await mailPins(page, { tree: true });
        await open('/mail');
        await page.locator('h1 + button[aria-haspopup="dialog"]').click();
        await page.getByRole('button', { name: 'School', exact: true }).scrollIntoViewIfNeeded();
        await expect(page.getByRole('button', { name: 'Subfolders of Clients', exact: true })).toBeVisible();
        await expectBaseline(page, `mail-subfolders-phone-${theme}.png`);
      });

      test(`a mail folder held onto another (phone, ${theme})`, async ({ page, open }) => {
        await mailPins(page, { tree: true });
        await open('/mail');
        await page.locator('h1 + button[aria-haspopup="dialog"]').click();
        await page.getByRole('button', { name: 'School', exact: true }).scrollIntoViewIfNeeded();
        await holdFolderOnto(page, 'Receipts', 'Garden club', true);
        await expectBaseline(page, `mail-folder-onto-phone-${theme}.png`, { hover: true });
      });

      test(`manage folders with a folder's Move open (phone, ${theme})`, async ({ page, open }) => {
        await mailPins(page, { tree: true });
        await open('/mail');
        await page.locator('h1 + button[aria-haspopup="dialog"]').click();
        await moveInManageFolders(page, 'Clients › Birchwood');
        await expectBaseline(page, `mail-folder-move-phone-${theme}.png`);
      });

      test(`a task from an email, given to someone (phone, ${theme})`, async ({ page, open, settle }) => {
        await open('/mail');
        await page.getByRole('button', { name: /^Alan Turing/ }).click();
        await page.getByRole('button', { name: 'Add task' }).click();
        const dialog = page.getByRole('dialog', { name: 'Add task' });
        await dialog.getByLabel('Assigned to').click();
        await page.getByRole('dialog', { name: 'Assigned to' }).getByRole('option', { name: /Blair Example/ }).click();
        await expect(dialog.getByLabel('Assigned to')).toContainText('Blair Example');
        await settle();
        await dialog.evaluate(element => element.scrollTo(0, 0));
        await expectBaseline(page, `mail-task-assigned-phone-${theme}.png`);
      });

      test(`a message swiped to delete (phone, ${theme})`, async ({ page, open }) => {
        await open('/mail');
        // A finger on the row, moved 160 px to the right and not lifted.
        await page.getByText('Garden club meeting moved to Saturday').evaluate(row => {
          const { top, height } = row.getBoundingClientRect();
          const finger = (type: string, x: number) => row.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: top + height / 2, bubbles: true }));
          finger('pointerdown', 120);
          for (const x of [150, 220, 280]) finger('pointermove', x);
        });
        await expectBaseline(page, `mail-swipe-delete-phone-${theme}.png`);
      });

      test(`settings, mail swipe (phone, ${theme})`, async ({ page, open, settle }) => {
        await open('/settings?section=mail');
        await scrollToTop(page.getByRole('heading', { name: 'Swipe' }));
        await settle();
        await expectBaseline(page, `settings-mail-swipe-phone-${theme}.png`);
      });

      test(`todo (phone, ${theme})`, async ({ page, open }) => {
        await open('/todo');
        await expectBaseline(page, `todo-phone-${theme}.png`);
      });

      // A month not shown before: its grid at once, and the line while its events do not come.
      test(`calendar while a month's events are asked for (phone, ${theme})`, async ({ page, open }) => {
        await open('/calendar');
        await page.route(url => url.pathname === '/api/calendar/events', () => {});
        await page.getByRole('button', { name: 'Next month' }).click();
        await expect(page.getByRole('status').filter({ hasText: 'Updating…' })).toBeVisible();
        await expectBaseline(page, `calendar-updating-phone-${theme}.png`);
      });

      for (const [name, by, file] of [['', '', 'todo-board'], [' by state', '&by=state', 'todo-board-state'], [' by person', '&by=person', 'todo-board-person']]) {
        test(`board of a list${name} (phone, ${theme})`, async ({ page, open }) => {
          await teamTasks(page, { board: true });
          await open(`/todo?view=board&list=cal-launch${by}`);
          await expect(page.getByText('Prepare the launch checklist').first()).toBeVisible();
          await expectBaseline(page, `${file}-phone-${theme}.png`);
        });
      }

      test(`assigned to me (phone, ${theme})`, async ({ page, open }) => {
        await teamTasks(page);
        await open('/todo?view=assigned');
        await expectBaseline(page, `todo-assigned-phone-${theme}.png`);
      });

      test(`todo row picked up (phone, ${theme})`, async ({ page, open, settle }) => {
        await open('/todo');
        await pickUpRow(page, 'Confirm the documentation review dates');
        await settle();
        await expectBaseline(page, `todo-drag-phone-${theme}.png`);
      });

      test(`new task with the list chooser (phone, ${theme})`, async ({ page, open, settle }) => {
        await open('/todo');
        await openNewTaskChooser(page);
        await settle();
        await expectBaseline(page, `new-task-phone-${theme}.png`);
      });

      test(`bin (phone, ${theme})`, async ({ page, open, settle }) => {
        await open('/settings?section=bin');
        await expect(page.getByRole('list', { name: 'Deleted items' })).toBeVisible();
        await settle();
        await expectBaseline(page, `bin-phone-${theme}.png`);
      });

      // 0.31: a shared book's list with what its manager may do, and a company directory entry.
      test(`shared book (phone, ${theme})`, async ({ page, open, settle }) => {
        await open('/contacts?book=book-suppliers');
        await expect(page.getByRole('button', { name: /^Maria Okafor/ })).toBeVisible();
        await settle();
        await expectBaseline(page, `book-phone-${theme}.png`);
      });

      test(`company directory entry (phone, ${theme})`, async ({ page, open, settle }) => {
        await open('/contacts?book=company&contact=user-katherine');
        await expect(page.getByRole('region', { name: 'Groups' })).toBeVisible();
        await settle();
        await expectBaseline(page, `company-entry-phone-${theme}.png`);
      });

      // 0.32: an event of a group's calendar as a contributor reads it: the fields read-only with the reason, the subtasks with who added each.
      test(`event for a contributor (phone, ${theme})`, async ({ page, open, settle }) => {
        await sharedCalendars(page);
        await open('/calendar');
        await page.getByRole('button', { name: /Weekly support meeting/ }).click();
        await expect(page.getByRole('dialog', { name: 'Event' }).getByRole('list', { name: 'Subtasks' })).toBeVisible();
        await settle();
        await expectBaseline(page, `event-contribute-phone-${theme}.png`);
      });

      // 0.32: a new event with a repeat rule of its own: every second week on two days, a number of times.
      test(`event with a custom repeat (phone, ${theme})`, async ({ page, open, settle }) => {
        await open('/calendar');
        await customRepeat(page);
        await settle();
        await expectBaseline(page, `event-repeat-phone-${theme}.png`);
      });

      // Settings on a phone is its list: the search, what waits, and the entries in their groups with their values.
      test(`settings list (phone, ${theme})`, async ({ page, open, settle }) => {
        await open('/settings');
        await expect(page.getByRole('link', { name: /^Mail and rules/ })).toContainText('accounts');
        await settle();
        await expectBaseline(page, `settings-list-phone-${theme}.png`);
      });

      // 0.29: the lock in a phone's hand, and the set-up the administrator requires.
      test(`settings app lock (phone, ${theme})`, async ({ page, open, settle }) => {
        await seedPin(page);
        await lockedDevice(page);
        await open('/settings?section=app-lock');
        await expect(page.getByRole('checkbox', { name: /^Mail/ })).toBeDisabled();
        await settle();
        await expectBaseline(page, `settings-app-lock-phone-${theme}.png`);
      });

      test(`whole-app lock screen (phone, ${theme})`, async ({ page, open, settle }) => {
        await seedPin(page);
        await lockedDevice(page, { scope: ['app'] });
        await open('/todo');
        await expect(page.getByRole('heading', { name: 'UniHub is locked' })).toBeVisible();
        await settle();
        await expectBaseline(page, `lock-app-phone-${theme}.png`);
      });

      test(`required by the administrator (phone, ${theme})`, async ({ page, open, settle }) => {
        await lockedDevice(page, { meets: false });
        await open('/mail');
        await expect(page.getByRole('heading', { name: 'Your administrator requires the app lock' })).toBeVisible();
        await settle();
        await expectBaseline(page, `lock-required-phone-${theme}.png`);
      });

      // 0.30: the public page of a setup link, and the two-factor set-up a rule requires once the 7 days are over.
      test(`setup link page (phone, ${theme})`, async ({ page, open, settle }) => {
        await page.route('**/api/auth/me', route => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'Not signed in' }) }));
        startWith(page, null);
        await open(`/invite#${INVITE_TOKEN}`);
        await expect(page.getByRole('heading', { name: 'Set up your UniHub account' })).toBeVisible();
        await settle();
        await expectBaseline(page, `invite-phone-${theme}.png`);
      });

      // The public page of a "Forgot password?" link.
      test(`reset password page (phone, ${theme})`, async ({ page, open, settle }) => {
        await page.route('**/api/auth/me', route => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'Not signed in' }) }));
        startWith(page, null);
        await open(`/reset-password#${INVITE_TOKEN}`);
        await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
        await settle();
        await expectBaseline(page, `reset-password-phone-${theme}.png`);
      });

      test(`two-factor authentication required (phone, ${theme})`, async ({ page, open, settle }) => {
        await page.route('**/api/policies/effective', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(POLICIES_EFFECTIVE_TWO_FACTOR) }));
        startWith(page, { policies: POLICIES_EFFECTIVE_TWO_FACTOR });
        await open('/todo');
        await expect(page.getByRole('heading', { name: 'Set up two-factor authentication to continue' })).toBeVisible();
        await settle();
        await expectBaseline(page, `two-factor-required-phone-${theme}.png`);
      });

      test(`recordings (phone, ${theme})`, async ({ page, open }) => {
        await open('/recordings');
        await expect(page.getByText('Song sketch in G')).toBeVisible();
        await expectBaseline(page, `recordings-phone-${theme}.png`);
      });

      test(`composer (phone, ${theme})`, async ({ page, open, settle }) => {
        await open('/mail');
        await page.getByRole('button', { name: 'Compose', exact: true }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await settle();
        await expectBaseline(page, `composer-phone-${theme}.png`);
      });

      test(`chat list (phone, ${theme})`, async ({ page, open }) => {
        await withChat(page);
        await open('/chat');
        await expect(page.getByRole('list', { name: 'Chats' })).toBeVisible();
        await expectBaseline(page, `chat-list-phone-${theme}.png`);
      });

      test(`chat thread (phone, ${theme})`, async ({ page, open, settle }) => {
        await withChat(page);
        await open('/chat?c=chat-blair');
        await expect(page.getByText('And the holiday list?')).toBeVisible();
        await settle();
        await expectBaseline(page, `chat-thread-phone-${theme}.png`);
      });

      // A group chat with the fixed engine: names and initials, a former colleague, mentions, who read and the lines; then its people.
      test(`chat group (phone, ${theme})`, async ({ page, open, settle }) => {
        await withChat(page);
        await open('/chat?c=chat-planning');
        await expect(page.getByText('@Ada Example', { exact: true })).toBeVisible();
        await settle();
        await expectBaseline(page, `chat-group-phone-${theme}.png`);
      });

      test(`chat people (phone, ${theme})`, async ({ page, open, settle }) => {
        await withChat(page);
        await open('/chat?c=chat-planning');
        await page.getByRole('button', { name: 'People in this chat' }).click();
        await expect(page.getByRole('dialog', { name: 'Warehouse planning' }).getByRole('button', { name: 'Leave chat' })).toBeVisible();
        await settle();
        await expectBaseline(page, `chat-people-phone-${theme}.png`);
      });

      // Files in a chat with the fixed engine: a picture by its preview, a PDF and another file, a voice message and an own file on its way with Cancel.
      test(`chat files (phone, ${theme})`, async ({ page, open, settle }) => {
        await withChat(page);
        await open('/chat?c=chat-finley');
        await chatPicturesDrawn(page);
        await settle();
        await expectBaseline(page, `chat-files-phone-${theme}.png`);
      });

      test(`chat recorder (phone, ${theme})`, async ({ page, open, settle }) => {
        await withChat(page);
        await silentMicrophone(page);
        await open('/chat?c=chat-finley');
        await page.getByRole('button', { name: 'Record a voice message' }).click();
        await expect(page.getByRole('timer')).toHaveText('0:00');
        await settle();
        await expectBaseline(page, `chat-recorder-phone-${theme}.png`);
      });

      // What the device finds for "plan": a chat by its name, then messages by their text, the newest first.
      test(`chat search (phone, ${theme})`, async ({ page, open, settle }) => {
        await withChat(page);
        await open('/chat');
        await page.getByRole('searchbox', { name: 'Search chats and messages' }).fill('plan');
        await expect(page.getByRole('region', { name: 'Search results' })).toBeVisible();
        await settle();
        await expectBaseline(page, `chat-search-phone-${theme}.png`);
      });

      test(`contact detail (phone, ${theme})`, async ({ page, open }) => {
        await open('/contacts?contact=c-1');
        await expect(page.getByRole('article', { name: 'Grace Brewster Hopper' })).toBeVisible();
        await expectBaseline(page, `contact-detail-phone-${theme}.png`);
      });

      test(`contact editor (phone, ${theme})`, async ({ page, open, settle }) => {
        await open('/contacts?contact=c-1');
        await page.getByRole('button', { name: 'Edit', exact: true }).click();
        await expect(page.getByRole('dialog', { name: 'Edit contact' })).toBeVisible();
        await settle();
        await expectBaseline(page, `contact-editor-phone-${theme}.png`);
      });

      test(`merge review (phone, ${theme})`, async ({ page, open, settle }) => {
        await open('/contacts?view=duplicates');
        await page.getByRole('region', { name: /Group of 2, high confidence/ }).first().getByRole('button', { name: 'Review and merge' }).click();
        await expect(page.getByRole('dialog', { name: 'Merge 2 contacts into one' })).toBeVisible();
        await settle();
        await expectBaseline(page, `merge-review-phone-${theme}.png`);
      });
    });
  });
}
