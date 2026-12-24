// The API's one way to write a log line. Each line names its area (the
// "[AREA]" prefix of the text format) and may carry fields; a line written
// while a request is being handled also carries that request's id, which the
// response returns in X-Request-Id and in the body of a 500. So a person can
// report the id of a failed request and the log shows every line it wrote.
//
// LOG_FORMAT=json writes one JSON object per line for a log collector; the
// default is readable text for `docker logs`. Fields and messages must not
// carry message content, credentials or other private data.
//
// The server process also writes every line as JSON to a file a day
// (startFileLog, from server.ts only): Admin › Logs shows and downloads them.
// Debug lines (log.debug) are written only while Debug is on, which ends by
// itself (setDebugUntil). console.warn and console.error of older code reach
// the file too, as area CONSOLE.
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import util from 'node:util';
import type { AppLogProvider, AppLogSection } from './contracts/logs';

type Level = 'debug' | 'info' | 'warn' | 'error';
type Fields = Record<string, unknown>;
type Sink = (level: Level, line: string) => void;

// Who a request is for and where it came from, set by the request boundary
// once the session is known; security and activity entries read it. Work
// that starts inside a request inherits it, so an entry of a job names its
// own source instead (never this one).
// An AI client's request (source 'ai') names its connection; security and activity entries carry it in their details.
interface RequestOrigin { userId: string | null; ip: string | null; deviceId: string | null; userAgent: string | null; source: 'web' | 'android' | 'ios' | 'ai'; connectionId?: string | null }
const requests = new AsyncLocalStorage<{ requestId: string; origin?: RequestOrigin }>();
const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;
let json = process.env.LOG_FORMAT === 'json';
// The console as it was before startFileLog wrapped it.
const stdout = { log: console.log, warn: console.warn, error: console.error };
// While the log writes its own line to the console, the console's copy into the file is skipped (the file has it already).
let ownLine = false;
let sink: Sink = (level, line) => {
  ownLine = true;
  try { (level === 'warn' ? console.warn : level === 'error' ? console.error : console.log)(line); } finally { ownLine = false; }
};
let debugUntil = 0;

function newRequestId() {
  return crypto.randomBytes(8).toString('hex');
}

/** Runs `work` as part of a request: every line it logs carries `requestId`. */
function withRequestId<T>(requestId: string, work: () => T) {
  return requests.run({ requestId: REQUEST_ID.test(requestId) ? requestId : newRequestId() }, work);
}

function currentRequestId() {
  return requests.getStore()?.requestId ?? null;
}

/** Sets the origin of the current request (the request boundary only). */
function setRequestOrigin(origin: RequestOrigin) {
  const store = requests.getStore();
  if (store) store.origin = origin;
}

function requestOrigin(): RequestOrigin | null {
  return requests.getStore()?.origin ?? null;
}

function errorFields(error: unknown) {
  if (!(error instanceof Error)) return error === undefined ? {} : { error: String(error) };
  const { code } = error as NodeJS.ErrnoException;
  return { error: error.message, ...(code ? { code } : {}), ...(error.stack ? { stack: error.stack } : {}) };
}

