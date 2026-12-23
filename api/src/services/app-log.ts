import type { RowDataPacket } from 'mysql2/promise';
import type { AuthRequest } from '../types';
import type { ActivityRetentionDays, AppLogLevel, AppLogLine, AppLogLineLevel, AppLogSearchResponse, LogSettings } from '../contracts/logs';

import fs from 'node:fs';
import path from 'node:path';
import { db } from '../state';
import { APP_LOG_PROVIDERS, APP_LOG_SECTIONS } from '../contracts/logs';
import { badRequest, forbidden } from '../http/errors';
import { log, setDebugUntil } from '../log';
import { hasPermission } from '../auth';
import { recordAudit } from './audit';
import { withTransaction } from './transactions';
import { msg, type Msg } from '../i18n';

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
const LEVELS: readonly AppLogLineLevel[] = ['debug', 'info', 'warn', 'error'];
const RANGE_DAYS = 14;
const ID = /^[A-Za-z0-9._:@-]{1,64}$/;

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

interface AppLogQuery {
  from?: string | null; to?: string | null; level?: string | null; section?: string | null; provider?: string | null;
  user?: string | null; q?: string | null; before?: string | null;
}

const invalid = (message: string | Msg) => badRequest('LOG_FILTER_INVALID', message);

/** A comma set of known values; `fallback` when not given. */
function setOf(value: string | null | undefined, allowed: readonly string[], name: string, fallback: string[] | null = null) {
  if (!value) return fallback && new Set(fallback);
  const chosen = value.split(',');
  if (!chosen.every(entry => allowed.includes(entry))) throw invalid(msg`${name} is a comma list of ${allowed.join(', ')}`);
  return new Set(chosen);
}

/**
 * A page of the lines of the days `from` to `to`, newest first: each day's
 * file read backwards in 64 KB chunks, at most 4 MB and 200 lines a request.
 * `next` (`day:offset`) is where the next page goes on.
 */
async function readAppLog(query: AppLogQuery, now = new Date()): Promise<AppLogSearchResponse> {
  const today = now.toISOString().slice(0, 10);
  const from = query.from || today, to = query.to || today;
  if (!DAY.test(from) || !DAY.test(to) || Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to))) throw invalid('from and to are days (YYYY-MM-DD)');
  if (to < from) throw invalid('to is before from');
  if (Date.parse(to) - Date.parse(from) > RANGE_DAYS * 86400000) throw invalid(msg`from and to are at most ${RANGE_DAYS} days apart`);
  const levels = setOf(query.level, LEVELS, 'level', ['error', 'warn'])!;
  const sections = setOf(query.section, APP_LOG_SECTIONS, 'section');
  const providers = setOf(query.provider, APP_LOG_PROVIDERS, 'provider');
  if (query.user && !ID.test(query.user)) throw invalid('user is a person\'s id');
  if (query.q && query.q.length > 100) throw invalid('q is at most 100 characters');
  const text = query.q?.toLowerCase() || null;
  const keep = (line: AppLogLine) => levels.has(line.level) && (!sections || sections.has(line.section ?? 'system'))
    && (!providers || (!!line.provider && providers.has(line.provider))) && (!query.user || line.user_id === query.user)
    && (!text || Object.values(line).some(value => typeof value === 'string' && value.toLowerCase().includes(text)));

  // Only days the directory lists, never a day joined into a path as typed.
  const days = (await listLogDays()).filter(entry => entry.day >= from && entry.day <= to);
  let index = 0, end = days[0]?.bytes ?? 0;
  if (query.before) {
    const cursor = /^(\d{4}-\d{2}-\d{2}):(\d{1,15})$/.exec(query.before);
    index = cursor ? days.findIndex(entry => entry.day === cursor[1]) : -1;
    if (!cursor || index < 0) throw invalid('before is the next of an earlier page');
    end = Math.min(Number(cursor[2]), days[index].bytes);
  }
  const lines: AppLogLine[] = [];
  let scanned = 0, next: string | null = null;
  for (; index < days.length; index++, end = days[index]?.bytes ?? 0) {
    const day = days[index];
    const stopped = await readBackwards(path.join(logDir(), `unihub-${day.day}.log`), end, READ_BUDGET - scanned, lines, keep);
    scanned += stopped.read;
    if (stopped.at > 0) { next = `${day.day}:${stopped.at}`; break; }
    const older = days[index + 1];
    if (older && (lines.length >= PAGE_LINES || scanned >= READ_BUDGET)) { next = `${older.day}:${older.bytes}`; break; }
  }
  return { from, to, lines, next, scanned_bytes: scanned };
}

/**
 * Reads a file backwards from `end`, adding kept lines until the page is
 * full or `budget` bytes are read. Answers the bytes read and where it
 * stopped (0: at the file's start).
 */
async function readBackwards(file: string, end: number, budget: number, lines: AppLogLine[], keep: (line: AppLogLine) => boolean) {
  const handle = await fs.promises.open(file, 'r');
  let carry = Buffer.alloc(0);
  let read = 0;
  try {
    while (end > 0) {
      // `carry` is the start of a line whose beginning lies before `end`.
      if (read >= budget) return { read, at: end + carry.length };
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
        const line = parsed(text.subarray(at + 1, lineEnd).toString('utf8'));
        if (line && keep(line)) {
          lines.push(line);
          if (lines.length >= PAGE_LINES) return { read, at: start + at + 1 };
        }
        lineEnd = at;
        if (at < 0) break;
      }
      carry = text.subarray(0, Math.max(lineEnd, 0));
      end = start;
    }
  } finally {
    await handle.close();
  }
  return { read, at: 0 };
}

function parsed(text: string): AppLogLine | null {
  if (!text) return null;
  try {
    const line = JSON.parse(text);
    return line && typeof line === 'object' && LEVELS.includes(line.level) ? line : null;
  } catch {
    return null;
  }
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
