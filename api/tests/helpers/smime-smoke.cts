import type {} from 'node:module';
// Run locally with Node, or pipe into a built container with UNIHUB_API_ROOT=/app/api.
// The image's openssl command and shell as S/MIME uses them: the self-check
// (a key through the shell's pipe), and a made-up .p12 read with its password
// and refused with a wrong one, in the current and the old format.
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const fs = (require('node:fs') as typeof import('node:fs'));
const os = (require('node:os') as typeof import('node:os'));
const path = (require('node:path') as typeof import('node:path'));
const { execFileSync } = (require('node:child_process') as typeof import('node:child_process'));
const apiRoot = process.env.UNIHUB_API_ROOT || path.resolve(__dirname, '../../dist');
const { opensslStatus } = require(path.join(apiRoot, 'src/security/openssl')) as typeof import('../../src/security/openssl');
const { readP12 } = require(path.join(apiRoot, 'src/services/smime-certificates')) as typeof import('../../src/services/smime-certificates');

async function main() {
  const status = await opensslStatus();
  assert.ok(status.available, 'openssl runs and a key reaches it through the shell pipe');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'unihub-smime-smoke-'));
  try {
    const run = (...args: string[]) => execFileSync('openssl', args, { cwd: directory, stdio: ['ignore', 'pipe', 'pipe'] });
    run('req', '-x509', '-newkey', 'rsa:2048', '-noenc', '-days', '2', '-subj', '/CN=Smoke', '-addext', 'subjectAltName=email:smoke@example.org', '-keyout', 'key.pem', '-out', 'cert.pem');
    for (const legacy of [[], ['-legacy']]) {
      run('pkcs12', '-export', '-inkey', 'key.pem', '-in', 'cert.pem', '-passout', 'pass:smoke', ...legacy, '-out', 'file.p12');
      const file = fs.readFileSync(path.join(directory, 'file.p12'));
      const read = await readP12(file, 'smoke');
      assert.ok(typeof read !== 'string' && read.addresses[0] === 'smoke@example.org', `read ${legacy.join('')}: ${String(read)}`);
      assert.equal(await readP12(file, 'wrong'), 'wrong_password', `a wrong password ${legacy.join('')}`);
    }
    console.log(`${status.version}: a key through the pipe, current and old .p12 files and a wrong password work`);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exit(1); });
