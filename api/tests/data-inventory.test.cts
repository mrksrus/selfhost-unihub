import type { FixtureValue } from './helpers/test-types.cts';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const fs = (require('node:fs') as typeof import('node:fs'));
const path = (require('node:path') as typeof import('node:path'));
const { assertInventoryCoverage, verifyDatabaseInventory } = require('../dist/src/services/data-inventory') as typeof import('../src/services/data-inventory');

// Independent input: actual production DDL declarations, never a snapshot made
// from the policy catalog. MySQL startup tests below cover executed/dynamic DDL.
function sourceColumns(source: FixtureValue) {
  const rows = new Map();
  const add = (table: string, column: string) => rows.set(`${table}.${column}`, { table_name: table, column_name: column });
  source = source.replace(/\\`/g, '`');
  for (const match of source.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?`?(\w+)`? \(([\s\S]*?)\) ENGINE=/g)) {
    for (const column of match[2].matchAll(/(?:^|\n|,)\s*`?([a-z][a-z_0-9]*)`?\s+(?:CHAR|VARCHAR|TEXT|LONGTEXT|MEDIUMTEXT|INT|TINYINT|BIGINT|SMALLINT|BOOLEAN|BOOL|DATETIME|TIMESTAMP|DATE|JSON|ENUM|DECIMAL|DOUBLE|FLOAT)\b/gi)) add(match[1], column[1]);
  }
  // Every column one ALTER adds, also after a MODIFY or another ADD.
  for (const match of source.matchAll(/ALTER TABLE (\w+) ([^`']*)/g)) {
    for (const column of match[2].matchAll(/ADD COLUMN (?:IF NOT EXISTS )?(\w+)/g)) add(match[1], column[1]);
  }
  // Columns a later step drops (step 23: the fixed contact fields).
  for (const match of source.matchAll(/ALTER TABLE (\w+) DROP COLUMN (\w+)/g)) rows.delete(`${match[1]}.${match[2]}`);
  // Grouped additive migration declarations are independently read from real
  // schema source too, never synthesized from the recovery policy under test.
  for (const match of source.matchAll(/await addColumns\(db, '(\w+)', \[([\s\S]*?)\n {2}\]\);/g)) {
    for (const column of match[2].matchAll(/\['([a-z_]+)',/g)) add(match[1], column[1]);
  }
  return [...rows.values()];
}
const serviceSource = (name: FixtureValue) => fs.readFileSync(path.join(__dirname, '../src/services', `${name}.ts`), 'utf8');
function productionColumns() {
  return sourceColumns(['database-baseline', 'database', 'database-migrations', 'contacts-migration', 'devices-migration', 'organisation-migration', 'shared-contacts-migration', 'shared-calendars-migration', 'chat-migration', 'chat-groups-migration', 'chat-device-approval-migration', 'chat-calls-migration', 'team-tasks-migration', 'smime-migration', 'chat-pq-migration', 'security-logs-migration'].map(serviceSource).join('\n'));
}

// Devices (0.29, F5) are installation state: no personal backup carries a
// device, its app lock or the device a session or push channel belongs to,
// so no restore brings a device or its sessions back (an instance restore
// deletes them, instance-backup-mysql-integration).
test('devices, their settings and the device of each session and push channel never travel in a personal backup', () => {
  const { NON_ARCHIVE_POLICIES, TABLE_DECLARATIONS } = require('../dist/src/services/data-inventory') as typeof import('../src/services/data-inventory');
  const { TABLE_POLICIES } = require('../dist/src/services/backup-catalog') as typeof import('../src/services/backup-catalog');
  for (const table of ['devices', 'device_settings']) {
    assert.equal(TABLE_POLICIES[table], undefined, `${table} is in no backup section`);
    assert.equal(NON_ARCHIVE_POLICIES[table].treatment, 'security_only');
    assert.ok(NON_ARCHIVE_POLICIES[table].columns.every(column => NON_ARCHIVE_POLICIES[table].introducedIn?.[column] === 26), `${table} comes with upgrade 26`);
    const { owner, shareable, dataClass, module, restore } = TABLE_DECLARATIONS[table];
    assert.deepEqual({ owner, shareable, dataClass, module }, { owner: 'user', shareable: false, dataClass: 'installation', module: null }, table);
    assert.match(restore, /^Never restored/);
  }
  for (const table of ['sessions', 'push_subscriptions']) {
    assert.equal(TABLE_POLICIES[table], undefined);
    assert.ok(NON_ARCHIVE_POLICIES[table].columns.includes('device_id'), `${table}.device_id is classified`);
    assert.equal(NON_ARCHIVE_POLICIES[table].introducedIn?.device_id, 26);
  }
});

// The organisation (0.30, F3): groups and their members belong to the
// organisation and only the instance backup carries them, with their ids,
// so no personal restore needs to map a group; setup links and attempt
// budgets are installation state no restore brings back. The owner marker
// and a person's two-factor grace stay with the destination identity.
test('groups, memberships, setup links and login attempts never travel in a personal backup', () => {
  const { NON_ARCHIVE_POLICIES, TABLE_DECLARATIONS } = require('../dist/src/services/data-inventory') as typeof import('../src/services/data-inventory');
  const { TABLE_POLICIES } = require('../dist/src/services/backup-catalog') as typeof import('../src/services/backup-catalog');
  const expected = {
    org_groups: { treatment: 'deliberately_excluded', owner: 'organisation', dataClass: 'org' },
    org_group_members: { treatment: 'deliberately_excluded', owner: 'organisation', dataClass: 'org' },
    invites: { treatment: 'security_only', owner: 'user', dataClass: 'installation' },
    login_attempts: { treatment: 'security_only', owner: 'installation', dataClass: 'installation' },
  };
  for (const [table, { treatment, owner, dataClass }] of Object.entries(expected)) {
    assert.equal(TABLE_POLICIES[table], undefined, `${table} is in no backup section`);
    assert.equal(NON_ARCHIVE_POLICIES[table].treatment, treatment, table);
    assert.ok(NON_ARCHIVE_POLICIES[table].columns.every(column => NON_ARCHIVE_POLICIES[table].introducedIn?.[column] === 27), `${table} comes with upgrade 27`);
    assert.deepEqual({ ...TABLE_DECLARATIONS[table], restore: undefined }, { owner, shareable: false, dataClass, module: null, restore: undefined }, table);
  }
  for (const column of ['owner_marker', 'two_factor_required_since']) {
    assert.ok(!TABLE_POLICIES.user.columns.includes(column), `users.${column} is not archived`);
    assert.equal(NON_ARCHIVE_POLICIES.users.introducedIn?.[column], 27);
  }
  assert.equal(NON_ARCHIVE_POLICIES.policy_notices.introducedIn?.rules_hash, 27);
});

// Shared address books (0.31, F4) belong to the organisation: the books,
// their grants and the directory entries are only in the instance backup,
// and so are a book's rows in the contact tables and the bin, whose
// address_book_id no personal archive carries.
test('shared address books, grants, directory entries and a book\'s contact rows never travel in a personal backup', () => {
  const { NON_ARCHIVE_POLICIES, BOOK_ROWS, TABLE_DECLARATIONS } = require('../dist/src/services/data-inventory') as typeof import('../src/services/data-inventory');
  const { TABLE_POLICIES } = require('../dist/src/services/backup-catalog') as typeof import('../src/services/backup-catalog');
  for (const table of ['address_books', 'grants', 'directory_entries']) {
    assert.equal(TABLE_POLICIES[table], undefined, `${table} is in no backup section`);
    assert.equal(NON_ARCHIVE_POLICIES[table].treatment, 'deliberately_excluded', table);
    assert.ok(NON_ARCHIVE_POLICIES[table].columns.every(column => NON_ARCHIVE_POLICIES[table].introducedIn?.[column] === 29), `${table} comes with upgrade 29`);
    assert.deepEqual([TABLE_DECLARATIONS[table].owner, TABLE_DECLARATIONS[table].dataClass], ['organisation', 'org'], table);
  }
  assert.deepEqual([...BOOK_ROWS.tables].sort(), ['bin_items', 'contact_photos', 'contact_properties', 'contact_values', 'contacts']);
  for (const table of BOOK_ROWS.tables) assert.ok(!TABLE_POLICIES[table].columns.includes('address_book_id'), `${table}.address_book_id is not archived`);
});

// Calendars no person owns, who reaches a calendar and each person's view of
// and reminders on one are only in the instance backup; the series of
// repeating events travel with their calendar from data schema 8.
test('organisation calendar rows, calendar shares, views and personal reminders never travel in a personal backup; series do', () => {
  const { NON_ARCHIVE_POLICIES, CALENDAR_ROWS } = require('../dist/src/services/data-inventory') as typeof import('../src/services/data-inventory');
  const { TABLE_POLICIES, SECTION_POLICIES } = require('../dist/src/services/backup-catalog') as typeof import('../src/services/backup-catalog');
  assert.ok(SECTION_POLICIES.calendar.tables.includes('calendar_series'));
  assert.deepEqual([TABLE_POLICIES.calendar_events.introducedIn.series_id, TABLE_POLICIES.calendar_events.introducedIn.recurrence_id, TABLE_POLICIES.bin_items.introducedIn.calendar_id], [30, 30, 30]);
  for (const table of ['calendar_views', 'calendar_reminders']) {
    assert.equal(TABLE_POLICIES[table], undefined, `${table} is in no backup section`);
    assert.ok(NON_ARCHIVE_POLICIES[table].columns.every(column => NON_ARCHIVE_POLICIES[table].introducedIn?.[column] === 30), `${table} comes with upgrade 30`);
  }
  for (const [table, columns] of Object.entries(CALENDAR_ROWS.columns)) {
    for (const column of columns) assert.ok(!TABLE_POLICIES[table].columns.includes(column), `${table}.${column} is not archived`);
  }
});

// Chat (its manifest) has no recovery section: its tables travel only in
// the instance backup, and every new backup says so.
test('chat tables never travel in a personal backup, and a backup says where chats come from', () => {
  const { NON_ARCHIVE_POLICIES, TABLE_DECLARATIONS } = require('../dist/src/services/data-inventory') as typeof import('../src/services/data-inventory');
  const { TABLE_POLICIES } = require('../dist/src/services/backup-catalog') as typeof import('../src/services/backup-catalog');
  const { backupContents } = require('../dist/src/services/backup-classes') as typeof import('../src/services/backup-classes');
  const chat = Object.keys(TABLE_DECLARATIONS).filter(table => TABLE_DECLARATIONS[table].module === 'chat').sort();
  assert.deepEqual(chat, ['chat_accounts', 'chat_archive', 'chat_attachments', 'chat_call_members', 'chat_call_signals', 'chat_calls', 'chat_conversations', 'chat_devices', 'chat_group_devices', 'chat_groups', 'chat_key_packages', 'chat_members', 'chat_messages']);
  const later: Record<string, number> = { 'chat_conversations.name': 32, 'chat_conversations.retention_days': 32, 'chat_conversations.retention_from': 32, 'chat_members.notify': 32,
    ...Object.fromEntries(['approved_at', 'pair_public', 'pair_sealed', 'pair_requested_at'].map(column => [`chat_devices.${column}`, 33])),
    ...Object.fromEntries(['chat_accounts.history_old_public', 'chat_accounts.history_old_sealed', 'chat_accounts.upgraded_at', 'chat_archive.format', 'chat_key_packages.suite',
      'chat_groups.suite'].map(column => [column, 39])) };
  for (const table of chat) {
    assert.equal(TABLE_POLICIES[table], undefined, `${table} is in no backup section`);
    for (const column of NON_ARCHIVE_POLICIES[table].columns) {
      assert.equal(NON_ARCHIVE_POLICIES[table].introducedIn?.[column], later[`${table}.${column}`] ?? (table === 'chat_attachments' ? 32 : table === 'chat_call_members' ? 35 : table.startsWith('chat_call') ? 34 : 31), `${table}.${column}`);
    }
  }
  assert.deepEqual(chat.filter(table => TABLE_DECLARATIONS[table].dataClass === 'ciphertext'), ['chat_accounts', 'chat_archive', 'chat_attachments', 'chat_messages']);
  assert.ok(backupContents(['settings'], {}).notes.includes('Chats are not in this backup. They are restored with your chat passphrase.'));
});

test('the instance backup cuts by row exactly the tables the inventory declares as kept mail', () => {
  const { TABLE_DECLARATIONS } = require('../dist/src/services/data-inventory') as typeof import('../src/services/data-inventory');
  const { KEPT_MAIL_TABLES } = require('../dist/src/services/instance-backup-scope') as typeof import('../src/services/instance-backup-scope');
  const declared = Object.entries(TABLE_DECLARATIONS).filter(([, declaration]) => declaration.instanceBackup === 'kept-mail').map(([table]) => table);
  assert.deepEqual(declared.sort(), [...KEPT_MAIL_TABLES].sort());
});

test('every runtime schema table and field has an explicit recovery policy', () => {
  const columns = productionColumns();
  assert.ok(columns.length > 400, 'The DDL reader must inspect the full production schema');
  assertInventoryCoverage(columns);
});

// The baseline stands for steps 1 to 11: with the runner's own history table
// it must create exactly what the inventory requires through step 11, and
// nothing a later step adds.
test('the 0.16.0 baseline creates the fields declared through migration 11', () => {
  const baseline = sourceColumns(['database-baseline', 'database-migrations'].map(serviceSource).join('\n'));
  assert.ok(baseline.length > 400, 'The DDL reader must inspect the whole baseline');
  assert.doesNotThrow(() => assertInventoryCoverage(baseline, { throughMigration: 11 }));
  assert.throws(() => assertInventoryCoverage(baseline, { throughMigration: 12 }), /Missing declared field calendar_accounts.mail_account_id/);
  assert.throws(() => assertInventoryCoverage(baseline, { throughMigration: 15 }), /Missing declared field notification_config.public_key/);
  assert.ok(!baseline.some(row => row.table_name === 'notes'), 'Notes tables were removed in step 11');
  assert.throws(() => assertInventoryCoverage([...baseline, { table_name: 'notes', column_name: 'title' }], { throughMigration: 11 }),
    /Removed field still present notes.title/);
});

test('new tables and columns fail coverage until classified', () => {
  const columns = productionColumns();
  assert.throws(() => assertInventoryCoverage([...columns, ...sourceColumns('CREATE TABLE IF NOT EXISTS journal (id CHAR(36), content TEXT) ENGINE=InnoDB')]), /Unclassified field journal.content/);
  assert.throws(() => assertInventoryCoverage([...columns, ...sourceColumns('ALTER TABLE emails ADD COLUMN local_annotation TEXT')]), /Unclassified field emails.local_annotation/);
  assert.throws(() => assertInventoryCoverage(columns.filter(row => row.table_name !== 'tetris_scores')), /Missing declared field tetris_scores.score/);
});

test('generated fresh-install schema is fully classified', () => {
  const schema: FixtureValue = fs.readFileSync(path.join(__dirname, '../../docker/mariadb/schema.sql'), 'utf8');
  const columns = sourceColumns(schema);
  assert.equal(columns.length, schema.match(/^ {2}`[a-z]/gm).length, 'The DDL reader must parse every generated column');
  assertInventoryCoverage(columns);
});

test('database verifier reads information_schema rather than assuming the catalog is the schema', async () => {
  let sql: FixtureValue;
  await assert.rejects(verifyDatabaseInventory({ async execute(query: string) { sql = query; return [[{ table_name: 'emails', column_name: 'surprise' }]]; } } as FixtureValue), /Unclassified field emails.surprise/);
  assert.match((sql as string), /FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE\(\)/);
});
