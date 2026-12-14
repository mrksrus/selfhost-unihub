import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import type { Connection, RowDataPacket } from '../../api/node_modules/mysql2/promise';
import { apiRequire, restartApi, stack } from './tests/support/env.ts';
import { ok, signIn, type ApiCall } from './tests/support/api.ts';
import { chatAccount, keyPackage } from './support/people.mjs';

const mysql = apiRequire('mysql2/promise');
const paths = {
  mail: '/api/mail/emails?limit=50&offset=0&folder=inbox',
  mailPage: '/api/mail/emails?limit=50&offset=0&folder=inbox&include_count=false',
  open: '',
  sync: '/api/mail/sync/status',
  calendar: `/api/calendar/events?include_done=true&range_start=${new Date(Date.now() - 14 * 86400000).toISOString()}&range_end=${new Date(Date.now() + 21 * 86400000).toISOString()}`,
  todo: '/api/calendar/events?include_todos=true&respect_auto_todo=true',
  contacts: '/api/contacts?limit=2000&offset=0',
  chat: '/api/chat/conversations',
  search: '/api/search?q=meeting&limit=6',
};
type Section = keyof typeof paths;
const sections = Object.keys(paths) as Section[];
const fields = ['calls', 'rows', 'scans', 'sorts', 'median', 'p95', 'loadedMedian', 'loadedP95'] as const;
type Metrics = Record<typeof fields[number], number>;
type Results = Record<Section, Metrics>;
const budget: Results = JSON.parse(readFileSync(new URL('server-speed.json', import.meta.url), 'utf8'));

function percentile(samples: number[], fraction = 0.5) {
  return samples.sort((left, right) => left - right)[Math.ceil(samples.length * fraction) - 1];
}

async function request(cookie: string, section: Section) {
  const response = await fetch(stack.url + paths[section], { headers: { cookie }, redirect: 'error' });
  await response.arrayBuffer();
  assert.equal(response.status, 200, section);
  const timing = response.headers.get('server-timing') ?? '';
  const calls = Number(/dbn;desc=(\d+)/.exec(timing)?.[1]);
  const ms = Number(/total;dur=([\d.]+)/.exec(timing)?.[1]);
  assert(calls > 0 && Number.isFinite(ms), `${section}: missing Server-Timing counters`);
  return { calls, ms };
}

async function measureWork(observer: Connection, cookie: string, section: Section) {
  const samples = [];
  let observed = '';
  for (let attempt = 0; samples.length < 5 && attempt < 20; attempt++) {
    await observer.query('TRUNCATE performance_schema.events_statements_history_long');
    const { calls } = await request(cookie, section);
    const [[work]] = await observer.query<RowDataPacket[]>(`SELECT COUNT(*) AS statements, SUM(rows_examined) AS examined,
        SUM(IF(rows_examined >= 1000, select_scan + select_full_join, 0)) AS scans,
        SUM(IF(rows_examined >= 1000, sort_scan + sort_range, 0)) AS sorts
      FROM performance_schema.events_statements_history_long
      WHERE current_schema = 'unihub_dev' AND (event_name = 'statement/com/Execute' OR event_name LIKE 'statement/sql/%')`);
    observed = `${work.statements} statements for ${calls} calls`;
    if (work.statements !== calls) continue;
    samples.push({ calls, rows: Number(work.examined), scans: Number(work.scans), sorts: Number(work.sorts) });
  }
  assert.equal(samples.length, 5, `${section}: could not isolate five requests from background work, last saw ${observed}`);
  return {
    calls: percentile(samples.map(sample => sample.calls)), rows: percentile(samples.map(sample => sample.rows)),
    scans: percentile(samples.map(sample => sample.scans)), sorts: percentile(samples.map(sample => sample.sorts)),
  };
}

async function times(cookie: string) {
  const samples = new Map(sections.map(section => [section, [] as number[]]));
  for (let round = 0; round < 31; round++) {
    for (const section of sections) samples.get(section)!.push((await request(cookie, section)).ms);
  }
  return samples;
}

async function loadedTimes(db: Connection, cookie: string, readers: ApiCall[]) {
  const [accounts] = await db.query<RowDataPacket[]>('SELECT id FROM speed_accounts ORDER BY email_address');
  assert.equal(accounts.length, 100);
  let running = true;
  const clicks = readers.map(async (reader, index) => {
    const lists = Object.values(paths).filter(path => path !== paths.open);
    while (running) {
      ok(await reader('GET', lists[index++ % lists.length]), 'background section');
      await pause(500);
    }
  });
  const sync = async () => {
    do {
      for (const account of accounts) {
        await db.execute('SELECT imap_uid, is_read, is_starred FROM emails WHERE mail_account_id = ? AND source_folder = ? ORDER BY imap_uid DESC LIMIT 100', [account.id, 'INBOX']);
        await db.execute('UPDATE mail_sync_state SET last_synced_at = NOW() WHERE mail_account_id = ?', [account.id]);
        await pause(10);
      }
    } while (running);
  };
  const [samples] = await Promise.all([times(cookie).finally(() => { running = false; }), sync(), ...clicks]);
  return samples;
}

