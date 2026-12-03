import https from 'node:https';
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createRequire } from 'node:module';

// The e2e stack's made-up Exchange (README "Exchange"), started by stack.sh:
// https://<provider host>:4443/EWS/Exchange.asmx with the test CA's
// certificate and Basic sign-in. Each mailbox a test makes is one instance of
// the API tests' made-up Exchange (api/tests/helpers/ews-fake.cts) on its own
// loopback port, so it answers and refuses alike: a write without SendToNone,
// an update with a stale change key. This front checks the mailbox's password
// and refuses a write to a colleague's calendar shared to read only; a request
// it does not know fails loudly. /e2e/exchange/* are the tests' own controls.

const env = process.env;
const caDir = dirname(env.UNIHUB_E2E_CA);
const [key, cert] = ['server.key', 'server.pem'].map((file) => readFileSync(`${caDir}/${file}`));
const { startEwsFake } = createRequire(import.meta.url)('../../../api/tests/helpers/ews-fake.cts');
const mailboxes = new Map(); // address -> { password, fake }
const OPERATIONS = ['FindFolder', 'GetFolder', 'FindItem', 'GetItem', 'CreateItem', 'UpdateItem', 'DeleteItem'];
// The API tests' Exchange reads a time without a zone only on create and only in these zones.
const ZONES = ['UTC', 'New Zealand Standard Time', 'Pacific Standard Time'];
const refused = (operation, code) => '<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>'
  + `<m:${operation}Response xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"><m:ResponseMessages>`
  + `<m:${operation}ResponseMessage ResponseClass="Error"><m:ResponseCode>${code}</m:ResponseCode></m:${operation}ResponseMessage>`
  + `</m:ResponseMessages></m:${operation}Response></s:Body></s:Envelope>`;

const box = (address) => mailboxes.get(String(address).toLowerCase()) ?? (() => { throw new Error(`no made-up Exchange mailbox ${address}`); })();
const controls = {
  'POST /e2e/exchange/mailbox': async ({ address, password }) => {
    address = address.toLowerCase();
    if (mailboxes.has(address)) throw new Error(`the made-up Exchange has ${address} already`);
    // Its mail lives on GreenMail with the same password.
    const made = await fetch(`${env.UNIHUB_E2E_GREENMAIL_API}/api/user`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: address, login: address, password }) });
    if (!made.ok) throw new Error(`GreenMail refused ${address}: ${made.status} ${await made.text()}`);
    const fake = await startEwsFake({ trust: false });
    fake.auth = 'basic';
    mailboxes.set(address, { password, fake });
    return { folders: fake.folders };
  },
  'POST /e2e/exchange/password': ({ address, password }) => { box(address).password = password; },
  'POST /e2e/exchange/colleague': ({ address, colleague, write = false }) => {
    const folder = { id: `shared-${colleague}`, name: 'Calendar', write };
    box(address).fake.colleagues.set(colleague.toLowerCase(), folder);
    return folder;
  },
  'POST /e2e/exchange/event': ({ address, folder = 'own-calendar', start, fields = {}, dates }) =>
    box(address).fake.event(folder, Date.parse(start), fields, dates?.map(Date.parse)),
  'POST /e2e/exchange/mailbox/read': ({ address }) => {
    const { fake } = box(address);
    return { events: fake.events, deletedItems: fake.deletedItems, operations: fake.requests.map((request) => request.operation) };
  },
};

// Answers the request as the mailbox's own made-up Exchange (Basic with its login), or a refusal of this front.
async function exchange(req, body) {
  const [scheme, token = ''] = (req.headers.authorization || '').split(' ');
  const [login, ...rest] = scheme === 'Basic' ? Buffer.from(token, 'base64').toString().split(':') : [];
  const mailbox = mailboxes.get(login?.toLowerCase());
  if (!mailbox || rest.join(':') !== mailbox.password) return [401, '', { 'www-authenticate': 'Basic realm="mail.example.test"' }];
  const operation = /<soap:Body><m:(\w+)/.exec(body)?.[1];
  if (!OPERATIONS.includes(operation)) throw new Error(`the made-up Exchange does not answer ${operation ?? 'this request'}`);
  const zone = /<t:TimeZoneDefinition Id="([^"]*)"/.exec(body)?.[1] ?? 'UTC';
  if ([...body.matchAll(/<t:(?:Start|End)>([^<]*)</g)].some(([, time]) => !/Z$|[+-]\d\d:\d\d$/.test(time))
    && !(operation === 'CreateItem' && ZONES.includes(zone))) throw new Error(`the made-up Exchange cannot read a time without a zone in ${operation} (${zone})`);
  const { fake } = mailbox;
  const item = /<t:ItemId Id="([^"]*)"/.exec(body)?.[1];
  const folder = /<m:SavedItemFolderId><t:FolderId Id="([^"]*)"/.exec(body)?.[1]
    ?? fake.events.find((event) => event.id === item || event.dates?.some((date) => date.id === item))?.folder;
  const readOnly = [...fake.colleagues.values()].some((shared) => shared.id === folder && shared.write === false);
  if (['CreateItem', 'UpdateItem', 'DeleteItem'].includes(operation) && readOnly) return [200, refused(operation, 'ErrorAccessDenied'), { 'content-type': 'text/xml' }];
  // The hop to the mailbox's instance stays on loopback; its certificate is its own.
  const signIn = `Basic ${Buffer.from(`${fake.login}:${fake.password}`).toString('base64')}`;
  return new Promise((resolve, reject) => {
    https.request(fake.address, { method: 'POST', rejectUnauthorized: false, headers: { 'content-type': req.headers['content-type'] ?? 'text/xml', authorization: signIn } },
      async (res) => resolve([res.statusCode, Buffer.concat(await Array.fromAsync(res)).toString('utf8'), { 'content-type': res.headers['content-type'] ?? 'text/xml' }]))
      .on('error', reject).end(body);
  });
}

https.createServer({ key, cert }, async (req, res) => {
  const url = new URL(req.url, 'https://exchange');
  const body = Buffer.concat(await Array.fromAsync(req)).toString('utf8');
  try {
    const control = controls[`${req.method} ${url.pathname}`];
    if (control) return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(await control(JSON.parse(body || '{}')) ?? null));
    if (req.method !== 'POST' || url.pathname.toLowerCase() !== '/ews/exchange.asmx') throw new Error(`the made-up Exchange has no ${req.method} ${url.pathname}`);
    const [status, text, headers] = await exchange(req, body);
    res.writeHead(status, headers).end(text);
  } catch (error) {
    console.error(`made-up Exchange: ${error.message}`);
    res.writeHead(500, { 'content-type': 'text/plain' }).end(`made-up Exchange: ${error.message}`);
  }
}).listen(Number(new URL(env.UNIHUB_E2E_EXCHANGE).port), env.UNIHUB_E2E_PROVIDER_HOST);
