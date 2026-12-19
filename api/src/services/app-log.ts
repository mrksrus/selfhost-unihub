import type { RowDataPacket } from 'mysql2/promise';
import type { AuthRequest } from '../types';
import type { ActivityRetentionDays, AppLogLevel, AppLogLine, AppLogPageResponse, LogSettings } from '../contracts/logs';

import fs from 'node:fs';
import path from 'node:path';
import { db } from '../state';
import { badRequest, forbidden, notFound } from '../http/errors';
import { log, setDebugUntil } from '../log';
import { hasPermission } from '../auth';
import { recordAudit } from './audit';
import { withTransaction } from './transactions';

// Admin › Logs: the `logs` installation setting (how long Activity entries
// are kept, the app log's level) and the app log's files a day (log.ts
// writes them). The files are in no backup: they are not under any root the
// instance backup copies. A day is only ever found in the directory's
// listing, never joined into a path as it was typed.
const KEY = 'logs';
const RETENTIONS: readonly ActivityRetentionDays[] = [30, 90, 180, 365];
const DEBUG_HOURS = 24;
const KEEP_DAYS = 14;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const FILE = /^unihub-(\d{4}-\d{2}-\d{2})\.log$/;
const CHUNK = 64 * 1024;
const READ_BUDGET = 4 * 1024 * 1024;
const PAGE_LINES = 200;
const RANK = { debug: 0, info: 1, warn: 2, error: 3 } as const;

const logDir = () => process.env.LOG_DIR || '/app/uploads/logs';

interface Stored { activity_retention_days: ActivityRetentionDays; level: AppLogLevel; debug_until: string | null }
let cached: Stored | null = null;
// LOG_LEVEL=debug at start: Debug for 24 hours from then, not saved.
let startedInDebugUntil: Date | null = null;

function parse(text: string | null): Stored {
  let value: Partial<Stored> = {};
  try { value = text ? JSON.parse(text) : {}; } catch { /* the defaults */ }
  return {
    activity_retention_days: RETENTIONS.includes(value.activity_retention_days as ActivityRetentionDays) ? value.activity_retention_days as ActivityRetentionDays : 90,
    level: value.level === 'debug' ? 'debug' : 'normal',
    debug_until: typeof value.debug_until === 'string' ? value.debug_until : null,
  };
}

/** The level as it is now: Debug past its 24 hours is Normal. */
function current(stored: Stored, now = new Date()): LogSettings {
  const until = [stored.level === 'debug' && stored.debug_until ? new Date(stored.debug_until) : null, startedInDebugUntil]
    .filter((date): date is Date => !!date && date > now).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
  return { activity_retention_days: stored.activity_retention_days, level: until ? 'debug' : 'normal', debug_until: until?.toISOString() ?? null };
}

function apply(stored: Stored) {
  cached = stored;
  const settings = current(stored);
  setDebugUntil(settings.debug_until ? new Date(settings.debug_until) : null);
  return settings;
}

/** At start: the saved settings, and LOG_LEVEL=debug. */
async function loadLogSettings(now = new Date()) {
  if (process.env.LOG_LEVEL === 'debug') startedInDebugUntil = new Date(now.getTime() + DEBUG_HOURS * 3600000);
  const [rows] = await db.execute<RowDataPacket[]>('SELECT setting_value FROM system_settings WHERE setting_key = ?', [KEY]);
  return apply(parse(rows[0]?.setting_value ?? null));
}

async function getLogSettings(): Promise<LogSettings> {
  if (!cached) return loadLogSettings();
  return current(cached);
}

/** PUT /api/admin/logs/settings: a security entry for each change. */
async function saveLogSettings(adminId: string, input: unknown, req: AuthRequest | null, now = new Date()): Promise<LogSettings> {
  const body = (input && typeof input === 'object' ? input : {}) as { activity_retention_days?: unknown; level?: unknown };
  if (body.activity_retention_days !== undefined && !RETENTIONS.includes(body.activity_retention_days as ActivityRetentionDays)) {
    throw badRequest('LOG_SETTINGS_INVALID', 'Activity is kept for 30, 90, 180 or 365 days');
  }
  if (body.level !== undefined && body.level !== 'normal' && body.level !== 'debug') throw badRequest('LOG_SETTINGS_INVALID', 'The level is normal or debug');
  const saved = await withTransaction(async cx => {
    const [rows] = await cx.execute<RowDataPacket[]>('SELECT setting_value FROM system_settings WHERE setting_key = ? FOR UPDATE', [KEY]);
    const before = parse(rows[0]?.setting_value ?? null);
    const was = current(before, now);
    const next: Stored = { ...before };
    if (body.activity_retention_days !== undefined) next.activity_retention_days = body.activity_retention_days as ActivityRetentionDays;
    if (body.level === 'debug') Object.assign(next, { level: 'debug', debug_until: new Date(now.getTime() + DEBUG_HOURS * 3600000).toISOString() });
    if (body.level === 'normal') Object.assign(next, { level: 'normal', debug_until: null });
    await cx.execute('INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)',
      [KEY, JSON.stringify(next)]);
    if (body.level !== undefined) {
      await recordAudit({ action: 'logs.level_changed', actorId: adminId, req, details: { from: was.level, to: body.level as string } }, cx);
    }
    if (next.activity_retention_days !== before.activity_retention_days) {
      await recordAudit({ action: 'logs.settings_changed', actorId: adminId, req,
        details: { activity_retention_days: next.activity_retention_days, from: before.activity_retention_days } }, cx);
    }
    return next;
  });
  if (body.level === 'normal') startedInDebugUntil = null;
  return apply(saved);
}

