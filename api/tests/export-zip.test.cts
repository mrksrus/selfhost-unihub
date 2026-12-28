import type { ZipEntry } from '../src/services/export-zip';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const fs = require('node:fs') as typeof import('node:fs');
const os = require('node:os') as typeof import('node:os');
const path = require('node:path') as typeof import('node:path');
const crypto = require('node:crypto') as typeof import('node:crypto');
const childProcess = require('node:child_process') as typeof import('node:child_process');
const { writeZip, writeEnvelope } = require('../dist/src/services/export-zip') as typeof import('../src/services/export-zip');
const { readZip, sevenZipBinary, sevenZip } = require('./helpers/winzip-aes-reader.cts');

// DOS times are local times: one zone, so the bytes are the same everywhere.
process.env.TZ = 'UTC';
const when = new Date(Date.UTC(2026, 0, 2, 3, 4, 6));
const temporary = (t: import('node:test').TestContext) => {
  const directory = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'unihub-export-zip-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
};
const sha = (bytes: Buffer) => crypto.createHash('sha256').update(bytes).digest('hex');

// Python's zipfile as the independent reader: names, sizes, contents' hashes, and its own CRC check.
function pythonRead(file: string) {
  const script = `import sys, json, zipfile, hashlib
z = zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None
print(json.dumps([[i.filename, i.file_size, hashlib.sha256(z.read(i)).hexdigest()] for i in z.infolist()]))`;
  return JSON.parse(childProcess.execFileSync('python3', ['-c', script, file], { maxBuffer: 64 * 1024 * 1024 }).toString()) as [string, number, string][];
}

test('below the limits the archive is byte for byte what the ZIP32 writer of 0.28 made', async t => {
  const directory = temporary(t);
  const file = path.join(directory, 'm.eml');
  fs.writeFileSync(file, 'Subject: Hello\r\n\r\nBody ü\r\n');
  fs.utimesSync(file, when, when);
  const out = path.join(directory, 'out.zip');
  await writeZip([
    { name: 'README.txt', data: 'Readme\r\n', modifiedAt: when },
    { name: 'Mail/a@example.com/Inbox/00001 2026-01-02 Hello.eml', filePath: file },
    { name: 'Calendars/Work.ics', data: Buffer.from('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n'), modifiedAt: when },
  ], out);
  const bytes = fs.readFileSync(out);
  assert.deepEqual([bytes.length, sha(bytes)], [475, '3ce9b1d4c22664105bbc109100fcdef440a871f8a55880f17f713dbacaabf514']);
});

test('past a size, an offset or a count the archive switches to ZIP64 and still opens', async t => {
  const directory = temporary(t);
  const big = path.join(directory, 'big.bin');
  // Larger than one read, so its CRC is carried from one read to the next.
  fs.writeFileSync(big, crypto.randomBytes(200_000));
  const entries: ZipEntry[] = [
    { name: 'small.txt', data: 'small', modifiedAt: when },
    { name: 'Recordings/big.bin', filePath: big },
    { name: 'after the big one.txt', data: 'its offset is past the limit', modifiedAt: when },
  ];
  const out = path.join(directory, 'forced.zip');
  await writeZip(entries, out, { limits: { value: 200, count: 2 } });
  const bytes = fs.readFileSync(out);
  assert.ok(bytes.includes(Buffer.from([0x50, 0x4b, 0x06, 0x06])), 'a ZIP64 end record');
  assert.deepEqual(pythonRead(out), [
    ['small.txt', 5, sha(Buffer.from('small'))],
    ['Recordings/big.bin', 200_000, sha(fs.readFileSync(big))],
    ['after the big one.txt', 28, sha(Buffer.from('its offset is past the limit'))],
  ]);

  // The envelope around it, its one entry past the limit, opens with the password.
  const sealed = path.join(directory, 'sealed.zip');
  await writeEnvelope(out, sealed, { password: 'synthetic-export-password', innerName: 'unihub-export.zip', readme: 'Open with 7-Zip.\n', limits: { value: 200, count: 2 } });
  const [readme, inner] = readZip(fs.readFileSync(sealed), 'synthetic-export-password');
  assert.deepEqual([readme.name, readme.encrypted, readme.data.toString()], ['README.txt', false, 'Open with 7-Zip.\r\n']);
  assert.deepEqual([inner.name, inner.encrypted], ['unihub-export.zip', true]);
  assert.ok(inner.data.equals(bytes), 'the inner archive, unchanged');
  assert.throws(() => readZip(fs.readFileSync(sealed), 'not-the-password'), /wrong password/);
  const sevenZipFound = sevenZipBinary();
  // CI installs 7-Zip, so a missing one there is a broken job, not a skip.
  if (process.env.CI) assert.ok(sevenZipFound, '7-Zip (7zz or 7z) is not on PATH');
  if (sevenZipFound) {
    assert.equal(sevenZip(sevenZipFound, sealed, path.join(directory, 'opened'), 'synthetic-export-password'), 0);
    assert.ok(fs.readFileSync(path.join(directory, 'opened', 'unihub-export.zip')).equals(bytes));
  }
});

test('more entries than ZIP32 can count are all there', async t => {
  const directory = temporary(t);
  const out = path.join(directory, 'many.zip');
  const count = 70000;
  await writeZip((function* () { for (let index = 0; index < count; index++) yield { name: `Contacts/${index}.txt`, data: String(index), modifiedAt: when }; })(), out);
  const read = pythonRead(out);
  assert.equal(read.length, count);
  assert.deepEqual(read[count - 1], [`Contacts/${count - 1}.txt`, String(count - 1).length, sha(Buffer.from(String(count - 1)))]);
});

test('an entry past 4 GiB and the entry after it read back', async t => {
  const directory = temporary(t);
  const big = path.join(directory, 'sparse.bin');
  const size = 4 * 1024 ** 3 + 4096;
  // Sparse: no disk for the source, only for the archive.
  fs.closeSync(fs.openSync(big, 'w'));
  fs.truncateSync(big, size);
  const out = path.join(directory, 'big.zip');
  await writeZip([{ name: 'Recordings/big.bin', filePath: big }, { name: 'after.txt', data: 'after', modifiedAt: when }], out);
  // zipfile checks every CRC without holding the 4 GiB entry in memory.
  const script = `import sys, json, zipfile
z = zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None
print(json.dumps([[i.filename, i.file_size] for i in z.infolist()] + [z.read('after.txt').decode()]))`;
  assert.deepEqual(JSON.parse(childProcess.execFileSync('python3', ['-c', script, out]).toString()), [['Recordings/big.bin', size], ['after.txt', 5], 'after']);
});
