// Two pools stand for two API processes on one disposable database; the
// named lock needs no tables. Run by scripts/local-db.sh test.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const mysql = require('mysql2/promise') as typeof import('mysql2/promise');

/** Looks again until it holds, at most ten seconds: a slow server ends a session late. Each look may start another check, as the timer does. */
async function until(what: string, look: () => boolean | Promise<boolean>, check?: () => void) {
  for (const end = Date.now() + 10_000; !await look(); await new Promise(resolve => setTimeout(resolve, 50))) {
    if (Date.now() > end) assert.fail(`${what} did not happen within 10 s`);
    check?.();
  }
}

test('one API process runs the background work; another takes over only when the lock is free', {
  skip: !process.env.MYSQL_TEST_HOST, timeout: 60000,
}, async t => {
  assert.match(process.env.MYSQL_TEST_DATABASE || '', /_test$/, 'Only an isolated disposable schema is allowed');
  const pool = () => mysql.createPool({ host: process.env.MYSQL_TEST_HOST, port: Number(process.env.MYSQL_TEST_PORT || 3306),
    user: process.env.MYSQL_TEST_USER, password: process.env.MYSQL_TEST_PASSWORD, database: process.env.MYSQL_TEST_DATABASE, connectionLimit: 3 });
  const first = pool(), second = pool();
  t.after(async () => { await first.end(); await second.end(); });
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  t.after(captureLog(() => {}));
  // Each process has its own module state: load the module twice.
  const load = () => {
    const path = require.resolve('../dist/src/services/worker-owner');
    delete require.cache[path];
    return require(path) as typeof import('../src/services/worker-owner');
  };
  const a = load(), b = load();
  const events: string[] = [];
  const ticks: (() => void)[] = [];
  const timers = { setInterval: ((fn: () => void) => { ticks.push(fn); return { unref() {} }; }) as unknown as typeof setInterval, clearInterval: (() => {}) as typeof clearInterval };
  const tick = async (index: number, settle = 200) => { ticks[index](); await new Promise(resolve => setTimeout(resolve, settle)); };
  const handoverMs = 100;

  const ownerA = await a.startWorkerOwnership({ pool: first, timers, handoverMs, onGained: () => events.push('a gained'), onLost: () => events.push('a lost') });
  const ownerB = await b.startWorkerOwnership({ pool: second, timers, handoverMs, onGained: () => events.push('b gained'), onLost: () => events.push('b lost') });
  assert.deepEqual([a.isWorkerOwner(), b.isWorkerOwner()], [true, false]);
  await tick(0); await tick(1);
  assert.deepEqual(events, ['a gained'], 'checks change nothing while the owner holds the lock');

  await ownerA.stop();
  assert.equal(a.isWorkerOwner(), false);
  await until('B taking over', () => events.length === 2, ticks[1]);
  assert.deepEqual([a.isWorkerOwner(), b.isWorkerOwner()], [false, true]);
  assert.deepEqual(events, ['a gained', 'b gained']);
  await ownerB.stop();
});

test('installations with a database of their own each work; an older version on the same database excludes and is excluded', {
  skip: !process.env.MYSQL_TEST_HOST, timeout: 60000,
}, async t => {
  // The other installation's database only has to be another one: the lock needs no tables.
  const pool = (database = process.env.MYSQL_TEST_DATABASE) => mysql.createPool({ host: process.env.MYSQL_TEST_HOST, port: Number(process.env.MYSQL_TEST_PORT || 3306),
    user: process.env.MYSQL_TEST_USER, password: process.env.MYSQL_TEST_PASSWORD, database, connectionLimit: 3 });
  const here = pool(), there = pool('information_schema');
  const older = await here.getConnection();
  t.after(async () => { older.release(); await here.end(); await there.end(); });
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  t.after(captureLog(() => {}));
  const start = async (on: import('mysql2/promise').Pool) => {
    const path = require.resolve('../dist/src/services/worker-owner');
    delete require.cache[path];
    const process = require(path) as typeof import('../src/services/worker-owner');
    let tick!: () => void;
    const timers = { setInterval: ((fn: () => void) => { tick = fn; return { unref() {} }; }) as unknown as typeof setInterval, clearInterval: (() => {}) as typeof clearInterval };
    const owner = await process.startWorkerOwnership({ pool: on, timers, handoverMs: 100, onGained: () => {}, onLost: () => {} });
    t.after(() => owner.stop());
    return { works: process.isWorkerOwner, stop: owner.stop, tick: () => tick() };
  };
  // All an older version does: one name for the whole server.
  const olderTakes = async () => Number((await older.query<FixtureRow[]>("SELECT GET_LOCK('unihub:background-work', 0) AS holder"))[0][0].holder);

  const mine = await start(here), theirs = await start(there);
  assert.deepEqual([mine.works(), theirs.works()], [true, true], 'both installations work');
  assert.equal(await olderTakes(), 0, 'an older version does not start beside the new one');
  await mine.stop();
  assert.equal(await olderTakes(), 1);
  const next = await start(here);
  assert.equal(next.works(), false, 'the new version waits for the older one on its database');
  theirs.tick();
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(theirs.works(), true, 'an older version on another database stops nobody');
  await older.query("SELECT RELEASE_LOCK('unihub:background-work')");
  // The other installation takes the free old lock; this one works all the same, and lets an older version have the role that got it first.
  theirs.tick();
  await until('the new version taking over', next.works, next.tick);
  await theirs.stop();
  assert.equal(await olderTakes(), 1);
  await until('the new version stopping', () => !next.works(), next.tick);
});

