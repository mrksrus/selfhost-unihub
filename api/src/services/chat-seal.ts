import crypto from 'node:crypto';
import { badRequest } from '../http/errors';

// Format 2 of what is sealed to a chat key (an archive copy, the device proof,
// an approval's history key, the old history key), the same on the page:
//   2 ‖ X-Wing ciphertext (1,120 bytes) ‖ AES-256-GCM ciphertext ‖ tag (16)
// X-Wing is draft-06 (ML-KEM-768 and X25519); the public key is the ML-KEM key
// (1,184 bytes) ‖ the X25519 key (32). HKDF-SHA-256 over its shared secret,
// without a salt and with the info "unihub chat seal v2 <purpose>" (archive,
// pairing, proof or old key), gives the AES key and nonce: one key per seal.
// The server only seals (the proof): it holds no chat private key.

const XWING_PUBLIC = 1216;
const MLKEM_PUBLIC = 1184;
const LABEL = Buffer.from('\\.//^\\');

/** The X-Wing shared secret from its two halves (draft-06's combiner). */
const xwingSecret = (mlkem: Buffer, x25519: Buffer, ephemeral: Buffer, recipient: Buffer) =>
  crypto.createHash('sha3-256').update(Buffer.concat([mlkem, x25519, ephemeral, recipient, LABEL])).digest();

/** Encapsulates to an X-Wing public key; a key that is not one (a bad ML-KEM key, a low-order X25519 point) is refused with 400 `code`. */
function xwingEncapsulate(publicKey: Buffer, code: string) {
  try {
    if (publicKey.length !== XWING_PUBLIC) throw new Error('length');
    const mlkem = crypto.encapsulate(crypto.createPublicKey({ key: publicKey.subarray(0, MLKEM_PUBLIC), format: 'raw-public', asymmetricKeyType: 'ml-kem-768' }));
    const recipient = publicKey.subarray(MLKEM_PUBLIC);
    const { privateKey, publicKey: ephemeralKey } = crypto.generateKeyPairSync('x25519');
    const ephemeral = ephemeralKey.export({ format: 'raw-public' });
    const x25519 = crypto.diffieHellman({ privateKey, publicKey: crypto.createPublicKey({ key: recipient, format: 'raw-public', asymmetricKeyType: 'x25519' }) });
    return { ciphertext: Buffer.concat([mlkem.ciphertext, ephemeral]), secret: xwingSecret(mlkem.sharedKey, x25519, ephemeral, recipient) };
  } catch {
    throw badRequest(code, 'Invalid chat key');
  }
}

/** Format 2: `plaintext` sealed to the X-Wing key (base64url) for `purpose`, as base64url. */
function seal(publicKey: string, purpose: string, plaintext: Buffer, code: string) {
  const { ciphertext, secret } = xwingEncapsulate(Buffer.from(publicKey, 'base64url'), code);
  const derived = Buffer.from(crypto.hkdfSync('sha256', secret, Buffer.alloc(0), `unihub chat seal v2 ${purpose}`, 44));
  const cipher = crypto.createCipheriv('aes-256-gcm', derived.subarray(0, 32), derived.subarray(32));
  return Buffer.concat([Buffer.of(2), ciphertext, cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]).toString('base64url');
}

/** Whether a base64url value is an X-Wing public key; refuses with 400 `code` one that is the right size but no key. */
function isXWingKey(value: string, code: string) {
  if (Buffer.from(value, 'base64url').length !== XWING_PUBLIC) return false;
  xwingEncapsulate(Buffer.from(value, 'base64url'), code);
  return true;
}

export { XWING_PUBLIC, xwingSecret, xwingEncapsulate, seal, isXWingKey };
