import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, QueryObserver, type QueryKey } from '@tanstack/react-query';
import { IDBFactory } from 'fake-indexeddb';
import { SessionScopeContext, type SessionScope } from '@/lib/session-scope';
import { clearOfflineData, keptLease, readKept, setOfflineAccount } from '@/lib/offline';
import { keptModule, keptOver, useKeptView } from '@/lib/kept-view';
import { toBase64Url } from '@/lib/chat/bytes';

let auth: { user: { id: string } | null; start: { user: { id: string }; view_key: string; device: { keyed: boolean } } | null };
let lock: { status: string; locked: (area: string) => boolean };
vi.mock('@/contexts/useAuth', () => ({ useAuth: () => auth }));
vi.mock('@/hooks/use-app-lock', () => ({ useAppLock: () => lock }));

const keyOf = (byte: number) => toBase64Url(new Uint8Array(32).fill(byte));
const ON = [{ id: 'mail', enabled: true }, { id: 'calendar', enabled: true }, { id: 'contacts', enabled: true }];
const ACCOUNTS: QueryKey = ['mail-accounts'];
const INBOX: QueryKey = ['emails', 'all', 'inbox', 1, '', false];
const SEARCH: QueryKey = ['emails', 'all', 'inbox', 1, 'invoice', false];
const CALENDARS: QueryKey = ['calendar-calendars'];
const CONTACTS: QueryKey = ['contacts'];
// Larger than one list used to be allowed to be.
const contacts = Array.from({ length: 25_000 }, (_, index) => ({ id: `c-${index}`, name: `Person ${index}`, email: `person-${index}@example.com` }));

