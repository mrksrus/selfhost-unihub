// The app log's files (log.ts, app-log.ts): one JSON line each, a new file
// when the UTC day changes, 50 MB a day then only warnings and errors, files
// past 14 days removed, the fields a line can be filtered by, and the viewer
// reading a range of days backwards in pages.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const fs = require('node:fs') as typeof import('node:fs');
const os = require('node:os') as typeof import('node:os');
const path = require('node:path') as typeof import('node:path');

const { log, startFileLog, stopFileLog, captureLog, withRequestId, setRequestOrigin } = require('../dist/src/log') as typeof import('../src/log');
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
  withRequestId('0123456789abcdef', () => {
    setRequestOrigin({ userId: 'person-1', ip: null, deviceId: null, userAgent: null, source: 'web' });
    log.warn('IMAP', 'Login failed', {}, new Error('NO [AUTHENTICATIONFAILED] Invalid credentials'));
    console.warn('[CALENDAR] Sync failed:', 'timeout');
  });
  const written = lines(dir, today());
  assert.deepEqual(written.map(line => [line.level, line.area, line.msg, line.section]), [['info', 'TEST', 'Written today', 'system'], ['error', 'CONSOLE', '[OLD] failed', 'system'],
    ['warn', 'IMAP', 'Login failed', 'mail'], ['warn', 'CONSOLE', '[CALENDAR] Sync failed: timeout', 'calendar']]);
  assert.equal(written[1].error, 'boom');
  // The provider's own words stay, with the fields to find them by.
  assert.deepEqual([written[2].provider, written[2].user_id, written[2].request_id, written[2].error], ['imap', 'person-1', '0123456789abcdef', 'NO [AUTHENTICATIONFAILED] Invalid credentials']);
  assert.equal(written[3].request_id, '0123456789abcdef');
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

test('the viewer pages a range of days newest first with its filters; days are only listed ones; bounds; old files go', async t => {
  const dir = logDir(t);
  const now = new Date('2026-12-01T12:00:00Z');
  const line = (day: string, fields: Record<string, unknown>) => JSON.stringify({ time: `${day}T10:00:00.000Z`, area: 'MAIL', ...fields });
  const day = '2026-12-01', before = '2026-11-30';
  const written = Array.from({ length: 450 }, (_, index) => line(day, { level: index % 2 ? 'warn' : 'info', section: index % 3 ? 'mail' : 'calendar', msg: `line ${index}` }));
  fs.writeFileSync(path.join(dir, `unihub-${day}.log`), `${written.join('\n')}\nnot json\n`);
  fs.writeFileSync(path.join(dir, `unihub-${before}.log`), [
    line(before, { level: 'error', section: 'mail', provider: 'imap', user_id: 'person-1', msg: 'Account sync failed', error: 'NO Mailbox Is Over Quota' }),
    line(before, { level: 'error', section: 'calendar', provider: 'caldav', user_id: 'person-2', msg: 'Sync failed' }),
    line(before, { level: 'warn', msg: 'an older line without a section' }),
  ].join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'unihub-2026-11-01.log'), '');
  fs.writeFileSync(path.join(dir, 'notes.txt'), '');

  // Every line of both days once, newest first, the cursor crossing from one day to the one before.
  const seen: string[] = [];
  let cursor: string | null = null;
  do {
    const page = await readAppLog({ from: before, to: day, level: 'info,warn,error', before: cursor }, now);
    assert.ok(page.lines.length <= 200 && page.from === before && page.to === day);
    seen.push(...page.lines.map(entry => entry.msg));
    cursor = page.next;
  } while (cursor !== null);
  assert.deepEqual(seen, [...Array.from({ length: 450 }, (_, index) => `line ${449 - index}`), 'an older line without a section', 'Sync failed', 'Account sync failed']);

  // Default: today, errors and warnings.
  const today = await readAppLog({}, now);
  assert.ok(today.from === day && today.lines.length === 200 && today.lines.every(entry => entry.level === 'warn') && today.next?.startsWith(`${day}:`));
  const filtered = async (query: Record<string, string>) => (await readAppLog({ from: before, to: day, ...query }, now)).lines.map(entry => entry.msg);
  assert.deepEqual(await filtered({ provider: 'imap,google' }), ['Account sync failed']);
  assert.deepEqual(await filtered({ section: 'calendar', level: 'error' }), ['Sync failed']);
  assert.deepEqual(await filtered({ user: 'person-1' }), ['Account sync failed']);
  assert.deepEqual(await filtered({ q: 'over QUOTA' }), ['Account sync failed'], 'text fields too, case-insensitive');
  assert.deepEqual(await filtered({ section: 'system', from: before, to: before }), ['an older line without a section']);
  // A day without a file has nothing; a range is read from the listing only.
  assert.deepEqual(await readAppLog({ from: '2026-12-02', to: '2026-12-02' }, now), { from: '2026-12-02', to: '2026-12-02', lines: [], next: null, scanned_bytes: 0 });

  for (const bad of [{ from: day, to: before }, { from: '2026-11-01', to: '2026-11-16' }, { from: '../2026-12-01' }, { to: '2026-12-01/..' }, { level: 'warn,loud' },
    { section: 'mail,secret' }, { provider: 'aol' }, { user: 'a b' }, { q: 'x'.repeat(101) }, { before: `../${day}:5` }, { before: '2026-11-01:0' }, { before: '12' }]) {
    await assert.rejects(readAppLog({ from: before, to: day, ...bad }, now), { status: 400 }, JSON.stringify(bad));
  }

  // At most 4 MB read a request: a long day of other lines gives a short page that goes on.
  const long = '2026-11-20';
  fs.writeFileSync(path.join(dir, `unihub-${long}.log`), [line(long, { level: 'error', msg: 'the one error' }),
    ...Array.from({ length: 50000 }, (_, index) => line(long, { level: 'info', msg: `filler ${index} ${'x'.repeat(80)}` }))].join('\n') + '\n');
  const first = await readAppLog({ from: long, to: long, level: 'error' }, now);
  assert.ok(first.lines.length === 0 && first.next && first.scanned_bytes >= 4 * 1024 * 1024 && first.scanned_bytes < 4 * 1024 * 1024 + 65536);
  const second = await readAppLog({ from: long, to: long, level: 'error', before: first.next }, now);
  assert.deepEqual([second.lines.map(entry => entry.msg), second.next], [['the one error'], null]);

  assert.equal(await pruneAppLogs(new Date('2026-12-15T12:00:00Z')), 3);
  assert.deepEqual((await listLogDays()).map(entry => entry.day), [day]);
});
