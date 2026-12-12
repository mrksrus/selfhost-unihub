import http from 'node:http';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { stack } from '../support/env.ts';
import { onlyOn } from '../support/ui.ts';
import { addPerson } from '../organisation/organisation-helpers.ts';
import { callScreen, chatBrowser, confirmRules, FAKE_MICROPHONE, gone, heard, keepConnections, leave, messagesOf, ringing, secondBrowser, shows, startChat, twoPeople, type Kept } from './chat-helpers.ts';

// Calls between two browsers that cannot connect directly: each call
// connection gets no servers and may use only relay candidates, so it has
// none and never connects. The sound then goes through UniHub's own
// connection (the call's WebSocket), encrypted by the two pages. So it does
// when the direct connection is up but its frames do not open on one end.

// Received sound energy in three seconds: the generated tone gives about 0.3 to 0.9, silence near 0.
const SOUND = 0.05;

/** A proxy that passes every request but no WebSocket, as a reverse proxy with WebSocket support off (browsers tunnel WebSockets with CONNECT). */
async function proxyWithoutWebSockets() {
  const proxy = http.createServer((req, res) => {
    const out = http.request(req.url!, { method: req.method, headers: req.headers }, answer => {
      res.writeHead(answer.statusCode!, answer.headers);
      answer.pipe(res);
    });
    out.on('error', () => res.destroy());
    req.pipe(out);
  });
  proxy.on('connect', (_req, socket) => socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'));
  await new Promise<void>(resolve => proxy.listen(0, '127.0.0.1', resolve));
  const { port } = proxy.address() as { port: number };
  return { proxy, args: [`--proxy-server=http://127.0.0.1:${port}`, '--proxy-bypass-list=<-loopback>'] };
}

test('a call between two browsers that cannot connect directly carries sound both ways through UniHub, muting stops it one way, and it leaves its entry', { timeout: 600_000 }, async ({ browser }) => {
  await onlyOn(browser, 'desktop');
  const people = await twoPeople();
  const [alex, blair] = people;
  const opened: Awaited<ReturnType<typeof chatBrowser>>[] = [];
  let passed = false;
  try {
    opened.push(await chatBrowser(alex, FAKE_MICROPHONE), await chatBrowser(blair, FAKE_MICROPHONE));
    const [a, b] = opened.map(entry => entry.page);
    for (const page of [a, b]) await keepConnections(page, 'none');
    await startChat(a, blair);
    await b.goto(`${stack.url}/settings`);
    await shows(b.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Chat/ }), 90_000);

    await a.getByRole('button', { name: `Call ${blair.name}`, exact: true }).click();
    await shows(ringing(b, alex.name), 60_000);
    await ringing(b, alex.name).getByRole('button', { name: 'Answer', exact: true }).click();
    const answered = Date.now();
    for (const [page, other] of [[a, blair], [b, alex]] as const) await shows(callScreen(page, other.name).getByRole('timer', { name: 'Call time' }), 60_000);
    await expect.poll(async () => (await heard(a)).energy, { timeout: 60_000, interval: 1 }).toBeGreaterThan(SOUND);
    const toSound = (Date.now() - answered) / 1000;
    const [alexHears, blairHears] = [await heard(a), await heard(b)];
    console.log(`call through UniHub: sound ${toSound.toFixed(1)} s after the answer; in 3 s Alex received ${alexHears.packets} packets (energy ${alexHears.energy.toFixed(4)}), Blair ${blairHears.packets} packets (energy ${blairHears.energy.toFixed(4)})`);
    for (const [who, sound] of [['Alex', alexHears], ['Blair', blairHears]] as const) expect(sound.energy, `${who} hears the other`).toBeGreaterThan(SOUND);
    for (const page of [a, b]) expect(await page.evaluate(() => (window as Kept).directConnected ?? false), 'the direct connection never came').toBe(false);
    for (const [page, other] of [[a, blair], [b, alex]] as const) await shows(callScreen(page, other.name).getByText('Through UniHub', { exact: true }));

    // Blair mutes: Alex receives silence, Blair still hears Alex.
    await callScreen(b, alex.name).getByRole('button', { name: 'Mute', exact: true }).click();
    await shows(callScreen(b, alex.name).getByText('Your microphone is off.', { exact: true }));
    // What was on its way, and in the jitter buffer, when the microphone went off has played.
    await b.waitForTimeout(1500);
    const [alexMuted, blairStill] = [await heard(a), await heard(b)];
    console.log(`call through UniHub, Blair muted: in 3 s Alex received energy ${alexMuted.energy.toFixed(6)}, Blair ${blairStill.energy.toFixed(4)}`);
    expect(alexMuted.energy, 'Alex receives no sound from a muted Blair').toBeLessThan(alexHears.energy / 100);
    expect(blairStill.energy, 'Blair still hears Alex').toBeGreaterThan(SOUND);

    await callScreen(a, blair.name).getByRole('button', { name: 'Hang up', exact: true }).click();
    for (const page of [a, b]) await gone(page);
    await shows(messagesOf(a, blair.name).getByRole('listitem').filter({ hasText: 'Voice call' }).getByText('You called', { exact: false }), 60_000);
    passed = true;
  } finally {
    await leave(opened, people, passed);
  }
});

