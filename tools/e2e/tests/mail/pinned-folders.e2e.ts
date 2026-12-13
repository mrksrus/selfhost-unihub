import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { runId } from '../support/env.ts';
import { addMailAccount, ok, pageApi } from '../support/api.ts';
import { createProviderMailbox } from '../support/mail.ts';
import { boxCentre, isNarrow, longPressDrag, mouseDrag, onlyOn, type ViewportPoint } from '../support/ui.ts';

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Folders of one's own are pinned above "More folders" with their pin or by
// dragging them there (the mouse on a wide screen, a held finger on a phone),
// put in order the same way, unpinned by the pin or by dragging them back,
// and all unpinned by "Reset folders". The pins are the mail account's, so a
// page opened again shows them. Blair has few mail accounts, so the phone's
// sheet leaves the folders room for a drag.
test('[0.40.18] a folder is pinned, put in order, unpinned and reset, and the pins stay with the mail account', { session: 'blair', timeout: 360_000 }, async ({ app, screen, browser }) => {
  const target = await onlyOn(browser, 'desktop', 'phone');
  const id = runId();
  const mailbox = `pins-${id}@mail.test`, alpha = `Alpha-${id}`, bravo = `Bravo-${id}`, charlie = `Charlie-${id}`;
  await createProviderMailbox(mailbox);
  await app.open('/mail');
  const account = await addMailAccount(browser, mailbox);
  // Removed again at the end: every mail account a person has takes room from the folders in the phone's sheet.
  try {
    for (const name of [alpha, bravo, charlie]) ok(await pageApi(browser, 'POST', '/api/mail/folders', { display_name: name, mail_account_id: account.id }), `create ${name}`);

    const narrow = await isNarrow(browser);
    const folders = screen.getByRole('navigation', 'Mail folders');
    const row = (name: string) => folders.getByRole('button', new RegExp(`^${escaped(name)}`), { visible: true }).first();
    const fold = folders.getByRole('button', /^More folders/, { visible: true });
    /** Mail with the account's own folders in view; on a phone they are in the sheet behind the account's name. */
    const openFolders = async () => {
      await app.open('/mail');
      if (narrow) await screen.getByRole('button', /^All accounts|^pins-/, { visible: true }).first().tap();
      await screen.getByRole('button', new RegExp(`^${escaped(mailbox)}`), { visible: true }).first().tap();
      if (narrow) await screen.getByRole('button', new RegExp(`^${escaped(mailbox)}`), { visible: true }).first().tap();
      await expect(row(alpha)).toBeVisible({ timeout: 60_000 });
      await row(charlie).scrollIntoView();
    };
    /** The account's pinned folders as the server keeps them, in order. */
    const pinned = async () => {
      const answer = ok(await pageApi<{ folders: { display_name: string; pins?: Record<string, number> }[] }>(browser, 'GET', '/api/mail/folders'), 'list folders');
      return answer.folders.filter(folder => folder.pins?.[account.id] !== undefined).sort((a, b) => a.pins![account.id] - b.pins![account.id]).map(folder => folder.display_name);
    };
    // The copy of a row dropped just before flies back for a moment and would take the press. The list stands at its end
    // for a drag, so it cannot scroll along under the pointer; the points are measured after that.
    const drag = async (name: string, to: () => Promise<ViewportPoint>) => {
      await (browser as { evaluate: (fn: () => Promise<void>) => Promise<void> }).evaluate(async () => {
        while (document.querySelector('nav[aria-label="Mail folders"] ul[aria-hidden="true"]')) await new Promise(resolve => setTimeout(resolve, 50));
        for (let node = document.querySelector('nav[aria-label="Mail folders"] li[data-folder]'); node; node = node.parentElement) node.scrollTop = node.scrollHeight;
      });
      const from = await boxCentre(row(name));
      if (target === 'desktop') await mouseDrag(browser as never, from, await to());
      else await longPressDrag(browser, from, await to());
    };
    /** The top quarter of a row, which means "before it" (its middle half would move the folder inside). */
    const above = async (name: string) => { const box = (await row(name).boundingBox())!; return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 8) }; };
    const below = async (a: string, b: string) => (await boxCentre(row(a))).y > (await boxCentre(row(b))).y;

    await openFolders();
    // The pin pins at the end.
    await folders.getByRole('button', `Pin ${bravo}`).tap();
    await folders.getByRole('button', `Pin ${charlie}`).tap();
    await expect(folders.getByRole('button', `Unpin ${charlie}`)).toBeVisible();
    await expect.poll(pinned).toEqual([bravo, charlie]);
    expect(await below(alpha, charlie), 'the folder that is not pinned stands under "More folders"').toBe(true);

    // Dragged above another pinned folder, a pinned folder takes that place.
    await drag(charlie, () => above(bravo));
    await expect.poll(pinned).toEqual([charlie, bravo]);
    expect(await below(bravo, charlie)).toBe(true);

    // Dragged from "More folders" between two pinned folders, a folder is pinned there.
    await drag(alpha, () => above(bravo));
    await expect.poll(pinned).toEqual([charlie, alpha, bravo]);
    await expect(folders.getByRole('button', `Unpin ${alpha}`)).toBeVisible();

    // A pinned folder's handle takes the keyboard: Space picks it up, an arrow moves it, Space drops it.
    if (target === 'desktop') {
      await folders.getByRole('button', `Move ${charlie}`).focus();
      await browser.keyboard.press('Space');
      await expect(screen.getByRole('status').filter({ hasText: `Picked up ${charlie},` })).toHaveCount(1);
      // The arrow keys are listened for from a timer set on the pick-up; one timer turn in the page lets it run first.
      await browser.evaluate(() => new Promise<null>(resolve => setTimeout(() => resolve(null), 0)));
      await browser.keyboard.press('ArrowDown');
      await expect(screen.getByRole('status').filter({ hasText: `${charlie} moved to position` })).toHaveCount(1);
      await browser.keyboard.press('Space');
      await expect.poll(pinned).toEqual([alpha, charlie, bravo]);
      await drag(charlie, () => above(alpha));
      await expect.poll(pinned).toEqual([charlie, alpha, bravo]);
    }

    // Dragged onto "More folders", it is unpinned.
    await drag(charlie, () => boxCentre(fold));
    await expect.poll(pinned).toEqual([alpha, bravo]);
    await expect(folders.getByRole('button', `Pin ${charlie}`)).toBeVisible();

    // The pins are the account's: the page opened again shows them, and the pin unpins.
    await openFolders();
    await folders.getByRole('button', `Unpin ${alpha}`).tap();
    await expect.poll(pinned).toEqual([bravo]);
    expect(await below(alpha, bravo)).toBe(true);

    // Reset folders unpins the account's folders and folds "More folders"; the folders stay.
    await screen.getByRole('button', 'Manage folders', { visible: true }).first().tap();
    const dialog = screen.getByRole('dialog', 'Mail folders');
    await dialog.getByRole('button', 'Reset folders').tap();
    await expect(screen.getByText('Folders reset').first()).toBeVisible();
    await expect.poll(pinned).toEqual([]);
    await dialog.getByRole('button', 'Close').tap();
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    await fold.tap();
    for (const name of [alpha, bravo, charlie]) await expect(folders.getByRole('button', `Pin ${name}`)).toBeVisible();
  } finally {
    ok(await pageApi(browser, 'DELETE', `/api/mail/accounts/${account.id}?purge=true&disconnect=true&confirm_purge=${encodeURIComponent(mailbox)}`), 'remove the added account');
  }
});
