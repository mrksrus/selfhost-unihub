// NTLMv2 sign-in messages ([MS-NLMP]) for Exchange's Windows authentication.
// Node's OpenSSL offers no MD4, which the password's hash needs, so MD4 is
// written here (RFC 1320). NTLMv1 and LM, which need DES, are not spoken.
import crypto from 'node:crypto';

const SIGNATURE = Buffer.from('NTLMSSP\0', 'latin1');
// UNICODE | OEM | REQUEST_TARGET | NTLM | ALWAYS_SIGN | EXTENDED_SESSIONSECURITY
const NEGOTIATE_FLAGS = 0x00088207;
const UNICODE = 0x1;
const AV_TIMESTAMP = 7;

function md4(input: Buffer) {
  const words = new Uint32Array(16);
  const length = input.length;
  const padded = Buffer.alloc((((length + 8) >> 6) + 1) * 64);
  input.copy(padded);
  padded[length] = 0x80;
  padded.writeUInt32LE((length * 8) >>> 0, padded.length - 8);
  padded.writeUInt32LE(Math.floor(length / 0x20000000), padded.length - 4);
  let [a, b, c, d] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  const rotl = (x: number, s: number) => (x << s) | (x >>> (32 - s));
  for (let block = 0; block < padded.length; block += 64) {
    for (let i = 0; i < 16; i += 1) words[i] = padded.readUInt32LE(block + i * 4);
    const [aa, bb, cc, dd] = [a, b, c, d];
    const round = (f: (x: number, y: number, z: number) => number, k: number[], s: number[], add: number) => {
      for (let i = 0; i < 16; i += 1) {
        const shift = s[i % 4];
        const next = rotl((a + f(b, c, d) + words[k[i]] + add) | 0, shift);
        [a, b, c, d] = [d, next, b, c];
      }
    };
    round((x, y, z) => (x & y) | (~x & z), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], [3, 7, 11, 19], 0);
    round((x, y, z) => (x & y) | (x & z) | (y & z), [0, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15], [3, 5, 9, 13], 0x5a827999);
    round((x, y, z) => x ^ y ^ z, [0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15], [3, 9, 11, 15], 0x6ed9eba1);
    [a, b, c, d] = [(a + aa) | 0, (b + bb) | 0, (c + cc) | 0, (d + dd) | 0];
  }
  const out = Buffer.alloc(16);
  [a, b, c, d].forEach((word, i) => out.writeInt32LE(word, i * 4));
  return out;
}

const utf16 = (text: string) => Buffer.from(text, 'utf16le');
const hmac = (key: Buffer, ...parts: Buffer[]) => crypto.createHmac('md5', key).update(Buffer.concat(parts)).digest();

/** The first message: what UniHub can speak. */
function negotiateMessage() {
  const message = Buffer.alloc(32);
  SIGNATURE.copy(message);
  message.writeUInt32LE(1, 8);
  message.writeUInt32LE(NEGOTIATE_FLAGS, 12);
  return message.toString('base64');
}

/** The server's challenge, or null when the text is not one. */
function parseChallenge(base64: string) {
  const message = Buffer.from(base64, 'base64');
  if (message.length < 32 || !message.subarray(0, 8).equals(SIGNATURE) || message.readUInt32LE(8) !== 2) return null;
  const flags = message.readUInt32LE(20);
  let targetInfo = Buffer.alloc(0);
  if (message.length >= 48) {
    const size = message.readUInt16LE(40), offset = message.readUInt32LE(44);
    if (offset + size > message.length) return null;
    targetInfo = Buffer.from(message.subarray(offset, offset + size));
  }
  return { flags, serverChallenge: Buffer.from(message.subarray(24, 32)), targetInfo };
}

// The server's time from its target information, when it sent one.
function avTimestamp(targetInfo: Buffer) {
  for (let at = 0; at + 4 <= targetInfo.length;) {
    const id = targetInfo.readUInt16LE(at), size = targetInfo.readUInt16LE(at + 2);
    if (id === 0) break;
    if (id === AV_TIMESTAMP && size === 8) return Buffer.from(targetInfo.subarray(at + 4, at + 12));
    at += 4 + size;
  }
  return null;
}

/** `DOMAIN\user` gives a domain; `user@domain` is sent whole as the user with no domain. */
function splitLogin(login: string) {
  const slash = login.indexOf('\\');
  return slash > 0 ? { domain: login.slice(0, slash), user: login.slice(slash + 1) } : { domain: '', user: login };
}

/** NTOWFv2, the NTLMv2 answer and the LMv2 answer for one challenge. */
function responses(challenge: NonNullable<ReturnType<typeof parseChallenge>>, login: string, password: string,
  { clientChallenge = crypto.randomBytes(8), time }: { clientChallenge?: Buffer; time?: Buffer } = {}) {
  const { domain, user } = splitLogin(login);
  const ntowf = hmac(md4(utf16(password)), utf16(user.toUpperCase() + domain));
  const serverTime = avTimestamp(challenge.targetInfo);
  let timestamp = time ?? serverTime;
  if (!timestamp) {
    timestamp = Buffer.alloc(8);
    timestamp.writeBigUInt64LE((BigInt(Date.now()) + 11644473600000n) * 10000n);
  }
  const blob = Buffer.concat([Buffer.from([1, 1, 0, 0, 0, 0, 0, 0]), timestamp, clientChallenge, Buffer.alloc(4), challenge.targetInfo, Buffer.alloc(4)]);
  const proof = hmac(ntowf, challenge.serverChallenge, blob);
  // With the server's time stamp, the LMv2 answer is left empty (zeros).
  const lm = serverTime ? Buffer.alloc(24) : Buffer.concat([hmac(ntowf, challenge.serverChallenge, clientChallenge), clientChallenge]);
  return { ntowf, proof, nt: Buffer.concat([proof, blob]), lm, domain, user };
}

/** The third message, answering `challenge` as `login` (see splitLogin). */
function authenticateMessage(challenge: NonNullable<ReturnType<typeof parseChallenge>>, login: string, password: string) {
  const { nt, lm, domain, user } = responses(challenge, login, password);
  const fields = [lm, nt, utf16(domain), utf16(user), Buffer.alloc(0), Buffer.alloc(0)];
  const header = Buffer.alloc(64);
  SIGNATURE.copy(header);
  header.writeUInt32LE(3, 8);
  let offset = header.length;
  fields.forEach((field, i) => {
    header.writeUInt16LE(field.length, 12 + i * 8);
    header.writeUInt16LE(field.length, 14 + i * 8);
    header.writeUInt32LE(offset, 16 + i * 8);
    offset += field.length;
  });
  header.writeUInt32LE((challenge.flags & NEGOTIATE_FLAGS) | UNICODE, 60);
  return Buffer.concat([header, ...fields]).toString('base64');
}

export { md4, negotiateMessage, parseChallenge, responses, authenticateMessage, splitLogin };
