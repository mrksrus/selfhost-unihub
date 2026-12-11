// Chat's history keys as a test opens what is sealed to them, in Node's own
// crypto: an X-Wing key (draft-06) from its 32-byte secret, format 2 of
// src/lib/chat/seal.ts, and the key backup of format 2 under the passphrase.
// Synthetic accounts and archive copies of that format.
import crypto from 'node:crypto';

const LABEL = Buffer.from('\\.//^\\');
const random = length => crypto.randomBytes(length).toString('base64url');

/** An X-Wing key from its secret: its public key (base64url) and `open` for format 2 values sealed to it. */
export function xwingKey(secret = crypto.randomBytes(32)) {
  const expanded = crypto.createHash('shake256', { outputLength: 96 }).update(secret).digest();
  const mlkem = crypto.createPrivateKey({ key: expanded.subarray(0, 64), format: 'raw-seed', asymmetricKeyType: 'ml-kem-768' });
  const x25519 = crypto.createPrivateKey({ key: expanded.subarray(64), format: 'raw-private', asymmetricKeyType: 'x25519' });
  const recipient = crypto.createPublicKey(x25519).export({ format: 'raw-public' });
  const decapsulate = ciphertext => {
    const ephemeral = ciphertext.subarray(1088);
    const shared = crypto.diffieHellman({ privateKey: x25519, publicKey: crypto.createPublicKey({ key: ephemeral, format: 'raw-public', asymmetricKeyType: 'x25519' }) });
    return crypto.createHash('sha3-256').update(Buffer.concat([crypto.decapsulate(mlkem, ciphertext.subarray(0, 1088)), shared, ephemeral, recipient, LABEL])).digest();
  };
  /** A format 2 value sealed to this key for `purpose`, opened; throws for another key or a changed value. */
  const open = (sealed, purpose) => {
    const data = Buffer.from(sealed, 'base64url');
    const derived = Buffer.from(crypto.hkdfSync('sha256', decapsulate(data.subarray(1, 1121)), Buffer.alloc(0), `unihub chat seal v2 ${purpose}`, 44));
    const decipher = crypto.createDecipheriv('aes-256-gcm', derived.subarray(0, 32), derived.subarray(32));
    decipher.setAuthTag(data.subarray(data.length - 16));
    return Buffer.concat([decipher.update(data.subarray(1121, data.length - 16)), decipher.final()]);
  };
  const publicKey = Buffer.concat([crypto.createPublicKey(mlkem).export({ format: 'raw-public' }), recipient]).toString('base64url');
  return { secret, publicKey, open };
}

/** What a key backup holds, opened with the passphrase: the X-Wing secret (format 2) or the P-256 key's JWK text (format 1). */
export function unwrapBackup(backup, passphrase) {
  const wrapped = Buffer.from(backup.wrapped, 'base64url');
  const key = crypto.pbkdf2Sync(passphrase.normalize('NFC'), Buffer.from(backup.salt, 'base64url'), backup.rounds, 32, 'sha256');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, wrapped.subarray(0, 12));
  decipher.setAuthTag(wrapped.subarray(wrapped.length - 16));
  return Buffer.concat([decipher.update(wrapped.subarray(12, wrapped.length - 16)), decipher.final()]);
}

/** The page's challenge opened with the account's X-Wing history key, as a device that knows the passphrase opens it: the proof's value. */
export const proofValue = (account, passphrase, sealed) => xwingKey(unwrapBackup(account.key_backup, passphrase)).open(sealed, 'proof').toString('base64url');

/**
 * A first chat passphrase for a synthetic X-Wing history key (nothing opens
 * its backup), as the body of POST /api/chat/account: setting Chat up joins
 * the chat device of the session that sends it.
 */
export const chatAccount = () => ({ history_public: xwingKey().publicKey, key_backup: { format: 2, salt: random(16), rounds: 600000, wrapped: random(48) } });

/** A synthetic archive copy of format 2: its first byte 2, and not a P-256 key's mark at bytes 20 and 21. */
export const archiveCopy = () => Buffer.concat([Buffer.of(2), crypto.randomBytes(19), Buffer.of(0), crypto.randomBytes(1280)]).toString('base64url');
