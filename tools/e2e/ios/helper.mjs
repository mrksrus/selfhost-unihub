// The Mac's half of the iPhone end-to-end tests (ios/Tests/UI/E2ETests.swift,
// the ios-e2e job): what a test inside the simulator cannot do itself. It
// prepares the stack's synthetic data once, then answers the test over HTTPS
// with the stack's web certificate, which the simulator trusts:
//
//   /face-id/enrol, /face-id/match   the simulator's Face ID
//   /widget                          whether the widgets' snapshot is in the App Group folder
//   /contact                         how many cards of the prepared contact the simulator's contacts hold
//   /documents                       how many pages nginx has served (a reload is one more)
//   /chat?text=…                     Alex writes to the administrator, from a browser of Alex's own
//
// Needs the stack's environment (tools/e2e/stack.sh env, with UNIHUB_E2E_TLS),
// SIMULATOR_ID, NODE_EXTRA_CA_CERTS=$UNIHUB_E2E_CA, and Chromium for Playwright.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import { createRequire } from 'node:module';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { proofValue } from '../support/chat-keys.mjs';
import { ok, PASSWORD, stackSession } from '../support/people.mjs';

const env = name => process.env[name] || (() => { throw new Error(`${name} is not set`); })();
const base = env('UNIHUB_E2E_URL');
const simulator = env('SIMULATOR_ID');
const ca = env('UNIHUB_E2E_CA');
const port = Number(process.env.UNIHUB_E2E_HELPER_PORT ?? 8190);
const nodemailer = createRequire(new URL('../../../api/package.json', import.meta.url))('nodemailer');

// What the Swift tests look for (E2ETests.swift has the same values).
const SUBJECT = 'Quarterly figures for the iPhone';
const ATTACHMENT = 'iphone-report.pdf';
const CONTACT = { given: 'Quinn', family: 'Simulator' };
const PASSPHRASE = 'synthetic chat passphrase';
const APP = 'io.github.mrksrus.unihub.sideload';

const simctl = (...args) => execFileSync('xcrun', ['simctl', ...args], { encoding: 'utf8' }).trim();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, what, timeoutMs = 60_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) { if (await check()) return; await sleep(1000); }
  throw new Error(`${what} did not happen`);
}

// ── Prepared once: the rules confirmed, a contact and a mailed PDF for the administrator ──
const [admin, alex] = [await stackSession('admin@example.com'), await stackSession('alex@example.com')];
for (const person of [admin, alex]) {
  const rules = await ok(person('GET', '/api/policies/effective'), 'rules');
  if (rules.acknowledged_revision < rules.revision) await ok(person('POST', '/api/policies/acknowledge', { revision: rules.revision }), 'confirm the rules');
}
const adminUser = (await ok(admin('GET', '/api/auth/me'), 'the administrator')).user;
await ok(admin('POST', '/api/contacts', { name: CONTACT, phones: [{ value: '+15550144', label: 'mobile', custom_label: null, preferred: false }] }), 'the contact');
const transport = nodemailer.createTransport({ host: env('UNIHUB_E2E_PROVIDER_HOST'), port: Number(env('UNIHUB_E2E_SMTPS_PORT')), secure: true,
  auth: { user: 'sam@example.org', pass: env('UNIHUB_E2E_PROVIDER_PASSWORD') }, tls: { ca: fs.readFileSync(ca) } });
await transport.sendMail({ from: 'Sam Sender <sam@example.org>', to: 'admin@mail.test', subject: SUBJECT, text: 'The figures are attached.',
  attachments: [{ filename: ATTACHMENT, path: new URL('../fixtures/synthetic-report.pdf', import.meta.url).pathname, contentType: 'application/pdf' }] });
transport.close();

// ── What the simulator holds ──
function snapshot() {
  const folder = simctl('get_app_container', simulator, APP, `group.${APP}`);
  return fs.existsSync(path.join(folder, 'Widgets', 'snapshot.json'));
}

