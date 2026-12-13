import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { outside, runId } from '../support/env.ts';
import { addMailAccount, ok, pageApi } from '../support/api.ts';
import { createProviderFolder, createProviderMailbox, sendMail, waitForImap } from '../support/mail.ts';
import { isNarrow, onlyOn, waitForRow } from '../support/ui.ts';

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
