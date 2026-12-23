import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { outside, people, runId } from '../support/env.ts';
import { sendMail } from '../support/mail.ts';
import { setSettings } from '../support/api.ts';
import { onlyOn, openMessage } from '../support/ui.ts';

const mailbox = people.admin.mailbox;

// An email link inside a message: it becomes UniHub's own composer page,
// filled from the link with nothing attached; with the device's mail app
// chosen it stays the sender's link. The harness does not follow the new tab
// the link opens, so the test opens the page the link names.
test('an email link in a message opens UniHub\'s composer filled from it, or stays the sender\'s link for the device\'s mail app', { session: 'admin' }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const id = runId();
  const subject = `Email link ${id}`;
  const link = `mailto:ada.${id}@example.org?cc=ben.${id}%40example.org&subject=${encodeURIComponent(`Hello ${id} & more`)}` +
    `&body=${encodeURIComponent(`First line ${id}\nSecond line`)}&attach=${encodeURIComponent('/etc/passwd')}`;
  await sendMail({ from: `Sam Sender <${outside.sam}>`, to: [mailbox], subject, text: 'Write to Ada.', html: `<p><a href="${link.replace(/&/g, '&amp;')}">Write to Ada</a></p>` });
  const messageLink = browser.frameLocator('iframe[title^="email-"]').getByRole('link', 'Write to Ada');
  try {
    // The original appearance shows the message's own links.
    await app.open('/mail');
    await setSettings(browser, { email_link_behavior: 'internal', reading_format: 'original' });
    await browser.reload();
    await openMessage(screen, subject, mailbox);
    await expect(messageLink).toBeVisible();
    const href = new URL((await messageLink.getAttribute('href')) ?? '');
    expect(href.origin, 'UniHub\'s own page').toBe(new URL(await browser.url()).origin);
    expect(href.pathname + href.search).toMatch(/^\/mail\?action=compose&/);
    expect(await messageLink.getAttribute('target')).toBe('_blank');
    await app.open(href.pathname + href.search);
    await expect(screen.getByLabel('Subject')).toHaveValue(`Hello ${id} & more`);
    await expect(screen.getByRole('combobox', 'To')).toHaveValue(`ada.${id}@example.org`);
    await expect(screen.getByRole('combobox', 'Cc')).toHaveValue(`ben.${id}@example.org`);
    await expect(screen.getByRole('textbox', 'Message')).toContainText(`First line ${id}`);
    await expect(screen.getByRole('dialog', 'New message')).not.toContainText('passwd');

    await setSettings(browser, { email_link_behavior: 'mailto' });
    await app.open('/mail');
    await openMessage(screen, subject, mailbox);
    await expect(messageLink).toBeVisible();
    expect(await messageLink.getAttribute('href')).toBe(link);
  } finally {
    await setSettings(browser, { email_link_behavior: 'internal', reading_format: 'theme' });
  }
});
