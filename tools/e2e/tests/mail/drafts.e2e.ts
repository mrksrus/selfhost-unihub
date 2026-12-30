import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { fixtures, outside, people, runId } from '../support/env.ts';
import { addMailAccount, emailsWithSubject, ok, pageApi, storedDrafts } from '../support/api.ts';
import { createProviderFolder, createProviderMailbox, deliveredWithSubject, imapMessages, moveProviderMessage, receive, sendMail, waitForImap } from '../support/mail.ts';
import { attachedFile, attachFiles, composeDialog, messageBody, onlyOn, openCompose, openFolder, removeAttachment, syncNow, typeAtStart, waitForRow } from '../support/ui.ts';

const PDF = `${fixtures.pdf.name}:${fixtures.pdf.size}`;
const JPG = `${fixtures.jpg.name}:${fixtures.jpg.size}`;

async function reopenDraft(app: { open: (p?: string) => Promise<unknown> }, screen: Parameters<typeof openCompose>[0], browser: unknown, subject: string) {
  await openFolder(app, screen, browser, 'Drafts');
  await screen.getByText(subject).first().tap();
  await expect(composeDialog(screen)).toBeVisible();
}

// 23-28 (B-12) and 23-05: a draft with two files; the PDF is removed while "Saving
// draft..." shows (the save is held 6 s). After closing and reopening the draft from
// Drafts, its body is there and the PDF stays removed.
test('[23-28 23-05 B-12] a file removed while the draft saves stays removed after reopening', { session: 'admin', timeout: 240_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'android-app');
  const subject = `Draft removal ${runId()}`;
  await app.open('/mail');
  await openCompose(screen, people.admin.mailbox);
  await screen.getByLabel('To').fill(outside.sam);
  await screen.getByLabel('Subject').fill(subject);
  await typeAtStart(screen, `Draft body ${subject}.`);
  await attachFiles(browser, [fixtures.pdf.path, fixtures.jpg.path]);
  await screen.getByRole('button', 'Save draft', { visible: true }).tap();
  await expect.poll(async () => (await storedDrafts(browser, subject))[0]?.attachments, { timeout: 30_000 }).toEqual([JPG, PDF]);

  let held = 0;
  await browser.route(/\/api\/mail\/drafts\/[^/]+$/, async (route) => {
    if (route.request.method === 'PUT' && held++ === 0) await new Promise((resolve) => setTimeout(resolve, 6000));
    await route.fallback();
  });
  await screen.getByRole('button', 'Save draft', { visible: true }).tap();
  await expect(screen.getByText('Saving draft...').first()).toBeVisible();
  await removeAttachment(screen, browser, fixtures.pdf.name);
  await expect(screen.getByText('Saving draft...').first()).toBeHidden({ timeout: 30_000 });
  await screen.getByRole('button', 'Close', { visible: true }).first().tap();
  // Closing with an unsaved change asks first; keep the change.
  const prompt = screen.getByRole('alertdialog');
  if (await prompt.waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false)) {
    await prompt.getByRole('button', 'Save draft').tap();
  }
  await expect(composeDialog(screen)).toBeHidden({ timeout: 30_000 });

  await reopenDraft(app, screen, browser, subject);
  await expect(messageBody(screen)).toContainText(`Draft body ${subject}.`);
  await expect(attachedFile(screen, fixtures.jpg.name)).toBeVisible();
  await expect(attachedFile(screen, fixtures.pdf.name)).toHaveCount(0);
  const stored = await storedDrafts(browser, subject);
  expect(stored).toHaveLength(1);
  expect(stored[0].attachments).toEqual([JPG]);
});

// 23-28: one file added, the draft saved twice in a row and once more after reopening,
// holds the file once.
test('[23-28] one file saved twice is in the draft once', { session: 'admin', timeout: 180_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'android-app');
  const subject = `Draft twice ${runId()}`;
  await app.open('/mail');
  await openCompose(screen, people.admin.mailbox);
  await screen.getByLabel('To').fill(outside.sam);
  await screen.getByLabel('Subject').fill(subject);
  await attachFiles(browser, [fixtures.pdf.path]);
  const save = screen.getByRole('button', 'Save draft', { visible: true });
  await save.tap();
  await save.tap();
  await expect.poll(async () => (await storedDrafts(browser, subject))[0]?.attachments, { timeout: 30_000 }).toEqual([PDF]);
  await expect(save).toBeEnabled();
  await save.tap();
  await expect(save).toBeEnabled();
  await reopenDraft(app, screen, browser, subject);
  await screen.getByRole('button', 'Save draft', { visible: true }).tap();
  await expect(screen.getByRole('button', 'Save draft', { visible: true })).toBeEnabled();
  const stored = await storedDrafts(browser, subject);
  expect(stored).toHaveLength(1);
  expect(stored[0].attachments).toEqual([PDF]);
});

