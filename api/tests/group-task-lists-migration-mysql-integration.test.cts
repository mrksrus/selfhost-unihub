import type { RowDataPacket } from 'mysql2/promise';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;

// Upgrade 42 on a 0.42.0 database: the group's own share on its ToDo list,
// still at the old default contribute, becomes edit. A level its managers
// chose, a group calendar without tasks, people, other groups and a group's
// share on a person's list stay as they are.
test('upgrade 42 lets the whole group edit its ToDo list once, and changes nothing else', { skip: !process.env.MYSQL_TEST_HOST, timeout: 300000 }, async t => {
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

  await runMigrations(pool, MIGRATIONS, BASELINE);
  const levels = (await pool.query<RowDataPacket[]>('SELECT resource_id, principal_kind, principal_id, permission FROM grants'))[0];
  const level = (calendar: string, kind: string, principal: string) => levels.find(row => row.resource_id === calendar && row.principal_kind === kind && row.principal_id === principal)?.permission;
  assert.deepEqual(grants.map(([calendar, kind, principal]) => level(calendar, kind, principal)), ['edit', 'contribute', 'contribute', 'read', 'contribute', 'contribute']);
});