test('a direct call whose frames do not open on one end goes through UniHub on both, with sound both ways', { timeout: 600_000 }, async ({ browser }) => {
  await onlyOn(browser, 'desktop');
  const people = await twoPeople();
  const [alex, blair] = people;
  const opened: Awaited<ReturnType<typeof chatBrowser>>[] = [];
  let passed = false;
  try {
    opened.push(await chatBrowser(alex, FAKE_MICROPHONE), await chatBrowser(blair, FAKE_MICROPHONE));
    const [a, b] = opened.map(entry => entry.page);
    // Blair opens Alex's direct frames under another key than the one the call agreed.
    await keepConnections(a);
    await keepConnections(b, 'any', true);
    await startChat(a, blair);
    await b.goto(`${stack.url}/settings`);
    await shows(b.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Chat/ }), 90_000);

    await a.getByRole('button', { name: `Call ${blair.name}`, exact: true }).click();
    await shows(ringing(b, alex.name), 60_000);
    await ringing(b, alex.name).getByRole('button', { name: 'Answer', exact: true }).click();
    for (const [page, other] of [[a, blair], [b, alex]] as const) await shows(callScreen(page, other.name).getByRole('timer', { name: 'Call time' }), 60_000);
    // The connection is up, Alex opens Blair's frames, Blair opens none of Alex's: both ends take UniHub's path.
    for (const page of [a, b]) await expect.poll(() => page.evaluate(() => (window as Kept).directConnected ?? false), { message: 'the direct connection came', timeout: 30_000 }).toBe(true);
    await expect.poll(() => a.evaluate(() => (window as Kept).framesOpened ?? 0), { message: 'Alex opens Blair\'s direct frames', timeout: 30_000 }).toBeGreaterThan(0);
    expect(await a.evaluate(() => (window as Kept).framesBack), 'Blair\'s frames say Alex\'s do not open there').toBe(false);
    expect(await b.evaluate(() => (window as Kept).framesOpened ?? 0), 'Blair opens none of Alex\'s direct frames').toBe(0);
    for (const [page, other] of [[a, blair], [b, alex]] as const) await shows(callScreen(page, other.name).getByText('Through UniHub', { exact: true }), 30_000);
    const [alexHears, blairHears] = [await heard(a), await heard(b)];
    console.log(`direct frames not opening at Blair: in 3 s Alex received energy ${alexHears.energy.toFixed(4)}, Blair ${blairHears.energy.toFixed(4)}`);
    for (const [who, sound] of [['Alex', alexHears], ['Blair', blairHears]] as const) expect(sound.energy, `${who} hears the other`).toBeGreaterThan(SOUND);

    await callScreen(a, blair.name).getByRole('button', { name: 'Hang up', exact: true }).click();
    for (const page of [a, b]) await gone(page);
    passed = true;
  } finally {
    await leave(opened, people, passed);
  }
});

test('behind a proxy that does not pass WebSockets, a call that cannot connect directly fails and says what the proxy must pass, as Server settings do', { timeout: 600_000 }, async ({ browser }) => {
  await onlyOn(browser, 'desktop');
  const people = await twoPeople();
  const [alex, blair] = people;
  const { proxy, args } = await proxyWithoutWebSockets();
  const opened: Awaited<ReturnType<typeof chatBrowser>>[] = [];
  let passed = false;
  try {
    opened.push(await chatBrowser(alex, FAKE_MICROPHONE), await chatBrowser(blair, [...FAKE_MICROPHONE, ...args]));
    const [a, b] = opened.map(entry => entry.page);
    for (const page of [a, b]) await keepConnections(page, 'none');
    await startChat(a, blair);
    await b.goto(`${stack.url}/settings`);
    await shows(b.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Chat/ }), 90_000);

    await a.getByRole('button', { name: `Call ${blair.name}`, exact: true }).click();
    await shows(ringing(b, alex.name), 60_000);
    await ringing(b, alex.name).getByRole('button', { name: 'Answer', exact: true }).click();
    await shows(callScreen(b, alex.name).getByText(/the reverse proxy in front of it does not pass WebSockets/), 120_000);
    await shows(callScreen(a, blair.name).getByRole('button', { name: 'Close', exact: true }), 60_000);

    // An administrator's Server settings check from their own browser: behind this proxy, and without it.
    const casey = await addPerson('casey', { role: 'admin' });
    people.push(casey);
    await confirmRules(casey);
    for (const [through, says] of [[args, 'blocked by the reverse proxy'], [[], 'working']] as const) {
      const server = await secondBrowser(casey, { args: [...through] });
      opened.push(server);
      await server.page.goto(`${stack.url}/admin/settings`);
      await shows(server.page.getByText(`Calls between networks: ${says}`, { exact: true }), 60_000);
    }
    // The stack runs with a variable of the removed relay still set.
    await shows(opened.at(-1)!.page.getByText('Relay for calls: removed', { exact: true }), 30_000);
    passed = true;
  } finally {
    await leave(opened, people, passed);
    proxy.closeAllConnections();
    proxy.close();
  }
});