// Discard on a draft opened from Drafts drops what was changed since, also what the
// autosave had already written into it: the text, a file added and a file taken out.
test('Discard on a reopened draft keeps the draft as it was saved', { session: 'admin', timeout: 180_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'phone');
  const subject = `Draft discard ${runId()}`;
  await app.open('/mail');
  await openCompose(screen, people.admin.mailbox);
  await screen.getByLabel('To', { exact: true }).fill(outside.sam);
  await screen.getByLabel('Subject', { exact: true }).fill(subject);
  await typeAtStart(screen, 'Words that were saved. ');
  await attachFiles(browser, [fixtures.pdf.path]);
  await screen.getByRole('button', 'Save draft', { visible: true }).tap();
  await expect.poll(async () => (await storedDrafts(browser, subject))[0]?.attachments, { timeout: 30_000 }).toEqual([PDF]);

  await reopenDraft(app, screen, browser, subject);
  await removeAttachment(screen, browser, fixtures.pdf.name);
  await attachFiles(browser, [fixtures.jpg.path]);
  await typeAtStart(screen, 'Changed. ');
  await expect.poll(async () => (await storedDrafts(browser, subject))[0]?.attachments, { timeout: 30_000 }).toEqual([JPG]);
  await typeAtStart(screen, 'Changed again. ');
  await screen.getByRole('button', 'Close', { visible: true }).first().tap();
  const prompt = screen.getByRole('alertdialog');
  await expect(prompt).toContainText('the draft stays as you had saved it');
  await prompt.getByRole('button', 'Discard').tap();
  await expect(composeDialog(screen)).toBeHidden({ timeout: 30_000 });

  const stored = await storedDrafts(browser, subject);
  expect(stored.map(draft => draft.attachments)).toEqual([[PDF]]);
  await reopenDraft(app, screen, browser, subject);
  await expect(messageBody(screen)).toContainText('Words that were saved.');
  await expect(messageBody(screen)).not.toContainText('Changed');
  await expect(attachedFile(screen, fixtures.pdf.name)).toBeVisible();
});

// The same draft in another window: that window's save, and its deletion, never cost what is typed here, and nothing is overwritten.
test('a draft changed or deleted in another window leaves what is typed here as a draft of its own', { session: 'admin', timeout: 180_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'phone');
  const subject = `Draft two windows ${runId()}`;
  await app.open('/mail');
  await openCompose(screen, people.admin.mailbox);
  await screen.getByLabel('To', { exact: true }).fill(outside.sam);
  await screen.getByLabel('Subject', { exact: true }).fill(subject);
  await typeAtStart(screen, 'First words. ');
  await attachFiles(browser, [fixtures.pdf.path]);
  await screen.getByRole('button', 'Save draft', { visible: true }).tap();
  await expect.poll(async () => (await storedDrafts(browser, subject))[0]?.attachments, { timeout: 30_000 }).toEqual([PDF]);
  await reopenDraft(app, screen, browser, subject);

  const [original] = await storedDrafts(browser, subject);
  ok(await pageApi(browser, 'PUT', `/api/mail/drafts/${original.id}`, { body: 'Written in the other window.', isHtml: false }), 'the other window saves');
  await typeAtStart(screen, 'Typed here. ');
  await expect(screen.getByText('The draft was changed elsewhere').first()).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await storedDrafts(browser, subject)).length, { timeout: 30_000 }).toBe(2);
  const both = await storedDrafts(browser, subject);
  const mine = both.find((draft) => draft.id !== original.id)!;
  expect(both.find((draft) => draft.id === original.id)!.body_text).toBe('Written in the other window.');
  expect([/Typed here\.\s+First words\./.test(mine.body_text ?? ''), mine.attachments]).toEqual([true, [PDF]]);

  ok(await pageApi(browser, 'DELETE', `/api/mail/drafts/${mine.id}`), 'the other window deletes this one');
  await screen.getByRole('button', 'Send', { exact: true, visible: true }).tap();
  await expect(screen.getByText('This message is no longer in Drafts').first()).toBeVisible({ timeout: 30_000 });
  expect(await deliveredWithSubject(outside.sam, subject), 'nothing is sent before the person knows').toHaveLength(0);
  await screen.getByRole('button', 'Send', { exact: true, visible: true }).tap();
  await expect(composeDialog(screen)).toBeHidden({ timeout: 30_000 });
  const arrived = await receive(outside.sam, subject);
  expect(arrived.text).toMatch(/Typed here\.\s+First words\./);
  expect(arrived.attachments.map((part) => part.filename)).toEqual([fixtures.pdf.name]);
  expect(await deliveredWithSubject(outside.sam, subject), 'sent once').toHaveLength(1);
});

