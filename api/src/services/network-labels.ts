import type { RowDataPacket } from 'mysql2/promise';
import type { AuthRequest } from '../types';
import type { NetworkLabel, NetworkLabelMode, NetworkLabelRef, SaveNetworkLabelResponse } from '../contracts/security';

import { db } from '../state';
import { normalizeIp, parseCidr, rangeMatcher } from '../security/client-ip';
import { badRequest, notFound } from '../http/errors';
import { recordAudit } from './audit';
import { withTransaction } from './transactions';
import { msg } from '../i18n';

// Named address ranges an administrator imports: an Allowed
// label is never flagged, a Flag label flags every sign-in from it; both
// show their name beside an address. Nothing is blocked. The ranges are kept
// as text in one row and matched in memory, rebuilt when a label changes.
const MAX_RANGES = 20000;
const MAX_BYTES = 2 * 1024 * 1024;
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._()-]{0,63}$/u;
const MODES: readonly NetworkLabelMode[] = ['allowed', 'flag'];

/**
 * The ranges of an import: one address or range per line, the first column
 * of a CSV line, `#` lines and blank lines ignored. Answers the ranges as
 * CIDR text and the numbers (from 1) of the lines that are none.
 */
function parseRanges(text: string): { ranges: string[]; skipped: number[] } {
  const ranges = new Set<string>();
  const skipped: number[] = [];
  text.split(/\r?\n/).forEach((line, index) => {
    const value = line.split(/[,;\t]/)[0].trim().replace(/^"(.*)"$/, '$1').trim();
    if (!value || value.startsWith('#')) return;
    try {
      const range = parseCidr(value);
      ranges.add(`${normalizeIp(range.address)}/${range.prefix}`);
    } catch {
      skipped.push(index + 1);
    }
  });
  return { ranges: [...ranges], skipped };
}

let matchers: { name: string; mode: NetworkLabelMode; matches: (ip: string) => boolean }[] | null = null;

async function load() {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT name, mode, ranges FROM network_labels ORDER BY name');
  matchers = rows.map(row => ({ name: String(row.name), mode: row.mode as NetworkLabelMode, matches: rangeMatcher(String(row.ranges).split('\n').filter(Boolean)) }));
  return matchers;
}

/** The label of an address (a Flag label before an Allowed one); null when none names it. */
async function labelOf(ip: string | null | undefined): Promise<NetworkLabelRef | null> {
  const address = normalizeIp(ip);
  if (!address) return null;
  const labels = (matchers ?? await load()).filter(label => label.matches(address));
  const label = labels.find(entry => entry.mode === 'flag') ?? labels[0];
  return label ? { name: label.name, mode: label.mode } : null;
}

/** The label of a network written as CIDR: the label of its first address. */
const labelOfNetwork = (network: string | null) => labelOf(network?.split('/')[0]);

function summary(row: RowDataPacket): NetworkLabel {
  return { name: String(row.name), mode: row.mode as NetworkLabelMode, range_count: Number(row.range_count), updated_at: new Date(row.updated_at).toISOString() };
}

async function listLabels(): Promise<NetworkLabel[]> {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT name, mode, range_count, updated_at FROM network_labels ORDER BY name');
  return rows.map(summary);
}

/** PUT /api/admin/security/labels/:name: adds the label or replaces its ranges and mode. */
async function saveLabel(adminId: string, name: unknown, input: unknown, req: AuthRequest | null): Promise<SaveNetworkLabelResponse> {
  const { mode, text } = (input && typeof input === 'object' ? input : {}) as { mode?: unknown; text?: unknown };
  if (typeof name !== 'string' || !NAME.test(name.trim())) throw badRequest('LABEL_INVALID', 'A name has 1 to 64 letters, digits, spaces or . _ ( ) -');
  if (!MODES.includes(mode as NetworkLabelMode)) throw badRequest('LABEL_INVALID', 'A label is Allowed or Flag');
  if (typeof text !== 'string' || Buffer.byteLength(text) > MAX_BYTES) throw badRequest('LABEL_INVALID', 'The ranges are text of at most 2 MB');
  const { ranges, skipped } = parseRanges(text);
  if (!ranges.length) throw badRequest('LABEL_EMPTY', 'No line holds an address or range');
  if (ranges.length > MAX_RANGES) throw badRequest('LABEL_TOO_LARGE', msg`A label holds at most ${MAX_RANGES} ranges`);
  const label = name.trim();
  await withTransaction(async cx => {
    await cx.execute(`INSERT INTO network_labels (name, mode, ranges, range_count, updated_at, updated_by) VALUES (?, ?, ?, ?, UTC_TIMESTAMP(), ?)
      ON DUPLICATE KEY UPDATE mode = VALUES(mode), ranges = VALUES(ranges), range_count = VALUES(range_count), updated_at = VALUES(updated_at), updated_by = VALUES(updated_by)`,
    [label, mode as string, ranges.join('\n'), ranges.length, adminId]);
    await recordAudit({ action: 'security.label_saved', actorId: adminId, req, details: { label, mode: mode as string, ranges: ranges.length } }, cx);
  });
  matchers = null;
  const [[row]] = await db.execute<RowDataPacket[]>('SELECT name, mode, range_count, updated_at FROM network_labels WHERE name = ?', [label]);
  return { label: summary(row), skipped_lines: skipped.slice(0, 100) };
}

/** DELETE /api/admin/security/labels/:name. */
async function removeLabel(adminId: string, name: unknown, req: AuthRequest | null) {
  const removed = await withTransaction(async cx => {
    const [result] = await cx.execute<import('mysql2/promise').ResultSetHeader>('DELETE FROM network_labels WHERE name = ?', [String(name)]);
    if (result.affectedRows) await recordAudit({ action: 'security.label_removed', actorId: adminId, req, details: { label: String(name) } }, cx);
    return result.affectedRows > 0;
  });
  if (!removed) throw notFound('LABEL_NOT_FOUND', 'Label not found');
  matchers = null;
  return { removed: true as const };
}

export { parseRanges, labelOf, labelOfNetwork, listLabels, saveLabel, removeLabel };