test('when the owner\'s session ends, the next owner starts only after the old one has stopped (B-06)', {
  skip: !process.env.MYSQL_TEST_HOST, timeout: 60000,
}, async t => {
  const pool = () => mysql.createPool({ host: process.env.MYSQL_TEST_HOST, port: Number(process.env.MYSQL_TEST_PORT || 3306),
    user: process.env.MYSQL_TEST_USER, password: process.env.MYSQL_TEST_PASSWORD, database: process.env.MYSQL_TEST_DATABASE, connectionLimit: 3 });
  const first = pool(), second = pool(), admin = pool();
  t.after(async () => { await first.end(); await second.end(); await admin.end(); });
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  t.after(captureLog(() => {}));
  const load = () => {
    const path = require.resolve('../dist/src/services/worker-owner');
    delete require.cache[path];
    return require(path) as typeof import('../src/services/worker-owner');
  };
  const a = load(), b = load();
  const events: string[] = [];
  const ticks: (() => void)[] = [];
  const timers = { setInterval: ((fn: () => void) => { ticks.push(fn); return { unref() {} }; }) as unknown as typeof setInterval, clearInterval: (() => {}) as typeof clearInterval };
  // Checks run when the test says; the handover wait is a real 1.5 s. A's
  // database can be made unreachable for new connections.
  let unreachable = false;
  const firstPool = { getConnection: () => unreachable ? Promise.reject(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })) : first.getConnection() };
  const ownerA = await a.startWorkerOwnership({ pool: firstPool, timers, handoverMs: 1500, onGained: () => events.push('a gained'), onLost: () => events.push('a lost') });
  const ownerB = await b.startWorkerOwnership({ pool: second, timers, handoverMs: 1500, onGained: () => events.push('b gained'), onLost: () => events.push('b lost') });
  t.after(async () => { await ownerA.stop(); await ownerB.stop(); });
  assert.deepEqual(events, ['a gained']);

  // A's lock session ends (as in a database restart for that connection); A does
  // not know yet, and cannot reach the database to take the lock again.
  const [[{ holder }]] = await admin.query<FixtureRow[]>('SELECT IS_USED_LOCK(?) AS holder', [a.LOCK_NAME]);
  await admin.query(`KILL ${Number(holder)}`);
  unreachable = true;
  await until('B holding the lock', async () => {
    const [[now]] = await admin.query<FixtureRow[]>('SELECT IS_USED_LOCK(?) AS holder', [a.LOCK_NAME]);
    return !!now.holder && Number(now.holder) !== Number(holder);
  }, ticks[1]);
  assert.equal(b.isWorkerOwner(), false, 'B holds the lock but waits for the handover');
  ticks[0]();
  await until('B starting', () => events.includes('b gained'));
  assert.deepEqual(events, ['a gained', 'a lost', 'b gained'], 'A stopped before B started, although it could not take the lock again');
  assert.deepEqual([a.isWorkerOwner(), b.isWorkerOwner()], [false, true]);
  // A's database is back: it stays a follower while B holds the lock.
  unreachable = false;
  ticks[0]();
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.deepEqual([a.isWorkerOwner(), b.isWorkerOwner()], [false, true]);
});
type FixtureRow = import('mysql2/promise').RowDataPacket & { holder: number | string };

test('a background start-up that never finishes does not stop the lock checks (B-06)', {
  skip: !process.env.MYSQL_TEST_HOST, timeout: 60000,
}, async t => {
  const pool = () => mysql.createPool({ host: process.env.MYSQL_TEST_HOST, port: Number(process.env.MYSQL_TEST_PORT || 3306),
    user: process.env.MYSQL_TEST_USER, password: process.env.MYSQL_TEST_PASSWORD, database: process.env.MYSQL_TEST_DATABASE, connectionLimit: 3 });
  const first = pool(), admin = pool();
  t.after(async () => { await first.end(); await admin.end(); });
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  t.after(captureLog(() => {}));
  const path = require.resolve('../dist/src/services/worker-owner');
  delete require.cache[path];
  const a = require(path) as typeof import('../src/services/worker-owner');
  const events: string[] = [];
  const ticks: (() => void)[] = [];
  const timers = { setInterval: ((fn: () => void) => { ticks.push(fn); return { unref() {} }; }) as unknown as typeof setInterval, clearInterval: (() => {}) as typeof clearInterval };
  // Start-up hangs (a database query that never answers).
  const ownerA = await a.startWorkerOwnership({ pool: first, timers, handoverMs: 100, onGained: () => { events.push('a gained'); return new Promise(() => {}); }, onLost: () => events.push('a lost') });
  t.after(() => ownerA.stop());
  assert.equal(a.isWorkerOwner(), true);
  const [[{ holder }]] = await admin.query<FixtureRow[]>('SELECT IS_USED_LOCK(?) AS holder', [a.LOCK_NAME]);
  await admin.query(`KILL ${Number(holder)}`);
  await until('the role ending', () => events.length > 1, ticks[0]);
  assert.deepEqual(events.slice(0, 2), ['a gained', 'a lost'], 'the check still ran and ended the role');
});

