import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { outside, runId } from '../support/env.ts';
import { addMailAccount, emailsWithSubject, ok, pageApi } from '../support/api.ts';
import { createProviderFolder, createProviderMailbox, sendMail, waitForImap } from '../support/mail.ts';
import { boxCentre, isNarrow, longPressDrag, mouseDrag, onlyOn, waitForRow } from '../support/ui.ts';

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A folder made inside another is a path on the mail server, built with the
// delimiter that server lists (the stack's provider uses "."). It stands under
// its parent in the folder list and folds away with it, and "Move" files a
// message into it, at the mail server too.
test('[0.40.22] a folder made inside another stands under it, folds with it, and takes a message through Move', { session: 'blair', timeout: 360_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'phone');
  const id = runId();
  const mailbox = `tree-${id}@mail.test`, parent = `Clients-${id}`, child = `Acme-${id}`, subject = `Filed in a subfolder ${id}`;
  await createProviderMailbox(mailbox);
  await createProviderFolder(mailbox, parent);
  await sendMail({ from: `Sam Sender <${outside.sam}>`, to: [mailbox], subject, text: 'Synthetic message.' });
  await app.open('/mail');
  const account = await addMailAccount(browser, mailbox);
  // Removed again at the end: every mail account a person has takes room from the folders in the phone's sheet.
  try {
    const narrow = await isNarrow(browser);
    const folders = screen.getByRole('navigation', 'Mail folders');
    const row = (name: string) => folders.getByRole('button', new RegExp(`^${escaped(name)}`), { visible: true }).first();
    await app.open('/mail');
    if (narrow) await screen.getByRole('button', /^All accounts|^tree-/, { visible: true }).first().tap();
    await screen.getByRole('button', new RegExp(`^${escaped(mailbox)}`), { visible: true }).first().tap();
    if (narrow) await screen.getByRole('button', new RegExp(`^${escaped(mailbox)}`), { visible: true }).first().tap();
    await expect(row(parent)).toBeVisible({ timeout: 60_000 });

    await screen.getByRole('button', 'Manage folders', { visible: true }).first().tap();
    const dialog = screen.getByRole('dialog', 'Mail folders');
    await dialog.getByPlaceholder('New folder name').fill(child);
    await dialog.getByRole('combobox', 'Inside').tap();
    await screen.getByRole('option', new RegExp(`^${escaped(parent)}`)).tap();
    await dialog.getByRole('button', 'Add').tap();
    await expect(screen.getByText('Folder created for this account').first()).toBeVisible({ timeout: 60_000 });
    await dialog.getByRole('button', 'Close').tap();

    const listed = ok(await pageApi<{ folders: { id: string; display_name: string; name: string; parent_id: string | null }[] }>(browser, 'GET', '/api/mail/folders'), 'list folders').folders;
    const made = listed.find(folder => folder.name === child);
    expect(made?.display_name, 'on the server, a path under its parent').toBe(`${parent}.${child}`);
    expect(listed.find(folder => folder.id === made?.parent_id)?.display_name).toBe(parent);

    // Under its parent with its own name; the parent's twist folds it away and shows it again.
    await expect(row(child)).toBeVisible();
    const twist = folders.getByRole('button', `Subfolders of ${parent}`);
    await expect(twist).toHaveAttribute('aria-expanded', 'true');
    await twist.tap();
    await expect(twist).toHaveAttribute('aria-expanded', 'false');
    await expect(folders.getByRole('button', new RegExp(`^${escaped(child)}`))).toHaveCount(0);
    await twist.tap();
    await expect(row(child)).toBeVisible();

    // Move offers it under its parent, and the message arrives in the subfolder at the mail server.
    await row('Inbox').tap();
    const message = await waitForRow(screen, subject, mailbox);
    await screen.getByRole('button', `Select ${subject}`).tap();
    await screen.getByRole('button', 'Move selected').tap();
    if (narrow) await screen.getByRole('dialog', 'Move to').getByRole('option', new RegExp(`^${escaped(child)}`)).tap();
    else await screen.getByRole('menuitem', `Move to ${child}`).tap();
    await expect(screen.getByText(`Moved to ${parent} › ${child}`, { exact: true })).toBeVisible();
    await expect(message).toBeHidden();
    expect(await waitForImap(mailbox, subject, () => true, { folder: `${parent}.${child}`, timeout: 90_000 }), 'at the mail server, in the subfolder').not.toBeNull();
  } finally {
    ok(await pageApi(browser, 'DELETE', `/api/mail/accounts/${account.id}?purge=true&disconnect=true&confirm_purge=${encodeURIComponent(mailbox)}`), 'remove the added account');
  }
});

