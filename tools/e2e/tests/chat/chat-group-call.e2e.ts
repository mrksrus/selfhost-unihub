import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import type { Page } from 'playwright-core';
import { runId, stack } from '../support/env.ts';
import { onlyOn } from '../support/ui.ts';
import { addPerson, createGroup } from '../organisation/organisation-helpers.ts';
import { callScreen, chatBrowser, chatRow, confirmRules, escape, FAKE_MICROPHONE, gone, heard, keepConnections, leave, messagesOf, ringing, shows, type Kept } from './chat-helpers.ts';

// A group chat's call between four browsers through the real server: the
// ring, joining late from the chat, and the sound, which always goes through
// UniHub, each device's frames sealed under its own key. Each browser's
// microphone is Chromium's generated tone; with all but one muted, what a page
// receives is that one person's sound.

// Received sound energy in three seconds: the generated tone gives about 0.3 to 0.9, silence near 0.
const SOUND = 0.05;

// A person's tile on a page's call screen: its text says "muted" or "speaking" after the name.
const tile = (page: Page, chat: string, name: string | RegExp) => callScreen(page, chat).getByRole('list', { name: 'People in the call' }).getByRole('listitem').filter({ hasText: name });

async function setMuted(page: Page, chat: string, muted: boolean) {
  const button = callScreen(page, chat).getByRole('button', { name: 'Mute', exact: true });
  if (await button.getAttribute('aria-pressed') !== String(muted)) await button.click();
  await expect.poll(() => button.getAttribute('aria-pressed'), { timeout: 10_000 }).toBe(String(muted));
}

