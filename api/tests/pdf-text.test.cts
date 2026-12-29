const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const fs = require('node:fs') as typeof import('node:fs');
const os = require('node:os') as typeof import('node:os');
const path = require('node:path') as typeof import('node:path');
const { pdfText } = require('../dist/src/services/pdf-text') as typeof import('../src/services/pdf-text');
const { syntheticPdf } = require('./helpers/synthetic-pdf.cts') as import('./helpers/synthetic-pdf.cts').SyntheticPdfHelpers;

// The process that reads a stranger's PDF: its text, and the ends a file made to do harm meets.
const folder = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'unihub-pdf-'));
process.on('exit', () => fs.rmSync(folder, { recursive: true, force: true }));
const read = (bytes: Buffer | string, limits: { maxPages?: number; maxChars?: number; timeoutMs?: number } = {}) => {
  const file = path.join(folder, 'file.pdf');
  fs.writeFileSync(file, bytes);
  return pdfText(file, { maxPages: 3, maxChars: 1000, ...limits });
};

test('a PDF is read as text, up to the characters asked for', async () => {
  const two = syntheticPdf([['Invoice 4711', 'Total 12 euros'], ['Page two']]);
  assert.deepEqual(await read(two), { text: 'Invoice 4711\nTotal 12 euros\n\nPage two', truncated: false });
  assert.deepEqual(await read(two, { maxChars: 7 }), { text: 'Invoice', truncated: true });
  assert.deepEqual(await read(syntheticPdf([[]])), { text: '', truncated: false });
});

test('what a person filled into a form is read as they see it', async () => {
  const countries = '/Subtype /Widget /FT /Ch /Opt [[(1) (Germany)] [(2) (France)] [(3) (Spain)]]';
  const filled = syntheticPdf([['Name:'], ['Page two']], { annotations: ['/Subtype /Widget /FT /Tx /T (Name) /V (Casey Example)',
    `${countries} /T (Country) /Ff 131072 /V (1)`, `${countries} /T (Visited) /Ff 2097152 /V [(1) (3)]`] });
  assert.deepEqual(await read(filled), { text: 'Name:\nName: Casey Example\nCountry: Germany\nVisited: Germany\nVisited: Spain\n\nPage two', truncated: false });
  // A scan whose boxes nobody ticked and whose fields nobody filled in holds no text; ticked, or beside printed text, it does.
  const box = (state: string) => `/Subtype /Widget /FT /Btn /T (Agree) /V /${state} /AS /${state} /AP << /N << /Yes 3 0 R /Off 3 0 R >> >>`;
  const form = (line: string[], state: string) => read(syntheticPdf([line, []], { annotations: ['/Subtype /Widget /FT /Tx /T (Name) /V ()', '/Subtype /Widget /FT /Tx /T (City)', box(state)] }));
  assert.deepEqual([await form([], 'Off'), await form([], 'Yes'), await form(['Terms'], 'Off')].map(answer => 'text' in answer && answer.text), ['', 'Agree: Yes', 'Terms\nAgree: Off']);
});

test('text typed onto a page and notes stuck to it are read as comments, with and without a form', async () => {
  const notes = ['/Subtype /FreeText /DA (/Helv 12 Tf) /Contents (Paid in May)', '/Subtype /Text /Contents (Ask Robin)', '/Subtype /Link /Contents (Elsewhere)'];
  const plain = syntheticPdf([['Invoice'], ['Page two']], { annotations: notes });
  assert.deepEqual(await read(plain), { text: 'Invoice\nComment: Paid in May\nComment: Ask Robin\n\nPage two', truncated: false });
  const form = syntheticPdf([[]], { annotations: [...notes, '/Subtype /Widget /FT /Tx /T (Name) /V (Casey Example)'] });
  assert.deepEqual(await read(form), { text: 'Comment: Paid in May\nComment: Ask Robin\nName: Casey Example', truncated: false });
});

test('a damaged page is named and the others are read; a file of damaged pages alone is refused', async () => {
  // The object with these pages' own number is not there.
  const without = (...objects: number[]) => Buffer.from(objects.reduce((file, object) => file.replace(`\n${object} 0 obj`, '\nx 0 obj'), syntheticPdf([['One'], ['Two'], ['Three']]).toString('latin1')), 'latin1');
  assert.deepEqual(await read(without(7)), { text: 'One\n\n[Page 2 could not be read.]\n\nThree', truncated: false }, 'its content');
  assert.deepEqual(await read(without(6)), { text: 'One\n\n[Page 2 could not be read, nor any page after it.]', truncated: false }, 'the page itself');
  assert.deepEqual(await read(without(5, 7, 9)), { problem: 'broken' });
});

test('a PDF that is locked, broken, too long or made to use up time or memory is refused, and the next one is read', async () => {
  assert.deepEqual(await read(syntheticPdf([['x']], { locked: true })), { problem: 'locked' });
  assert.deepEqual(await read('%PDF-1.4 cut off'), { problem: 'broken' });
  assert.deepEqual(await read(syntheticPdf([['1'], ['2'], ['3'], ['4']])), { problem: 'pages' });
  // A megabyte that unpacks to one gigabyte: memory first, then with a short time.
  const swollen = syntheticPdf([], { unpacked: Buffer.alloc(1_000_000_000, ' ') });
  assert.deepEqual(await read(swollen), { problem: 'limits' });
  const started = performance.now();
  assert.deepEqual(await read(swollen, { timeoutMs: 1000 }), { problem: 'limits' });
  assert.ok(performance.now() - started < 3000);
  assert.deepEqual(await read(syntheticPdf([['Still here']])), { text: 'Still here', truncated: false });
});
