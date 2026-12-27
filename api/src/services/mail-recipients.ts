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

/**
 * Where a received message asks its answers to go (Reply-To), names kept, read
 * from the raw source every imported message keeps. Empty without one, when it
 * holds no usable address, and when it names only the sender.
 */
async function replyToRecipients(rawStoragePath: unknown, userId: string, fromAddress: unknown): Promise<string[]> {
  const value = rawHeader(await readRawHeaders(rawStoragePath, userId).catch(() => null) ?? '', 'Reply-To');
  if (!value?.trim()) return [];
  // The mail parser reads encoded names and groups as it does for From and To.
  const { simpleParser } = require('mailparser') as typeof import('mailparser');
  const parsed = await simpleParser(Buffer.from(`Reply-To: ${value}\r\n\r\n`, 'latin1'));
  const recipients = new Map<string, string>();
  for (const { name, address } of [parsed.replyTo ?? []].flat().flatMap(field => field.value).flatMap(entry => entry.group ?? [entry])) {
    if (!address || !/^[^\s@<>()[\],;:"\\]+@[^\s@<>()[\],;:"\\]+$/.test(address) || recipients.has(address.toLowerCase())) continue;
    // eslint-disable-next-line no-control-regex -- an encoded name can hold line breaks, which no recipient field takes
    recipients.set(address.toLowerCase(), formatRecipient({ name: (name || '').replace(/[\s\x00-\x1f\x7f]+/g, ' ').trim(), address }));
  }
  return recipients.size === 1 && recipients.has(String(fromAddress ?? '').toLowerCase()) ? [] : [...recipients.values()];
}

export { normalizeRecipients, parseStoredRecipients, replyToRecipients };
