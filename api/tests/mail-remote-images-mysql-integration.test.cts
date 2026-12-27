import type { RowDataPacket } from 'mysql2/promise';
// Requires an initially empty, disposable MariaDB database ending in _test.
// The synthetic image server below is on loopback: only its literal address counts as public here.
process.env.UNIHUB_TEST_REMOTE_IMAGE_HOSTS = '127.0.0.1';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const http = require('node:http') as typeof import('node:http');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;

const png = (width: number, height: number) => {
  const header = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header);
  header.writeUInt32BE(13, 8);
  header.write('IHDR', 12, 'latin1');
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  return header;
};
const gif = (width: number, height: number) => {
  const bytes = Buffer.from('GIF89a\0\0\0\0', 'latin1');
  bytes.writeUInt16LE(width, 6);
  bytes.writeUInt16LE(height, 8);
  return bytes;
};

// A sender's image server: what it answers, and what UniHub sent it.
function startImageServer(t: import('node:test').TestContext) {
  const requests: { path: string; headers: import('node:http').IncomingHttpHeaders }[] = [];
  const server = http.createServer((req, res) => {
    requests.push({ path: req.url!, headers: req.headers });
    const send = (type: string, body: Buffer | string, extra: Record<string, string | number> = {}) => { res.writeHead(200, { 'Content-Type': type, ...extra }); res.end(body); };
    switch (req.url!.split('?')[0]) {
      case '/photo.png': return send('image/png', png(640, 480));
      case '/unlabelled': return send('application/octet-stream', png(64, 64));
      case '/pixel.gif': return send('image/gif', gif(1, 1));
      case '/page.html': return send('text/html', '<html><body>Not a picture</body></html>');
      case '/drawing.svg': return send('image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"/>');
      case '/disguised.png': return send('image/png', '<svg xmlns="http://www.w3.org/2000/svg"/>');
      case '/huge.png': { res.writeHead(200, { 'Content-Type': 'image/png' }); res.write(png(4000, 4000)); res.end(Buffer.alloc(6 * 1024 * 1024)); return; }
      case '/moved': { res.writeHead(302, { Location: '/photo.png' }); res.end(); return; }
      case '/to-private': { res.writeHead(302, { Location: `http://127.0.0.2:${port}/photo.png` }); res.end(); return; }
      case '/to-other-port': { res.writeHead(302, { Location: 'http://192.0.0.9:8080/photo.png' }); res.end(); return; }
      default: res.writeHead(404); res.end();
    }
  });
  let port = 0;
  return new Promise<{ base: string; requests: typeof requests; port: number }>(resolve => server.listen(0, '0.0.0.0', () => {
    port = (server.address() as import('node:net').AddressInfo).port;
    t.after(() => new Promise<void>(done => { server.closeAllConnections(); server.close(() => done()); }));
    resolve({ base: `http://127.0.0.1:${port}`, requests, port });
  }));
}

