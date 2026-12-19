// The app log's files (log.ts, app-log.ts): one JSON line each, a new file
// when the UTC day changes, 50 MB a day then only warnings and errors, files
// past 14 days removed, and the viewer reading a day backwards in pages.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const fs = require('node:fs') as typeof import('node:fs');
const os = require('node:os') as typeof import('node:os');
const path = require('node:path') as typeof import('node:path');

const { log, startFileLog, stopFileLog, captureLog } = require('../dist/src/log') as typeof import('../src/log');
const { readAppLog, pruneAppLogs, listLogDays } = require('../dist/src/services/app-log') as typeof import('../src/services/app-log');

function logDir(t: import('node:test').TestContext) {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'unihub-app-log-'));
  process.env.LOG_DIR = dir;
  t.after(() => { stopFileLog(); fs.rmSync(dir, { recursive: true, force: true }); delete process.env.LOG_DIR; });
  t.after(captureLog(() => {}));
  return dir;
}
const today = () => new Date().toISOString().slice(0, 10);
const lines = (dir: string, day: string) => fs.readFileSync(path.join(dir, `unihub-${day}.log`), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));

test('a line is JSON in the file of its day; a new day opens a new file; console errors are kept as CONSOLE', t => {
  const dir = logDir(t);
  const yesterday = new Date(Date.now() - 86400000);
  assert.equal(startFileLog(dir, yesterday), true);
  log.info('TEST', 'Written today', { count: 1 });
  console.error('[OLD] failed', new Error('boom'));
  const written = lines(dir, today());
  assert.deepEqual(written.map(line => [line.level, line.area, line.msg]), [['info', 'TEST', 'Written today'], ['error', 'CONSOLE', '[OLD] failed']]);
  assert.equal(written[1].error, 'boom');
  assert.equal(fs.readFileSync(path.join(dir, `unihub-${yesterday.toISOString().slice(0, 10)}.log`), 'utf8'), '', 'yesterday\'s file was opened and is left as it was');
});

test('past 50 MB a day only warnings and errors are written, after one line saying so', t => {
  const dir = logDir(t);
  // Most of the day already written.
  fs.writeFileSync(path.join(dir, `unihub-${today()}.log`), `${'x'.repeat(50 * 1024 * 1024 - 1)}\n`);
  startFileLog(dir);
  log.info('TEST', 'over the cap');
  log.info('TEST', 'over the cap again');
  log.warn('TEST', 'a warning still');
  const tail = fs.readFileSync(path.join(dir, `unihub-${today()}.log`), 'utf8').split('\n').slice(1).filter(Boolean).map(line => JSON.parse(line));
  assert.deepEqual(tail.map(line => [line.area, line.level]), [['LOG', 'warn'], ['TEST', 'warn']]);
});

test('the viewer pages a day backwards with its filters; a day is only one that is listed; old files go', async t => {
  const dir = logDir(t);
  const day = '2026-12-01';
  const written = Array.from({ length: 450 }, (_, index) => JSON.stringify({ time: `${day}T10:00:00.000Z`, level: index % 2 ? 'warn' : 'info', area: index % 3 ? 'MAIL' : 'CALENDAR', msg: `line ${index}` }));
  fs.writeFileSync(path.join(dir, `unihub-${day}.log`), `${written.join('\n')}\nnot json\n`);
  fs.writeFileSync(path.join(dir, 'unihub-2026-11-01.log'), '');
  fs.writeFileSync(path.join(dir, 'notes.txt'), '');

  const seen: string[] = [];
  let before: number | null | undefined;
  do {
    const page = await readAppLog({ day, level: 'info', before: before == null ? null : String(before) });
    assert.ok(page.lines.length <= 200);
    seen.push(...page.lines.map(line => line.msg));
    before = page.next;
  } while (before !== null);
  assert.deepEqual(seen, Array.from({ length: 450 }, (_, index) => `line ${449 - index}`));
  const warnings = await readAppLog({ day, area: 'MAIL' });
  assert.ok(warnings.lines.every(line => line.level === 'warn' && line.area === 'MAIL') && warnings.lines.length > 0);
  for (const bad of ['2026-12-02', '../2026-12-01', `${day}/..`, null]) await assert.rejects(readAppLog({ day: bad }), { status: 404 });

  assert.equal(await pruneAppLogs(new Date('2026-12-15T12:00:00Z')), 1);
  assert.deepEqual((await listLogDays()).map(entry => entry.day), [day]);
});
