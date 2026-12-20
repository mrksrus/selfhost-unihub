import crypto from 'crypto';
import { ENCRYPTION_KEY, ENCRYPTION_KEY_PREVIOUS } from '../config';

// Stored secrets (mail and calendar passwords, authenticator keys, ICS
// addresses) are AES-256-GCM with a key derived from ENCRYPTION_KEY:
//   v1:<iv>:<tag>:<ciphertext>   (hex; written since 0.23.0)
//   <iv>:<tag>:<ciphertext>      (earlier releases, read as v1)
// The version names the algorithm and key derivation, so a later format can
// be told apart. Values are read with ENCRYPTION_KEY, then with
// ENCRYPTION_KEY_PREVIOUS, so changing the key does not lose what is stored;
// every write uses ENCRYPTION_KEY. After a restore of an instance backup made
// under other keys, those keys are a ring (instance-backup-key.ts) tried last.
// The instance backup has a key of its own (instance-backup-key.ts) and
// carries these keys inside its encrypted file.
const VERSION = 'v1';

function deriveKey(secret: string | undefined) {
  return crypto.createHash('sha256').update(secret as string).digest();
}

function encrypt(text: string) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(ENCRYPTION_KEY), iv);
  const encrypted = cipher.update(text, 'utf8', 'hex') + cipher.final('hex');
  return `${VERSION}:${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${encrypted}`;
}

function parts(encryptedText: string) {
  const fields = String(encryptedText).split(':');
  if (fields.length === 4 && fields[0] === VERSION) fields.shift();
  return fields.length === 3 ? fields : null;
}

function decryptWith(secret: string | undefined, [ivHex, authTagHex, encrypted]: string[]) {
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(secret), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
    return decipher.update(encrypted, 'hex', 'utf8') + decipher.final('utf8');
  } catch {
    return null;
  }
}

let ring: readonly string[] = [];

/** The earlier installations' ENCRYPTION_KEYs a restore brought; read after this installation's own. */
function useRestoredKeys(keys: readonly string[]) {
  ring = [...keys];
}

/** The stored value in clear, or null when no key opens it. */
function decrypt(encryptedText: string) {
  const fields = parts(encryptedText);
  if (!fields) return null;
  for (const secret of [ENCRYPTION_KEY, ENCRYPTION_KEY_PREVIOUS, ...ring]) {
    if (!secret) continue;
    const clear = decryptWith(secret, fields);
    if (clear !== null) return clear;
  }
  return null;
}

/** Whether the installation's own current key opens a stored value. */
function sealedWithCurrentKey(encryptedText: string) {
  const fields = parts(encryptedText);
  return !!fields && decryptWith(ENCRYPTION_KEY, fields) !== null;
}

/**
 * The key that seals what a page keeps of its last view on one device: per
 * person and device, from ENCRYPTION_KEY, stored nowhere. A changed
 * ENCRYPTION_KEY only makes the kept views unreadable, and they are dropped.
 */
function viewKey(userId: string, deviceId: string) {
  return Buffer.from(crypto.hkdfSync('sha256', String(ENCRYPTION_KEY), Buffer.alloc(0), `unihub view key v1\0${userId}\0${deviceId}`, 32)).toString('base64url');
}

export {
  deriveKey,
  viewKey,
  encrypt,
  decrypt,
  sealedWithCurrentKey,
  useRestoredKeys,
};