test('four people in a group chat: the others ring, one declines and joins from the chat, each one\'s sound reaches every other, one leaves and the call goes on, the last leave writes the entry', { timeout: 900_000 }, async ({ browser }) => {
  await onlyOn(browser, 'desktop');
  const run = runId();
  const team = await createGroup('Call team');
  const people = [await addPerson('alex', { groups: [team.id] }), await addPerson('blair', { groups: [team.id] }), await addPerson('casey', { groups: [team.id] }),
    await addPerson('drew', { groups: [team.id] })];
  const names = people.map(person => person.name.split(' ')[0]);
  const opened: Awaited<ReturnType<typeof chatBrowser>>[] = [];
  let passed = false;
  try {
    for (const person of people) await confirmRules(person);
    for (const person of people) opened.push(await chatBrowser(person, FAKE_MICROPHONE));
    const pages = opened.map(entry => entry.page);
    const [a, b, c, d] = pages;
    for (const page of pages) await keepConnections(page);
    const chat = `Call team ${run}`;

    // Alex makes the chat with the three others; everyone has it open.
    await a.goto(`${stack.url}/chat`);
    await a.getByRole('button', { name: 'New group', exact: true }).click();
    const dialog = a.getByRole('dialog', { name: 'New group chat' });
    await dialog.getByLabel('Name', { exact: true }).fill(chat);
    for (const person of people.slice(1)) {
      await dialog.getByLabel('Name or email', { exact: true }).fill(person.email);
      await dialog.getByRole('checkbox', { name: new RegExp(`^${escape(person.name)}`) }).check();
    }
    await dialog.getByRole('button', { name: 'Create chat', exact: true }).click();
    await a.waitForURL(/\/chat\?c=/);
    for (const page of [b, c, d]) {
      await page.goto(`${stack.url}/chat`);
      await shows(chatRow(page, chat), 90_000);
      await chatRow(page, chat).click();
    }

    // Alex calls from the chat's header: the three others ring. Blair and Casey answer, Drew declines.
    await a.getByRole('button', { name: `Call ${chat}`, exact: true }).click();
    // The ring names who started the call, and the chat under it.
    const starter = people[0].name;
    for (const page of [b, c, d]) await shows(ringing(page, starter).getByText(`Voice call in ${chat}`, { exact: true }), 60_000);
    for (const page of [b, c]) await ringing(page, starter).getByRole('button', { name: 'Answer', exact: true }).click();
    await ringing(d, starter).getByRole('button', { name: 'Decline', exact: true }).click();
    for (const page of [a, b, c]) await shows(callScreen(page, chat).getByRole('timer', { name: 'Call time' }), 60_000);
    // Someone in the call is not offered to join it (the chat lies under the call's screen); they see the others, and themselves as "You".
    await shows(a.getByRole('button', { name: `Call ${chat}`, exact: true, includeHidden: true }));
    for (const name of [people[1].name, people[2].name, /You$/]) await shows(tile(a, chat, name), 30_000);

    // Drew joins from the chat's bar while the call goes on and hears the others.
    await shows(d.getByText('3 people are in it.', { exact: true }), 60_000);
    await d.getByRole('button', { name: 'Join', exact: true }).click();
    const joined = Date.now();
    await shows(callScreen(d, chat).getByRole('timer', { name: 'Call time' }), 60_000);
    await expect.poll(async () => (await heard(d)).energy, { timeout: 60_000, interval: 1 }).toBeGreaterThan(SOUND);
    const toSound = (Date.now() - joined) / 1000;
    // Never a connection to another device: only the pair each page plays its sound through, made without servers.
    for (const page of pages) expect(await page.evaluate(() => !!(window as Kept).callConnection), 'no call connection').toBe(false);

    // Each one's sound reaches every other: all muted, then one at a time speaks.
    for (const page of pages) await setMuted(page, chat, true);
    // Each device says that it is muted every two seconds: the mark follows, not at once.
    for (const person of people.slice(1)) await expect.poll(() => tile(a, chat, person.name).textContent(), { timeout: 15_000 }).toMatch(/, muted$/);
    const silence = await Promise.all(pages.map(heard));
    const energies: Record<string, Record<string, number>> = {};
    for (const [index, speaker] of pages.entries()) {
      await setMuted(speaker, chat, false);
      // What was on its way, and in the jitter buffer, when the microphones changed has played.
      await speaker.waitForTimeout(1500);
      // The others see who speaks; the tone has pauses, so the mark comes and goes.
      const listener = pages[(index + 1) % pages.length];
      await expect.poll(() => tile(listener, chat, people[index].name).textContent(), { timeout: 15_000, intervals: [200] }).toMatch(/, speaking$/);
      const sounds = await Promise.all(pages.map(page => (page === speaker ? null : heard(page))));
      energies[names[index]] = Object.fromEntries(sounds.flatMap((sound, at) => (sound ? [[names[at], +sound.energy.toFixed(4)]] : [])));
      for (const [at, sound] of sounds.entries()) if (sound) expect(sound.energy, `${names[at]} hears ${names[index]}`).toBeGreaterThan(SOUND);
      await setMuted(speaker, chat, true);
    }
    console.log(`group call of four: sound ${toSound.toFixed(1)} s after Drew joined; energy in 3 s with all muted ${silence.map(sound => sound.energy.toFixed(4)).join(', ')}; by speaker ${JSON.stringify(energies)}`);
    for (const sound of silence) expect(sound.energy, 'nothing heard while everyone is muted').toBeLessThan(SOUND);

    // Casey leaves: the call goes on for the others.
    await callScreen(c, chat).getByRole('button', { name: 'Leave', exact: true }).click();
    await gone(c);
    await setMuted(b, chat, false);
    await a.waitForTimeout(1500);
    expect((await heard(a)).energy, 'Alex still hears Blair').toBeGreaterThan(SOUND);

    // The last leave ends it: every chat shows the entry.
    for (const page of [a, b, d]) await callScreen(page, chat).getByRole('button', { name: 'Leave', exact: true }).click();
    for (const page of pages) await gone(page);
    for (const page of pages) await shows(messagesOf(page, chat).getByRole('listitem').filter({ hasText: /Voice call, 4 people, \d+ min/ }), 60_000);
    passed = true;
  } finally {
    await leave(opened, people, passed, team.id);
  }
});
