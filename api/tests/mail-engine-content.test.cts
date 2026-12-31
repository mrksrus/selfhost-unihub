import type { FixtureValue } from './helpers/test-types.cts';
import type {} from 'node:module';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const fs = (require('node:fs/promises') as typeof import('node:fs/promises'));
const path = (require('node:path') as typeof import('node:path'));
const os = (require('node:os') as typeof import('node:os'));
const crypto = (require('node:crypto') as typeof import('node:crypto'));
const { publishRaw, verifyArchive, eligibleForProviderErasure, fetchRawBounded, parseMessage, MAX_HTML_TO_TEXT_CHARS } = require('../dist/src/services/mail-engine/content') as typeof import('../src/services/mail-engine/content');
const owner = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const item = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
async function root(t: import('node:test').TestContext) {
  const base = await fs.mkdtemp(path.join(process.env.TMPDIR || os.tmpdir(), 'unihub-raw-test-'));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  return base;
}
test('binary MIME octets are published immutable and verified by bytes and digest', async t => {
  const base = await root(t);
  const raw = Buffer.from([0, 0xff, 0x80, 0x0d, 0x0a, 0x0d, 0x0a, 1]);
  const stored = await publishRaw({ root: base, userId: owner, emailId: item, raw });
  assert.deepEqual(await fs.readFile(stored.rawStoragePath), raw);
  assert.equal(stored.rawSha256, crypto.createHash('sha256').update(raw).digest('hex'));
  assert.equal(await verifyArchive({ raw_storage_path: stored.rawStoragePath, raw_sha256: stored.rawSha256,
    raw_bytes: raw.length, raw_format: 'exact_octets', raw_verified: true }, { root: base }), true);
  assert.deepEqual((await fs.readdir(path.dirname(stored.rawStoragePath))).filter(name => name.endsWith('.part')), []);
  await fs.writeFile(stored.rawStoragePath, Buffer.from([0xff]));
  assert.equal(await verifyArchive({ raw_storage_path: stored.rawStoragePath, raw_sha256: stored.rawSha256,
    raw_bytes: raw.length, raw_format: 'exact_octets', raw_verified: true }, { root: base }), false);
});
test('legacy raw, missing epoch, wrong tuple or modified archive cannot authorize provider erasure', async t => {
  const base = await root(t);
  const archived = await publishRaw({ root: base, userId: owner, emailId: item, raw: Buffer.from([0xff, 0x00, 1]) });
  const row = { raw_storage_path: archived.rawStoragePath, raw_sha256: archived.rawSha256,
    raw_bytes: archived.rawBytes, raw_format: archived.rawFormat, raw_verified: true,
    import_complete: 1, source_folder: 'INBOX', imap_uid: 7, imap_uidvalidity: 40 };
  const input = { row, sourceFolder: 'INBOX', uid: 7, uidValidity: 40, selectedUidValidity: 40, root: base };
  assert.equal(await eligibleForProviderErasure(input), true);
  for (const override of [
    { uidValidity: null }, { selectedUidValidity: null }, { uid: 8 },
    { sourceFolder: 'Inbox/Other' }, { row: { ...row, raw_format: 'legacy_normalized' } },
    { row: { ...row, raw_verified: false } }, { row: { ...row, remote_missing: 1 } },
  ]) assert.equal(await eligibleForProviderErasure({ ...input, ...override }), false);
});
test('raw fetch refuses decoded text and aborts slow reads at deadline', async () => {
  const connection = { ended: false, close() { this.ended = true; } };
  const address = { folder: 'INBOX', uidvalidity: 40, uid: 7 };
  await assert.rejects(fetchRawBounded({ fetchRawMessage: async () => ({ raw: 'decoded' }) } as FixtureValue, connection as FixtureValue, address), /octets/);
  await assert.rejects(fetchRawBounded({ fetchRawMessage: async () => new Promise(() => {}) } as FixtureValue, connection as FixtureValue, address,
    { timeoutMs: 5 }), { code: 'MAIL_BODY_TIMEOUT' });
  assert.equal(connection.ended, true);
});

