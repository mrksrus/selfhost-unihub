import type { RowDataPacket } from 'mysql2/promise';
import type { ServerMailCertificate, ServerMailFailure, ServerMailResult, ServerMailSecurity, ServerMailSettings } from '../contracts/server-mail';

import nodemailer from 'nodemailer';
import { db } from '../state';
import { log } from '../log';
import { decrypt } from '../security/encryption';
import { consumeAuthAttempt } from '../security/login-limits';
import { inspectMailCertificate, mailTlsOptions } from '../security/mail-certificates';
import { resolveMailConnectionTarget } from '../security/outbound-network';
import { isTlsTrustError } from './mail-host-policy';
import { msg, s, tr, type Lang, type Msg } from '../i18n';
import { userLanguage } from '../i18n/language';

// The mail server UniHub itself sends from: one system_settings entry, the
// password encrypted. Every mail goes through deliver(): stored recipients
// only, the mail-account host and TLS guards, encrypted connections only,
// plain text with fixed wording, and at most 6 mails an hour per recipient.

interface StoredServerMail {
  host: string; port: number; security: ServerMailSecurity; username: string | null; password: string | null;
  from_address: string; from_name: string; public_origin: string; trusted_fingerprint256: string | null;
  changed_at: string; changed_by: string | null; last_failure: ServerMailSettings['last_failure'];
}
interface Mail { subject: string; text: string }

const KEY = 'server_mail';
const TIMEOUT_MS = 15000;
const MESSAGES: Record<ServerMailFailure, string> = {
  not_set_up: s('Server mail is not set up. Save the settings first.'),
  host_blocked: s('The mail server is not allowed.'),
  tls_untrusted: s('The mail server\'s certificate could not be verified. Check it and confirm it if it is the right one.'),
  auth_failed: s('The mail server refused the user name or password.'),
  refused: s('The mail server refused the mail.'),
  unreachable: s('The mail server could not be reached. Check the host, port and security.'),
  limited: s('Too many mails went to this address in the last hour. Try again later.'),
};

async function loadServerMail(): Promise<StoredServerMail | null> {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT setting_value FROM system_settings WHERE setting_key = ?', [KEY]);
  return rows.length ? JSON.parse(String(rows[0].setting_value)) as StoredServerMail : null;
}
async function saveServerMail(settings: StoredServerMail | null) {
  if (!settings) { await db.execute('DELETE FROM system_settings WHERE setting_key = ?', [KEY]); return; }
  await db.execute('INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)',
    [KEY, JSON.stringify(settings)]);
}
// A send's result applies only to the settings it was sent with.
async function markFailure(read: StoredServerMail, failure: StoredServerMail['last_failure']) {
  if (JSON.stringify(read.last_failure) === JSON.stringify(failure)) return;
  await db.execute('UPDATE system_settings SET setting_value = ? WHERE setting_key = ? AND setting_value = ?',
    [JSON.stringify({ ...read, last_failure: failure }), KEY, JSON.stringify(read)]);
}

// The password in clear: '' for a relay without one, null when it cannot be decrypted.
const passwordOf = (settings: StoredServerMail) => settings.password ? decrypt(settings.password) : '';

function publicServerMail(settings: StoredServerMail): ServerMailSettings {
  const { password, changed_by: _by, ...rest } = settings;
  return { ...rest, has_password: !!password, password_unreadable: passwordOf(settings) === null };
}

/** Whether mails can be sent at all (the sign-in page's "Forgot password?"). */
async function serverMailReady() {
  const settings = await loadServerMail();
  return !!settings && passwordOf(settings) !== null;
}

/** Errors carry server text with addresses in it: only a kind and the SMTP code are kept. */
async function classify(error: unknown, settings: StoredServerMail): Promise<Extract<ServerMailResult, { sent: false }>> {
  const failure = error as NodeJS.ErrnoException & { responseCode?: number };
  const fail = (kind: ServerMailFailure, extra: object = {}) => ({ sent: false as const, kind, message: MESSAGES[kind], ...extra });
  if (failure?.code === 'OUTBOUND_HOST_BLOCKED') return { ...fail('host_blocked'), message: failure.message };
  if (failure?.code === 'EAUTH') return fail('auth_failed');
  if (failure?.code === 'CERT_FINGERPRINT_MISMATCH' || isTlsTrustError(failure)) {
    // Port 465 aside, the probe reads an implicit-TLS certificate only as 'imap'.
    const report = await inspectMailCertificate(settings.host, settings.port, settings.security === 'tls' ? 'imap' : 'smtp').catch(() => null);
    const certificate: ServerMailCertificate | undefined = report ? { subject: report.subject, issuer: report.issuer, valid_to: report.valid_to,
      fingerprint256: report.fingerprint256, authorizationError: report.authorizationError } : undefined;
    return fail('tls_untrusted', certificate ? { certificate } : {});
  }
  const code = Number(failure?.responseCode);
  if (code >= 400 && code < 600) return { ...fail('refused', { code }), message: String(msg`The mail server refused the mail. (${code})`) };
  return fail('unreachable');
}

