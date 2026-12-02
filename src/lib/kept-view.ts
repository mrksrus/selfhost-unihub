import { useEffect, useState } from 'react';
import { hashKey, useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { useAuth } from '@/contexts/useAuth';
import { useAppLock, type AppLockArea } from '@/hooks/use-app-lock';
import { useSessionScope, type SessionScope } from '@/lib/session-scope';
import { fromBase64Url } from '@/lib/chat/bytes';
import { keptLease, readKept, writeKept, type KeptLease } from '@/lib/offline';
import type { ModuleId } from '@/lib/modules';

/**
 * The kept view: the lists a first screen shows, sealed on this device with
 * the start answer's view key, so a start shows the last lists at once and
 * refreshes behind them. Without a live session there is no key, so nothing
 * of it can be read offline, after sign-out or by another person.
 */
const MAX_QUERIES = 40;
const MAX_TEXT = 1.5 * 1024 * 1024;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const WRITE_EVERY_MS = 10_000;
const HOLD_MS = 150;

interface Entry { key: QueryKey; data: unknown; at: number }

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
const fresh = (on: Set<string>) => (entry: Entry) => on.has(keptModule(entry.key) ?? '') && Date.now() - entry.at < MAX_AGE_MS;
// Bound to its epoch: a record cannot be opened under another one.
const additional = (lease: KeptLease) => new TextEncoder().encode(lease.epoch);

async function openKept(lease: KeptLease, key: CryptoKey): Promise<Entry[]> {
  const record = await readKept(lease);
  if (!record) return [];
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: record.iv, additionalData: additional(lease) }, key, record.sealed);
  const entries: unknown = JSON.parse(new TextDecoder().decode(plain));
  return Array.isArray(entries) ? entries.filter((entry): entry is Entry => Array.isArray(entry?.key) && typeof entry.at === 'number' && entry.data !== undefined) : [];
}

/** The kept queries of the cache over those carried from the record, newest first, within the limits. */
export function keptEntries(client: QueryClient, carried: Entry[]): Entry[] {
  const byKey = new Map(carried.map(entry => [hashKey(entry.key), entry]));
  for (const query of client.getQueryCache().getAll()) {
    if (query.state.data !== undefined && query.state.dataUpdatedAt && keptModule(query.queryKey)) byKey.set(query.queryHash, { key: query.queryKey, data: query.state.data, at: query.state.dataUpdatedAt });
  }
  const entries = [...byKey.values()].filter(fresh(modulesOn(client))).sort((a, b) => b.at - a.at).slice(0, MAX_QUERIES).map(entry => ({ entry, text: JSON.stringify(entry) }));
  let total = entries.reduce((sum, { text }) => sum + text.length, 0);
  // Largest first, so many small lists outlast one large contact list.
  for (const { text } of [...entries].sort((a, b) => b.text.length - a.text.length)) {
    if (total <= MAX_TEXT) break;
    total -= text.length;
    entries.splice(entries.findIndex(item => item.text === text), 1);
  }
  return entries.map(({ entry }) => entry);
}

async function sealKept(client: QueryClient, scope: SessionScope, lease: KeptLease, key: CryptoKey, carried: Entry[]) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: additional(lease) }, key, new TextEncoder().encode(JSON.stringify(keptEntries(client, carried))));
  if (!scope.ended) await writeKept(lease, { userId: lease.userId, iv, sealed });
}

/** Writes after a kept query changed, at most every 10 s, in an idle moment, and at once when the page is hidden. */
function startWriter(client: QueryClient, write: () => Promise<void>) {
  let timer = 0;
  let dirty = false;
  let last = 0;
  const flush = () => {
    timer = 0;
    if (!dirty) return;
    dirty = false;
    last = Date.now();
    void write().catch(() => undefined);
  };
  // WebKit has no idle callback.
  const idle = () => window.requestIdleCallback ? window.requestIdleCallback(flush, { timeout: 2_000 }) : flush();
  const unsubscribe = client.getQueryCache().subscribe(event => {
    if (event.type !== 'updated' || event.action.type !== 'success' || !keptModule(event.query.queryKey)) return;
    dirty = true;
    if (!timer) timer = window.setTimeout(idle, Math.max(0, last + WRITE_EVERY_MS - Date.now()));
  });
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
      const key = await crypto.subtle.importKey('raw', fromBase64Url(viewKey), 'AES-GCM', false, ['encrypt', 'decrypt']);
      // A record that does not open (another key, damaged, malformed) is dropped and later replaced.
      const opened = await openKept(lease, key).catch(() => []);
      if (!live || scope.ended) return;
      const on = modulesOn(client);
      const carried = opened.filter(fresh(on));
      for (const entry of carried) {
        // A list that answered meanwhile is newer; a module locked now stays unread.
        if (closed.split(',').includes(keptModule(entry.key)!) || client.getQueryData(entry.key) !== undefined) continue;
        client.setQueryData(entry.key, entry.data, { updatedAt: entry.at });
        // Stale, so every shown list refreshes at once.
        void client.invalidateQueries({ queryKey: entry.key, exact: true, refetchType: 'none' });
      }
      setHeld(false);
      stopWriter = startWriter(client, () => sealKept(client, scope, lease, key, carried));
    })().catch(() => { if (live) setHeld(false); });
    return () => { live = false; window.clearTimeout(release); stopWriter(); };
  }, [open, viewKey, userId, closed, client, scope]);
  return !(held && open && viewKey);
}
