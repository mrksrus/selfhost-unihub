// B-33 (0.27.1): "Open in app" (unihub://connect?server=…) on a closed app
// sometimes showed the app's own "Connect to your UniHub" screen instead of
// the question to connect to that server. A minute or two after a phone
// starts, Android applies its theme overlays, a change of every app's
// resources (assets paths) that an app cannot take itself, so it recreated
// the activity from its saved state, and a recreated activity never asked
// about the link. Now the question survives the recreation, and a link that
// was answered is not asked again.
//
// A font size change recreates the activity on demand, as the overlays did.
//
// A link can come from any website: with a server in use it only fills in the
// connect screen, which names that server and checks the new one before
// switching, and a link never names a plain-HTTP development host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { PACKAGE, adb, answerSlowDialogs, screenNodes, sleep } from '../support/android.mjs';

// Another server than the stack's, never reached: neither asking nor a failed check switches to it.
const OTHER = 'unihub-other.example';
const LINK = `unihub://connect?server=${encodeURIComponent(`https://${OTHER}`)}`;
const QUESTION = `Connect to ${OTHER}?`;
const COLD_STARTS = Number(process.env.UNIHUB_E2E_CONNECT_STARTS ?? 10);

const savedServer = () => adb('shell', `run-as ${PACKAGE} cat shared_prefs/server.xml 2>/dev/null; true`);
const forgetServer = () => adb('shell', `run-as ${PACKAGE} rm -f shared_prefs/server.xml`);
function restoreServer(xml) {
  adb('shell', 'am', 'force-stop', PACKAGE);
  adb('shell', `echo ${Buffer.from(xml).toString('base64')} | base64 -d > /data/local/tmp/unihub-server.xml`);
  adb('shell', `run-as ${PACKAGE} mkdir -p shared_prefs && run-as ${PACKAGE} cp /data/local/tmp/unihub-server.xml shared_prefs/server.xml`);
}

/** Waits until check(nodes) holds, answering a slow emulator's "isn't responding" dialogs. */
async function screenUntil(what, check, timeoutMs = 60_000) {
  const until = Date.now() + timeoutMs;
  let texts = [];
  while (Date.now() < until) {
    await answerSlowDialogs();
    const nodes = screenNodes();
    texts = nodes.map(n => n.text).filter(Boolean);
    if (check(nodes)) return nodes;
    await sleep(1000);
  }
  throw new Error(`${what} within ${timeoutMs / 1000} s; the screen showed: ${texts.slice(0, 20).join(' | ')}`);
}
const questionShown = nodes => nodes.some(n => n.text === QUESTION && n.pkg === PACKAGE);
const linkInput = nodes => nodes.find(n => n.id.endsWith(':id/server_input') && n.text === OTHER);
// With a server in use: the link's address on the connect screen, beside a way back to that server.
const switchShown = nodes => !!linkInput(nodes) && nodes.some(n => /^Stay on /i.test(n.text) && n.pkg === PACKAGE);

/** What a link shows and how it is declined, without a server and with one in use. */
const FIRST = { shown: questionShown, what: 'the question to connect', decline: /^cancel$/i };
const SWITCH = { shown: switchShown, what: 'the connect screen with the link\'s address', decline: /^Stay on /i };

async function decline(asked) {
  const button = screenNodes().find(n => asked.decline.test(n.text) && n.pkg === PACKAGE);
  assert.ok(button, `${asked.what} can be declined`);
  adb('shell', 'input', 'tap', `${button.x}`, `${button.y}`);
  await screenUntil(`${asked.what} closed`, nodes => !asked.shown(nodes), 30_000);
}

function coldStartFromLink() {
  adb('shell', 'am', 'force-stop', PACKAGE);
  adb('shell', `am start -a android.intent.action.VIEW -d '${LINK}' ${PACKAGE}`);
}