async function measure(db: Connection, observer: Connection, cookie: string, readers: ApiCall[]) {
  const work = new Map<Section, Awaited<ReturnType<typeof measureWork>>>();
  for (const section of sections) work.set(section, await measureWork(observer, cookie, section));
  const alone = await times(cookie);
  const loaded = await loadedTimes(db, cookie, readers);
  const results = {} as Results;
  for (const section of sections) {
    results[section] = {
      ...work.get(section)!, median: percentile(alone.get(section)!), p95: percentile(alone.get(section)!, 0.95),
      loadedMedian: percentile(loaded.get(section)!), loadedP95: percentile(loaded.get(section)!, 0.95),
    };
  }
  console.table(results);
  return results;
}

function compare(results: Results) {
  const issues = new Map<string, { message: string; blocking: boolean }>();
  for (const section of sections) {
    for (const field of fields) {
      const actual = results[section][field];
      const limit = budget[section][field];
      assert(Number.isFinite(actual) && Number.isFinite(limit) && limit >= 0, `${section} ${field}: invalid measurement or budget`);
      if (!process.env.UNIHUB_E2E_IMAGE && ['median', 'p95', 'loadedMedian', 'loadedP95'].includes(field)) continue;
      const planChange = (field === 'scans' || field === 'sorts') && actual > limit;
      if (!planChange && actual * 100 <= limit * 110) continue;
      const key = `${section} ${field}`;
      issues.set(key, { message: `${key}: ${actual} (budget ${limit})`, blocking: planChange || actual * 100 > limit * 130 });
    }
  }
  return issues;
}

async function check(db: Connection, observer: Connection) {
  const [people] = await db.query<RowDataPacket[]>('SELECT email FROM speed_people ORDER BY person LIMIT 11');
  const sessions = [];
  for (const person of people) {
    const api = await signIn(person.email, { fresh: true });
    ok(await api('POST', '/api/chat/devices', { preview: null, key_packages: [keyPackage()], last_resort: keyPackage() }), 'enrol device');
    ok(await api('POST', '/api/chat/account', chatAccount()), 'set up Chat');
    sessions.push(api);
  }
  const [main, ...readers] = sessions;
  const inbox = ok(await main('GET', paths.mail), 'inbox');
  paths.open = `/api/mail/emails/${inbox.emails[0].id}`;
  for (const [section, field] of Object.entries({ sync: 'accounts', calendar: 'events', todo: 'events', contacts: 'contacts', chat: 'conversations', search: 'results' })) {
    const data = ok(await main('GET', paths[section as Section]), section);
    assert(data[field]?.length > 0, `empty ${section} seed`);
  }
  await request(main.cookie, 'open');
  const run = () => measure(db, observer, main.cookie, readers);
  const runs = [await run()];
  const first = compare(runs[0]);
  if ([...first.values()].some(issue => issue.blocking)) runs.push(await run());
  mkdirSync('.e2e', { recursive: true });
  writeFileSync('.e2e/server-speed.json', JSON.stringify(runs, null, 2));
  const last = compare(runs.at(-1)!);
  const failures = [];
  for (const [key, issue] of last) {
    const confirmed = issue.blocking && first.get(key)?.blocking;
    if (confirmed) failures.push(issue.message);
    const message = `${confirmed ? 'Failed' : 'Investigate'}: ${issue.message}`;
    console.warn(message);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- Server speed: ${message}\n`);
  }
  assert(!failures.length, failures.join('\n'));
}

assert.equal(process.env.UNIHUB_E2E_SERVER_SPEED, 'ON', 'start a disposable stack with UNIHUB_E2E_SERVER_SPEED=ON');
const credentials = readFileSync(stack.dbEnvFile, 'utf8');
const local = { host: '127.0.0.1', port: stack.dbPort };
const db: Connection = await mysql.createConnection({ ...local, database: 'unihub_dev', multipleStatements: true,
  user: 'unihub', password: /^APP_PW=(.*)$/m.exec(credentials)![1] });
try {
  const [[server]] = await db.query<RowDataPacket[]>('SELECT @@performance_schema AS enabled, @@socket AS socket');
  assert(server.enabled, 'restart the disposable e2e database with performance_schema enabled');
  const observer: Connection = await mysql.createConnection({ ...(process.env.UNIHUB_E2E_IMAGE ? local : { socketPath: server.socket }),
    user: 'root', password: /^ROOT_PW=(.*)$/m.exec(credentials)![1] });
  try {
    const { LOCK_NAME } = apiRequire('./dist/src/services/worker-owner.js');
    const [[[lock]]] = await Promise.all([observer.query<RowDataPacket[]>('SELECT GET_LOCK(?, 60) AS held', [LOCK_NAME]), restartApi()]);
    assert.equal(lock.held, 1, 'could not isolate the stack from periodic jobs');
    await observer.query("UPDATE performance_schema.setup_consumers SET enabled = 'YES' WHERE name LIKE 'events_statements%'");
    await db.query(readFileSync(new URL('support/server-speed.sql', import.meta.url), 'utf8'));
    try {
      await check(db, observer);
    } finally {
      await db.query(`DELETE FROM grants WHERE resource_kind = 'conversation' AND resource_id IN (SELECT id FROM speed_chats);
        DELETE FROM chat_conversations WHERE id IN (SELECT id FROM speed_chats);
        DELETE FROM users WHERE id IN (SELECT id FROM speed_people)`);
    }
  } finally {
    await observer.end();
  }
} finally {
  await db.end();
}
