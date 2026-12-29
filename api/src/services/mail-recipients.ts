import addressparser from 'nodemailer/lib/addressparser';
import { rawHeader, readRawHeaders } from './mail-threading';

/** 'Jane Doe <jane@example.com>'; a name with anything beyond letters, digits, spaces and apostrophes is quoted. */
function formatRecipient({ name, address }: { name: string; address: string }): string {
  if (!address) return name.trim();
  if (!name) return address;
  const quoted = /^[\w ']*$/.test(name) ? name : `"${name.replace(/(["\\])/g, '\\$1')}"`;
  return `${quoted} <${address}>`;
}

/**
 * '"Doe, Jane" <jane@example.com>, Team: b@example.com;' (or a list of such entries)
 * -> ['"Doe, Jane" <jane@example.com>', 'b@example.com']. Uses nodemailer's own parser, so
 * each entry is one recipient exactly as SMTP will address it, display name included.
 * A name typed without an address is kept as typed, so an unfinished draft recipient is not lost.
 */
function normalizeRecipients(value: unknown): string[] {
  const parts = Array.isArray(value) ? value.map(String) : [String(value || '')];
  return parts.flatMap(part => addressparser(part, { flatten: true })).map(formatRecipient).filter(Boolean);
}

/** A stored to/cc/bcc JSON column (MariaDB returns it as text) -> string[]. */
function parseStoredRecipients(value: unknown): string[] {
  const parsed = typeof value === 'string' ? JSON.parse(value || '[]') : value;
  return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
}

/** The usable addresses of one recipient header of a raw header block, names kept: lower-cased address -> recipient field entry. */
async function headerRecipients(headers: string, name: 'Reply-To' | 'To' | 'Cc' | 'Bcc'): Promise<Map<string, string>> {
  const recipients = new Map<string, string>();
  const value = rawHeader(headers, name);
  if (!value?.trim()) return recipients;
  // The mail parser reads encoded names and groups as it does for From and To.
  const { simpleParser } = require('mailparser') as typeof import('mailparser');
  const parsed = await simpleParser(Buffer.from(`Reply-To: ${value}\r\n\r\n`, 'latin1'));
  for (const { name, address } of [parsed.replyTo ?? []].flat().flatMap(field => field.value).flatMap(entry => entry.group ?? [entry])) {
    if (!address || !/^[^\s@<>()[\],;:"\\]+@[^\s@<>()[\],;:"\\]+$/.test(address) || recipients.has(address.toLowerCase())) continue;
    // eslint-disable-next-line no-control-regex -- an encoded name can hold line breaks, which no recipient field takes
    recipients.set(address.toLowerCase(), formatRecipient({ name: (name || '').replace(/[\s\x00-\x1f\x7f]+/g, ' ').trim(), address }));
  }
  return recipients;
}

/**
 * Where a received message asks its answers to go (Reply-To), names kept, read
 * from the raw source every imported message keeps. Empty without one, when it
 * holds no usable address, and when it names only the sender.
 */
async function replyToRecipients(rawStoragePath: unknown, userId: string, fromAddress: unknown): Promise<string[]> {
  const recipients = await headerRecipients(await readRawHeaders(rawStoragePath, userId).catch(() => null) ?? '', 'Reply-To');
  return recipients.size === 1 && recipients.has(String(fromAddress ?? '').toLowerCase()) ? [] : [...recipients.values()];
}

/** Whom another mail program's draft goes to, from its raw source: the import keeps neither the names nor Bcc. */
async function providerDraftRecipients(email: Record<string, unknown>, userId: string) {
  const headers = await readRawHeaders(email.raw_storage_path, userId).catch(() => null);
  if (headers === null) return { to_addresses: parseStoredRecipients(email.to_addresses), cc_addresses: parseStoredRecipients(email.cc_addresses), bcc_addresses: [] };
  const [to, cc, bcc] = await Promise.all((['To', 'Cc', 'Bcc'] as const).map(async name => [...(await headerRecipients(headers, name)).values()]));
  return { to_addresses: to, cc_addresses: cc, bcc_addresses: bcc };
}

export { normalizeRecipients, parseStoredRecipients, providerDraftRecipients, replyToRecipients };