// --- Files ---------------------------------------------------------------------------

/** The days that have a file, newest first. */
async function listLogDays(): Promise<{ day: string; bytes: number }[]> {
  const names = await fs.promises.readdir(logDir()).catch(() => [] as string[]);
  const days = [];
  for (const name of names) {
    const day = FILE.exec(name)?.[1];
    if (!day) continue;
    const stat = await fs.promises.stat(path.join(logDir(), name)).catch(() => null);
    if (stat?.isFile()) days.push({ day, bytes: stat.size });
  }
  return days.sort((a, b) => b.day.localeCompare(a.day));
}

/** The file of a day that exists, found in the listing. */
async function dayFile(day: unknown): Promise<{ path: string; bytes: number } | null> {
  if (typeof day !== 'string' || !DAY.test(day)) return null;
  const found = (await listLogDays()).find(entry => entry.day === day);
  return found ? { path: path.join(logDir(), `unihub-${found.day}.log`), bytes: found.bytes } : null;
}

/**
 * A page of a day's lines, newest first: read backwards from `before` in
 * 64 KB chunks, at most 4 MB a request. `next` is where the next page ends.
 */
async function readAppLog(query: { day?: string | null; level?: string | null; area?: string | null; before?: string | null }): Promise<AppLogPageResponse> {
  const found = await dayFile(query.day);
  if (!found) throw notFound('LOG_DAY_NOT_FOUND', 'There is no log for that day');
  const level = (query.level || 'warn') as keyof typeof RANK;
  if (!Object.hasOwn(RANK, level)) throw badRequest('LOG_FILTER_INVALID', 'level is debug, info, warn or error');
  const area = query.area || null;
  if (area !== null && !/^[A-Za-z0-9 _.-]{1,40}$/.test(area)) throw badRequest('LOG_FILTER_INVALID', 'Unknown area');
  const before = query.before == null || query.before === '' ? found.bytes : Number(query.before);
  if (!Number.isSafeInteger(before) || before < 0) throw badRequest('LOG_FILTER_INVALID', 'before is a byte offset');

  const lines: AppLogLine[] = [];
  const handle = await fs.promises.open(found.path, 'r');
  let end = Math.min(before, found.bytes);
  let carry = Buffer.alloc(0);
  let read = 0;
  let next: number | null = null;
  try {
    pages: while (end > 0) {
      // `carry` is the start of a line whose beginning lies before `end`.
      if (read >= READ_BUDGET) { next = end + carry.length; break; }
      const start = Math.max(0, end - CHUNK);
      const chunk = Buffer.alloc(end - start);
      await handle.read(chunk, 0, chunk.length, start);
      read += chunk.length;
      const text = Buffer.concat([chunk, carry]);
      let lineEnd = text.length;
      for (;;) {
        const at = lineEnd > 0 ? text.lastIndexOf(0x0a, lineEnd - 1) : -1;
        // The first piece is whole only at the file's start.
        if (at < 0 && start > 0) break;
        const line = text.subarray(at + 1, lineEnd).toString('utf8');
        if (line && keep(line, level, area, lines) && lines.length >= PAGE_LINES) { next = start + at + 1; break pages; }
        lineEnd = at;
        if (at < 0) break;
      }
      carry = text.subarray(0, Math.max(lineEnd, 0));
      end = start;
    }
  } finally {
    await handle.close();
  }
  return { day: String(query.day), lines, next: next === 0 ? null : next };
}

function keep(text: string, level: keyof typeof RANK, area: string | null, lines: AppLogLine[]) {
  let line: AppLogLine;
  try { line = JSON.parse(text); } catch { return false; }
  if (!line || typeof line !== 'object' || (RANK[line.level] ?? -1) < RANK[level] || (area !== null && line.area !== area)) return false;
  lines.push(line);
  return true;
}

/** Files older than 14 days; at start and hourly. */
async function pruneAppLogs(now = new Date()) {
  const oldest = new Date(now.getTime() - KEEP_DAYS * 86400000).toISOString().slice(0, 10);
  let removed = 0;
  for (const { day } of await listLogDays()) {
    if (day >= oldest) continue;
    await fs.promises.rm(path.join(logDir(), `unihub-${day}.log`), { force: true }).then(() => { removed++; },
      error => log.warn('LOG', 'Could not remove an old log file', { day }, error));
  }
  return removed;
}

/** The download ticket's file (file-tickets.ts kind 'app-log'): administrators who read the security log only. */
async function appLogFile(userId: string, day: string) {
  if (!await hasPermission(userId, 'audit.read')) throw forbidden('FORBIDDEN', 'Forbidden');
  const found = await dayFile(day);
  return found ? { path: found.path, size: found.bytes, filename: `unihub-${day}.log`, contentType: 'application/x-ndjson' } : null;
}

/** A download of a day's log is a security entry. */
async function recordLogDownload(userId: string, day: string) {
  await recordAudit({ action: 'logs.downloaded', actorId: userId, details: { day } });
}

export { loadLogSettings, getLogSettings, saveLogSettings, listLogDays, readAppLog, pruneAppLogs, appLogFile, recordLogDownload };
