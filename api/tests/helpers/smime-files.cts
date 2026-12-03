'use strict';
// Made-up S/MIME certificates for tests, made with the openssl command in a
// folder removed after the test: a CA and .p12 files for people at example.org.
const fs = require('node:fs') as typeof import('node:fs');
const os = require('node:os') as typeof import('node:os');
const path = require('node:path') as typeof import('node:path');
const { execFileSync } = require('node:child_process') as typeof import('node:child_process');

interface PersonOptions { password?: string; days?: number; legacy?: boolean; signOnly?: boolean; noKey?: boolean; name?: string }
interface SmimeIssuer {
  dir: string;
  /** The CA certificate as PEM. */
  ca: string;
  /** A .p12 for these addresses, with the CA inside. */
  person(addresses: string | string[], options?: PersonOptions): Buffer;
}

let made = 0;
function smimeIssuer(t: import('node:test').TestContext, name = 'Example Test CA'): SmimeIssuer {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'unihub-smime-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = (base: string) => path.join(dir, base);
  const openssl = (...args: string[]) => execFileSync('openssl', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  openssl('req', '-x509', '-newkey', 'rsa:2048', '-noenc', '-days', '800', '-subj', `/CN=${name}`, '-keyout', file('ca.key'), '-out', file('ca.pem'),
    '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign');
  return {
    dir,
    ca: fs.readFileSync(file('ca.pem'), 'utf8'),
    // A later file expires later by default, so which of two certificates was issued later never ties.
    person(addresses, { password = 'secret', days = 400 + made, legacy = false, signOnly = false, noKey = false, name: cn = 'Dana Reed' } = {}) {
      const id = `p${++made}`;
      const list = ([] as string[]).concat(addresses);
      openssl('req', '-newkey', 'rsa:2048', '-noenc', '-subj', `/CN=${cn}`, '-keyout', file(`${id}.key`), '-out', file(`${id}.csr`));
      fs.writeFileSync(file(`${id}.ext`), [list.length ? `subjectAltName=${list.map(address => `email:${address}`).join(',')}` : '',
        `keyUsage=${signOnly ? 'digitalSignature' : 'digitalSignature,keyEncipherment'}`, 'extendedKeyUsage=emailProtection', ''].join('\n'));
      // Newer releases refuse a negative -days: an expired certificate comes from `openssl ca` with set dates.
      if (days < 0) {
        fs.writeFileSync(file('index.txt'), '', { flag: 'a' });
        if (!fs.existsSync(file('serial'))) fs.writeFileSync(file('serial'), '1000\n');
        fs.writeFileSync(file('ca.cnf'), `[ca]\ndefault_ca = d\n[d]\ndatabase = ${file('index.txt')}\nnew_certs_dir = ${dir}\nserial = ${file('serial')}\ndefault_md = sha256\npolicy = p\nunique_subject = no\n[p]\ncommonName = supplied\n`);
        openssl('ca', '-batch', '-notext', '-config', file('ca.cnf'), '-cert', file('ca.pem'), '-keyfile', file('ca.key'), '-in', file(`${id}.csr`),
          '-startdate', '20200101000000Z', '-enddate', '20200201000000Z', '-extfile', file(`${id}.ext`), '-out', file(`${id}.pem`));
      } else {
        openssl('x509', '-req', '-in', file(`${id}.csr`), '-CA', file('ca.pem'), '-CAkey', file('ca.key'), '-CAcreateserial',
          '-days', String(days), '-extfile', file(`${id}.ext`), '-out', file(`${id}.pem`));
      }
      openssl('pkcs12', '-export', ...(noKey ? ['-nokeys'] : ['-inkey', file(`${id}.key`)]), '-in', file(`${id}.pem`), '-certfile', file('ca.pem'),
        '-passout', `pass:${password}`, ...(legacy ? ['-legacy'] : []), '-out', file(`${id}.p12`));
      return fs.readFileSync(file(`${id}.p12`));
    },
  };
}

module.exports = { smimeIssuer };
export type SmimeFilesHelpers = { smimeIssuer: typeof smimeIssuer };
