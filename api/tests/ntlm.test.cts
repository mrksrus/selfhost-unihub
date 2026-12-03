const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const ntlm = require('../dist/src/security/ntlm') as typeof import('../src/security/ntlm');

const hex = (value: string) => Buffer.from(value.replace(/\s/g, ''), 'hex');

test('MD4 gives RFC 1320\'s test suite values', () => {
  const suite: [string, string][] = [
    ['', '31d6cfe0d16ae931b73c59d7e0c089c0'],
    ['a', 'bde52cb31de33e46245e05fbdbd6fb24'],
    ['abc', 'a448017aaf21d8525fc10ae87aa6729d'],
    ['message digest', 'd9130a8164549fe818874806e1c7014b'],
    ['abcdefghijklmnopqrstuvwxyz', 'd79e1c308aa5bbcdeea8ed63df412da9'],
    ['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', '043f8582f241db351ce627e153e7f0e4'],
    ['1234567890'.repeat(8), 'e33b4ddc9c38f2199c3e7b164fcc0536'],
  ];
  for (const [input, digest] of suite) assert.equal(ntlm.md4(Buffer.from(input)).toString('hex'), digest, JSON.stringify(input));
});

// [MS-NLMP] 4.2.1 and 4.2.4: user "User", domain "Domain", password
// "Password", server "Server", time 0, client challenge aa…, server challenge 0123456789abcdef.
const example = {
  flags: 0xe28a8233,
  serverChallenge: hex('0123456789abcdef'),
  targetInfo: hex('02000c0044006f006d00610069006e00 01000c005300650072007600650072000000 0000'),
};

test('NTLMv2 gives [MS-NLMP]\'s worked example: NTOWFv2, the NTLMv2 proof and the LMv2 answer', () => {
  const result = ntlm.responses(example, 'Domain\\User', 'Password', { clientChallenge: hex('aaaaaaaaaaaaaaaa'), time: Buffer.alloc(8) });
  assert.equal(result.ntowf.toString('hex'), '0c868a403bfd7a93a3001ef22ef02e3f');
  assert.equal(result.proof.toString('hex'), '68cd0ab851e51c96aabc927bebef6a1c');
  assert.equal(result.lm.toString('hex'), '86c35097ac9cec102554764a57cccc19aaaaaaaaaaaaaaaa');
});

test('the three messages: both name forms, the server\'s time stamp, and only NTLMv2 offered', () => {
  const negotiate = Buffer.from(ntlm.negotiateMessage(), 'base64');
  assert.equal(negotiate.subarray(0, 8).toString('latin1'), 'NTLMSSP\0');
  assert.equal(negotiate.readUInt32LE(8), 1);
  assert.equal(negotiate.readUInt32LE(12) & 0x00080000, 0x00080000, 'extended session security: no NTLMv1');

  const challengeMessage = (targetInfo: Buffer) => {
    const message = Buffer.alloc(48);
    message.write('NTLMSSP\0', 'latin1');
    message.writeUInt32LE(2, 8);
    message.writeUInt32LE(example.flags, 20);
    example.serverChallenge.copy(message, 24);
    message.writeUInt16LE(targetInfo.length, 40);
    message.writeUInt16LE(targetInfo.length, 42);
    message.writeUInt32LE(48, 44);
    return Buffer.concat([message, targetInfo]).toString('base64');
  };
  assert.equal(ntlm.parseChallenge(Buffer.from('not a challenge').toString('base64')), null);
  const parsed = ntlm.parseChallenge(challengeMessage(example.targetInfo))!;
  assert.deepEqual(parsed, example);

  const field = (message: Buffer, index: number) => message.subarray(message.readUInt32LE(16 + index * 8), message.readUInt32LE(16 + index * 8) + message.readUInt16LE(12 + index * 8));
  for (const [login, domain, user] of [['Domain\\User', 'Domain', 'User'], ['user@example.test', '', 'user@example.test']]) {
    const message = Buffer.from(ntlm.authenticateMessage(parsed, login, 'Password'), 'base64');
    assert.equal(message.readUInt32LE(8), 3);
    assert.equal(field(message, 2).toString('utf16le'), domain);
    assert.equal(field(message, 3).toString('utf16le'), user);
    const nt = field(message, 1), blob = nt.subarray(16);
    // The server's check: the proof over its challenge and the answer's own blob.
    const ntowf = ntlm.responses(parsed, login, 'Password').ntowf;
    const crypto = require('node:crypto') as typeof import('node:crypto');
    assert.deepEqual(nt.subarray(0, 16), crypto.createHmac('md5', ntowf).update(Buffer.concat([example.serverChallenge, blob])).digest());
    assert.deepEqual(blob.subarray(28, 28 + example.targetInfo.length), example.targetInfo);
  }

  // A server that sends its time: that time is answered, and the LMv2 answer is zeros.
  const time = hex('0090d336b734c301');
  const withTime = Buffer.concat([hex('07000800'), time, example.targetInfo]);
  const answer = ntlm.responses(ntlm.parseChallenge(challengeMessage(withTime))!, 'Domain\\User', 'Password');
  assert.deepEqual(answer.nt.subarray(24, 32), time);
  assert.deepEqual(answer.lm, Buffer.alloc(24));
});