function text(value: unknown) {
  const plain = typeof value === 'string' ? value : JSON.stringify(value);
  return /^[^\s"=]+$/.test(plain ?? '') ? plain : JSON.stringify(plain);
}

// The section (and provider) a line's area names, so the app log can be filtered; a caller's own fields win.
const AREAS: Record<string, AppLogSection | [AppLogSection, AppLogProvider]> = {
  MAIL: 'mail', SYNC: 'mail', ACCOUNT: 'mail', SMIME: 'mail', 'MAIL ENGINE': 'mail', 'MAIL BODY': 'mail', ATTACH: 'mail', BULK: 'mail', API: 'mail',
  OAUTH: 'mail', IMAP: ['mail', 'imap'], SMTP: ['mail', 'smtp'], 'SERVER DELETE': ['mail', 'imap'], 'MAIL WRITEBACK': ['mail', 'imap'], 'MAIL OPERATION': ['mail', 'imap'], 'MAIL JOB': ['mail', 'imap'],
  GOOGLE: ['mail', 'google'], MICROSOFT: ['mail', 'microsoft'],
  CALENDAR: 'calendar', CALDAV: ['calendar', 'caldav'], CONTACTS: 'contacts', CHAT: 'chat', CALLS: 'calls', FILES: 'files', AUTH: 'auth',
  USERS: 'admin', POLICY: 'admin', OWNER: 'admin', AUDIT: 'admin', ACTIVITY: 'admin', BACKUP: 'backup', 'BACKUP RESTORE': 'backup', 'INSTANCE BACKUP': 'backup',
};

/** A file line's known fields: its section and provider from its area (else system), and the person of the request. */
function lineFields(area: string): Fields {
  const known = AREAS[area.toUpperCase()] ?? 'system';
  const [section, provider] = typeof known === 'string' ? [known] : known;
  const userId = requestOrigin()?.userId;
  return { section, ...(provider ? { provider } : {}), ...(userId ? { user_id: userId } : {}) };
}

function write(level: Level, area: string, message: string, fields: Fields = {}, error?: unknown) {
  if (level === 'debug' && !debugOn()) return;
  const requestId = currentRequestId();
  const { stack, ...failure } = errorFields(error) as Fields & { stack?: string };
  const all: Fields = { ...fields, ...failure, ...(requestId ? { request_id: requestId } : {}) };
  const now = new Date();
  const record = () => JSON.stringify({ time: now.toISOString(), level, area, msg: message, ...lineFields(area), ...all, ...(stack ? { stack } : {}) });
  if (file) toFile(level, record(), now);
  if (json) {
    sink(level, record());
    return;
  }
  const pairs = Object.entries(all).filter(([, value]) => value !== undefined).map(([key, value]) => `${key}=${text(value)}`);
  sink(level, [`[${area}] ${message}`, ...pairs].join(' ') + (stack && level === 'error' ? `\n${stack}` : ''));
}

const log = {
  /** Only while Debug is on (Admin › Logs, or LOG_LEVEL=debug at start); ids, counts and outcomes, never content. */
  debug: (area: string, message: string, fields?: Fields) => write('debug', area, message, fields),
  info: (area: string, message: string, fields?: Fields) => write('info', area, message, fields),
  warn: (area: string, message: string, fields?: Fields, error?: unknown) => write('warn', area, message, fields, error),
  error: (area: string, message: string, error?: unknown, fields?: Fields) => write('error', area, message, fields, error),
};

function debugOn(now = Date.now()) {
  return debugUntil > now;
}

/** Debug is on until then (null: off); app-log.ts sets it from the saved level. */
function setDebugUntil(until: Date | null) {
  debugUntil = until ? until.getTime() : 0;
}

// --- The file a day ------------------------------------------------------------

const DAY_CAP_BYTES = 50 * 1024 * 1024;
// Past the cap only warnings and errors, up to this.
const DAY_HARD_CAP_BYTES = 60 * 1024 * 1024;
interface FileState { dir: string; day: string; fd: number; bytes: number; capped: boolean }
let file: FileState | null = null;

const dayOf = (time: Date) => time.toISOString().slice(0, 10);
const fileOf = (dir: string, day: string) => path.join(dir, `unihub-${day}.log`);

function openDay(dir: string, day: string): FileState {
  const name = fileOf(dir, day);
  const fd = fs.openSync(name, 'a', 0o640);
  return { dir, day, fd, bytes: fs.fstatSync(fd).size, capped: false };
}

// Synchronous, so lines keep their order and a crash loses none; a failing write switches the file off, never a request.
function toFile(level: Level, line: string, now: Date) {
  try {
    if (!file) return;
    if (file.day !== dayOf(now)) {
      fs.closeSync(file.fd);
      file = openDay(file.dir, dayOf(now));
    }
    if (file.bytes >= DAY_CAP_BYTES && level !== 'warn' && level !== 'error') {
      if (!file.capped) {
        file.capped = true;
        const note = JSON.stringify({ time: now.toISOString(), level: 'warn', area: 'LOG', msg: 'This day\'s log reached 50 MB: only warnings and errors from now on' });
        fs.writeSync(file.fd, note + '\n');
        file.bytes += note.length + 1;
      }
      return;
    }
    if (file.bytes >= DAY_HARD_CAP_BYTES) return;
    const bytes = Buffer.byteLength(line) + 1;
    fs.writeSync(file.fd, line + '\n');
    file.bytes += bytes;
  } catch (error) {
    const failed = file;
    file = null;
    try { if (failed) fs.closeSync(failed.fd); } catch { /* already closed */ }
    stdout.error(`[LOG] The log file cannot be written and is off until the next start: ${(error as Error).message}`);
  }
}

/** Starts the file a day in `dir` (the server process only) and copies console warnings and errors into it. */
function startFileLog(dir = process.env.LOG_DIR || '/app/uploads/logs', now = new Date()) {
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o750 });
    file = openDay(dir, dayOf(now));
  } catch (error) {
    stdout.error(`[LOG] The log file cannot be opened; logging to the console only: ${(error as Error).message}`);
    return false;
  }
  for (const level of ['warn', 'error'] as const) {
    console[level] = (...args: unknown[]) => {
      stdout[level](...args);
      if (ownLine) return;
      const failure = args.find((arg): arg is Error => arg instanceof Error);
      const message = util.format(...args.filter(arg => !(arg instanceof Error))).slice(0, 2000);
      // The "[AREA]" an older message starts with names its section.
      toFile(level, JSON.stringify({ time: new Date().toISOString(), level, area: 'CONSOLE', msg: message, ...lineFields(/^\[([A-Z][A-Z _-]*)\]/.exec(message)?.[1] ?? ''),
        ...errorFields(failure), ...(currentRequestId() ? { request_id: currentRequestId() } : {}) }), new Date());
    };
  }
  return true;
}

/** Tests only: stops the file and gives the console back. */
function stopFileLog() {
  if (file) fs.closeSync(file.fd);
  file = null;
  console.warn = stdout.warn;
  console.error = stdout.error;
}

/** Tests only: capture lines and choose the format. Returns the restore function. */
function captureLog(next: Sink, format: 'text' | 'json' = 'text') {
  const previous = { sink, json };
  sink = next;
  json = format === 'json';
  return () => { sink = previous.sink; json = previous.json; };
}

export { log, newRequestId, withRequestId, currentRequestId, setRequestOrigin, requestOrigin, captureLog, debugOn, setDebugUntil, startFileLog, stopFileLog };
export type { RequestOrigin };
