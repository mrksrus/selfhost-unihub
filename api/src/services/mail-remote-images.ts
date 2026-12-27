import type { RowDataPacket } from 'mysql2/promise';
import type { RemoteImageTicketResponse } from '../contracts/mail';

import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { db } from '../state';
import { JWT_SECRET } from '../config';
import { ApiError, forbidden, notFound } from '../http/errors';
import { msg, s } from '../i18n';
import { isPublicNetworkAddress, networkPolicyError, normalizeNetworkHost, resolveNetworkHost } from '../security/outbound-network';
import { isModuleEnabled } from './module-settings';
import { appLockRefusal } from './devices';
import { twoFactorRequirement } from './sign-in-policies';
import { smimeDetail } from './smime-open';

// Remote images of a message, fetched by the server so the reader's browser
// never contacts the sender's servers (docs/OFFLINE.md, Email privacy).
//
// The message's sandboxed frame has an opaque origin and sends no session
// cookie, so each image URL carries a ticket: an HMAC over the person, their
// session, the message and an expiry. Nothing is stored. Every use checks
// again that the session is live, the person active, Mail on, the device not
// short of a required app lock nor the person of a required two-factor
// sign-in, the message theirs, and that the URL is one of that message's
// images, so the route fetches nothing a sender did not put into this
// person's message. Nothing is cached on disk.

const TICKET_SECONDS = 30 * 60;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;
// Fetches one person runs at once, and how many more may wait for a turn.
const SLOTS_PER_PERSON = 4;
const QUEUE_PER_PERSON = 96;
const MAX_URL_LENGTH = 4096;
const ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;

interface Ticket { u: string; s: string; m: string; e: number }
type ImageType = 'png' | 'jpeg' | 'gif' | 'webp' | 'avif' | 'bmp';

let ticketKey: Buffer | null = null;
function sign(payload: string) {
  ticketKey ??= Buffer.from(crypto.hkdfSync('sha256', String(JWT_SECRET), Buffer.alloc(0), 'unihub remote images v1', 32));
  return crypto.createHmac('sha256', ticketKey).update(payload).digest('base64url');
}

const expired = () => new ApiError(410, 'REMOTE_IMAGE_TICKET_INVALID', 'This image link has expired. Open the message again.');
const unsafe = () => forbidden('REMOTE_IMAGES_UNSAFE', 'This message could have been changed on the way, so its remote images are not loaded.');

function readTicket(value: unknown): Ticket {
  if (typeof value !== 'string' || value.length > 512) throw expired();
  const [payload, signature, extra] = value.split('.');
  if (!payload || !signature || extra !== undefined) throw expired();
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) throw expired();
  let ticket: Ticket;
  try { ticket = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch { throw expired(); }
  if (![ticket?.u, ticket?.s, ticket?.m].every(id => typeof id === 'string' && ID_PATTERN.test(id))
    || !Number.isSafeInteger(ticket.e) || ticket.e <= Math.floor(Date.now() / 1000)) throw expired();
  return ticket;
}

// Decrypted mail without a confirmed signature inside could carry a changed
// image address that leaks the text (EFAIL): the reader never loads those.
const couldBeChanged = (detail: unknown) => smimeDetail(detail)?.integrity === 'none';

/** A ticket for the remote images of one of the person's messages, bound to their session. */
async function remoteImageTicket(userId: string, sessionId: string, emailId: string): Promise<RemoteImageTicketResponse> {
  const [[email]] = await db.execute<RowDataPacket[]>('SELECT smime_detail FROM emails WHERE id = ? AND user_id = ?', [emailId, userId]);
  if (!email) throw notFound('EMAIL_NOT_FOUND', 'Email not found');
  if (couldBeChanged(email.smime_detail)) throw unsafe();
  const expires = Math.floor(Date.now() / 1000) + TICKET_SECONDS;
  const payload = Buffer.from(JSON.stringify({ u: userId, s: sessionId, m: emailId, e: expires } satisfies Ticket)).toString('base64url');
  return { ticket: `${payload}.${sign(payload)}`, expires_at: new Date(expires * 1000).toISOString() };
}

