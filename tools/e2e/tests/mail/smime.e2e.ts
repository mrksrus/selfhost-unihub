import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from '@e2e-dev/web';
import type { Screen } from 'e2e';
import { expect } from 'e2e';
import { outside, people, runId, signInPassword, stack } from '../support/env.ts';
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
// Nothing of a test stays for the next one: no certificate, no issuer, no listed mail server.
afterEach(async () => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
  await cleared([]);
});

function madeUp(id: string, blairPassword = OTHER_PASSWORD) {
  const dir = mkdtempSync(join(tmpdir(), 'unihub-e2e-smime-'));
  folders.push(dir);
  const file = (name: string) => join(dir, name);
  const openssl = (...args: string[]) => execFileSync('openssl', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const issuer = `${CA_PREFIX} ${id}`;
  openssl('req', '-x509', '-newkey', 'rsa:2048', '-noenc', '-days', '30', '-subj', `/CN=${issuer}`, '-keyout', file('ca.key'), '-out', file('ca.pem'),
    '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign');
  const person = (name: string, address: string, password: string, days = '20') => {
    openssl('req', '-newkey', 'rsa:2048', '-noenc', '-subj', `/CN=${name}`, '-keyout', file(`${name}.key`), '-out', file(`${name}.csr`));
    writeFileSync(file(`${name}.ext`), `subjectAltName=email:${address}\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=emailProtection\n`);
    openssl('x509', '-req', '-in', file(`${name}.csr`), '-CA', file('ca.pem'), '-CAkey', file('ca.key'), '-CAcreateserial', '-days', days, '-extfile', file(`${name}.ext`), '-out', file(`${name}.pem`));
    openssl('pkcs12', '-export', '-inkey', file(`${name}.key`), '-in', file(`${name}.pem`), '-certfile', file('ca.pem'), '-passout', `pass:${password}`, '-out', file(`${name}-${id}.p12`));
    return file(`${name}-${id}.p12`);
  };
  return { issuer, ca: readFileSync(file('ca.pem'), 'utf8'), alex: person('alex', people.alex.mailbox, FILE_PASSWORD), blair: person('blair', people.blair.mailbox, blairPassword),
    // Alex's next certificate: issued after the first one, and valid for longer.
    renewed: () => person('alex-renewed', people.alex.mailbox, FILE_PASSWORD, '25') };
}

/**
 * Removes the certificates of the two mailboxes and the issuers a test trusted, and lists `servers` as the
 * organisation's mail servers. A certificate installs by itself only on an account that has signed in to
 * its mail server: both mailboxes have, before a test starts.
 */
async function cleared(servers = [stack.providerHost]) {
  const admin = await signIn('admin');
  const state = ok(await admin('GET', '/api/admin/smime'), 'read the certificates');
  const ids = state.certificates.filter((certificate: { email_address: string }) => mailboxes.includes(certificate.email_address)).map((certificate: { id: string }) => certificate.id);
  if (ids.length) ok(await admin('DELETE', '/api/admin/smime/certificates', { current_password: signInPassword, ids }), 'remove the certificates');
  for (const issuer of state.issuers) {
    if (issuer.subject.startsWith(CA_PREFIX)) ok(await admin('DELETE', `/api/admin/smime/issuers/${issuer.fingerprint256}`, { current_password: signInPassword }), 'remove an issuer');
  }
  ok(await admin('PUT', '/api/admin/smime/mail-servers', { current_password: signInPassword, mail_servers: servers }), 'list the mail servers');
  for (const person of ['alex', 'blair'] as const) {
    const api = await signIn(person);
    await expect.poll(async () => {
      const account = ok(await api('GET', '/api/mail/accounts'), 'read the mail accounts').accounts.find((entry: { email_address: string }) => entry.email_address === people[person].mailbox);
      if (!account.last_synced_at) await api('POST', '/api/mail/sync/background', { account_id: account.id });
      return !!account.last_synced_at;
    }, { timeout: 120_000 }).toBe(true);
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

test('an administrator confirms accounts in bulk, lists the mail server, renews a certificate and removes the replaced one', { session: 'admin', timeout: 300_000 }, async ({ app, screen, browser }: { app: App; screen: Screen; browser: unknown }) => {
  await onlyOn(browser, 'desktop');
  // No mail server is listed yet: every certificate waits for the administrator.
  await cleared([]);
  const made = madeUp(runId(), FILE_PASSWORD);
  const files = (browser as { locator: (css: string) => Files }).locator('input[aria-label="Certificate files"]');
  const alex = `${people.alex.name}, ${people.alex.mailbox}`, blair = `${people.blair.name}, ${people.blair.mailbox}`;
  await app.open('/admin/smime');
  await files.setInputFiles([made.alex, made.blair]);
  await screen.getByLabel('Password for all files').fill(FILE_PASSWORD);
  await screen.getByRole('button', 'Install…').tap();
  await confirm(screen, 'Install 2 files?', 'Install');
  await expect(screen.getByText(`Address not confirmed for ${alex}: it waits for you below`)).toBeVisible();

  // Both files' accounts are in one list: all chosen, one taken out again, one password for the rest.
  const waiting = screen.getByRole('region', 'Address not confirmed');
  await expect(waiting.getByText('Not one of your mail servers')).toHaveCount(2);
  await waiting.getByRole('checkbox', 'Select all').tap();
  await expect(waiting.getByText('2 of 2 selected')).toBeVisible();
  await waiting.getByRole('checkbox', { name: blair, exact: false }).tap();
  await expect(waiting.getByText('1 of 2 selected')).toBeVisible();
  await waiting.getByRole('button', 'Install for selected…').tap();
  await confirm(screen, 'Install for 1 account?', 'Install');
  await expect(waiting.getByText('Installed', { exact: true })).toBeVisible();
  await expect(screen.getByText(`Installed for ${alex}`)).toBeVisible();
  await expect(waiting.getByRole('checkbox', { name: blair, exact: false })).not.toBeChecked();
  await expect(waiting.getByText('0 of 1 selected')).toBeVisible();

  // With the organisation's mail server listed, the next import installs by itself: Alex's newer certificate replaces the first.
  await screen.getByLabel('Host names, one per line').fill(stack.providerHost);
  await screen.getByRole('button', 'Save…').tap();
  await confirm(screen, 'Save the mail servers?', 'Save');
  await files.setInputFiles([made.renewed(), made.blair]);
  await screen.getByLabel('Password for all files').fill(FILE_PASSWORD);
  await screen.getByRole('button', 'Install…').tap();
  await confirm(screen, 'Install 2 files?', 'Install');
  await expect(screen.getByText(`Renewed for ${alex}: the older certificate is now marked Replaced`)).toBeVisible();
  await expect(screen.getByText(`Installed for ${blair}`)).toBeVisible();

  // The replaced certificate alone is chosen through its filter and removed; the newer one keeps signing.
  const installed = screen.getByRole('region', 'Installed certificates');
  await installed.getByRole('button', 'Replaced (1)').tap();
  await installed.getByRole('checkbox', 'Select all').tap();
  await expect(installed.getByText('1 of 1 selected')).toBeVisible();
  await installed.getByRole('button', 'Remove selected…').tap();
  await confirm(screen, 'Remove 1 certificate?', 'Remove certificate');
  await expect(installed.getByText('Removed 1 certificate.')).toBeVisible();
  await expect(installed.getByText('No certificate matches.')).toBeVisible();
  await installed.getByRole('button', 'Replaced (0)').tap();
  await expect(installed.getByRole('checkbox', { name: alex, exact: false })).toHaveCount(1);
  await expect(installed.getByRole('checkbox', { name: blair, exact: false })).toHaveCount(1);
});

/** Alex's and Blair's mailboxes with a made-up certificate each, sign by default, and their issuer trusted. */
async function certified() {
  const admin = await cleared();
  const id = runId(), made = madeUp(id);
  const base64 = (path: string) => readFileSync(path).toString('base64');
  const { results } = ok(await admin('POST', '/api/admin/smime/import', { current_password: signInPassword, password: FILE_PASSWORD, sign_by_default: true,
    files: [{ name: 'alex.p12', data_base64: base64(made.alex) }, { name: 'blair.p12', data_base64: base64(made.blair), password: OTHER_PASSWORD }] }), 'install the certificates');
  expect(results.map((result: { outcome: string }) => result.outcome)).toEqual(['installed', 'installed']);
  ok(await admin('POST', '/api/admin/smime/issuers', { current_password: signInPassword, certificate: made.ca }), 'trust the issuer');
  return { id, made };
}

/** A new message from Alex's mailbox in Alex's own browser, signed by default, written and not yet sent. */
async function write(page: Awaited<ReturnType<typeof secondBrowser>>['page'], to: string, subject: string, text: string) {
  await page.getByRole('button', { name: 'Compose', exact: true }).first().click();
  const sender = page.getByRole('combobox', { name: 'From' });
  if (!(await sender.textContent())?.includes(people.alex.mailbox)) {
    await sender.click();
    await page.getByRole('option', { name: people.alex.mailbox }).click();
  }
  await shows(page.getByRole('button', { name: 'Security: this message is signed' }));
  await page.getByLabel('To', { exact: true }).fill(to);
  await page.getByLabel('Subject').fill(subject);
  await page.getByRole('textbox', { name: 'Message' }).click();
  await page.keyboard.type(text);
}

test('a person whose account got a certificate sends signed mail, and the colleague reads it as signed', { session: 'blair', timeout: 420_000 }, async ({ app, screen, browser }: { app: App; screen: Screen; browser: unknown }) => {
  await onlyOn(browser, 'desktop', 'phone');
  const { id, made } = await certified();
  const subject = `Signed ${id}`;

  // Alex writes in a browser of their own: the account signs by default, and the composer says so.
  const alex = await secondBrowser(people.alex as never);
  try {
    const page = alex.page;
    await page.goto(`${stack.url}/mail`);
    await write(page, people.blair.mailbox, subject, 'Signed for Blair.');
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

test('two people with certificates send encrypted mail: the provider cannot read it, the colleague can, and a reply starts encrypted', { session: 'blair', timeout: 480_000 }, async ({ app, screen, browser }: { app: App; screen: Screen; browser: unknown }) => {
  await onlyOn(browser, 'desktop', 'phone');
  const { id } = await certified();
  const sealed = `Sealed ${id}`, open = `Not for everyone ${id}`;

  const alex = await secondBrowser(people.alex as never);
  try {
    const page = alex.page;
    const encrypt = async () => {
      await page.getByRole('button', { name: 'Security: this message is signed' }).click();
      await page.getByRole('switch', { name: 'Encrypt this message' }).click();
      await page.keyboard.press('Escape');
      await page.getByRole('switch', { name: 'Encrypt this message' }).waitFor({ state: 'hidden' });
    };
    const sent = () => page.getByRole('textbox', { name: 'Subject' }).waitFor({ state: 'hidden', timeout: 60_000 });
    await page.goto(`${stack.url}/mail`);

    // A correspondent outside has no certificate here: the send is refused, names them, and goes out signed when Alex says so.
    await write(page, `${people.blair.mailbox}, ${outside.sam}`, open, 'Readable for both.');
    await encrypt();
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await shows(page.getByText(`No certificate to encrypt to for ${outside.sam}.`).first());
    // The refusal's own action, not the same one in the Security button.
    await page.getByRole('status').filter({ hasText: 'Not sent: it cannot be encrypted for everyone' }).getByRole('button', { name: 'Send signed, not encrypted' }).click();
    await sent();

    await write(page, people.blair.mailbox, sealed, 'Sealed for Blair.');
    await encrypt();
    await shows(page.getByRole('button', { name: 'Security: this message is signed and encrypted' }));
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await sent();
  } finally {
    await alex.browser.close();
  }

  // What the provider holds: the first message signed and readable, the second with no word of its text.
  const readable = await receive(people.blair.mailbox, open);
  expect(readable.contentType).toBe('multipart/signed');
  expect(readable.text).toContain('Readable for both.');
  const wire = await receive(people.blair.mailbox, sealed);
  expect(wire.contentType).toMatch(/^application\/(x-)?pkcs7-mime$/);
  expect(wire.raw).not.toContain('Sealed for Blair.');
  expect(wire.text ?? '').not.toContain('Sealed');

  // Blair's reader opens it: the lock beside the signature, the text, and a reply that starts encrypted.
  await app.open('/mail');
  await openMessage(screen, sealed, people.blair.mailbox);
  await expect(screen.getByText('Encrypted', { exact: true, visible: true })).toBeVisible();
  await expect(screen.getByRole('button', 'Signed', { exact: true, visible: true })).toBeVisible();
  await expect(screen.getByText('Sealed for Blair.', { visible: true }).first()).toBeVisible();
  await screen.getByRole('button', 'Reply', { visible: true }).first().tap();
  await expect(screen.getByRole('button', 'Security: this message is signed and encrypted', { visible: true })).toBeVisible();
});