// GET /api/mail/remote-image through the real request handler: the ticket's
// person and message, only that message's image addresses, no private address
// on the way, raster images only within the size limit, and tracking pixels dropped.
test('remote images through UniHub: owner and message only, no private address, raster images only, trackers dropped', { skip: !process.env.MYSQL_TEST_HOST, timeout: 300000 }, async t => {
  const pool = await withTestDatabase(t);
  const { ids, clients, api } = await seedPeople(t, pool);
  const images = await startImageServer(t);
  const blair = clients.member, casey = clients.stranger;
  // The message's frame sends no cookie: the image requests come from a client without a session.
  const frame = api.client();

  const insertEmail = async (userId: string, html: string, smimeDetail: string | null = null) => {
    const account = crypto.randomUUID(), id = crypto.randomUUID();
    await pool.execute("INSERT INTO mail_accounts (id,user_id,email_address,provider,sync_mode,is_active) VALUES (?,?,?,'custom','download',TRUE)", [account, userId, `${account.slice(0, 8)}@example.test`]);
    await pool.execute(`INSERT INTO emails (id,user_id,mail_account_id,subject,from_address,to_addresses,folder,received_at,body_html,smime_detail)
      VALUES (?,?,?,'Newsletter','news@sender.example','[]','inbox','2026-12-20 08:00:00',?,?)`, [id, userId, account, html, smimeDetail]);
    return id;
  };
  const sources = ['/photo.png', '/unlabelled', '/pixel.gif', '/page.html', '/drawing.svg', '/disguised.png', '/huge.png', '/moved', '/to-private', '/to-other-port'];
  // Written as senders write them: one with an entity, one in single quotes.
  const body = `<p>Hello</p>${sources.map(path => `<img src="${images.base}${path}" alt="">`).join('')}<img src='${images.base}/photo.png?size=large&amp;v=2'>`
    + `<img src="http://localhost:${images.port}/photo.png"><img src="http://localhost/photo.png"><img src="https://pictures.example.test:8443/photo.png">`;
  const message = await insertEmail(ids.member, body);
  const caseysMessage = await insertEmail(ids.stranger, `<img src="${images.base}/photo.png">`);

  const ticketFor = async (id: string, client = blair) => {
    const reply = await client.request('GET', `/api/mail/emails/${id}/remote-images`);
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    return String(reply.body.ticket);
  };
  const ticket = await ticketFor(message);
  const load = (url: string, withTicket = ticket) => frame.request('GET', `/api/mail/remote-image?${new URLSearchParams({ ticket: withTicket, url })}`);
  const refused = async (url: string, status: number, code: string, withTicket = ticket) => {
    const reply = await load(url, withTicket);
    assert.equal(reply.status, status, `${url}: ${JSON.stringify(reply.body)}`);
    assert.equal(reply.body.code, code, url);
  };

  await t.test('an image of the message is served from UniHub as the type its bytes show, and the sender learns nothing of the reader', async () => {
    const reply = await load(`${images.base}/photo.png`);
    assert.equal(reply.status, 200);
    assert.equal(reply.headers['content-type'], 'image/png');
    assert.deepEqual(reply.bytes, png(640, 480));
    assert.equal(reply.headers['x-content-type-options'], 'nosniff');
    assert.match(String(reply.headers['content-disposition']), /^inline/);
    assert.equal(reply.headers['content-security-policy'], "default-src 'none'; sandbox");
    assert.equal(reply.headers['cache-control'], 'private, max-age=600');
    assert.equal(reply.headers['set-cookie'], undefined);
    const sent = images.requests.at(-1)!;
    assert.equal(sent.path, '/photo.png');
    assert.equal(sent.headers.cookie, undefined);
    assert.equal(sent.headers.referer, undefined);
    assert.equal(sent.headers['user-agent'], 'Mozilla/5.0');
    assert.equal(sent.headers['x-forwarded-for'], undefined);
    // The type comes from the bytes, an address as written in the mail matches, and a redirect is followed.
    assert.equal((await load(`${images.base}/unlabelled`)).headers['content-type'], 'image/png');
    assert.equal((await load(`${images.base}/photo.png?size=large&v=2`)).status, 200);
    assert.equal((await load(`${images.base}/moved`)).headers['content-type'], 'image/png');
  });

  await t.test('only the owner gets a ticket, and a ticket fetches only addresses of its own message', async () => {
    assert.equal((await casey.request('GET', `/api/mail/emails/${message}/remote-images`)).status, 404);
    const before = images.requests.length;
    await refused(`${images.base}/somewhere-else.png`, 404, 'REMOTE_IMAGE_NOT_IN_MESSAGE');
    // Blair's ticket names Blair's message; Casey's message with the same image needs Casey's.
    const caseys = await ticketFor(caseysMessage, casey);
    const [payload, signature] = ticket.split('.');
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const forged = `${Buffer.from(JSON.stringify({ ...claims, m: caseysMessage })).toString('base64url')}.${signature}`;
    await refused(`${images.base}/photo.png`, 410, 'REMOTE_IMAGE_TICKET_INVALID', forged);
    await refused(`${images.base}/photo.png`, 410, 'REMOTE_IMAGE_TICKET_INVALID', `${payload}.${caseys.split('.')[1]}`);
    await refused(`${images.base}/photo.png`, 410, 'REMOTE_IMAGE_TICKET_INVALID', 'not-a-ticket');
    assert.equal(images.requests.length, before, 'nothing was fetched');
    await refused(`${images.base}/unlabelled`, 404, 'REMOTE_IMAGE_NOT_IN_MESSAGE', caseys);
  });

  await t.test('a large message of unfinished tags is searched for its images within two seconds', async () => {
    const large = await ticketFor(await insertEmail(ids.member, `<img src="${images.base}/photo.png">${'<img '.repeat(1024 * 1024 / 5)}`));
    const started = performance.now();
    await refused(`${images.base}/unlabelled`, 404, 'REMOTE_IMAGE_NOT_IN_MESSAGE', large);
    assert.equal((await load(`${images.base}/photo.png`, large)).status, 200);
    assert.ok(performance.now() - started < 2000, `took ${Math.round(performance.now() - started)} ms`);
  });

  await t.test('no private address, directly or after a redirect, and no other scheme', async () => {
    const before = images.requests.length;
    await refused('http://localhost/photo.png', 400, 'OUTBOUND_HOST_BLOCKED');
    assert.equal(images.requests.length, before, 'localhost was not contacted');
    await refused(`${images.base}/to-private`, 400, 'OUTBOUND_HOST_BLOCKED');
    assert.deepEqual(images.requests.slice(before).map(item => item.path), ['/to-private'], 'the redirect\'s private target was not contacted');
    await refused('file:///etc/passwd', 400, 'OUTBOUND_HOST_BLOCKED');
  });

  await t.test('only the web ports 80 and 443, directly or after a redirect', async () => {
    for (const url of [`http://localhost:${images.port}/photo.png`, 'https://pictures.example.test:8443/photo.png', `${images.base}/to-other-port`]) {
      const reply = await load(url);
      assert.deepEqual([reply.status, reply.body.error], [400, 'The image is not on port 80 or 443.'], url);
    }
  });

  await t.test('documents, SVG and disguised SVG are refused, the size is limited and a 1 x 1 pixel is not shown', async () => {
    await refused(`${images.base}/page.html`, 415, 'REMOTE_IMAGE_TYPE');
    await refused(`${images.base}/drawing.svg`, 415, 'REMOTE_IMAGE_TYPE');
    await refused(`${images.base}/disguised.png`, 415, 'REMOTE_IMAGE_TYPE');
    await refused(`${images.base}/huge.png`, 413, 'REMOTE_IMAGE_TOO_LARGE');
    await refused(`${images.base}/pixel.gif`, 422, 'REMOTE_IMAGE_TRACKER');
  });

  await t.test('decrypted mail without a signature inside gets no ticket', async () => {
    const unsigned = await insertEmail(ids.member, `<img src="${images.base}/photo.png">`, JSON.stringify({ v: 1, integrity: 'none' }));
    assert.equal((await blair.request('GET', `/api/mail/emails/${unsigned}/remote-images`)).body.code, 'REMOTE_IMAGES_UNSAFE');
  });

  await t.test('a ticket ends with its time, with Mail switched off and with its session', async () => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 31 * 60 * 1000 });
    try {
      await refused(`${images.base}/photo.png`, 410, 'REMOTE_IMAGE_TICKET_INVALID');
    } finally { t.mock.timers.reset(); }
    const { setUserModules } = require('../dist/src/services/module-settings') as typeof import('../src/services/module-settings');
    await setUserModules(ids.member, { modules: { mail: { enabled: false } } });
    await refused(`${images.base}/photo.png`, 403, 'MODULE_DISABLED');
    await setUserModules(ids.member, { modules: { mail: { enabled: true } } });
    // Two-factor sign-in required, the days to set it up over: refused as on every other route.
    await pool.execute("INSERT INTO setting_policies (target_kind, target_id, setting_key, setting_value, locked) VALUES ('installation', '', 'policy.auth.two_factor', 'required', 0)");
    await pool.execute('UPDATE users SET two_factor_required_since = UTC_TIMESTAMP() - INTERVAL 8 DAY WHERE id = ?', [ids.member]);
    await refused(`${images.base}/photo.png`, 403, 'TWO_FACTOR_REQUIRED');
    await pool.execute("DELETE FROM setting_policies WHERE setting_key = 'policy.auth.two_factor'");
    assert.equal((await load(`${images.base}/photo.png`)).status, 200);
    assert.equal((await blair.request('POST', '/api/auth/signout', {})).status, 200);
    await refused(`${images.base}/photo.png`, 410, 'REMOTE_IMAGE_TICKET_INVALID');
    const [[live]] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', [ids.member]);
    assert.equal(Number(live.n), 0);
  });
});

