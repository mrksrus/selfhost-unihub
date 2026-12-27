import type { RowDataPacket } from 'mysql2/promise';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;

// Upgrade 42 on a 0.42.0 database: the group's own share on its ToDo list
// at contribute becomes edit. Any other level, a group calendar without
// tasks, people, other groups and a group's share on a person's list stay
// as they are. Upgrade 44 on the same database: an all-day event takes its
// owner's zone, where the owner has one, and counts as unchanged; one written
// in another zone than its owner has now gets no dates from it; the next
// reminder scan reads every coming event.
test('upgrade 42 lets the whole group edit its ToDo list once, and changes nothing else; upgrade 44 gives all-day events their owner\'s zone', { skip: !process.env.MYSQL_TEST_HOST, timeout: 300000 }, async t => {
  const pool = await withTestDatabase(t, { migrate: false });
  const { runMigrations } = require('../dist/src/services/database-migrations') as typeof import('../src/services/database-migrations');
  const { MIGRATIONS } = require('../dist/src/services/database') as typeof import('../src/services/database');
  const { BASELINE } = require('../dist/src/services/database-baseline') as typeof import('../src/services/database-baseline');
  await runMigrations(pool, MIGRATIONS.filter(step => step.id <= 41), BASELINE);

  const id = () => crypto.randomUUID();
  const [person, support, finance] = [id(), id(), id()];
  await pool.execute("INSERT INTO users (id, email, password_hash) VALUES (?, 'member@example.test', 'x')", [person]);
  await pool.execute("INSERT INTO org_groups (id, name) VALUES (?, 'Support'), (?, 'Finance')", [support, finance]);
  const account = id();
  await pool.execute("INSERT INTO calendar_accounts (id, user_id, provider) VALUES (?, ?, 'local')", [account, person]);
  const list = async (name: string, owner: { user?: string; group?: string }, tasks: boolean) => {
    const calendar = id();
    await pool.execute("INSERT INTO calendar_calendars (id, user_id, account_id, group_id, name, color, auto_todo_enabled) VALUES (?, ?, ?, ?, ?, '#2563eb', ?)",
      [calendar, owner.user ?? null, owner.user ? account : null, owner.group ?? null, name, tasks]);
    return calendar;
  };
  const [rota, lowered, dates, own] = [await list('Rota', { group: support }, true), await list('Lowered', { group: support }, true),
    await list('Dates', { group: support }, false), await list('Own', { user: person }, true)];
  const grants: [string, 'user' | 'group', string, string][] = [
    [rota, 'group', support, 'contribute'], [rota, 'group', finance, 'contribute'], [rota, 'user', person, 'contribute'],
    [lowered, 'group', support, 'read'], [dates, 'group', support, 'contribute'], [own, 'group', support, 'contribute'],
  ];
  for (const [calendar, kind, principal, permission] of grants) {
    await pool.execute("INSERT INTO grants (id, resource_kind, resource_id, principal_kind, principal_id, permission) VALUES (?, 'calendar', ?, ?, ?, ?)", [id(), calendar, kind, principal, permission]);
  }

  const [traveller, broken] = [id(), id()];
  await pool.execute("INSERT INTO users (id, email, password_hash, timezone) VALUES (?, 'traveller@example.test', 'x', 'Asia/Tokyo'), (?, 'broken@example.test', 'x', 'Nowhere/Town')", [traveller, broken]);
  const event = async (owner: string, title: string, allDay: boolean, start = '15:00:00') => pool.execute(`INSERT INTO calendar_events (id, user_id, title, start_time, end_time, all_day, uid, updated_at)
    VALUES (UUID(), ?, ?, ?, ?, ?, UUID(), '2026-01-01 00:00:00')`, [owner, title, `2027-05-09 ${start}`, `2027-05-10 ${start}`, allDay]);
  for (const [owner, title, allDay] of [[traveller, 'All day', true], [traveller, 'Timed', false], [person, 'No zone', true], [broken, 'Unknown zone', true]] as const) await event(owner, title, allDay);
  await event(traveller, 'Made in Berlin', true, '22:00:00');
  await pool.execute("INSERT INTO notification_config (id, public_key, encrypted_private_key, subject) VALUES (1, 'key', 'key', 'mailto:admin@example.test')");

  await runMigrations(pool, MIGRATIONS, BASELINE);
  assert.deepEqual((await pool.query<RowDataPacket[]>('SELECT title, all_day_zone, updated_at FROM calendar_events ORDER BY title'))[0].map(row => [row.title, row.all_day_zone, row.updated_at.getUTCFullYear()]),
    [['All day', 'Asia/Tokyo', 2026], ['Made in Berlin', 'Asia/Tokyo', 2026], ['No zone', null, 2026], ['Timed', null, 2026], ['Unknown zone', null, 2026]]);
  const { allDayDates } = require('../dist/src/services/calendar-ical') as typeof import('../src/services/calendar-ical');
  assert.deepEqual((await pool.query<RowDataPacket[]>("SELECT * FROM calendar_events WHERE title IN ('All day', 'Made in Berlin') ORDER BY title"))[0].map(row => allDayDates(row, row.start_time.getTime(), row.end_time.getTime())),
    [{ start_date: '2027-05-10', end_date: '2027-05-10' }, {}]);
  assert.equal((await pool.query<RowDataPacket[]>('SELECT reminder_revision > scanned_revision AS due FROM notification_config'))[0][0].due, 1);
  const levels = (await pool.query<RowDataPacket[]>('SELECT resource_id, principal_kind, principal_id, permission FROM grants'))[0];
  const level = (calendar: string, kind: string, principal: string) => levels.find(row => row.resource_id === calendar && row.principal_kind === kind && row.principal_id === principal)?.permission;
  assert.deepEqual(grants.map(([calendar, kind, principal]) => level(calendar, kind, principal)), ['edit', 'contribute', 'contribute', 'read', 'contribute', 'contribute']);
});
