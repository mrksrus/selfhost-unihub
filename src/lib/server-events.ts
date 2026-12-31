import type { QueryClient } from '@tanstack/react-query';
import { invalidateChangedMail, mailQueryKeys } from '@/lib/mail-api';
import { calendarQueryKeys, invalidateCalendarQueries } from '@/lib/calendar-api';
import { invalidateBookQueries } from '@/lib/address-books-api';
import { emitAppEvent } from '@/lib/app-events';

// Live status updates from GET /api/events (Server-Sent Events). Events are
// hints: each one marks the matching queries stale, and the normal API
// requests fetch the authoritative state; only a running job's progress is
// written into the cached sync status. Polling stays as the fallback while
// the stream is unavailable.

export const SERVER_EVENTS_PATH = `${import.meta.env.VITE_API_URL || '/api'}/events`;

export interface MailJobEvent { accountId: string; jobId: string | null; kind: string | null; state: string; phase: string | null; processed: number | null; total: number | null }
export interface MailOperationEvent { accountId: string | null; operationIds: string[]; state: string | null }
export interface MailChangedEvent { accountId: string | null; reason: string | null }

/** Polling intervals while the live stream is connected (a slow safety net). */
export const LIVE_POLL_MS = { syncJobs: 60_000, writebacks: 60_000, mailList: 300_000 } as const;

// Refetches of one kind of query start at most this often, however many events arrive.
const COALESCE_MS = 1500;
const BACKOFF_BASE_MS = 2000;
const BACKOFF_MAX_MS = 5 * 60_000;
// A connection that stayed open this long resets the backoff.
const STABLE_MS = 30_000;

type Group = 'jobs' | 'writebacks' | 'lists' | 'calendar' | 'calendarStatus' | 'books';

interface Options {
  client: QueryClient;
  onConnectedChange: (connected: boolean) => void;
  url?: string;
  EventSourceImpl?: typeof EventSource;
  random?: () => number;
  doc?: Document;
  win?: Window;
  /** An earlier stream of this session was stopped (offline mode): the first connection catches up, as a reconnect does. */
  interrupted?: boolean;
}

function parse<T>(event: Event): T | null {
  try {
    const value = JSON.parse(String((event as MessageEvent).data));
    return value && typeof value === 'object' ? value as T : null;
  } catch {
    return null;
  }
}

interface CachedSyncJob { account_id: string; job_id?: string | null; state: string; phase: string | null; processed: number; total: number | null }

// Progress of the running job the status already shows is written into it;
// any other job event (a start, an end, another job) refetches the status.
function applyJobProgress(client: QueryClient, event: MailJobEvent) {
  const jobs = client.getQueryData<CachedSyncJob[]>(mailQueryKeys.syncJobs);
  const shown = jobs?.find(job => job.account_id === event.accountId);
  if (!jobs || !shown || event.state !== 'running' || shown.state !== 'running' || !event.jobId || shown.job_id !== event.jobId) return false;
  client.setQueryData(mailQueryKeys.syncJobs, jobs.map(job => job === shown ? {
    ...job, phase: event.phase ?? job.phase, processed: event.processed ?? job.processed, total: event.total ?? job.total,
  } : job));
  return true;
}

