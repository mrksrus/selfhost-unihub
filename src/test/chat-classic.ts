// What Chat sealed before its history keys were X-Wing, to seed old data in
// tests: a P-256 key, format 1 (RFC 8291) sealing to it, and its key backup
// of format 1. The page only opens these (src/lib/chat/seal.ts).
import type { ChatKeyBackup } from '../../api/src/contracts/chat';
import { concat, toBase64Url } from '@/lib/chat/bytes';
import { hkdf, type SealKey } from '@/lib/chat/seal';

const P256 = { name: 'ECDH', namedCurve: 'P-256' } as const;
const text = (value: string) => new TextEncoder().encode(value);

/** A P-256 history key as the page made one: its auth secret is fixed. */
export async function createP256Key(auth = new Uint8Array(16)): Promise<SealKey> {
  const pair = await crypto.subtle.generateKey(P256, true, ['deriveBits']);
  return { privateKey: pair.privateKey, publicKey: new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)), auth };
}

/** Seals `plaintext` to a receiver as one aes128gcm record, from a new sender key unless `from` is given. */
export async function sealP256(to: Pick<SealKey, 'publicKey' | 'auth'>, plaintext: Uint8Array, from?: CryptoKeyPair): Promise<Uint8Array<ArrayBuffer>> {
  const sender = from ?? await crypto.subtle.generateKey(P256, false, ['deriveBits']);
  const senderPublic = new Uint8Array(await crypto.subtle.exportKey('raw', sender.publicKey));
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', to.publicKey, P256, false, []) }, sender.privateKey, 256);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const ikm = await hkdf(to.auth, shared, concat(text('WebPush: info\0'), to.publicKey, senderPublic), 32);
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, text('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const record = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: await hkdf(salt, ikm, text('Content-Encoding: nonce\0'), 12) }, key, concat(plaintext, Uint8Array.of(2))));
  const header = new Uint8Array(21);
  header.set(salt);
  new DataView(header.buffer).setUint32(16, Math.max(4096, record.length));
  header[20] = senderPublic.length;
  return concat(header, senderPublic, record);
}

/** The key backup of format 1: the private half as JWK, wrapped under the passphrase. */
export async function wrapP256(key: SealKey, passphrase: string): Promise<ChatKeyBackup> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const material = await crypto.subtle.importKey('raw', text(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  const wrapping = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 }, material, { name: 'AES-GCM', length: 256 }, false, ['wrapKey']);
  const wrapped = await crypto.subtle.wrapKey('jwk', key.privateKey, wrapping, { name: 'AES-GCM', iv });
  return { format: 1, salt: toBase64Url(salt), rounds: 600_000, wrapped: toBase64Url(concat(iv, new Uint8Array(wrapped))) };
}