function decodeEntities(value: string) {
  const named: Record<string, string> = { amp: '&', quot: '"', apos: '\'', lt: '<', gt: '>' };
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt);?/gi, (match, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower in named) return named[lower];
    const code = lower.startsWith('#x') ? Number.parseInt(lower.slice(2), 16) : Number.parseInt(lower.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

/** The remote address an image source means, as the reader resolves it (src/lib/email-privacy.ts imageSource), or null. */
function remoteImageUrl(value: string) {
  const source = value.trim();
  if (!/^(?:https?:)?\/\//i.test(source)) return null;
  try {
    const url = new URL(source, 'https://email.invalid');
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch { return null; }
}

/** Whether the address is the source of one of the message's images. */
function messageHasImage(html: string, href: string) {
  // Up to the last ">", so every "<img" ends somewhere and no text is searched twice.
  for (const [tag] of html.slice(0, html.lastIndexOf('>') + 1).matchAll(/<img\b[^>]*>/gi)) {
    const match = /[\s/]src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(tag);
    const source = match && decodeEntities(match[1] ?? match[2] ?? match[3]);
    if (source && remoteImageUrl(source)?.href === href) return true;
  }
  return false;
}

/** The type and size an image's header states; null for anything but the raster formats a mail reader shows. */
function imageInfo(bytes: Buffer): { type: ImageType; width: number; height: number } | null {
  const ascii = (start: number, end: number) => bytes.toString('latin1', start, end);
  if (bytes.length >= 24 && bytes.readUInt32BE(0) === 0x89504e47 && bytes.readUInt32BE(4) === 0x0d0a1a0a && ascii(12, 16) === 'IHDR') {
    return { type: 'png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length >= 10 && /^GIF8[79]a$/.test(ascii(0, 6))) return { type: 'gif', width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
  if (bytes.length >= 26 && ascii(0, 2) === 'BM') {
    const core = bytes.readUInt32LE(14) === 12;
    return { type: 'bmp', width: core ? bytes.readUInt16LE(18) : Math.abs(bytes.readInt32LE(18)), height: core ? bytes.readUInt16LE(20) : Math.abs(bytes.readInt32LE(22)) };
  }
  if (bytes.length >= 30 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') {
    const chunk = ascii(12, 16);
    if (chunk === 'VP8 ') return { type: 'webp', width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
    if (chunk === 'VP8L') { const bits = bytes.readUInt32LE(21); return { type: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }; }
    if (chunk === 'VP8X') return { type: 'webp', width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
    return null;
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    // The first start-of-frame segment holds the size; DHT, JPG and DAC share its marker range.
    for (let at = 2; at + 9 <= bytes.length;) {
      if (bytes[at] !== 0xff) return null;
      const marker = bytes[at + 1];
      if (marker === 0xff) { at += 1; continue; }
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { type: 'jpeg', width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
      }
      at += 2 + bytes.readUInt16BE(at + 2);
    }
    return null;
  }
  if (bytes.length >= 16 && ascii(4, 8) === 'ftyp') {
    // A crafted box length would otherwise list a brand for every 4 bytes of a 5 MB file; real ftyp boxes are tens of bytes.
    const box = Math.min(bytes.readUInt32BE(0), bytes.length, 64);
    const brands = [ascii(8, 12), ...Array.from({ length: Math.max(0, (box - 16) / 4) }, (_, index) => ascii(16 + index * 4, 20 + index * 4))];
    if (!brands.includes('avif') && !brands.includes('avis')) return null;
    // shortcut: the first 'ispe' property in the first 64 KB (header boxes; a sender's file is not searched whole) is taken as the image's size, which is the primary item's in the files encoders write.
    const ispe = bytes.subarray(0, 65536).indexOf('ispe', 0, 'latin1');
    return ispe > 0 && ispe + 16 <= bytes.length ? { type: 'avif', width: bytes.readUInt32BE(ispe + 8), height: bytes.readUInt32BE(ispe + 12) } : null;
  }
  return null;
}

// Hosts whose non-public address and other ports are accepted: only tests set it (a synthetic image server on loopback).
const testHosts = () => (process.env.UNIHUB_TEST_REMOTE_IMAGE_HOSTS || '').split(',').map(normalizeNetworkHost).filter(Boolean);

async function connectionTarget(url: URL, timeoutMs: number) {
  const hostname = normalizeNetworkHost(url.hostname);
  const testHost = testHosts().includes(hostname);
  // URL leaves out the scheme's own port. Any other one is a service, not a web server that shows pictures.
  if (!testHost && !['', '80', '443'].includes(url.port)) throw networkPolicyError('The image is not on port 80 or 443.');
  const addresses = await resolveNetworkHost(hostname, { timeoutMs });
  if (!testHost && addresses.some(item => !isPublicNetworkAddress(item.address))) {
    throw networkPolicyError('The image is on a non-public address.');
  }
  return { hostname, ...(addresses.find(item => item.family === 4) || addresses[0]) };
}

const unavailable = (message = s('The image could not be loaded from its server.')) => Object.assign(new ApiError(502, 'REMOTE_IMAGE_UNAVAILABLE', message), { expose: true });
const tooLarge = () => new ApiError(413, 'REMOTE_IMAGE_TOO_LARGE', msg`The image is larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`);
const notAnImage = () => new ApiError(415, 'REMOTE_IMAGE_TYPE', 'This is not a picture UniHub shows.');

interface Answer { status: number; location?: string; body?: Buffer }

function requestOnce(url: URL, target: { hostname: string; address: string; family: number }, signal: AbortSignal): Promise<Answer> {
  const secure = url.protocol === 'https:';
  return new Promise((resolve, reject) => {
    const req = (secure ? https.request : http.request)({
      hostname: target.address,
      family: target.family,
      port: Number(url.port) || (secure ? 443 : 80),
      path: `${url.pathname}${url.search}`,
      method: 'GET',
      // A fresh connection to the checked address cannot re-resolve DNS or reuse another host's socket.
      agent: false,
      ...(secure ? { servername: net.isIP(target.hostname) ? undefined : target.hostname, rejectUnauthorized: true } : {}),
      signal,
      maxHeaderSize: 16 * 1024,
      // Nothing of the reader: no cookies, no Referer, no address, a generic agent.
      headers: { Host: url.host, Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif,image/bmp', 'Accept-Encoding': 'identity', 'User-Agent': 'Mozilla/5.0' },
    }, response => {
      const status = response.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(status)) {
        response.destroy();
        return resolve({ status, location: response.headers.location });
      }
      if (status !== 200) {
        response.destroy();
        return resolve({ status });
      }
      const declared = String(response.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      // The bytes decide the type; a declared document or SVG is refused outright.
      if (declared && (declared === 'image/svg+xml' || (!declared.startsWith('image/') && !/^(application|binary)\/octet-stream$/.test(declared)))) {
        reject(notAnImage());
        return response.destroy();
      }
      if (Number(response.headers['content-length']) > MAX_IMAGE_BYTES) {
        reject(tooLarge());
        return response.destroy();
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_IMAGE_BYTES) { reject(tooLarge()); response.destroy(); return; }
        chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('aborted', () => reject(unavailable()));
      response.on('end', () => resolve({ status, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function download(start: URL, signal: AbortSignal) {
  const deadline = Date.now() + FETCH_TIMEOUT_MS;
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]);
  let url = start;
  for (let redirects = 0; ; redirects += 1) {
    const target = await connectionTarget(url, Math.max(1, deadline - Date.now()));
    timeout.throwIfAborted();
    const answer = await requestOnce(url, target, timeout);
    if (answer.body) return answer.body;
    if (!answer.location) throw unavailable();
    if (redirects === MAX_REDIRECTS) throw unavailable(s('The image\'s server redirected too often.'));
    // Every hop is checked like the first: http or https, no credentials, a web port, a public address.
    const next = (() => { try { return new URL(answer.location!, url); } catch { return null; } })();
    if (!next || !['http:', 'https:'].includes(next.protocol) || next.username || next.password) throw networkPolicyError('The image\'s server redirected to an address UniHub does not fetch.');
    url = next;
  }
}

const queues = new Map<string, { running: number; waiting: (() => void)[] }>();
async function inTurn<T>(userId: string, signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  const queue = queues.get(userId) ?? { running: 0, waiting: [] };
  queues.set(userId, queue);
  if (queue.running >= SLOTS_PER_PERSON) {
    if (queue.waiting.length >= QUEUE_PER_PERSON) throw new ApiError(429, 'REMOTE_IMAGE_BUSY', 'Too many images are loading at once. Try again shortly.');
    await new Promise<void>(resolve => queue.waiting.push(resolve));
  } else {
    queue.running += 1;
  }
  try {
    signal.throwIfAborted();
    return await work();
  } finally {
    // A waiting request takes over the slot; the last one out removes the queue.
    const next = queue.waiting.shift();
    if (next) next();
    else if (--queue.running === 0) queues.delete(userId);
  }
}

/**
 * The image at `address` in the ticket's message, for the ticket's person:
 * the bytes and their sniffed type, or a refusal. Images of 2 x 2 pixels or
 * smaller are trackers and refused once their size is known.
 */
async function fetchRemoteImage(ticketValue: unknown, address: unknown, signal: AbortSignal): Promise<{ bytes: Buffer; contentType: string }> {
  const ticket = readTicket(ticketValue);
  const url = typeof address === 'string' && address.length <= MAX_URL_LENGTH ? remoteImageUrl(address) : null;
  if (!url) throw networkPolicyError('Only http and https image addresses without credentials are fetched.');
  const [[row]] = await db.execute<RowDataPacket[]>(`SELECT s.device_id, u.is_active, e.id AS email_id, e.body_html, e.smime_detail
    FROM sessions s INNER JOIN users u ON u.id = s.user_id LEFT JOIN emails e ON e.id = ? AND e.user_id = s.user_id
    WHERE s.id = ? AND s.user_id = ? AND s.expires_at > UTC_TIMESTAMP()`, [ticket.m, ticket.s, ticket.u]);
  if (!row || !Number(row.is_active)) throw expired();
  if (!await isModuleEnabled(ticket.u, 'mail')) throw forbidden('MODULE_DISABLED', 'This module is disabled. Enable it in Settings.', { module: 'mail' });
  const refusal = await appLockRefusal(ticket.u, row.device_id === null ? null : String(row.device_id), ['mail']);
  if (refusal) throw forbidden('APP_LOCK_REQUIRED', refusal.reason ?? 'Your administrator requires the app lock on this device.', refusal);
  const { refused } = await twoFactorRequirement(ticket.u);
  if (refused) throw forbidden('TWO_FACTOR_REQUIRED', refused.reason, refused);
  if (!row.email_id) throw notFound('EMAIL_NOT_FOUND', 'Email not found');
  if (couldBeChanged(row.smime_detail)) throw unsafe();
  if (!messageHasImage(String(row.body_html || ''), url.href)) throw notFound('REMOTE_IMAGE_NOT_IN_MESSAGE', 'This image is not in the message.');

  const bytes = await inTurn(ticket.u, signal, async () => {
    try {
      return await download(url, signal);
    } catch (error) {
      if (error instanceof ApiError || (error as NodeJS.ErrnoException).code === 'OUTBOUND_HOST_BLOCKED') throw error;
      throw unavailable();
    }
  });
  const info = imageInfo(bytes);
  if (!info) throw notAnImage();
  if (info.width <= 2 && info.height <= 2) throw new ApiError(422, 'REMOTE_IMAGE_TRACKER', 'This image is a tracking pixel, so UniHub does not show it.');
  return { bytes, contentType: `image/${info.type}` };
}

export { remoteImageTicket, fetchRemoteImage, imageInfo, messageHasImage, TICKET_SECONDS, MAX_IMAGE_BYTES };