test('an oversized HTML-only message keeps its HTML but is not converted to text', async () => {
  const message = (html: string) => Buffer.from(['From: sender@example.test', 'To: person@example.test', 'Subject: Big',
    'MIME-Version: 1.0', 'Content-Type: text/html; charset=utf-8', '', html].join('\r\n'));
  const small = await parseMessage(message('<p>Quarterly <b>notes</b></p>'));
  assert.match(String(small.text), /Quarterly notes/);
  // Up to 128 Ki characters the text names link addresses; a longer letter keeps its words, its special characters and a text part beside it.
  const line = '<p>Gr&uuml;&szlig;e aus <a href="https://example.test/offer">K&ouml;ln</a></p>', letter = `<title>Letter</title><!-- <p>note</p> -->${line.repeat(3000)}`;
  assert.match(String((await parseMessage(message(line.repeat(1000)))).text), /^Grüße aus Köln \[https:\/\/example\.test\/offer\]\n\nGrüße aus Köln/);
  assert.match(String((await parseMessage(message(letter))).text), /^Grüße aus Köln\nGrüße aus Köln\n/);
  // Formatting inside a word leaves it whole for the search, and a "<" in a sentence takes nothing with it.
  const words = '<p>Un<b>ter</b>lagen: <SPAN class=x>240</SPAN>,00 &euro;, am 4<sup>th</sup>, Umsatz < 5 Mio, <a href="https://example.test/a">hier</a><a href="https://example.test/b">dort</a></p>';
  assert.match(String((await parseMessage(message(words.repeat(1000)))).text), /^Unterlagen: 240,00 €, am 4th, Umsatz < 5 Mio, hier dort\nUnterlagen/);
  const listed = await parseMessage(Buffer.from(['MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary=part', '', '--part',
    'Content-Type: text/html; charset=utf-8', '', letter, '--part', 'Content-Type: text/plain', '', 'List footer', '--part--', ''].join('\r\n')));
  assert.match(String(listed.text), /^Grüße aus Köln\n[\s\S]*\nList footer$/);
  const table = await parseMessage(message(`<table>${'<tr><td>12,50&nbsp;&euro;</td><td>M&uuml;ller</td></tr>'.repeat(4000)}</table>`));
  assert.match(String(table.text), /^12,50 € \| Müller\n12,50 € \| Müller[\s\S]*\n12,50 € \| Müller$/);
  // Cells side by side never read as one number, whatever stands around them.
  for (const html of ['Nights <table><tr><td>3</td><td>240 €</td></tr><tr><td>4</td><td>310 €</td></tr></table>',
    'Nights <table><tr>\n<td><p class="x">3</p></td>\n<td>&nbsp;</td><td><p>240 €</p></td></tr><tr><td>4<td>310 €</table>'])
    assert.match(String((await parseMessage(message(html))).text), /^Nights\s+3 \| 240 €\n4 \| 310 €$/);
  const cell = '<td><a href="https://example.test/x">cell</a></td>';
  const big = `<table><tr>${cell.repeat(Math.ceil((MAX_HTML_TO_TEXT_CHARS + 1024 * 1024) / cell.length))}</tr></table>`;
  const started = Date.now();
  const parsed = await parseMessage(message(big));
  assert.ok(Date.now() - started < 5000, 'a bounded parse');
  assert.equal(parsed.text || '', '');
  assert.equal(String(parsed.html).length, big.length);
  // Large HTML of any shape is read as quickly.
  for (const [empty, size] of [['<td>', 1024 * 1024], ['<td title="> ">', MAX_HTML_TO_TEXT_CHARS - 1024], ['<<img>', MAX_HTML_TO_TEXT_CHARS - 1024]] as const) {
    const begun = Date.now();
    // What is left of an attribute that holds a ">" is no word.
    assert.doesNotMatch((await parseMessage(message(`<table><tr>${empty.repeat(size / empty.length)}`))).text || '', /\w/);
    assert.ok(Date.now() - begun < 5000, 'a bounded parse');
  }
  // Quotations inside each other are read as quickly; an ordinary exchange keeps its signs and link addresses.
  const quoted = Date.now();
  assert.match(String((await parseMessage(message('<blockquote>'.repeat(100) + '<p>Hello</p>'.repeat(10_000)))).text), /^Hello\nHello\n/);
  assert.ok(Date.now() - quoted < 2000, 'a bounded parse');
  assert.match(String((await parseMessage(message(`${'<blockquote>'.repeat(20)}${line.repeat(50)}`))).text), /^(?:> ?){20}Grüße aus Köln\n[> ]+\[https:/);
});

test('a message\'s own pictures are written into its HTML, whichever way the address spells their id; an SVG is not', async () => {
  const part = (type: string, id: string, bytes: string) => ['--b', `Content-Type: ${type}`, `Content-ID: <${id}>`,
    'Content-Disposition: inline', 'Content-Transfer-Encoding: base64', '', Buffer.from(bytes).toString('base64')];
  const parsed = await parseMessage(Buffer.from(['From: sender@example.test', 'MIME-Version: 1.0', 'Content-Type: multipart/related; boundary=b', '',
    '--b', 'Content-Type: text/html; charset=utf-8', '',
    '<img src="cid:plain@example.test"><img src="cid:logo%244@example.test"><img src="cid:100%@example.test"><img src="cid:drawing@example.test">',
    ...part('image/png', 'plain@example.test', 'one'), ...part('image/png', 'logo$4@example.test', 'two'),
    ...part('image/png', '100%@example.test', 'three'), ...part('image/svg+xml', 'drawing@example.test', '<svg/>'), '--b--', ''].join('\r\n')));
  const picture = (bytes: string) => `<img src="data:image/png;base64,${Buffer.from(bytes).toString('base64')}">`;
  assert.equal(String(parsed.html).trim(), `${picture('one')}${picture('two')}${picture('three')}<img src="cid:drawing@example.test">`);
});

test('an HTML message with a file or a picture and no text part gets its text from the HTML', async () => {
  const message = (kind: string, html: string) => Buffer.from(['From: sender@example.test', 'MIME-Version: 1.0', `Content-Type: multipart/${kind}; boundary=b`, '',
    '--b', 'Content-Type: text/html; charset=utf-8', '', html, '--b', 'Content-Type: image/png', 'Content-ID: <logo@example.test>', '', 'picture', '--b--', ''].join('\r\n'));
  const text = async (raw: Buffer) => (await parseMessage(raw)).text;
  const html = '<style>p{color:red}</style><p>Grüße Alex, the invoice for <b>March</b> is attached.</p><img alt="Logo" src="cid:logo@example.test">';
  for (const kind of ['mixed', 'related']) assert.match(String(await text(message(kind, html))), /^Grüße Alex, the invoice for March is attached\.\s+Logo$/);
  // A picture's address is no text; its description and a link's address are.
  assert.match(String(await text(message('mixed', `${html}<IMG SRC='https://example.org/banner.png' alt="Banner"><img src=https://example.org/dot.png><a href="https://example.org/more">Read more</a>`))),
    /attached\.\s+Logo\s*Banner\s*Read more \[https:\/\/example\.org\/more\]$/);
  const started = Date.now();
  assert.equal(await text(message('mixed', '<td>cell</td>'.repeat(MAX_HTML_TO_TEXT_CHARS / 10))) || '', '');
  assert.ok(Date.now() - started < 5000, 'a bounded parse');
});