function contactCards() {
  // The simulator's contacts databases (its own and its accounts'); `cards` says how many cards they hold at all.
  // The device's data folder, from the app's own container (…/data/Containers/Data/Application/<id>).
  const app = simctl('get_app_container', simulator, APP, 'data');
  const data = app.slice(0, app.indexOf('/Containers/'));
  const files = execFileSync('find', [data, '-name', '*.abcddb'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const sum = sql => files.reduce((total, file) => total + Number(execFileSync('sqlite3', [file, sql], { encoding: 'utf8' }).trim()), 0);
  return { count: sum(`SELECT COUNT(*) FROM ZABCDRECORD WHERE ZFIRSTNAME = '${CONTACT.given}' AND ZLASTNAME = '${CONTACT.family}'`),
    cards: sum('SELECT COUNT(*) FROM ZABCDRECORD WHERE ZFIRSTNAME IS NOT NULL OR ZLASTNAME IS NOT NULL'), files: files.map(file => path.relative(data, file)),
    near: execFileSync('find', [data, '-maxdepth', '9', '(', '-iname', '*addressbook*', '-o', '-iname', '*contacts*', ')'], { encoding: 'utf8' }).split('\n').filter(Boolean).slice(0, 40).map(file => path.relative(data, file)) };
}

function documents() {
  // A page is any path nginx serves that is no API call and no file (the app's own routes, such as /chat).
  const log = fs.readFileSync(path.join(env('UNIHUB_E2E_STATE'), 'log', 'nginx-access.log'), 'utf8');
  return [...log.matchAll(/"GET (\/[^ ]*) HTTP/g)].filter(([, page]) => !page.startsWith('/api/') && !/\.[A-Za-z0-9]+$/.test(page)).length;
}

// ── Alex, in a browser of Alex's own: Chat set up, then a message to the administrator ──
async function alexWrites(text) {
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } })).newPage();
    const call = (method, url, body) => page.evaluate(async ([method, url, body]) => {
      const { csrfToken } = await (await fetch('/api/auth/me')).json();
      const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: body == null ? undefined : JSON.stringify(body) });
      return { status: response.status, data: await response.json().catch(() => null) };
    }, [method, url, body]);
    await page.goto(`${base}/auth`);
    const signedIn = await page.evaluate(async password => (await fetch('/api/auth/signin', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alex@example.com', password }) })).status, PASSWORD);
    if (signedIn !== 200) throw new Error(`Alex's sign-in: ${signedIn}`);
    // The passphrase through the page's test hook (src/lib/chat/test-hook.ts), as tests/chat/chat-helpers.ts does.
    await page.goto(`${base}/chat#chat-test`);
    await page.waitForFunction(() => 'chatTest' in window, null, { timeout: 60_000 });
    await page.evaluate(passphrase => window.chatTest.passphrase(passphrase), PASSPHRASE);
    await until(async () => (await call('GET', '/api/chat/account')).data?.account, 'Alex\'s chat account');
    await until(async () => (await call('GET', '/api/chat/devices/current')).status === 200, 'Alex\'s chat device');
    if ((await call('GET', '/api/chat/devices/current')).data.state === 'waiting') {
      const { account } = (await call('GET', '/api/chat/account')).data;
      const { sealed } = (await call('POST', '/api/chat/devices/current/challenge')).data;
      const proof = await call('POST', '/api/chat/devices/current/proof', { value: proofValue(account, PASSPHRASE, sealed) });
      if (proof.status !== 200) throw new Error(`Alex's device proof: ${proof.status}`);
    }
    // From the administrator's entry in the company directory, as a person starts a chat.
    await page.goto(`${base}/contacts?book=company&contact=${adminUser.id}`);
    await page.getByRole('button', { name: 'Message', exact: true }).click();
    await page.waitForURL(/\/chat\?c=/, { timeout: 60_000 });
    await page.getByLabel(`Message to ${adminUser.full_name}`, { exact: true }).fill(text);
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await page.getByRole('list', { name: `Messages with ${adminUser.full_name}` }).getByText(text, { exact: true }).waitFor({ timeout: 60_000 });
    // Shown at once, sent after: the browser stays until the server has it.
    const chat = new URL(page.url()).searchParams.get('c');
    await until(async () => (await call('GET', `/api/chat/conversations/${chat}/messages?after=0&limit=50`)).data?.messages?.length > 0, 'the message on the server');
  } finally {
    await browser.close();
  }
}

const routes = {
  '/face-id/enrol': () => {
    simctl('spawn', simulator, 'notifyutil', '-s', 'com.apple.BiometricKit.enrollmentChanged', '1');
    simctl('spawn', simulator, 'notifyutil', '-p', 'com.apple.BiometricKit.enrollmentChanged');
    return {};
  },
  '/face-id/match': () => { simctl('spawn', simulator, 'notifyutil', '-p', 'com.apple.BiometricKit_Sim.pearl.match'); return {}; },
  '/widget': () => ({ exists: snapshot() }),
  '/contact': () => contactCards(),
  '/documents': () => ({ count: documents() }),
  '/chat': async query => { await alexWrites(query.get('text')); return {}; },
};

const dir = path.dirname(ca);
https.createServer({ key: fs.readFileSync(path.join(dir, 'web.key')), cert: fs.readFileSync(path.join(dir, 'web.pem')) }, async (request, response) => {
  const url = new URL(request.url, 'https://localhost');
  const route = routes[url.pathname];
  let status = 200, body;
  try {
    body = route ? await route(url.searchParams) : (status = 404, { error: 'no such step' });
  } catch (error) {
    status = 500; body = { error: String(error?.stack ?? error) };
  }
  console.log(`helper: ${url.pathname} ${status} ${JSON.stringify(body).slice(0, 400)}`);
  response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
}).listen(port, '127.0.0.1', () => console.log(`helper: ready on https://localhost:${port}`));
