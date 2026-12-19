import type { PoolConnection, RowDataPacket } from 'mysql2/promise';

// Upgrade step 40: security and activity logs. No existing row changes:
// devices present at the upgrade count as known (they are the baseline).
// - audit_log: the device, user agent and source of an entry; an index for
//   the list filtered by kind.
// - activity_log: what people changed (ids, never content).
// - security_findings: what the rules flagged and how it was reviewed.
// - sign_in_networks: per person and network (IPv4 /24, IPv6 /64), when it
//   was seen and whether an administrator marked it known.
// - network_labels: named address ranges, Allowed or Flag.
// DDL commits on its own: each part is checked or harmless to run again.

type Executor = Pick<PoolConnection, 'execute'>;
const ASCII = 'CHARACTER SET ascii COLLATE ascii_bin';

async function addSecurityLogs(connection: Executor) {
  const [columns] = await connection.execute<RowDataPacket[]>("SHOW COLUMNS FROM audit_log WHERE Field = 'source'");
  if (!columns.length) {
    await connection.execute(`ALTER TABLE audit_log ADD COLUMN device_id CHAR(36) NULL, ADD COLUMN user_agent VARCHAR(512) NULL,
      ADD COLUMN source VARCHAR(16) ${ASCII} NULL, ADD KEY idx_audit_action (action, created_at)`);
  }
  await connection.execute(`CREATE TABLE IF NOT EXISTS activity_log (
    id CHAR(36) NOT NULL DEFAULT uuid() PRIMARY KEY,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    owner_id CHAR(36) NULL,
    actor_id CHAR(36) NULL,
    source VARCHAR(16) ${ASCII} NOT NULL,
    ip_address VARCHAR(45) NULL,
    device_id CHAR(36) NULL,
    module VARCHAR(16) ${ASCII} NOT NULL,
    action VARCHAR(24) ${ASCII} NOT NULL,
    item_type VARCHAR(24) ${ASCII} NOT NULL,
    item_id VARCHAR(64) NULL,
    item_count INT NOT NULL DEFAULT 1,
    item_ids LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL CHECK (json_valid(item_ids)),
    from_ref VARCHAR(191) NULL,
    to_ref VARCHAR(191) NULL,
    resource_kind VARCHAR(16) ${ASCII} NULL,
    resource_id CHAR(36) NULL,
    request_id VARCHAR(64) NULL,
    details LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL CHECK (json_valid(details)),
    KEY idx_activity_created (created_at, id),
    KEY idx_activity_actor (actor_id, created_at),
    KEY idx_activity_owner (owner_id, created_at),
    KEY idx_activity_resource (resource_kind, resource_id, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  await connection.execute(`CREATE TABLE IF NOT EXISTS security_findings (
    id CHAR(36) NOT NULL PRIMARY KEY,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    rule VARCHAR(32) ${ASCII} NOT NULL,
    dedupe_key VARCHAR(160) ${ASCII} NOT NULL,
    user_id CHAR(36) NULL,
    device_id CHAR(36) NULL,
    network VARCHAR(43) NULL,
    hits INT NOT NULL DEFAULT 1,
    details LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL CHECK (json_valid(details)),
    source VARCHAR(16) ${ASCII} NOT NULL DEFAULT 'rule',
    state VARCHAR(12) ${ASCII} NOT NULL DEFAULT 'open',
    acknowledged_at DATETIME NULL,
    acknowledged_by CHAR(36) NULL,
    reviewed_at DATETIME NULL,
    reviewed_by CHAR(36) NULL,
    UNIQUE KEY uq_security_findings_dedupe (dedupe_key),
    KEY idx_security_findings_state (state, created_at),
    KEY idx_security_findings_user (user_id, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  await connection.execute(`CREATE TABLE IF NOT EXISTS sign_in_networks (
    user_id CHAR(36) NOT NULL,
    network VARCHAR(43) NOT NULL,
    first_seen_at DATETIME NOT NULL,
    last_seen_at DATETIME NOT NULL,
    sign_ins INT NOT NULL DEFAULT 1,
    known TINYINT(1) NOT NULL DEFAULT 0,
    known_by CHAR(36) NULL,
    PRIMARY KEY (user_id, network),
    KEY idx_sign_in_networks_network (network),
    KEY idx_sign_in_networks_seen (last_seen_at),
    CONSTRAINT fk_sign_in_networks_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  await connection.execute(`CREATE TABLE IF NOT EXISTS network_labels (
    name VARCHAR(64) NOT NULL PRIMARY KEY,
    mode VARCHAR(8) ${ASCII} NOT NULL,
    ranges LONGTEXT NOT NULL,
    range_count INT NOT NULL,
    updated_at DATETIME NOT NULL,
    updated_by CHAR(36) NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
}

async function verifySecurityLogs(connection: Executor) {
  for (const table of ['activity_log', 'security_findings', 'sign_in_networks', 'network_labels']) {
    const [found] = await connection.execute<RowDataPacket[]>(`SHOW TABLES LIKE '${table}'`);
    if (!found.length) throw new Error(`${table} is missing`);
  }
  const [columns] = await connection.execute<RowDataPacket[]>("SHOW COLUMNS FROM audit_log WHERE Field IN ('device_id', 'user_agent', 'source')");
  if (columns.length !== 3) throw new Error('audit_log is not changed for security events');
}

export { addSecurityLogs, verifySecurityLogs };