interface Start { userId?: string; startFor?: string; keyed?: boolean; viewKey?: string; status?: string; locked?: string[]; modules?: object[] }
function setLock(status: string, locked: string[] = []) {
  lock = { status, locked: area => status === 'locked' || (area !== 'app' && locked.includes(area)) };
}
/** One session of the page: a new query client seeded with the modules, as a start seeds it. */
function startSession({ userId = 'A', startFor = userId, keyed = true, viewKey = keyOf(1), status = 'off', locked = [], modules = ON }: Start = {}) {
  setOfflineAccount(userId);
  auth = { user: { id: userId }, start: { user: { id: startFor }, view_key: viewKey, device: { keyed } } };
  setLock(status, locked);
  const client = new QueryClient();
  client.setQueryData(['modules'], modules);
  const scope: SessionScope = { ended: false };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <SessionScopeContext.Provider value={scope}><QueryClientProvider client={client}>{children}</QueryClientProvider></SessionScopeContext.Provider>
  );
  const hook = renderHook(() => useKeptView(), { wrapper });
  return { client, scope, hook };
}
function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}
/** Every record key in the offline database, whatever its epoch. */
const records = () => new Promise<IDBValidKey[]>((resolve, reject) => {
  const request = indexedDB.open('unihub-offline-v1', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('snapshot');
  request.onsuccess = () => {
    const keys = request.result.transaction('snapshot').objectStore('snapshot').getAllKeys();
    keys.onsuccess = () => { request.result.close(); resolve(keys.result); };
    keys.onerror = () => reject(keys.error);
  };
});
const stored = async (userId = 'A') => { const lease = keptLease(userId); return lease ? (await readKept(lease)).size : 0; };
/** A first session that saw the inbox, its accounts, a search and the calendars, written when the page was hidden. */
async function keepLists() {
  const first = startSession();
  await waitFor(() => expect(first.hook.result.current).toBe(true));
  await act(async () => {
    first.client.setQueryData(ACCOUNTS, [{ id: 'mail-1' }]);
    first.client.setQueryData(INBOX, { emails: [{ id: 'one', subject: 'Kept' }] });
    first.client.setQueryData(SEARCH, { emails: [{ id: 'two' }] });
    first.client.setQueryData(CALENDARS, [{ id: 'work' }]);
    first.client.setQueryData(CONTACTS, contacts);
    setHidden(true);
  });
  await waitFor(async () => expect(await stored()).toBe(4));
  setHidden(false);
  first.hook.unmount();
  first.scope.ended = true;
}
// Long enough for a record to be read, opened and written when nothing stops it.
const settled = () => act(() => new Promise(resolve => setTimeout(resolve, 300)));

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('indexedDB', new IDBFactory());
});
afterEach(() => { setOfflineAccount(null); setHidden(false); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('the kept view', () => {
  it('shows the last lists after the app lock opens, stale so they refresh, and nothing that is not kept', async () => {
    await keepLists();
    const decrypt = vi.spyOn(crypto.subtle, 'decrypt');
    const next = startSession({ status: 'locked' });
    await settled();
    // Not even opened while locked.
    expect(decrypt).not.toHaveBeenCalled();
    expect(next.client.getQueryData(INBOX)).toBeUndefined();
    // An answer that came in meanwhile is newer than the kept one.
    next.client.setQueryData(ACCOUNTS, [{ id: 'mail-1' }, { id: 'mail-new' }]);
    act(() => setLock('unlocked'));
    next.hook.rerender();
    await waitFor(() => expect(next.client.getQueryData(INBOX)).toEqual({ emails: [{ id: 'one', subject: 'Kept' }] }));
    expect(next.client.getQueryState(INBOX)?.isInvalidated).toBe(true);
    expect(next.client.getQueryData(ACCOUNTS)).toEqual([{ id: 'mail-1' }, { id: 'mail-new' }]);
    expect(next.client.getQueryData(SEARCH)).toBeUndefined();
    expect(next.client.getQueryData(CONTACTS)).toEqual(contacts);
    expect(next.hook.result.current).toBe(true);
  });

  it('brings a list its page is asking for, and one given up before the answer is asked for again', async () => {
    await keepLists();
    const next = startSession();
    const ask = vi.fn(() => new Promise<never>(() => {}));
    const inbox = new QueryObserver(next.client, { queryKey: INBOX, staleTime: Infinity, queryFn: ({ signal }) => { void signal; return ask(); } });
    // The page leaves the view before its answer and comes back: the accounts were not known yet.
    const leave = inbox.subscribe(() => {});
    await waitFor(() => expect(inbox.getCurrentResult().data).toEqual({ emails: [{ id: 'one', subject: 'Kept' }] }));
    leave();
    inbox.subscribe(() => {});
    expect(ask).toHaveBeenCalledTimes(2);
    inbox.destroy();
  });

  it('opens nothing for another person, without this person\'s start answer, or with another key', async () => {
    await keepLists();
    const other = startSession({ userId: 'B' });
    await waitFor(() => expect(other.hook.result.current).toBe(true));
    await settled();
    expect(other.client.getQueryData(INBOX)).toBeUndefined();
    other.hook.unmount();

    await keepLists();
    const signedIn = startSession({ startFor: 'B' });
    await settled();
    expect(signedIn.client.getQueryData(INBOX)).toBeUndefined();
    signedIn.hook.unmount();

    // A device without its key yet may become another device record, with another view key.
    const unkeyed = startSession({ keyed: false });
    await settled();
    expect(unkeyed.client.getQueryData(INBOX)).toBeUndefined();
    unkeyed.hook.unmount();

    await keepLists();
    const rotated = startSession({ viewKey: keyOf(3) });
    await settled();
    expect(rotated.client.getQueryData(INBOX)).toBeUndefined();
    expect(rotated.hook.result.current).toBe(true);
  });

  it('leaves out the lists of a module switched off, taken away by a rule or behind its own closed lock', async () => {
    await keepLists();
    const off = startSession({ modules: [{ id: 'mail', enabled: true, policy: { key: 'modules.mail' } }, { id: 'calendar', enabled: false }] });
    await settled();
    expect(off.client.getQueryData(INBOX)).toBeUndefined();
    expect(off.client.getQueryData(CALENDARS)).toBeUndefined();
    off.hook.unmount();

    const lockedMail = startSession({ status: 'unlocked', locked: ['mail'] });
    await waitFor(() => expect(lockedMail.client.getQueryData(CALENDARS)).toEqual([{ id: 'work' }]));
    expect(lockedMail.client.getQueryData(INBOX)).toBeUndefined();
  });

  it('is removed by a clear, and a writer of the old epoch or an ended session writes nothing', async () => {
    await keepLists();
    const writer = startSession();
    await waitFor(() => expect(writer.client.getQueryData(INBOX)).toBeDefined());
    await act(() => clearOfflineData());
    expect(await records()).toEqual([]);
    await act(async () => { writer.client.setQueryData(ACCOUNTS, [{ id: 'mail-2' }]); setHidden(true); });
    await settled();
    expect(await records()).toEqual([]);
    setHidden(false);
    const after = startSession();
    await settled();
    expect(after.client.getQueryData(INBOX)).toBeUndefined();

    after.scope.ended = true;
    await act(async () => { after.client.setQueryData(ACCOUNTS, [{ id: 'mail-3' }]); setHidden(true); });
    await settled();
    expect(await records()).toEqual([]);
  });
});

describe('what is kept', () => {
  it('only first screens: no message, search, unread filter, later page, administration or chat', () => {
    expect([ACCOUNTS, INBOX, CALENDARS, ['emails', 'all', 'inbox', 1, '', false, 'threads', null], ['address-books', 'list'], ['contacts']].map(keptModule))
      .toEqual(['mail', 'mail', 'calendar', 'mail', 'contacts', 'contacts']);
    expect([SEARCH, ['emails', 'all', 'inbox', 2, '', false], ['emails', 'all', 'inbox', 1, '', true], ['emails', 'all', 'inbox', 2, '', false, 'threads', 'c'],
      ['mail-email', 'one'], ['mail-thread', 'one'], ['contacts', 'detail', 'x'], ['address-books', 'admin'], ['modules'], ['chat'], ['admin-users']].map(keptModule).every(module => module === null)).toBe(true);
  });

  it('keeps 60 lists and 12 MB, dropping the least recently updated, and none older than 7 days', () => {
    const now = Date.now();
    const MB = 1024 * 1024;
    const many = new Map(Array.from({ length: 62 }, (_, index) => [`mail:${index}`, { module: 'mail', at: now - index, size: 1 }]));
    expect(keptOver(many)).toEqual(['mail:60', 'mail:61']);
    const large = new Map([
      ['contacts:new', { module: 'contacts', at: now, size: 2 * MB }],
      ['mail:a', { module: 'mail', at: now - 1, size: 2 * MB }],
      ['mail:b', { module: 'mail', at: now - 2, size: 2 * MB }],
      ['mail:c', { module: 'mail', at: now - 3, size: 2 * MB }],
      ['mail:d', { module: 'mail', at: now - 4, size: 2 * MB }],
      ['mail:e', { module: 'mail', at: now - 5, size: 2 * MB }],
      ['mail:oldest', { module: 'mail', at: now - 6, size: 1 }],
      ['mail:aged', { module: 'mail', at: now - 8 * 24 * 60 * 60 * 1000, size: 1 }],
    ]);
    expect(keptOver(large).sort()).toEqual(['mail:aged', 'mail:oldest']);
  });
});
