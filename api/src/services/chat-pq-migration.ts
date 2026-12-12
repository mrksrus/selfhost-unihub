import type { PoolConnection, RowDataPacket } from 'mysql2/promise';

// Upgrade step 39: post-quantum chat. Columns only; every existing row keeps
// its meaning and the classical values.
// - chat_accounts: room for an X-Wing history key; while old archive copies
//   remain, the P-256 key and its private half sealed to the new key; when the
//   account took an X-Wing key.
// - chat_archive: a copy's format (1 the old seal, 2 X-Wing, 9 an old copy the
//   old key could not open).
// - chat_devices: room for an X-Wing one-time key of an approval.
// - chat_key_packages, chat_groups: the MLS ciphersuite code (1 or 82).
// - instance_backups: how many old-format copies a run's dump holds (null
//   for runs from before this step).
// The moment this step completed (schema_migrations) starts the 30-day
// window in which classical chat groups are still made.
// DDL commits on its own: each part checks whether an interrupted run made it.

type Executor = Pick<PoolConnection, 'execute'>;

const BLOB = 'CHARACTER SET ascii COLLATE ascii_bin';

async function hasColumn(connection: Executor, table: string, column: string) {
  const [present] = await connection.execute<RowDataPacket[]>(`SHOW COLUMNS FROM \`${table}\` WHERE Field = ?`, [column]);
  return present.length > 0;
}

const ALTERS: readonly [string, string, string][] = [
  ['chat_accounts', 'upgraded_at', `ALTER TABLE chat_accounts MODIFY history_public VARCHAR(2048) ${BLOB} NOT NULL,
    ADD COLUMN history_old_public VARCHAR(128) ${BLOB} NULL, ADD COLUMN history_old_sealed TEXT ${BLOB} NULL, ADD COLUMN upgraded_at DATETIME NULL`],
  ['chat_archive', 'format', 'ALTER TABLE chat_archive ADD COLUMN format TINYINT UNSIGNED NOT NULL DEFAULT 1, ADD KEY idx_chat_archive_format (user_id, format)'],
  ['chat_key_packages', 'suite', 'ALTER TABLE chat_key_packages ADD COLUMN suite TINYINT UNSIGNED NOT NULL DEFAULT 1'],
  ['chat_groups', 'suite', 'ALTER TABLE chat_groups ADD COLUMN suite TINYINT UNSIGNED NOT NULL DEFAULT 1'],
  ['instance_backups', 'legacy_chat_copies', 'ALTER TABLE instance_backups ADD COLUMN legacy_chat_copies INT UNSIGNED NULL'],
];

async function addChatPostQuantum(connection: Executor) {
  for (const [table, column, alter] of ALTERS) if (!await hasColumn(connection, table, column)) await connection.execute(alter);
  await connection.execute(`ALTER TABLE chat_devices MODIFY pair_public VARCHAR(2048) ${BLOB} NULL`);
}

async function verifyChatPostQuantum(connection: Executor) {
  for (const [table, column] of ALTERS) if (!await hasColumn(connection, table, column)) throw new Error(`${table} is not changed for post-quantum chat`);
}

export { addChatPostQuantum, verifyChatPostQuantum };
