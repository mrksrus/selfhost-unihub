import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { outside, runId } from '../support/env.ts';
import { addMailAccount, emailsWithSubject, ok, setSettings, signIn } from '../support/api.ts';
import { createProviderFolder, createProviderMailbox, providerFolder, sendMail, waitForImap, waitForProviderFlag } from '../support/mail.ts';
import { boxCentre, centreOf, mouseDrag, onlyOn, swipeRow, waitForRow } from '../support/ui.ts';

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A message dragged with the mouse onto a folder in the sidebar moves there,
// on a Sync account at the mail server too. The notice's Undo is a second
// move back, which the server orders after the first; the notice says it is
// waiting for the server rather than that the message is back.
test('a message of a Sync account dragged onto a folder moves there at the mail server, and Undo moves it back', { session: 'alex', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const id = runId();
  const mailbox = `moving-${id}@mail.test`, folder = `Projects-${id}`, subject = `Filed by drag ${id}`;
  await createProviderMailbox(mailbox);
  await createProviderFolder(mailbox, folder);
  await sendMail({ from: `Sam Sender <${outside.sam}>`, to: [mailbox], subject, text: 'Synthetic message.' });
  await app.open('/mail');
  await addMailAccount(browser, mailbox);
  await app.open('/mail');
  // The account's own folders are its move targets.
  await screen.getByRole('button', new RegExp(`^${escaped(mailbox)}`)).first().tap();
  const row = await waitForRow(screen, subject, mailbox);
  const target = screen.getByRole('navigation', 'Mail folders').getByRole('button', new RegExp(`^${escaped(folder)}`));
  await expect(target).toBeVisible({ timeout: 60_000 });

  await mouseDrag(browser as never, await centreOf(row), await boxCentre(target));
  await expect(screen.getByText(`Moved to ${folder}`, { exact: true })).toBeVisible();
  await expect(row).toBeHidden();
  expect(await waitForImap(mailbox, subject, () => true, { folder, timeout: 90_000 }), 'at the mail server, in the folder').not.toBeNull();

  await screen.getByRole('button', 'Undo', { exact: true }).tap();
  await expect(screen.getByText(/^Mov(ing|ed) back$/)).toBeVisible();
  await expect(screen.getByText(subject, { exact: true, visible: true }).first()).toBeVisible({ timeout: 30_000 });
  expect(await waitForImap(mailbox, subject, () => true, { timeout: 90_000 }), 'back in the inbox at the mail server').not.toBeNull();
});

// On a phone the ticked message moves through the "Move to" sheet: the
// account's folders with a search field, one tap to move.
test('on a phone a ticked message moves through the "Move to" sheet, found by the folder\'s name', { session: 'alex', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'phone', 'android-app');
  const id = runId();
  const mailbox = `sheet-${id}@mail.test`, folder = `Receipts-${id}`, subject = `Filed by sheet ${id}`;
  await createProviderMailbox(mailbox);
  // The sheet has its search field from eight folders on.
  for (const name of [folder, 'Archive', 'Trash', 'Clients', 'Garden', 'School', 'Travel']) await createProviderFolder(mailbox, name);
  await sendMail({ from: `Sam Sender <${outside.sam}>`, to: [mailbox], subject, text: 'Synthetic message.' });
  await app.open('/mail');
  await addMailAccount(browser, mailbox);
  await app.open('/mail');
  await screen.getByRole('button', 'All accounts', { visible: true }).first().tap();
  await screen.getByRole('button', new RegExp(`^${escaped(mailbox)}`)).first().tap();
  const row = await waitForRow(screen, subject, mailbox);

  await screen.getByRole('button', `Select ${subject}`).tap();
  await screen.getByRole('button', 'Move selected').tap();
  const sheet = screen.getByRole('dialog', 'Move to');
  await expect(sheet).toContainText(subject);
  await expect(sheet.getByRole('option', /^Inbox/)).toHaveAttribute('aria-disabled', 'true');
  await sheet.getByPlaceholder('Find a folder').fill(folder.slice(0, 12));
  await expect(sheet.getByRole('option')).toHaveCount(1);
  await sheet.getByRole('option', new RegExp(`^${escaped(folder)}`)).tap();
  await expect(sheet).toBeHidden();
  await expect(screen.getByText(`Moved to ${folder}`, { exact: true })).toBeVisible();
  await expect(row).toBeHidden();
  expect(await waitForImap(mailbox, subject, () => true, { folder, timeout: 90_000 }), 'at the mail server, in the folder').not.toBeNull();
  // Still unread, but no longer in an inbox: Today, which shows the newest first, leaves it out and counts as Mail does.
  const { unreadByFolder } = ok(await (await signIn('alex'))<{ unreadByFolder: { inbox: number } }>('GET', '/api/mail/unread-counts'), 'unread counts');
  await app.open('/dashboard');
  await expect(screen.getByText(new RegExp(`\\b${unreadByFolder.inbox} unread emails?\\.$`))).toBeVisible();
  await expect(screen.getByText(subject)).toHaveCount(0);
});