test('a background start-up that fails frees the lock and starts again (B-06)', {
  skip: !process.env.MYSQL_TEST_HOST, timeout: 60000,
}, async t => {
  const first = mysql.createPool({ host: process.env.MYSQL_TEST_HOST, port: Number(process.env.MYSQL_TEST_PORT || 3306),
    user: process.env.MYSQL_TEST_USER, password: process.env.MYSQL_TEST_PASSWORD, database: process.env.MYSQL_TEST_DATABASE, connectionLimit: 3 });
  t.after(() => first.end());
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  t.after(captureLog(() => {}));
  const path = require.resolve('../dist/src/services/worker-owner');
  delete require.cache[path];
  const a = require(path) as typeof import('../src/services/worker-owner');
  const events: string[] = [];
  const ticks: (() => void)[] = [];
  const timers = { setInterval: ((fn: () => void) => { ticks.push(fn); return { unref() {} }; }) as unknown as typeof setInterval, clearInterval: (() => {}) as typeof clearInterval };
  let starts = 0;
  const ownerA = await a.startWorkerOwnership({ pool: first, timers, handoverMs: 100,
    onGained: async () => { events.push('a gained'); if (++starts === 1) throw new Error('connect ECONNREFUSED'); },
    onLost: () => events.push('a lost') });
  t.after(() => ownerA.stop());
  await new Promise(resolve => setTimeout(resolve, 50));
  await until('the second start', () => events.length === 3, ticks[0]);
  assert.deepEqual(events, ['a gained', 'a lost', 'a gained'], 'the failed start was stopped, the lock let go and taken again');
  assert.equal(a.isWorkerOwner(), true);
  ticks[0]();
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.deepEqual(events, ['a gained', 'a lost', 'a gained'], 'a start that worked keeps the role');
});

test('a start-up of a lost role that fails later does not hide the current start-up\'s failure (B-06)', {
  skip: !process.env.MYSQL_TEST_HOST, timeout: 60000,
}, async t => {
  const pool = () => mysql.createPool({ host: process.env.MYSQL_TEST_HOST, port: Number(process.env.MYSQL_TEST_PORT || 3306),
    user: process.env.MYSQL_TEST_USER, password: process.env.MYSQL_TEST_PASSWORD, database: process.env.MYSQL_TEST_DATABASE, connectionLimit: 3 });
  const first = pool(), admin = pool();
  t.after(async () => { await first.end(); await admin.end(); });
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  t.after(captureLog(() => {}));
  const path = require.resolve('../dist/src/services/worker-owner');
  delete require.cache[path];
  const a = require(path) as typeof import('../src/services/worker-owner');
  const events: string[] = [];
  const ticks: (() => void)[] = [];
  const timers = { setInterval: ((fn: () => void) => { ticks.push(fn); return { unref() {} }; }) as unknown as typeof setInterval, clearInterval: (() => {}) as typeof clearInterval };
  // The first start-up hangs until the test fails it; the second fails at once; later ones work.
  let failFirst!: (error: Error) => void;
  let starts = 0;
  const ownerA = await a.startWorkerOwnership({ pool: first, timers, handoverMs: 100, onLost: () => events.push('lost'), onGained: () => {
    events.push('gained');
    starts += 1;
    if (starts === 1) return new Promise((_, reject) => { failFirst = reject; });
    if (starts === 2) return Promise.reject(new Error('connect ECONNREFUSED'));
    return undefined;
  } });
  t.after(() => ownerA.stop());
  await new Promise(resolve => setTimeout(resolve, 50));
  // The lock's session ends; the process loses the role and gains it again.
  const [[{ holder }]] = await admin.query<FixtureRow[]>('SELECT IS_USED_LOCK(?) AS holder', [a.LOCK_NAME]);
  await admin.query(`KILL ${Number(holder)}`);
  await until('the second start', () => events.length === 3, ticks[0]);
  assert.deepEqual(events, ['gained', 'lost', 'gained'], 'the second start-up ran (and failed)');
  // Only now does the first, long-stopped start-up fail.
  failFirst(new Error('late failure'));
  await new Promise(resolve => setTimeout(resolve, 20));
  await until('the third start', () => events.length === 5, ticks[0]);
  assert.deepEqual(events, ['gained', 'lost', 'gained', 'lost', 'gained'], 'the failed current start-up is still retried');
  assert.equal(a.isWorkerOwner(), true);
});
