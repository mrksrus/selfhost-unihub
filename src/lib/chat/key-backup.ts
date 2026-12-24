// The history key and its backup on the server: the key's secret encrypted
// with AES-GCM under a key from PBKDF2-SHA-256 of the chat passphrase. The
// passphrase never leaves the device. Format 2 holds an X-Wing key's 32-byte
// secret; format 1, only read, a P-256 private key as JWK.
import type { ChatAccount, ChatKeyBackup } from '../../../api/src/contracts/chat';
import { concat, fromBase64Url, toBase64Url } from './bytes';
import { newXWingKey, type Kem, type SealKey, type XWingKey } from './seal';
import { t } from '@/i18n';

const ROUNDS = 600_000;
export const MIN_PASSPHRASE_LENGTH = 12;
// Format 1 copies were sealed with a fixed auth secret: the history key's public half was all a sealing device needed.
const HISTORY_AUTH = new Uint8Array(16);
const P256 = { name: 'ECDH', namedCurve: 'P-256' } as const;

/** The history key: X-Wing, or P-256 before the account's upgrade. */
export type HistoryKey = XWingKey | SealKey;

export class WrongPassphraseError extends Error {
  constructor() {
    super(t('This is not your chat passphrase.'));
    this.name = 'WrongPassphraseError';
  }
}

/** A new history key; archive copies are sealed to its public half. */
export const createHistoryKey = (kem: Kem) => newXWingKey(kem);

async function passphraseKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, rounds: number, usages: KeyUsage[]) {
  // The same passphrase typed on another keyboard may arrive in another Unicode form.
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, material, { name: 'AES-GCM', length: 256 }, false, usages);
}

/** The backup of the history key's secret under a passphrase. */
export async function wrapHistoryKey(key: XWingKey, passphrase: string): Promise<ChatKeyBackup> {
  if ([...passphrase.normalize('NFC')].length < MIN_PASSPHRASE_LENGTH) throw new Error(t('A chat passphrase has at least {minPassphraseLength} characters.', { minPassphraseLength: MIN_PASSPHRASE_LENGTH }));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrapped = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await passphraseKey(passphrase, salt, ROUNDS, ['encrypt']), key.secret);
  return { format: 2, salt: toBase64Url(salt), rounds: ROUNDS, wrapped: toBase64Url(concat(iv, new Uint8Array(wrapped))) };
}

/** The history key of an account, of either format; throws WrongPassphraseError for another passphrase. */
export async function unwrapHistoryKey(kem: Kem, account: ChatAccount, passphrase: string): Promise<HistoryKey> {
  const backup = account.key_backup;
  if ((backup.format !== 1 && backup.format !== 2) || backup.rounds < ROUNDS) throw new Error(t('This key backup has a format this app does not know.'));
  const wrapped = fromBase64Url(backup.wrapped);
  const salt = fromBase64Url(backup.salt);
  const iv = wrapped.slice(0, 12);
  try {
    if (backup.format === 1) {
      return p256KeyOf(account.history_public, await crypto.subtle.unwrapKey('jwk', wrapped.slice(12),
        await passphraseKey(passphrase, salt, backup.rounds, ['unwrapKey']), { name: 'AES-GCM', iv }, P256, true, ['deriveBits']));
    }
    const secret = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await passphraseKey(passphrase, salt, backup.rounds, ['decrypt']), wrapped.slice(12)));
    return xwingKeyOf(kem, account.history_public, secret);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'OperationError') throw new WrongPassphraseError();
    throw error;
  }
}

const notHistoryKey = () => new Error(t('This key does not belong to your chat history key.'));

/** The X-Wing history key from its secret; throws for the secret of another key, which would open nothing the account's devices seal. */
export async function xwingKeyOf(kem: Kem, historyPublic: string, secret: Uint8Array<ArrayBuffer>): Promise<XWingKey> {
  const publicKey = fromBase64Url(historyPublic);
  const { ciphertext, shared } = await kem({ do: 'seal-to', publicKey }) as { ciphertext: Uint8Array; shared: Uint8Array };
  const opened = await kem({ do: 'open', secret, ciphertexts: ciphertext }) as Uint8Array;
  if (opened.length !== shared.length || opened.some((byte, index) => byte !== shared[index])) throw notHistoryKey();
  return { secret, publicKey };
}

/** A P-256 key from its private half (extractable), checked against its public key. */
export async function p256KeyOf(publicB64: string, privateKey: CryptoKey): Promise<SealKey> {
  const { x, y } = await crypto.subtle.exportKey('jwk', privateKey);
  const publicKey = fromBase64Url(publicB64);
  if (toBase64Url(concat(Uint8Array.of(4), fromBase64Url(x!), fromBase64Url(y!))) !== toBase64Url(publicKey)) throw notHistoryKey();
  return { privateKey, publicKey, auth: HISTORY_AUTH };
}

/** What hands a history key over (an approval, the old key at the upgrade): an X-Wing key's secret, a P-256 key as JWK. */
export async function keyBytes(key: HistoryKey): Promise<Uint8Array<ArrayBuffer>> {
  return 'secret' in key ? key.secret : new TextEncoder().encode(JSON.stringify(await crypto.subtle.exportKey('jwk', key.privateKey)));
}

/** The history key from what keyBytes made, as the public key `publicB64` of `format` says. */
export async function keyFromBytes(kem: Kem, format: 1 | 2, publicB64: string, bytes: Uint8Array<ArrayBuffer>): Promise<HistoryKey> {
  if (format === 2) return xwingKeyOf(kem, publicB64, bytes);
  const jwk = JSON.parse(new TextDecoder().decode(bytes)) as JsonWebKey;
  return p256KeyOf(publicB64, await crypto.subtle.importKey('jwk', jwk, P256, true, ['deriveBits']));
}
