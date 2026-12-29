import { useContext, useEffect, useState } from 'react';
import { useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { useAuth } from '@/contexts/useAuth';
import { useAppLock, type AppLockArea } from '@/hooks/use-app-lock';
import { useSessionScope, type SessionScope } from '@/lib/session-scope';
import { fromBase64Url } from '@/lib/chat/bytes';
import { keptLease, readKept, writeKept, type KeptLease, type KeptRecord } from '@/lib/offline';
import { moduleForPath, type ModuleId } from '@/lib/modules';
import { lastStartPath, StartPhaseContext } from '@/lib/start-phase';

/**
 * The kept view: the lists a first screen shows, sealed on this device with
 * the start answer's view key, so a start shows the last lists at once and
 * refreshes behind them. Without a live session there is no key, so nothing
 * of it can be read offline, after sign-out or by another person.
 */
const MAX_LISTS = 60;
const MAX_LIST = 2 * 1024 * 1024;
const MAX_TOTAL = 12 * 1024 * 1024;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const WRITE_EVERY_MS = 10_000;
const HOLD_MS = 150;

interface Entry { key: QueryKey; data: unknown; at: number }
/** What the device holds of a record, without opening it. */
export interface Held { module: string; at: number; size: number }

// Key root → its module and key length: whole lists, never bodies, searches or administration.
const KEPT: Record<string, [ModuleId, number]> = {
  'mail-accounts': ['mail', 1], 'mail-folders': ['mail', 1], 'mail-unread-counts': ['mail', 2],
  'calendar-accounts': ['calendar', 1], 'calendar-calendars': ['calendar', 1], 'calendar-events': ['calendar', 2],
  contacts: ['contacts', 1],
};
/** The module of a query that is kept, or null for one that is not. */
export function keptModule(key: QueryKey): ModuleId | null {
  const [root, , , page, search, unreadOnly, view, cursor] = key;
  // A mail list's or conversation list's first page without a search or the unread filter.
  if (root === 'emails') return page === 1 && !search && !unreadOnly && (key.length === 6 || (key.length === 8 && view === 'threads' && cursor === null)) ? 'mail' : null;
  if (root === 'address-books') return key.length === 2 && key[1] === 'list' ? 'contacts' : null;
  const kept = KEPT[String(root)];
  return kept && key.length === kept[1] ? kept[0] : null;
}

/** Modules on for this person now (the start answer seeds them) and not taken away by a rule. */
function modulesOn(client: QueryClient) {
  const modules = client.getQueryData<{ id: string; enabled: boolean; policy?: unknown }[]>(['modules']) ?? [];
  return new Set(modules.filter(module => module.enabled && !module.policy).map(module => module.id));
}
const fresh = (on: Set<string>) => (held: Pick<Held, 'module' | 'at'>) => on.has(held.module) && Date.now() - held.at < MAX_AGE_MS;
// Bound to its epoch: a record cannot be opened under another one.
const additional = (lease: KeptLease) => new TextEncoder().encode(lease.epoch);

/**
 * The records to remove: those older than 7 days, and past 60 lists or 12 MB together
 * the least recently updated. A module that is off is not opened; switching it off on
 * this browser clears the offline data.
 */
export function keptOver(held: Map<string, Held>): string[] {
  let count = 0, total = 0;
  const over: string[] = [];
  for (const [id, record] of [...held].sort((a, b) => b[1].at - a[1].at)) {
    if (Date.now() - record.at >= MAX_AGE_MS) { over.push(id); continue; }
    count++;
    total += record.size;
    if (count > MAX_LISTS || total > MAX_TOTAL) over.push(id);
  }
  return over;
}

interface Keys { seal: CryptoKey; name: CryptoKey }
/** A record's id: its module, and its list's key named with the view key, so the device shows no account, folder or calendar. */
async function recordId(keys: Keys, module: string, hash: string) {
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', keys.name, new TextEncoder().encode(hash)));
  return `${module}:${Array.from(mac.subarray(0, 16), byte => byte.toString(16).padStart(2, '0')).join('')}`;
}
async function openRecord(lease: KeptLease, keys: Keys, record: KeptRecord): Promise<Entry | null> {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: record.iv, additionalData: additional(lease) }, keys.seal, record.sealed);
  const entry = JSON.parse(new TextDecoder().decode(plain));
  return Array.isArray(entry?.key) && typeof entry.at === 'number' && entry.data !== undefined && keptModule(entry.key) === record.module ? entry : null;
}

/**
 * Writes the kept lists that changed: each list its own record, at most every 10 s, in an
 * idle moment, and at once when the page is hidden; then removes what is over the limits.
 */
