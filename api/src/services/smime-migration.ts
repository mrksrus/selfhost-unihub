import type { PoolConnection, RowDataPacket } from 'mysql2/promise';

// Upgrade step 37: S/MIME. No existing row changes meaning.
// - smime_certificates: a mail account's certificates with their private
//   keys (encrypt() output); removed with the account or the person.
// - smime_peer_certificates: correspondents' certificates collected from
//   mail whose signature was valid, shared by the organisation.
// - emails: the signature and encryption state of a message, and its details.
// DDL commits on its own: each part is checked or harmless to run again.

type Executor = Pick<PoolConnection, 'execute'>;

async function addSmime(connection: Executor) {
  await connection.execute(`CREATE TABLE IF NOT EXISTS smime_certificates (
    id CHAR(36) NOT NULL PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    mail_account_id CHAR(36) NOT NULL,
    fingerprint256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    certificate TEXT NOT NULL,
    chain TEXT NULL,
    encrypted_key TEXT NOT NULL,
    not_before DATETIME NOT NULL,
    not_after DATETIME NOT NULL,
    can_sign TINYINT(1) NOT NULL DEFAULT 0,
    can_encrypt TINYINT(1) NOT NULL DEFAULT 0,
    source VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    installed_by CHAR(36) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_smime_certificates_account (mail_account_id, fingerprint256),
    KEY idx_smime_certificates_user (user_id),
    KEY fk_smime_certificates_installed_by (installed_by),
    CONSTRAINT fk_smime_certificates_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT fk_smime_certificates_account FOREIGN KEY (mail_account_id) REFERENCES mail_accounts (id) ON DELETE CASCADE,
    CONSTRAINT fk_smime_certificates_installed_by FOREIGN KEY (installed_by) REFERENCES users (id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  await connection.execute(`CREATE TABLE IF NOT EXISTS smime_peer_certificates (
    email VARCHAR(255) NOT NULL,
    fingerprint256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    certificate TEXT NOT NULL,
    chain TEXT NULL,
    not_before DATETIME NOT NULL,
    not_after DATETIME NOT NULL,
    first_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (email, fingerprint256)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  const [columns] = await connection.execute<RowDataPacket[]>("SHOW COLUMNS FROM emails WHERE Field = 'smime_signature'");
  if (!columns.length) {
    await connection.execute(`ALTER TABLE emails ADD COLUMN smime_signature VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL,
      ADD COLUMN smime_encryption VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL, ADD COLUMN smime_detail TEXT NULL`);
  }
}

async function verifySmime(connection: Executor) {
  for (const table of ['smime_certificates', 'smime_peer_certificates']) {
    const [found] = await connection.execute<RowDataPacket[]>(`SHOW TABLES LIKE '${table}'`);
    if (!found.length) throw new Error(`${table} is missing`);
  }
  const [columns] = await connection.execute<RowDataPacket[]>("SHOW COLUMNS FROM emails WHERE Field IN ('smime_signature', 'smime_encryption', 'smime_detail')");
  if (columns.length !== 3) throw new Error('emails is not changed for S/MIME');
}

export { addSmime, verifySmime };