/** Changes the font size, which Android applies by recreating the activity. */
async function recreate() {
  const created = () => (adb('logcat', '-d', '-b', 'events').match(/[aw]m_on_create_called: \[\d+,io\.github\.mrksrus\.unihub\.MainActivity/g) ?? []).length;
  const before = created();
  const scale = adb('shell', 'settings', 'get', 'system', 'font_scale').trim() === '1.15' ? '1.0' : '1.15';
  adb('shell', 'settings', 'put', 'system', 'font_scale', scale);
  for (let i = 0; i < 30 && created() === before; i++) await sleep(1000);
  assert.ok(created() > before, 'Android recreated the activity');
  // The old activity's question window is gone by then.
  await sleep(3000);
}

async function eachState(t, run) {
  // The first run (no server saved yet) and a phone already using another server.
  const saved = savedServer();
  const fontScale = adb('shell', 'settings', 'get', 'system', 'font_scale').trim();
  try {
    forgetServer();
    await t.test('without a saved server', () => run(FIRST));
    if (saved.includes('origin')) {
      restoreServer(saved);
      await t.test('with the stack as the saved server', () => run(SWITCH));
    }
  } finally {
    if (/^null$|^$/.test(fontScale)) adb('shell', 'settings', 'delete', 'system', 'font_scale');
    else adb('shell', 'settings', 'put', 'system', 'font_scale', fontScale);
    adb('shell', 'am', 'force-stop', PACKAGE);
    if (saved.includes('origin')) restoreServer(saved);
  }
}

test(`[B-33] every cold start from a connect link asks about its server (${COLD_STARTS} starts)`, { timeout: COLD_STARTS * 120_000 + 120_000 }, async t => {
  await eachState(t, async asked => {
    for (let start = 1; start <= COLD_STARTS; start++) {
      coldStartFromLink();
      await screenUntil(`start ${start}: ${asked.what}`, asked.shown);
      await decline(asked);
    }
  });
});

test('[B-33] the question to connect survives Android recreating the app, and an answered one does not come back', { timeout: 600_000 }, async t => {
  await eachState(t, async asked => {
    adb('logcat', '-c', '-b', 'events');
    coldStartFromLink();
    await screenUntil(asked.what, asked.shown);
    await recreate();
    await screenUntil(`${asked.what} again after the recreation`, asked.shown);
    await decline(asked);
    await recreate();
    assert.equal(asked.shown(screenNodes()), false, 'declined: the recreated app does not ask again');
  });
});

test('the first server from a link is checked before it is used, and a name with other letters opens as its real one', { timeout: 300_000 }, async () => {
  const saved = savedServer();
  try {
    forgetServer();
    coldStartFromLink();
    const connect = (await screenUntil(FIRST.what, questionShown)).find(n => /^connect$/i.test(n.text) && n.pkg === PACKAGE);
    adb('shell', 'input', 'tap', `${connect.x}`, `${connect.y}`);
    // The connect screen keeps the address to correct it, and nothing was saved.
    await screenUntil('the check refusing the link\'s server', nodes => !!linkInput(nodes) && nodes.some(n => /^Could not reach this address/.test(n.text)), 60_000);
    assert.equal(savedServer().includes('origin'), false, 'a server that failed the check is not saved');

    adb('shell', `am start -a android.intent.action.VIEW -d '${`unihub://connect?server=${encodeURIComponent('https://Müller-straße.example')}`}' ${PACKAGE}`);
    await screenUntil('the question with the name as the page will have it', nodes => nodes.some(n => n.text === 'Connect to xn--mller-strae-46a18a.example?'), 120_000);
  } finally {
    adb('shell', 'am', 'force-stop', PACKAGE);
    if (saved.includes('origin')) restoreServer(saved);
  }
});

test('a server check goes on when Android recreates the app', { timeout: 300_000 }, async t => {
  // Takes connections and never answers: each one is a check that began.
  let checks = 0;
  const silent = createServer(socket => { checks++; socket.on('error', () => {}); });
  await new Promise(resolve => silent.listen(0, '127.0.0.1', resolve));
  const { port } = silent.address();
  const link = `unihub://connect?server=${encodeURIComponent(`https://localhost:${port}`)}`;
  try {
    adb('reverse', `tcp:${port}`, `tcp:${port}`);
    await eachState(t, async asked => {
      adb('logcat', '-c', '-b', 'events');
      checks = 0;
      adb('shell', 'am', 'force-stop', PACKAGE);
      adb('shell', `am start -a android.intent.action.VIEW -d '${link}' ${PACKAGE}`);
      await screenUntil(asked.what, nodes => nodes.some(n => /^(Connect to localhost\?|Stay on .*)$/i.test(n.text) && n.pkg === PACKAGE));
      // The keyboard coming up can move the button away from under the tap.
      for (let tap = 0; tap < 5 && checks === 0; tap++) {
        const connect = screenNodes().find(n => /^connect$/i.test(n.text) && n.pkg === PACKAGE);
        if (connect) adb('shell', 'input', 'tap', `${connect.x}`, `${connect.y}`);
        for (let i = 0; i < 30 && checks === 0; i++) await sleep(100);
      }
      assert.ok(checks > 0, 'Connect checks the server');
      const before = checks;
      await recreate();
      for (let i = 0; i < 100 && checks === before; i++) await sleep(100);
      assert.ok(checks > before, 'the recreated app checks it again');
      await screenUntil('the check\'s answer', nodes => nodes.some(n => /^Could not reach this address/.test(n.text)), 60_000);
    });
  } finally {
    adb('reverse', '--remove', `tcp:${port}`);
    silent.close();
  }
});

test('a link does not switch a server in use by itself, and never names a development host', { timeout: 300_000 }, async t => {
  const saved = savedServer();
  if (!saved.includes('origin')) return t.skip('the app is not connected to the stack');
  try {
    coldStartFromLink();
    await screenUntil('the connect screen with the link\'s address', switchShown);
    assert.ok(screenNodes().some(n => n.text.includes(`You are connected to ${new URL(/>(http[^<]+)</.exec(saved)[1]).hostname}`)), 'the screen names the server in use');
    assert.equal(savedServer(), saved, 'the link alone changed nothing');
    // Connect checks the link's server like a typed address; one that does not answer is not used.
    const connect = screenNodes().find(n => /^connect$/i.test(n.text) && n.pkg === PACKAGE);
    adb('shell', 'input', 'tap', `${connect.x}`, `${connect.y}`);
    await screenUntil('the check refusing the link\'s server', nodes => nodes.some(n => /^Could not reach this address/.test(n.text)), 60_000);
    assert.equal(savedServer(), saved, 'a server that failed the check is not used');

    adb('shell', 'am', 'force-stop', PACKAGE);
    adb('shell', `am start -a android.intent.action.VIEW -d '${`unihub://connect?server=${encodeURIComponent('http://10.0.2.2:9')}`}' ${PACKAGE}`);
    await sleep(8000);
    const nodes = screenNodes();
    assert.equal(nodes.some(n => n.id.endsWith(':id/server_input') || /^Connect to /.test(n.text)), false, 'a development host in a link is ignored');
    assert.equal(savedServer(), saved);
  } finally {
    restoreServer(saved);
  }
});