// A draft another mail program left on the mail server: changed or sent here it becomes UniHub's own, with its file, and
// the original goes to the server's Trash. Discard puts back what it held, and a sync brings no second copy of either.
test('a draft another mail program wrote can be finished and sent, or discarded', { session: 'admin', timeout: 300_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'phone');
  const id = runId();
  const mailbox = `drafts-${id}@mail.test`;
  const [finished, discarded] = [`Begun elsewhere ${id}`, `Left elsewhere ${id}`];
  await createProviderMailbox(mailbox);
  for (const folder of ['Trash', 'Drafts']) await createProviderFolder(mailbox, folder);
  for (const subject of [finished, discarded]) {
    await sendMail({ from: mailbox, to: [mailbox], subject, text: 'Written elsewhere.', attachments: [{ filename: 'plan.txt', content: 'Synthetic plan' }] });
    await waitForImap(mailbox, subject);
    await moveProviderMessage(mailbox, subject, 'Drafts');
  }
  await app.open('/mail');
  const account = await addMailAccount(browser, mailbox);
  try {
    const open = async (subject: string) => {
      await openFolder(app, screen, browser, 'Drafts');
      await (await waitForRow(screen, subject, mailbox)).tap();
      await expect(composeDialog(screen)).toBeVisible();
      await expect(attachedFile(screen, 'plan.txt')).toBeVisible();
    };
    await open(finished);
    await screen.getByLabel('To', { exact: true }).fill(outside.sam);
    await typeAtStart(screen, 'Finished here. ');
    await screen.getByRole('button', 'Send', { exact: true, visible: true }).tap();
    await expect(composeDialog(screen)).toBeHidden({ timeout: 30_000 });
    const arrived = await receive(outside.sam, finished);
    expect(arrived.text).toMatch(/Finished here\.\s+Written elsewhere\./);
    expect(arrived.attachments.map((part) => part.filename)).toEqual(['plan.txt']);

    await open(discarded);
    await typeAtStart(screen, 'Not wanted. ');
    await expect.poll(async () => (await storedDrafts(browser, discarded)).map((draft) => /Not wanted/.test(draft.body_text ?? '')), { timeout: 30_000 }).toEqual([true]);
    await typeAtStart(screen, 'Nor this. ');
    await screen.getByRole('button', 'Close', { visible: true }).first().tap();
    await screen.getByRole('alertdialog').getByRole('button', 'Discard').tap();
    await expect(composeDialog(screen)).toBeHidden({ timeout: 30_000 });

    for (const subject of [finished, discarded]) {
      expect(await waitForImap(mailbox, subject, () => true, { folder: 'Trash', timeout: 90_000 }), `${subject} in Trash at the mail server`).not.toBeNull();
      expect(await imapMessages(mailbox, subject, 'Drafts')).toHaveLength(0);
    }
    await syncNow(screen, mailbox);
    expect(await emailsWithSubject(browser, 'drafts', finished)).toHaveLength(0);
    const left = await storedDrafts(browser, discarded);
    expect(left.map((draft) => [draft.body_text?.trim(), draft.attachments])).toEqual([['Written elsewhere.', ['plan.txt:14']]]);
    expect(await deliveredWithSubject(outside.sam, finished), 'sent once').toHaveLength(1);
  } finally {
    ok(await pageApi(browser, 'DELETE', `/api/mail/accounts/${account.id}?purge=true&disconnect=true&confirm_purge=${encodeURIComponent(mailbox)}`), 'remove the added account');
  }
});
