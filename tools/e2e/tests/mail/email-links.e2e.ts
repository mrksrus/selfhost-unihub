import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import type { Page } from 'playwright-core';
import { outside, people, runId } from '../support/env.ts';
import { sendMail } from '../support/mail.ts';
import { setSettings } from '../support/api.ts';
import { onlyOn, openMessage } from '../support/ui.ts';

const mailbox = people.admin.mailbox;

// An email link inside a message: UniHub's composer filled from the link in a
// new tab, nothing attached; with the device's mail app chosen it stays the sender's link.
test('an email link in a message opens UniHub\'s composer filled from it, or stays the sender\'s link for the device\'s mail app', { session: 'admin' }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const page = browser as unknown as Page;
  const id = runId();
  const subject = `Email link ${id}`;
  const link = `mailto:ada.${id}@example.org?cc=ben.${id}%40example.org&subject=${encodeURIComponent(`Hello ${id} & more`)}` +
    `&body=${encodeURIComponent(`First line ${id}\nSecond line`)}&attach=${encodeURIComponent('/etc/passwd')}`;
  await sendMail({ from: `Sam Sender <${outside.sam}>`, to: [mailbox], subject, text: 'Write to Ada.', html: `<p><a href="${link.replace(/&/g, '&amp;')}">Write to Ada</a></p>` });
  const messageLink = page.frameLocator('iframe[title^="email-"]').getByRole('link', { name: 'Write to Ada' });
  try {
    // The original appearance shows the message's own links.
    await app.open('/mail');
    await setSettings(browser, { email_link_behavior: 'internal', reading_format: 'original' });
    await browser.reload();
    await openMessage(screen, subject, mailbox);
    const [composer] = await Promise.all([page.waitForEvent('popup'), messageLink.click()]);
    const dialog = composer.getByRole('dialog').filter({ has: composer.getByLabel('Subject') });
    await dialog.waitFor({ timeout: 60_000 });
    expect(await dialog.locator('input').and(dialog.getByLabel('Subject')).first().inputValue()).toBe(`Hello ${id} & more`);
    for (const [field, address] of [['To', `ada.${id}@example.org`], ['Cc', `ben.${id}@example.org`]]) {
      expect(await dialog.getByRole('combobox', { name: field, exact: true }).inputValue(), `${address} in ${field}`).toBe(address);
    }
    expect(await dialog.innerText()).toMatch(new RegExp(`First line ${id}\\s+Second line`));
    expect(await dialog.innerText(), 'nothing of the link is attached').not.toContain('passwd');
    await composer.close();

    await setSettings(browser, { email_link_behavior: 'mailto' });
    await browser.reload();
    await openMessage(screen, subject, mailbox);
    await expect.poll(() => messageLink.getAttribute('href'), { timeout: 30_000 }).toBe(link);
  } finally {
    await setSettings(browser, { email_link_behavior: 'internal', reading_format: 'theme' });
  }
});
