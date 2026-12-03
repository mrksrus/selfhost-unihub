'use strict';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const fs = require('node:fs') as typeof import('node:fs');
const path = require('node:path') as typeof import('node:path');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { smimeIssuer } = require('./helpers/smime-files.cts') as import('./helpers/smime-files.cts').SmimeFilesHelpers;
const { KEY_PATH, opensslStatus, runOpenssl } = require('../dist/src/security/openssl') as typeof import('../src/security/openssl');
const { readP12 } = require('../dist/src/services/smime-certificates') as typeof import('../src/services/smime-certificates');

// The openssl command as S/MIME uses it, with the real tool and made-up files.

test('a .p12 file is read into its certificate and key, or answers one class', async t => {
  assert.match(String((await opensslStatus()).version), /^OpenSSL [3-9]\./, 'the tool runs and a key reaches it through the pipe');
  const issuer = smimeIssuer(t);
  const read = await readP12(issuer.person(['Dana@Example.org', 'd.reed@example.org']), 'secret');
  assert.ok(typeof read !== 'string', String(read));
  assert.deepEqual(read.addresses, ['dana@example.org', 'd.reed@example.org']);
  assert.ok(read.cert.checkPrivateKey(crypto.createPrivateKey(read.keyPem)));
  assert.equal(read.chain.length, 1, 'the CA the file carried is the chain');

  assert.equal(await readP12(issuer.person('dana@example.org'), 'wrong'), 'wrong_password');
  assert.ok(typeof await readP12(issuer.person('dana@example.org', { password: '' }), '') !== 'string', 'an empty password');
  assert.ok(typeof await readP12(issuer.person('dana@example.org', { password: 'Grüße' }), 'Grüße') !== 'string', 'a password with an umlaut');
  // macOS Keychain and older Windows write RC2-40 and 3DES.
  assert.ok(typeof await readP12(issuer.person('dana@example.org', { legacy: true }), 'secret') !== 'string', 'an old file');
  assert.equal(await readP12(issuer.person('dana@example.org', { legacy: true }), 'wrong'), 'wrong_password');
  assert.equal(await readP12(issuer.person('dana@example.org', { noKey: true }), 'secret'), 'no_key');
  assert.equal(await readP12(Buffer.from(issuer.ca), 'secret'), 'not_a_certificate_file');
  assert.equal(await readP12(crypto.randomBytes(3000), 'secret'), 'not_a_certificate_file');
  assert.equal(await readP12(Buffer.alloc(64 * 1024 + 1), 'secret'), 'too_large');
});

// A fake openssl first on PATH records what a call shows to the rest of the system.
function fakeTool(t: import('node:test').TestContext, dir: string) {
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'openssl'), `#!/bin/sh
{ echo "ARGS $*"; env; for arg in "$@"; do [ -f "$arg" ] && { dirname "$arg" > ${dir}/folder; cat "$(dirname "$arg")"/*; }; done; } > ${dir}/seen 2>&1
[ "$1" = hang ] && { sleep 30 & echo $! > ${dir}/pid; wait; }
cat ${KEY_PATH} > ${dir}/key 2>/dev/null
exit 0
`, { mode: 0o755 });
  const path0 = process.env.PATH;
  process.env.PATH = `${bin}:${path0}`;
  t.after(() => { process.env.PATH = path0; });
}

test('a key is on no command line, in no environment and in no file; a timeout leaves nothing behind', async t => {
  const dir = smimeIssuer(t).dir;
  fakeTool(t, dir);
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const key = String(privateKey.export({ type: 'pkcs8', format: 'pem' }));
  const body = key.split('\n')[1];
  const done = await runOpenssl({ args: file => ['cms', '-sign', '-signer', file('cert'), '-inkey', KEY_PATH], files: { cert: 'PUBLIC CERTIFICATE' }, key, input: 'message' });
  assert.equal(done.outcome, 'ok');
  const seen = fs.readFileSync(path.join(dir, 'seen'), 'utf8');
  assert.match(seen, /ARGS cms -sign -signer \S+ -inkey \/dev\/fd\/5/);
  assert.match(seen, /PUBLIC CERTIFICATE/, 'the folder held the certificate');
  assert.ok(!seen.includes(body), 'no key in the arguments, the environment or the folder');
  assert.deepEqual(seen.split('\n').filter(line => /^[A-Z_]+=/.test(line)).map(line => line.split('=')[0]).filter(name => !['PATH', 'PWD', 'SHLVL', '_', 'OLDPWD'].includes(name)), [], 'only PATH is passed on');
  assert.equal(fs.readFileSync(path.join(dir, 'key'), 'utf8'), key, 'the key arrived on the pipe');
  const folder = fs.readFileSync(path.join(dir, 'folder'), 'utf8').trim();
  assert.ok(!fs.existsSync(folder), 'the folder is removed');

  const started = Date.now();
  const hung = await runOpenssl({ args: file => ['hang', file('cert')], files: { cert: 'x' }, key, timeoutMs: 500 });
  assert.deepEqual([hung.outcome, hung.code], ['failed', null]);
  assert.ok(Date.now() - started < 10_000);
  const pid = fs.readFileSync(path.join(dir, 'pid'), 'utf8').trim();
  const state = fs.existsSync(`/proc/${pid}/stat`) ? fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(' ')[2] : 'gone';
  assert.ok(['gone', 'Z'].includes(state), `the tool's own child is killed with it (${state})`);
  assert.ok(!fs.existsSync(fs.readFileSync(path.join(dir, 'folder'), 'utf8').trim()), 'the folder is removed after a timeout');
});