// A swipe on a message's row on a phone acts at once from a third of the
// row's width: to the left it marks the message read or unread, to the right
// it moves it to Trash, with Undo. Each direction follows its setting. The
// mail server has an inbox only: Move offers no folder it lacks, and the first
// delete makes its Trash.
test('on a phone a swipe left marks a message read, a short swipe does nothing, a swipe right moves it to Trash (made on a server without one) with Undo, and "Add task" set for a direction opens the form', { session: 'alex', timeout: 360_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'phone', 'android-app');
  const id = runId();
  const mailbox = `swipe-${id}@mail.test`, subject = `Swiped ${id}`;
  await createProviderMailbox(mailbox);
  await sendMail({ from: `Sam Sender <${outside.sam}>`, to: [mailbox], subject, text: 'Synthetic message.' });
  await app.open('/mail');
  await addMailAccount(browser, mailbox);
  const openInbox = async () => {
    await app.open('/mail');
    return waitForRow(screen, subject, mailbox);
  };
  const unread = async () => (await emailsWithSubject(browser, 'inbox', subject))[0]?.is_read === false;
  try {
    let row = await openInbox();
    expect(await unread()).toBe(true);

    // Short of a third of the row: it returns and nothing is marked.
    await swipeRow(browser, await centreOf(row), -70);
    await expect(row).toBeVisible();
    expect(await unread()).toBe(true);

    await swipeRow(browser, await centreOf(row), -190);
    await expect.poll(unread, { timeout: 15_000 }).toBe(false);
    await waitForProviderFlag(mailbox, subject, '\\Seen', true);
    row = await openInbox();
    expect(await unread(), 'still read after a reload').toBe(false);

    await screen.getByRole('button', `Select ${subject}`).tap();
    await screen.getByRole('button', 'Move selected').tap();
    const sheet = screen.getByRole('dialog', 'Move to');
    await expect(sheet.getByRole('option', /^Trash/)).toBeVisible();
    await expect(sheet.getByRole('option', /^Archive/)).toHaveCount(0);
    row = await openInbox();

    // To the right: Trash, at the mail server too; Undo brings it back.
    expect(await providerFolder(mailbox, 'Trash'), 'the mail server has no Trash yet').toBeNull();
    await swipeRow(browser, await centreOf(row), 190);
    await expect(screen.getByText('Moved to Trash', { exact: true })).toBeVisible();
    await expect(row).toBeHidden();
    expect(await waitForImap(mailbox, subject, () => true, { folder: 'Trash', timeout: 90_000 }), 'in Trash at the mail server').not.toBeNull();
    await screen.getByRole('button', 'Undo', { exact: true }).tap();
    await expect(screen.getByText(/^Mov(ing|ed) back$/)).toBeVisible();
    await expect(screen.getByText(subject, { exact: true, visible: true }).first()).toBeVisible({ timeout: 30_000 });
    expect(await waitForImap(mailbox, subject, () => true, { timeout: 90_000 }), 'back in the inbox at the mail server').not.toBeNull();

    // The direction follows the person's setting: with Add task it opens the form and changes nothing.
    await setSettings(browser, { mail_swipe_left: 'task' });
    row = await openInbox();
    await swipeRow(browser, await centreOf(row), -190);
    await expect(screen.getByRole('dialog', 'Add task')).toBeVisible();
    await screen.getByRole('button', 'Cancel', { exact: true }).tap();
    expect(await unread()).toBe(false);
  } finally {
    await setSettings(browser, { mail_swipe_left: 'read' });
  }
});
