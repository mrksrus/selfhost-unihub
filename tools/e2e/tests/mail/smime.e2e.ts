import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from '@e2e-dev/web';
import type { Screen } from 'e2e';
import { expect } from 'e2e';
import { people, runId, signInPassword, stack } from '../support/env.ts';
import { ok, signIn } from '../support/api.ts';
import { receive } from '../support/mail.ts';
import { onlyOn, openMessage } from '../support/ui.ts';
import { secondBrowser, shows } from '../chat/chat-helpers.ts';

// S/MIME with made-up certificates: a certificate authority of the test's own
// and a .p12 for Alex's and for Blair's mailbox, made with the openssl command
// and removed afterwards. GreenMail is the mail server between the two.

type App = { open: (path?: string) => Promise<unknown> };
type Files = { setInputFiles: (paths: string[]) => Promise<void> };
const CA_PREFIX = 'E2E Signing CA';
const FILE_PASSWORD = 'synthetic-file-password', OTHER_PASSWORD = 'another-file-password';
const mailboxes: string[] = [people.alex.mailbox, people.blair.mailbox];
const folders: string[] = [];
afterEach(async () => { for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function madeUp(id: string) {
  const dir = mkdtempSync(join(tmpdir(), 'unihub-e2e-smime-'));
  folders.push(dir);
  const file = (name: string) => join(dir, name);
  const openssl = (...args: string[]) => execFileSync('openssl', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const issuer = `${CA_PREFIX} ${id}`;
  openssl('req', '-x509', '-newkey', 'rsa:2048', '-noenc', '-days', '30', '-subj', `/CN=${issuer}`, '-keyout', file('ca.key'), '-out', file('ca.pem'),
    '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign');
  const person = (name: string, address: string, password: string) => {
    openssl('req', '-newkey', 'rsa:2048', '-noenc', '-subj', `/CN=${name}`, '-keyout', file(`${name}.key`), '-out', file(`${name}.csr`));
    writeFileSync(file(`${name}.ext`), `subjectAltName=email:${address}\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=emailProtection\n`);
    openssl('x509', '-req', '-in', file(`${name}.csr`), '-CA', file('ca.pem'), '-CAkey', file('ca.key'), '-CAcreateserial', '-days', '20', '-extfile', file(`${name}.ext`), '-out', file(`${name}.pem`));
    openssl('pkcs12', '-export', '-inkey', file(`${name}.key`), '-in', file(`${name}.pem`), '-certfile', file('ca.pem'), '-passout', `pass:${password}`, '-out', file(`${name}-${id}.p12`));
    return file(`${name}-${id}.p12`);
  };
  return { issuer, ca: readFileSync(file('ca.pem'), 'utf8'), alex: person('alex', people.alex.mailbox, FILE_PASSWORD), blair: person('blair', people.blair.mailbox, OTHER_PASSWORD) };
}

/** Removes what earlier runs installed for the two mailboxes and the issuers they trusted. */
async function cleared() {
  const admin = await signIn('admin');
  const state = ok(await admin('GET', '/api/admin/smime'), 'read the certificates');
  for (const certificate of state.certificates) {
    if (mailboxes.includes(certificate.email_address)) ok(await admin('DELETE', `/api/admin/smime/certificates/${certificate.id}`, { current_password: signInPassword }), 'remove a certificate');
  }
  for (const issuer of state.issuers) {
    if (issuer.subject.startsWith(CA_PREFIX)) ok(await admin('DELETE', `/api/admin/smime/issuers/${issuer.fingerprint256}`, { current_password: signInPassword }), 'remove an issuer');
  }
  return admin;
}

async function confirm(screen: Screen, title: string, action: string) {
  const dialog = screen.getByRole('dialog', title);
  await dialog.getByLabel('Your password', { exact: true }).fill(signInPassword);
  await dialog.getByRole('button', action, { exact: true }).tap();
  await expect(dialog).toBeHidden();
}

test('an administrator installs certificates for two people, tries a file with another password again and trusts their issuer', { session: 'admin', timeout: 240_000 }, async ({ app, screen, browser }: { app: App; screen: Screen; browser: unknown }) => {
  await onlyOn(browser, 'desktop');
  await cleared();
  const made = madeUp(runId());
  await app.open('/admin/smime');
  // The candidate's own tool: the image's OpenSSL in CI.
  await expect(screen.getByText(/This server signs and checks with OpenSSL 3\./)).toBeVisible();
  await (browser as { locator: (css: string) => Files }).locator('input[aria-label="Certificate files"]').setInputFiles([made.alex, made.blair]);
  await screen.getByLabel('Password for all files').fill(FILE_PASSWORD);
  await screen.getByRole('button', 'Install…').tap();
  await confirm(screen, 'Install 2 files?', 'Install');
  await expect(screen.getByText(`Installed for ${people.alex.name}, ${people.alex.mailbox}`)).toBeVisible();
  await expect(screen.getByText('Wrong password', { exact: true })).toBeVisible();

  // The file with another password is tried again on its own row.
  await screen.getByLabel(/^Password for blair-/).fill(OTHER_PASSWORD);
  await screen.getByRole('button', 'Try again…').tap();
  await confirm(screen, 'Install 1 file?', 'Install');
  await expect(screen.getByText(`Installed for ${people.blair.name}, ${people.blair.mailbox}`)).toBeVisible();
  await expect(screen.getByText('Wrong password', { exact: true })).toHaveCount(0);

  // The server does not know the made-up issuer until the administrator trusts it.
  await expect(screen.getByText(`Issuer not known: ${made.issuer}`)).toBeVisible();
  await screen.getByRole('button', 'Trust this issuer…').tap();
  await confirm(screen, 'Trust this issuer?', 'Trust issuer');
  await expect(screen.getByText(`Issuer not known: ${made.issuer}`)).toHaveCount(0);
  await expect(screen.getByRole('region', 'Trusted issuers').getByText(made.issuer, { exact: true })).toBeVisible();
});

test('a person whose account got a certificate sends signed mail, and the colleague reads it as signed', { session: 'blair', timeout: 420_000 }, async ({ app, screen, browser }: { app: App; screen: Screen; browser: unknown }) => {
  await onlyOn(browser, 'desktop', 'phone');
  const admin = await cleared();
  const id = runId(), made = madeUp(id), subject = `Signed ${id}`;
  const base64 = (path: string) => readFileSync(path).toString('base64');
  const { results } = ok(await admin('POST', '/api/admin/smime/import', { current_password: signInPassword, password: FILE_PASSWORD, sign_by_default: true,
    files: [{ name: 'alex.p12', data_base64: base64(made.alex) }, { name: 'blair.p12', data_base64: base64(made.blair), password: OTHER_PASSWORD }] }), 'install the certificates');
  expect(results.map((result: { outcome: string }) => result.outcome)).toEqual(['installed', 'installed']);
  ok(await admin('POST', '/api/admin/smime/issuers', { current_password: signInPassword, certificate: made.ca }), 'trust the issuer');

  // Alex writes in a browser of their own: the account signs by default, and the composer says so.
  const alex = await secondBrowser(people.alex as never);
  try {
    const page = alex.page;
    await page.goto(`${stack.url}/mail`);
    await page.getByRole('button', { name: 'Compose', exact: true }).first().click();
    const sender = page.getByRole('combobox', { name: 'From' });
    if (!(await sender.textContent())?.includes(people.alex.mailbox)) {
      await sender.click();
      await page.getByRole('option', { name: people.alex.mailbox }).click();
    }
    await shows(page.getByRole('button', { name: 'Security: this message is signed' }));
    await page.getByLabel('To', { exact: true }).fill(people.blair.mailbox);
    await page.getByLabel('Subject').fill(subject);
    await page.getByRole('textbox', { name: 'Message' }).click();
    await page.keyboard.type('Signed for Blair.');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await page.getByRole('textbox', { name: 'Subject' }).waitFor({ state: 'hidden', timeout: 60_000 });
  } finally {
    await alex.browser.close();
  }

  // On the wire it is a signed message, as every mail program reads it.
  const wire = await receive(people.blair.mailbox, subject);
  expect(wire.contentType).toBe('multipart/signed');
  expect(wire.text).toContain('Signed for Blair.');

  // Blair's reader: the badge, who signed, and no signature file among the attachments.
  await app.open('/mail');
  await openMessage(screen, subject, people.blair.mailbox);
  const badge = screen.getByRole('button', 'Signed', { exact: true, visible: true });
  await badge.tap();
  await expect(screen.getByText(`alex <${people.alex.mailbox}>`, { visible: true })).toBeVisible();
  await expect(screen.getByText(made.issuer, { exact: true, visible: true })).toBeVisible();
  await expect(screen.getByText('smime.p7s')).toHaveCount(0);
});
