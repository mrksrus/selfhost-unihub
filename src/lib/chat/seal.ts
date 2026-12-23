// What Chat seals to a person's or a device's key: archive copies, the
// history key handed to a new device, the old history key, and (opened here)
// the server's proof challenge. Format 2, the same as the server's
// (api/src/services/chat-seal.ts):
//   2 ‖ X-Wing ciphertext (1,120 bytes) ‖ AES-256-GCM ciphertext ‖ tag (16)
// HKDF-SHA-256 over the X-Wing shared secret, without a salt and with the
// info "unihub chat seal v2 <purpose>", gives the AES key and nonce: one key
// per seal. The X-Wing step runs in the MLS module, the rest in WebCrypto.
// Format 1 (RFC 8291 to a P-256 key) is only opened: copies and keys from
// before the history key was X-Wing.
import { concat } from './bytes';
import type { KemCall } from './mls';

/** Runs an X-Wing call: on the device's worker, between its steps, or on the page. */
export type Kem = (call: KemCall) => Promise<unknown>;

/** An X-Wing key: its 32-byte secret and its 1,216-byte public key. */
export interface XWingKey { secret: Uint8Array<ArrayBuffer>; publicKey: Uint8Array<ArrayBuffer> }

/** A P-256 key of format 1, which history keys were before; only opened with. */
export interface SealKey { privateKey: CryptoKey; publicKey: Uint8Array<ArrayBuffer>; auth: Uint8Array<ArrayBuffer> }

export type Purpose = 'archive' | 'pairing' | 'proof' | 'old key';

export const XWING_PUBLIC = 1216;
const CIPHERTEXT = 1120;
const P256 = { name: 'ECDH', namedCurve: 'P-256' } as const;
const text = (value: string) => new TextEncoder().encode(value);

export const isXWing = (key: XWingKey | SealKey): key is XWingKey => 'secret' in key;

/** Format 1 by its shape: a 65-byte P-256 point named at byte 20 and starting at byte 21. Anything else is opened as format 2. */
export const isFormat1 = (sealed: Uint8Array) => sealed[20] === 65 && sealed[21] === 4;

export async function hkdf(salt: Uint8Array<ArrayBuffer>, secret: BufferSource, info: Uint8Array<ArrayBuffer>, length: number) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

async function contentKey(shared: Uint8Array<ArrayBuffer>, purpose: Purpose) {
  // i18n-skip: key labels and format errors, never shown
  const bits = await hkdf(new Uint8Array(0), shared, text(`unihub chat seal v2 ${purpose}`), 44);
  return { key: await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']), iv: bits.slice(32) };
}

/** A new X-Wing key. */
export async function newXWingKey(kem: Kem): Promise<XWingKey> {
  const made = await kem({ do: 'key' }) as { secret: Uint8Array<ArrayBuffer>; public: Uint8Array<ArrayBuffer> };
  return { secret: made.secret, publicKey: made.public };
}

/** `plaintext` sealed in format 2 to an X-Wing public key, for `purpose`. */
export async function sealTo(kem: Kem, publicKey: Uint8Array, purpose: Purpose, plaintext: Uint8Array<ArrayBuffer>) {
  const { ciphertext, shared } = await kem({ do: 'seal-to', publicKey }) as { ciphertext: Uint8Array; shared: Uint8Array<ArrayBuffer> };
  const { key, iv } = await contentKey(shared, purpose);
  return concat(Uint8Array.of(2), ciphertext, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext)));
}

/**
 * Opens format 2 values sealed to `key` for `purpose`, with one X-Wing call
 * for all. A wrong key gives another shared secret, not an error, so the
 * AES-GCM open decides: null for a value it refuses, or one too short to be
 * format 2. Anything else (the module trapped) is thrown.
 */
export async function openAll(kem: Kem, key: XWingKey, purpose: Purpose, sealed: Uint8Array[]): Promise<(Uint8Array<ArrayBuffer> | null)[]> {
  const fits = sealed.map(item => item.length >= 1 + CIPHERTEXT + 16);
  const shared = await kem({ do: 'open', secret: key.secret, ciphertexts: concat(...sealed.filter((_, index) => fits[index]).map(item => item.subarray(1, 1 + CIPHERTEXT))) }) as Uint8Array;
  const at = fits.map((fit, index) => fits.slice(0, index).filter(Boolean).length);
  return Promise.all(sealed.map(async (item, index) => {
    if (!fits[index]) return null;
    const { key: aes, iv } = await contentKey(shared.slice(at[index] * 32, at[index] * 32 + 32), purpose);
    return refused(crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aes, item.slice(1 + CIPHERTEXT)));
  }));
}

/** One format 2 value; throws when the key does not open it. */
export async function openOne(kem: Kem, key: XWingKey, purpose: Purpose, sealed: Uint8Array) {
  const [plain] = await openAll(kem, key, purpose, [sealed]);
  // i18n-skip: key labels and format errors, never shown
  if (!plain) throw new Error('This was not sealed to this key.');
  return plain;
}

/** The AES-GCM open's result; null when it refused the value (another key, or changed). */
async function refused(decrypting: Promise<ArrayBuffer>) {
  try {
    return new Uint8Array(await decrypting);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'OperationError') return null;
    throw error;
  }
}

/**
 * Opens a format 1 value (RFC 8291, aes128gcm, one record) sealed to a P-256
 * key: null when the AES-GCM open refuses it; throws for one that is not of
 * that shape.
 */
export async function openP256(key: SealKey, sealed: Uint8Array): Promise<Uint8Array<ArrayBuffer> | null> {
  // i18n-skip: key labels and format errors, never shown
  if (sealed.length < 21 + 65 + 17 || !isFormat1(sealed)) throw new Error('Not a sealed message.');
  const salt = sealed.slice(0, 16);
  const senderPublic = sealed.slice(21, 86);
  const record = sealed.slice(86);
  // i18n-skip: key labels and format errors, never shown
  if (record.length > new DataView(sealed.buffer, sealed.byteOffset).getUint32(16)) throw new Error('A sealed message has one record.');
  const sender = await crypto.subtle.importKey('raw', senderPublic, P256, false, []);
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: sender }, key.privateKey, 256);
  // i18n-skip: key labels and format errors, never shown
  const ikm = await hkdf(key.auth, shared, concat(text('WebPush: info\0'), key.publicKey, senderPublic), 32);
  // i18n-skip: key labels and format errors, never shown
  const aes = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, text('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['decrypt']);
  // i18n-skip: key labels and format errors, never shown
  const padded = await refused(crypto.subtle.decrypt({ name: 'AES-GCM', iv: await hkdf(salt, ikm, text('Content-Encoding: nonce\0'), 12) }, aes, record));
  if (!padded) return null;
  let end = padded.length - 1;
  while (end >= 0 && padded[end] === 0) end--;
  // i18n-skip: key labels and format errors, never shown
  if (padded[end] !== 2) throw new Error('A sealed message ends with its delimiter.');
  return padded.slice(0, end);
}