/** Starts the stream and returns its stop function. */
export function startServerEvents({
  client, onConnectedChange, url = SERVER_EVENTS_PATH,
  EventSourceImpl = globalThis.EventSource, random = Math.random,
  doc = document, win = window, interrupted = false,
}: Options): () => void {
  if (typeof EventSourceImpl !== 'function') return () => {};
  let source: EventSource | null = null;
  let stopped = false;
  let connected = false;
  let everConnected = interrupted;
  let attempts = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let stableTimer: ReturnType<typeof setTimeout> | undefined;
  const lastRun = new Map<Group, number>();
  const timers = new Map<Group, ReturnType<typeof setTimeout>>();
  const due = new Set<Group>();
  // Accounts whose lists changed; '*' stands for every account.
  const changedAccounts = new Set<string>();
  let foldersChanged = false;

  const setConnected = (value: boolean) => {
    if (connected === value) return;
    connected = value;
    onConnectedChange(value);
  };

  function run(group: Group) {
    timers.delete(group);
    due.delete(group);
    lastRun.set(group, Date.now());
    if (group === 'jobs') void client.invalidateQueries({ queryKey: mailQueryKeys.syncJobs });
    if (group === 'writebacks') void client.invalidateQueries({ queryKey: mailQueryKeys.writebacks });
    if (group === 'calendar') {
      // Calendar sync also changes the calendar section of a mail account.
      void invalidateCalendarQueries(client);
      void client.invalidateQueries({ queryKey: ['mail-calendar'] });
      // An open "Calendars of this account" shows a switch's outcome once the server has it.
      void client.invalidateQueries({ queryKey: ['calendar-provider-calendars'] });
    }
    // A sync that changed no event: only the accounts' status.
    if (group === 'calendarStatus') {
      void client.invalidateQueries({ queryKey: calendarQueryKeys.accounts });
      void client.invalidateQueries({ queryKey: ['mail-calendar'] });
    }
    // Shares, memberships, deleted or restored books, the directory.
    if (group === 'books') void invalidateBookQueries(client);
    if (group === 'lists') {
      const accounts = new Set(changedAccounts);
      const folders = foldersChanged;
      changedAccounts.clear();
      foldersChanged = false;
      void invalidateChangedMail(client, accounts, folders);
    }
  }

  // A hidden tab keeps the stream but defers refetches until it is visible.
  function schedule(group: Group) {
    due.add(group);
    if (doc.visibilityState === 'hidden' || timers.has(group)) return;
    const wait = (lastRun.get(group) ?? -Infinity) + COALESCE_MS - Date.now();
    if (wait <= 0) run(group);
    else timers.set(group, setTimeout(() => run(group), wait));
  }

  const onVisible = () => {
    if (doc.visibilityState !== 'visible') return;
    for (const group of [...due]) if (!timers.has(group)) schedule(group);
  };

  function catchUp() {
    // Events sent while the stream was down are lost; refetch what they cover.
    changedAccounts.add('*');
    foldersChanged = true;
    schedule('jobs');
    schedule('writebacks');
    schedule('lists');
    schedule('calendar');
    schedule('books');
    emitAppEvent('unihub:chat-changed', null);
  }

  function close() {
    clearTimeout(stableTimer);
    source?.close();
    source = null;
    setConnected(false);
  }

  function reconnectLater(minimumMs = 0) {
    if (stopped) return;
    clearTimeout(retryTimer);
    const ceiling = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.min(attempts, 12));
    attempts++;
    // Jitter spreads reconnects of many tabs after a server restart.
    const delay = Math.max(minimumMs, Math.round(ceiling / 2 + random() * ceiling / 2));
    retryTimer = setTimeout(connect, delay);
  }

  function connect() {
    if (stopped) return;
    clearTimeout(retryTimer);
    close();
    const current = new EventSourceImpl(url, { withCredentials: true });
    source = current;
    const live = (listener: (event: Event) => void) => (event: Event) => { if (source === current) listener(event); };
    current.addEventListener('ready', live(() => {
      setConnected(true);
      if (everConnected) catchUp();
      // Mail that came between the page's first requests and the stream was told to nobody.
      else void invalidateChangedMail(client, new Set(['*']), false);
      emitAppEvent('unihub:server-back');
      everConnected = true;
      clearTimeout(stableTimer);
      stableTimer = setTimeout(() => { attempts = 0; }, STABLE_MS);
    }));
    current.addEventListener('mail.job', live(event => {
      const data = parse<MailJobEvent>(event);
      if (!data || !applyJobProgress(client, data)) schedule('jobs');
    }));
    current.addEventListener('mail.operation', live(() => schedule('writebacks')));
    current.addEventListener('mail.changed', live(event => {
      const data = parse<MailChangedEvent>(event);
      changedAccounts.add(data?.accountId ? String(data.accountId) : '*');
      if (data?.reason === 'folders' || data?.reason === 'operation') foldersChanged = true;
      schedule('lists');
    }));
    current.addEventListener('calendar.changed', live(event => schedule(parse<{ reason?: string }>(event)?.reason === 'status' ? 'calendarStatus' : 'calendar')));
    current.addEventListener('contacts.books', live(() => schedule('books')));
    current.addEventListener('calendar.shares', live(() => schedule('calendar')));
    // Chat's engine fetches by itself (lib/chat/engine.ts); it holds no queries.
    current.addEventListener('chat.changed', live(event => emitAppEvent('unihub:chat-changed', parse<{ conversation_id?: string }>(event)?.conversation_id ?? null)));
    current.addEventListener('chat.device', live(() => emitAppEvent('unihub:chat-device')));
    current.addEventListener('chat.call', live(event => {
      const id = parse<{ call_id?: unknown }>(event)?.call_id;
      if (typeof id === 'string') emitAppEvent('unihub:chat-call', id);
    }));
    current.addEventListener('chat.presence', live(event => {
      const data = parse<{ user_id?: unknown; online?: unknown }>(event);
      if (typeof data?.user_id === 'string' && typeof data.online === 'boolean') emitAppEvent('unihub:chat-presence', { user_id: data.user_id, online: data.online });
    }));
    current.addEventListener('end', live(event => {
      const reason = parse<{ reason?: string }>(event)?.reason;
      close();
      // A signed-out or revoked session must not reconnect; the next API
      // request reports it and the session provider is replaced.
      if (reason === 'session_ended' || reason === 'signed_out') { stopped = true; return; }
      reconnectLater(reason === 'shutdown' ? 5000 : 0);
    }));
    // Close on any error and reconnect on our own schedule: the browser's
    // automatic retry neither backs off nor recovers from a refused (429/401)
    // response.
    current.onerror = live(() => {
      close();
      reconnectLater();
    });
  }

  const onOnline = () => {
    if (stopped || connected) return;
    attempts = 0;
    connect();
  };

  doc.addEventListener('visibilitychange', onVisible);
  win.addEventListener('online', onOnline);
  connect();

  return () => {
    stopped = true;
    clearTimeout(retryTimer);
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    doc.removeEventListener('visibilitychange', onVisible);
    win.removeEventListener('online', onOnline);
    close();
  };
}
