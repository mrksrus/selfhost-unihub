import type { FixtureValue } from './helpers/test-types.cts';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { textOf, withoutStyles, withoutTags } = require('../dist/src/services/html-text') as typeof import('../src/services/html-text');
const { addressesOf } = require('../dist/src/services/mail-threading') as typeof import('../src/services/mail-threading');
const { filesNotShown, rewriteInlineAttachments } = require('../dist/src/services/mail-attachments') as typeof import('../src/services/mail-attachments');
const { normalizeMailFolderSlug } = require('../dist/src/services/mail-folders') as typeof import('../src/services/mail-folders');
const { valueKey } = require('../dist/src/services/contact-keys') as typeof import('../src/services/contact-keys');
const { importCalendar } = require('../dist/src/services/calendar-import') as typeof import('../src/services/calendar-import');
const { parseMessage } = require('../dist/src/services/mail-engine/content') as typeof import('../src/services/mail-engine/content');
const { isMeeting } = require('../dist/src/services/calendar-sync') as typeof import('../src/services/calendar-sync');

// One process answers everybody, so mail and imported files of any shape are read
// in time that grows with their size, not with its square (minutes for these inputs).
const MB = 1024 * 1024;
const filled = (text: string, size = MB) => text.repeat(Math.floor(size / text.length));
async function quickly<T>(name: string, work: () => T | Promise<T>) {
  const started = performance.now();
  const result = await work();
  const took = performance.now() - started;
  assert.ok(took < 2000, `${name} took ${Math.round(took)} ms`);
  return result;
}

test('large content of any shape is read within two seconds', async () => {
  for (const text of ['<style', '<style>', '<script ', '</style', '<', '<a ']) await quickly(`HTML of ${text}`, () => withoutTags(withoutStyles(filled(text))));
  for (const text of ['<td', '<td ', '<td><p>', '</p>', '</p> ']) await quickly(`table HTML of ${text}`, () => textOf(filled(text)));
  await quickly('a recipient of @ signs', () => addressesOf([`<${filled('a@')}`]));
  await quickly('a folder name of underscores', () => normalizeMailFolderSlug(`a${filled('_')}b`));
  await quickly('a web address of slashes', () => valueKey('url', `https://example.test${filled('/')}x`));
  await quickly('a description of reminder words', () => assert.equal(isMeeting(`\nDESCRIPTION:${filled('BEGIN:VALARM')}\nATTENDEE:mailto:a@example.test`), true));
  for (const line of ['\nBEGIN:VALARM', '\nBEGIN:VALARM\nEND: VALARM']) await quickly('reminders without an end', () => assert.equal(isMeeting(`x${filled(line)}\nATTENDEE:mailto:a@example.test`), true));
  await quickly('a calendar file of unfinished time zones', () => assert.rejects(
    importCalendar('person', { ics: `BEGIN:VCALENDAR\n${filled('BEGIN:VTIMEZONE\n', MB / 2 - 100)}` }), { code: 'CALENDAR_FILE_INVALID' }));
  const images = Array.from({ length: 1000 }, (_, index) => ({ id: `stored-${index}`, content_id: `<picture${index}@example.test>` }));
  await quickly('a message with a thousand inline images', () => rewriteInlineAttachments(filled('cid:picture'), images));
  const lengths = Array.from({ length: 255 }, (_, index) => ({ id: `stored-${index}`, content_id: 'x'.repeat(index + 1) }));
  for (const text of ['cid:=', `cid:${'y'.repeat(255)}`]) await quickly(`inline images of every id length, ${text.length}`, () => rewriteInlineAttachments(filled(text), lengths));
  for (const text of ['<img ', ' src=', '<img src="data:image/png;base64,']) await quickly(`the files beside HTML of ${text}`, () => filesNotShown(images, `<img${filled(text)}`));
  const part = (type: string) => `--b\r\nContent-Type: ${type}\r\n\r\n${filled('synthetic<td>', MB / 10)}\r\n`;
  // Beside a text part the parser turns every HTML part into text itself, however the part writes its type.
  for (const type of ['text/html', 'text/(x)html']) await quickly(`forty parts of one long word each, ${type}`, () => parseMessage(Buffer.from(`Content-Type: multipart/mixed; boundary=b\r\n\r\n--b\r\nContent-Type: text/plain\r\n\r\nx\r\n${part(type).repeat(40)}--b--`)));
  await quickly('HTML of one long word', () => parseMessage(Buffer.from(`Content-Type: text/html\r\n\r\n${filled('synthetic<td>')}`)));
});

test('of very large HTML the first five million characters become text, without half a tag at the end', () => {
  const text = textOf(`<p>First</p>${filled('<b>x</b> ', 6 * MB)}<p>Last</p>`);
  assert.deepEqual([text.slice(0, 7), text.endsWith('x'), text.includes('Last')], ['First\nx', true, false]);
  assert.equal(textOf(`<p>Look</p><img src="data:image/png;base64,${filled('A', 6 * MB)}">`), 'Look');
});

test('mail HTML becomes its visible text, and each inline image its own attachment', () => {
  const text = (html: string) => withoutTags(withoutStyles(html)).replace(/\s+/g, ' ').trim();
  assert.equal(text('<style>p{color:red}</style><p>Hello <b class="x">you</b></p><script src="a.js">run()</script > 5 < 6'), 'Hello you 5 < 6');
  assert.equal(textOf('Nights <table><tr> <td><p>3</p></td> <td></td> <td>240 €</td></tr><tr><td>4</td><td>310 €</td></tr></table>'), 'Nights\n3 | 240 €\n4 | 310 €');
  assert.equal(textOf('<title>Offer</title><!--[if mso]><p>Old</p><![endif]-->Thanks<blockquote>Until <!-- a > b -->Friday?</blockquote>Yes'), 'Thanks\nUntil Friday?\nYes');
  assert.equal(text('<p>Seen</p><style>p{} <p>never closed'), 'Seen');
  const stored = (html: string) => rewriteInlineAttachments(html, [{ id: 'one', content_id: '<img1>' }, { id: 'ten', content_id: '<img10>' }, { id: 'none', content_id: null }] as FixtureValue);
  assert.equal(stored('<img src="cid:img10"><i style="background:url(cid:IMG1) url(cid:img10)"><img src="cid:other">'),
    '<img src="/api/mail/attachments/ten"><i style="background:url(/api/mail/attachments/one) url(/api/mail/attachments/ten)"><img src="cid:other">');
  assert.equal(stored(''), null);
});