test('the image header parser reads the size of each raster format a reader shows, and nothing else', () => {
  const { imageInfo } = require('../dist/src/services/mail-remote-images') as typeof import('../src/services/mail-remote-images');
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x02, 0x00, 0x03, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const webp = (chunk: string, fill: (bytes: Buffer) => void) => { const bytes = Buffer.alloc(32); bytes.write('RIFF', 0, 'latin1'); bytes.write('WEBP', 8, 'latin1'); bytes.write(chunk, 12, 'latin1'); fill(bytes); return bytes; };
  const bmp = Buffer.alloc(30); bmp.write('BM', 0, 'latin1'); bmp.writeUInt32LE(40, 14); bmp.writeInt32LE(5, 18); bmp.writeInt32LE(-7, 22);
  const avif = Buffer.alloc(64); avif.writeUInt32BE(20, 0); avif.write('ftypavif', 4, 'latin1'); avif.write('ispe', 30, 'latin1'); avif.writeUInt32BE(9, 38); avif.writeUInt32BE(11, 42);
  assert.deepEqual(imageInfo(jpeg), { type: 'jpeg', width: 3, height: 2 });
  assert.deepEqual(imageInfo(webp('VP8 ', bytes => { bytes.writeUInt16LE(300, 26); bytes.writeUInt16LE(200, 28); })), { type: 'webp', width: 300, height: 200 });
  assert.deepEqual(imageInfo(webp('VP8L', bytes => bytes.writeUInt32LE((1 << 14) | 0, 21))), { type: 'webp', width: 1, height: 2 });
  assert.deepEqual(imageInfo(webp('VP8X', bytes => { bytes.writeUIntLE(99, 24, 3); bytes.writeUIntLE(49, 27, 3); })), { type: 'webp', width: 100, height: 50 });
  assert.deepEqual(imageInfo(bmp), { type: 'bmp', width: 5, height: 7 });
  assert.deepEqual(imageInfo(avif), { type: 'avif', width: 9, height: 11 });
  assert.equal(imageInfo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>')), null);
  assert.equal(imageInfo(Buffer.from('II*\0 a TIFF file', 'latin1')), null);
  // A sender's file that claims a 4 GB ftyp box must not hold the server while its brands are listed.
  const crafted = Buffer.alloc(5 * 1024 * 1024); crafted.writeUInt32BE(0xffffffff, 0); crafted.write('ftypmif1', 4, 'latin1');
  const started = performance.now();
  assert.equal(imageInfo(crafted), null);
  assert.ok(performance.now() - started < 50, 'read in well under 50 ms');
});