/**
 * Sends one plain-text mail to a stored account address. `compose` writes it
 * from the stored settings, so a mailed link can only carry the stored
 * public address. Never throws for the mail server's sake.
 */
async function deliver(to: string, compose: (settings: StoredServerMail) => Mail): Promise<ServerMailResult> {
  const settings = await loadServerMail();
  const password = settings && passwordOf(settings);
  if (!settings || password === null) return { sent: false, kind: 'not_set_up', message: MESSAGES.not_set_up };
  if (await consumeAuthAttempt('serverMail', to.toLowerCase())) return { sent: false, kind: 'limited', message: MESSAGES.limited };
  const mail = compose(settings);
  try {
    const target = await resolveMailConnectionTarget(settings.host);
    const transport = nodemailer.createTransport({
      host: target.address, port: settings.port, secure: settings.security === 'tls', requireTLS: settings.security === 'starttls',
      ...(settings.username ? { auth: { user: settings.username, pass: password! } } : {}),
      tls: mailTlsOptions(target.hostname, { confirmed: !!settings.trusted_fingerprint256, fingerprint256: settings.trusted_fingerprint256 }),
      connectionTimeout: TIMEOUT_MS, greetingTimeout: TIMEOUT_MS, socketTimeout: TIMEOUT_MS,
    });
    await transport.sendMail({ from: { name: settings.from_name, address: settings.from_address }, to, subject: mail.subject, text: mail.text,
      disableFileAccess: true, disableUrlAccess: true });
    await markFailure(settings, null);
    return { sent: true };
  } catch (error) {
    const result = await classify(error, settings);
    log.warn('server-mail', 'a mail could not be sent', { kind: result.kind });
    await markFailure(settings, { at: new Date().toISOString(), reason: result.kind });
    return result;
  }
}

// In UTC, as the server cannot know the reader's zone; German in its own date format.
const until = (date: Date, lang: Lang) => lang === 'de'
  ? `${new Intl.DateTimeFormat('de-DE', { dateStyle: 'full', timeStyle: 'short', timeZone: 'UTC' }).format(date)} UTC`
  : date.toUTCString().replace('GMT', 'UTC');
// Each mail in the recipient's language (i18n/language.ts userLanguage).
const mail = (lang: Lang, subject: string | Msg, paragraphs: (string | Msg)[]): Mail =>
  ({ subject: tr(lang, subject), text: paragraphs.map(paragraph => tr(lang, paragraph)).join('\n\n') });

function invitationMail(settings: StoredServerMail, lang: Lang, { name, adminName, note, token, expiresAt }:
  { name: string | null; adminName: string; note: string | null; token: string; expiresAt: Date }): Mail {
  return mail(lang, msg`Your UniHub account at ${settings.from_name}`, [
    name ? msg`Hello ${name},` : s('Hello,'),
    msg`${adminName} has set up a UniHub account for you at ${settings.from_name}.`,
    // The administrator's own words as they wrote them: a Msg is never matched against the catalogue's sentences.
    ...(note ? [msg`${note}`] : []),
    msg`Set your password here:\n${`${settings.public_origin}/invite#${token}`}`,
    msg`It works once, until ${until(expiresAt, lang)}.`,
    s('If you did not expect this, ignore this mail.'),
  ]);
}

function resetMail(settings: StoredServerMail, lang: Lang, token: string): Mail {
  return mail(lang, s('Reset your UniHub password'), [
    msg`Someone asked to reset the password of your UniHub account at ${settings.from_name}.`,
    msg`Choose a new password here:\n${`${settings.public_origin}/reset-password#${token}`}`,
    s('It works once, for 60 minutes.'),
    s('If this was not you, ignore this mail: your password stays as it is.'),
  ]);
}

function passwordChangedMail(settings: StoredServerMail, lang: Lang): Mail {
  return mail(lang, s('Your UniHub password was changed'), [
    msg`The password of your UniHub account at ${settings.from_name} was changed through a reset link.`,
    s('If this was not you, tell your administrator.'),
  ]);
}

/** The Server page's test: a fixed text to the administrator's own account address. */
async function sendTestMail(userId: string) {
  const [[own]] = await db.execute<RowDataPacket[]>('SELECT email FROM users WHERE id = ?', [userId]);
  const lang = await userLanguage(userId);
  return deliver(String(own.email), settings => mail(lang, msg`UniHub test mail from ${settings.from_name}`, [s('This is a test mail from UniHub. Server mail works.')]));
}

export type { StoredServerMail };
export { loadServerMail, saveServerMail, publicServerMail, serverMailReady, deliver, invitationMail, resetMail, passwordChangedMail, sendTestMail };