// A folder is moved on the mail server by dragging it onto the middle of another (the mouse on a wide screen, a held
// finger on a phone) or with Move in Manage folders, and renamed there with Rename. The mail server renames the
// folder; UniHub keeps the folder and its message, which is not read a second time, and Undo sends the earlier name.
// The stack's mail server answers OK to a move out of a folder or between two folders and leaves the folder where it
// was (UniHub then says the server did not rename it), so every move here goes from the top level into a folder and
// Undo is shown on a rename.
test('[0.40.23] a folder dragged onto another stands inside it with its message, and Manage folders renames it, with Undo, and moves another', { session: 'blair', timeout: 480_000 }, async ({ app, screen, browser }) => {
  const target = await onlyOn(browser, 'desktop', 'phone');
  const id = runId();
  const mailbox = `moved-${id}@mail.test`, parent = `Clients-${id}`, child = `Acme-${id}`, renamed = `Apex-${id}`, other = `Bills-${id}`, subject = `Kept through a move ${id}`;
  await createProviderMailbox(mailbox);
  for (const folder of [parent, other]) await createProviderFolder(mailbox, folder);
  await createProviderFolder(mailbox, child, subject);
  await app.open('/mail');
  const account = await addMailAccount(browser, mailbox);
  try {
    const narrow = await isNarrow(browser);
    const folders = screen.getByRole('navigation', 'Mail folders');
    const row = (name: string) => folders.getByRole('button', new RegExp(`^${escaped(name)}`), { visible: true }).first();
    type Listed = { id: string; slug: string; display_name: string; name: string; parent_id: string | null; server_copies: { uidvalidity: string | null }[] };
    const listed = async () => ok(await pageApi<{ folders: Listed[] }>(browser, 'GET', '/api/mail/folders'), 'list folders').folders;
    /** A folder as the server lists it, found by its slug (a move and a rename keep it): its path and its parent's. */
    const placed = async (slug: string) => { const all = await listed(), folder = all.find(entry => entry.slug === slug); return [folder?.display_name, all.find(entry => entry.id === folder?.parent_id)?.display_name ?? null]; };
    const notice = (text: string) => expect(screen.getByText(text, { exact: true })).toBeVisible({ timeout: 60_000 });

    // UniHub has read the folders and the message before one is moved.
    await expect.poll(async () => (await listed()).filter(folder => [child, other].includes(folder.name) && folder.server_copies[0]?.uidvalidity).length, { timeout: 90_000 }).toBe(2);
    const slug = (name: string, all: Listed[]) => all.find(folder => folder.name === name)!.slug;
    const before = await listed(), childSlug = slug(child, before), otherSlug = slug(other, before);
    await expect.poll(async () => (await emailsWithSubject(browser, childSlug, subject)).length, { timeout: 90_000 }).toBe(1);

    await app.open('/mail');
    if (narrow) await screen.getByRole('button', /^All accounts|^moved-/, { visible: true }).first().tap();
    await screen.getByRole('button', new RegExp(`^${escaped(mailbox)}`), { visible: true }).first().tap();
    if (narrow) await screen.getByRole('button', new RegExp(`^${escaped(mailbox)}`), { visible: true }).first().tap();
    await expect(row(child)).toBeVisible({ timeout: 60_000 });

    // Dragged onto the middle of another folder, it stands inside it once the mail server has renamed it.
    await (browser as { evaluate: (fn: () => void) => Promise<void> }).evaluate(() => {
      for (let node = document.querySelector('nav[aria-label="Mail folders"] li[data-folder]'); node; node = node.parentElement) node.scrollTop = node.scrollHeight;
    });
    // The list still settles for a moment after the account was chosen: the rows are measured once they stand still.
    const points = async () => [await boxCentre(row(child)), await boxCentre(row(parent))];
    let [from, onto] = await points();
    for (let still = false; !still;) {
      await new Promise(resolve => setTimeout(resolve, 400));
      const now = await points();
      still = now[0].y === from.y && now[1].y === onto.y;
      [from, onto] = now;
    }
    if (target === 'desktop') await mouseDrag(browser as never, from, onto);
    else await longPressDrag(browser, from, onto);
    await notice(`Moved “${child}” into “${parent}”`);
    await expect(folders.getByRole('button', `Subfolders of ${parent}`)).toBeVisible();
    await expect.poll(() => placed(childSlug)).toEqual([`${parent}.${child}`, parent]);
    expect(await waitForImap(mailbox, subject, () => true, { folder: `${parent}.${child}`, timeout: 90_000 }), 'at the mail server, inside the other folder').not.toBeNull();

    // Without dragging: Manage folders. Rename keeps the folder where it stands; Undo is the same request with the earlier name.
    await screen.getByRole('button', 'Manage folders', { visible: true }).first().tap();
    const dialog = screen.getByRole('dialog', 'Mail folders');
    await dialog.getByRole('button', `Rename ${parent} › ${child}`).tap();
    await dialog.getByRole('textbox', `New name of ${parent} › ${child}`).fill(renamed);
    // Enter saves and closes the field, which must not open again under the button that takes the focus back.
    await dialog.getByRole('textbox', `New name of ${parent} › ${child}`).press('Enter');
    await notice(`Renamed to “${renamed}”`);
    await expect(dialog.getByRole('textbox', /^New name of /)).toBeHidden();
    await expect.poll(() => placed(childSlug)).toEqual([`${parent}.${renamed}`, parent]);
    await screen.getByRole('button', 'Undo', { visible: true }).first().tap();
    await notice('Renamed back');
    await expect.poll(() => placed(childSlug)).toEqual([`${parent}.${child}`, parent]);

    // Move, with the folder to stand inside.
    await dialog.getByRole('button', `Move ${other}`).tap();
    await dialog.getByRole('combobox', `Move ${other} inside`).tap();
    await screen.getByRole('option', new RegExp(`^${escaped(parent)}`)).tap();
    await dialog.getByRole('button', 'Move').tap();
    await notice(`Moved “${other}” into “${parent}”`);
    await expect.poll(() => placed(otherSlug)).toEqual([`${parent}.${other}`, parent]);

    // After another sync the message is still the one UniHub had, in its folder.
    ok(await pageApi(browser, 'POST', '/api/mail/sync', { account_id: account.id }), 'sync');
    await expect.poll(async () => ok(await pageApi<{ accounts: { state: string }[] }>(browser, 'GET', `/api/mail/sync/status?account_id=${account.id}`), 'sync status').accounts[0].state, { timeout: 90_000 }).toBe('idle');
    expect((await emailsWithSubject(browser, 'all', subject)).length, 'the message is not read a second time').toBe(1);
    expect((await emailsWithSubject(browser, childSlug, subject)).length, 'and is still filed in the folder').toBe(1);
    expect(await waitForImap(mailbox, subject, () => true, { folder: `${parent}.${child}`, timeout: 90_000 }), 'at the mail server, under its name again').not.toBeNull();
  } finally {
    ok(await pageApi(browser, 'DELETE', `/api/mail/accounts/${account.id}?purge=true&disconnect=true&confirm_purge=${encodeURIComponent(mailbox)}`), 'remove the added account');
  }
});