function startWriter(client: QueryClient, scope: SessionScope, lease: KeptLease, keys: Keys, held: Map<string, Held>) {
  let timer = 0;
  let last = 0;
  // The first write also removes records over the limits, that did not open, or of earlier versions.
  let due = true;
  const dirty = new Set<string>();
  const write = async () => {
    const put = new Map<string, KeptRecord>();
    const sizes = new Map(held);
    const hashes = [...dirty];
    dirty.clear();
    const on = modulesOn(client);
    for (const hash of hashes) {
      const query = client.getQueryCache().get(hash);
      const module = query && keptModule(query.queryKey);
      if (!query || !module || !on.has(module) || query.state.data === undefined) continue;
      const id = await recordId(keys, module, hash);
      const text = new TextEncoder().encode(JSON.stringify({ key: query.queryKey, data: query.state.data, at: query.state.dataUpdatedAt }));
      // A list too large to keep loads as before; its older record goes.
      if (text.byteLength > MAX_LIST) { sizes.set(id, { module, at: 0, size: 0 }); continue; }
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: additional(lease) }, keys.seal, text);
      put.set(id, { userId: lease.userId, module, at: query.state.dataUpdatedAt, iv, sealed });
      sizes.set(id, { module, at: query.state.dataUpdatedAt, size: sealed.byteLength });
    }
    const over = keptOver(sizes);
    over.forEach(id => put.delete(id));
    if (scope.ended) return;
    await writeKept(lease, put, over);
    held.clear();
    sizes.forEach((record, id) => { if (!over.includes(id)) held.set(id, record); });
  };
  const flush = () => {
    timer = 0;
    if (!dirty.size && !due) return;
    due = false;
    last = Date.now();
    void write().catch(() => undefined);
  };
  // WebKit has no idle callback.
  const idle = () => window.requestIdleCallback ? window.requestIdleCallback(flush, { timeout: 2_000 }) : flush();
  const schedule = () => { if (!timer) timer = window.setTimeout(idle, Math.max(0, last + WRITE_EVERY_MS - Date.now())); };
  const mark = (query: { queryHash: string }) => { dirty.add(query.queryHash); schedule(); };
  const unsubscribe = client.getQueryCache().subscribe(event => {
    if (event.type === 'updated' && event.action.type === 'success' && keptModule(event.query.queryKey)) mark(event.query);
  });
  // Lists that answered before the writer started; one restored and not refreshed yet is what its record holds.
  for (const query of client.getQueryCache().getAll()) {
    if (query.state.dataUpdatedAt && keptModule(query.queryKey) && !query.state.isInvalidated) dirty.add(query.queryHash);
  }
  schedule();
  const hidden = () => { if (document.hidden) { window.clearTimeout(timer); flush(); } };
  document.addEventListener('visibilitychange', hidden);
  return () => { unsubscribe(); window.clearTimeout(timer); document.removeEventListener('visibilitychange', hidden); };
}

/**
 * Opens the kept view once this start's answer is for the signed-in person
 * and the app lock is open, leaving out modules that are off, taken away by a
 * rule or behind a closed module lock; then keeps it up to date. Returns
 * false while the start screen should wait for it (at most 150 ms).
 */
export function useKeptView() {
  const { user, start } = useAuth();
  const lock = useAppLock();
  const client = useQueryClient();
  const scope = useSessionScope();
  const phase = useContext(StartPhaseContext);
  const userId = user?.id;
  // A device not keyed yet may be merged into another by its key, which changes the view key: kept from the next start.
  const viewKey = start && start.user.id === userId && start.device.keyed && typeof crypto !== 'undefined' && crypto.subtle ? start.view_key : null;
  const open = lock.status !== 'checking' && !lock.locked('app');
  const closed = (['mail', 'calendar', 'contacts'] as AppLockArea[]).filter(area => lock.locked(area)).join();
  const [held, setHeld] = useState(true);
  useEffect(() => {
    if (!open || !viewKey || !userId) return;
    const lease = keptLease(userId);
    if (!lease) { setHeld(false); return; }
    let live = true;
    let stopWriter = () => {};
    const release = window.setTimeout(() => setHeld(false), HOLD_MS);
    void (async () => {
      const bytes = fromBase64Url(viewKey);
      const keys: Keys = {
        seal: await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']),
        name: await crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
      };
      const kept = new Map<string, Held>();
      const restore = async (module?: string) => {
        const records = await readKept(lease, module);
        if (!live || scope.ended) return;
        const on = modulesOn(client);
        for (const [id, record] of records) {
          if (kept.has(id)) continue;
          kept.set(id, { module: record.module, at: record.at, size: record.sealed.byteLength });
          // A module locked now stays unread, and its records stay.
          if (!fresh(on)(record) || closed.split(',').includes(record.module)) continue;
          // A record that does not open (another key, damaged, malformed) is dropped and later replaced.
          const entry = await openRecord(lease, keys, record).catch(() => null);
          if (!live || scope.ended) return;
          if (!entry) { kept.set(id, { module: record.module, at: 0, size: 0 }); continue; }
          // A list that answered meanwhile is newer.
          if (client.getQueryData(entry.key) !== undefined) continue;
          // Stale, so every shown list refreshes at once. Not setQueryData: a request on its way that is given up would go back to the kept list as a fresh one.
          client.getQueryCache().build(client, client.defaultQueryOptions({ queryKey: entry.key }))
            .setState({ data: entry.data, dataUpdatedAt: entry.at, dataUpdateCount: 1, status: 'success', isInvalidated: true });
        }
      };
      // The open page's lists within the start screen's wait; the rest once the start is over.
      await restore(moduleForPath(window.location.pathname === '/' ? lastStartPath() ?? '/' : window.location.pathname));
      if (!live || scope.ended) return;
      setHeld(false);
      await phase.ready;
      if (!live || scope.ended) return;
      await restore();
      if (!live || scope.ended) return;
      stopWriter = startWriter(client, scope, lease, keys, kept);
    })().catch(() => { if (live) setHeld(false); });
    return () => { live = false; window.clearTimeout(release); stopWriter(); };
  }, [open, viewKey, userId, closed, client, scope, phase]);
  return !(held && open && viewKey);
}
