const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const fs = require('node:fs') as typeof import('node:fs');
const path = require('node:path') as typeof import('node:path');
const { xwingKey } = require('./helpers/chat.cts') as import('./helpers/chat.cts').ChatHelpers;
const { seal, xwingEncapsulate } = require('../dist/src/services/chat-seal') as typeof import('../src/services/chat-seal');

// The server's X-Wing is the one the chat module (crypto/chat-mls) runs: the
// first test vector of draft-connolly-cfrg-xwing-kem-06, the one the module's
// own test opens, gives its secret through the server's combiner; what the
// server seals opens with a key derived as the draft says.
test('format 2 seals with draft-06 X-Wing', () => {
  const vector = xwingKey(Buffer.from('7f9c2ba4e88f827d616045507605853ed73b8093f6efbc88eb1a6eacfa66ef26', 'hex'));
  const ciphertext = Buffer.from(fs.readFileSync(path.join(__dirname, '../../crypto/chat-mls/tests/x-wing-ciphertext.txt'), 'utf8').trim(), 'hex');
  assert.equal(vector.decapsulate(ciphertext).toString('hex'), 'd2df0522128f09dd8e2c92b1e905c793d8f57a54c3da25861f10bf4ca613e384');

  const { ciphertext: encapsulated, secret } = xwingEncapsulate(Buffer.from(vector.publicKey, 'base64url'), 'CODE');
  assert.equal(encapsulated.length, 1120);
  assert.deepEqual(vector.decapsulate(encapsulated), secret);
  const value = Buffer.from('a proof value of forty bytes, synthetic.');
  const sealed = seal(vector.publicKey, 'proof', value, 'CODE');
  assert.deepEqual(vector.open(sealed, 'proof'), value);
  assert.throws(() => vector.open(sealed, 'archive'), 'the purpose is bound');
  assert.throws(() => xwingKey().open(sealed, 'proof'), 'another key');

  // OpenSSL refuses an all-zero X25519 result that the module's x-wing accepts: a 400, not a 500.
  const lowOrder = Buffer.concat([Buffer.from(vector.publicKey, 'base64url').subarray(0, 1184), Buffer.alloc(32)]).toString('base64url');
  assert.throws(() => seal(lowOrder, 'proof', value, 'CHAT_ACCOUNT_INVALID'), (error: { status?: number; code?: string }) => error.status === 400 && error.code === 'CHAT_ACCOUNT_INVALID');
});
