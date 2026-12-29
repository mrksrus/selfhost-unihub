import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { controlledIndexedDB } from './helpers/controlled-indexed-db';
import { captureOfflineSave, clearOfflineData, deleteOwnOfflineCopy, getOfflineSnapshotInfo, isOfflineMode, loadOfflineSession, readOfflineResponse, resolveOfflineEndpoint, saveOfflineSnapshot, setOfflineAccount, setOfflineMode, type OfflineSnapshot } from '@/lib/offline';
import { api } from '@/lib/api';
import { fetchEffectivePolicies } from '@/lib/policies-api';

const user = { id: 'A', email: 'a@example.test' };
const snapshot = (userId = 'A'): OfflineSnapshot => ({
  version: 1, userId, savedAt: '2026-09-06T10:00:00Z', bytes: 0,
  contacts: [{ id: 'name', first_name: 'Alice' }, { id: 'address', email2: 'second@example.test' }, { id: 'both', first_name: 'Bob', phone3: '123' }],
  calendars: [{ id: 'visible', is_visible: true, auto_todo_enabled: true }, { id: 'hidden', is_visible: false, auto_todo_enabled: false }],
  calendarAccounts: [{ id: 'calendar-account' }],
  events: [
    { id: 'event', calendar_id: 'visible', start_time: '2026-09-06T10:00:00Z', end_time: '2026-09-06T11:00:00Z', todo_status: null, subtasks: [{ id: 'subtask' }], attendees: [{ email: 'guest@example.test' }] },
    { id: 'hidden', calendar_id: 'hidden', start_time: '2026-09-06T10:00:00Z', end_time: '2026-09-06T11:00:00Z' },
    { id: 'done', calendar_id: 'visible', todo_status: 'done', start_time: '2026-09-06T10:00:00Z', end_time: '2026-09-06T11:00:00Z' },
    { id: 'todo', is_todo_only: true, start_time: '2026-09-06T10:00:00Z', end_time: '2026-09-06T11:00:00Z' },
  ],
  mailAccounts: [{ id: 'mail-1' }, { id: 'mail-2' }], folders: [{ slug: 'inbox' }, { slug: 'archive' }],
  emails: [
    { id: 'one', mail_account_id: 'mail-1', folder: 'inbox', is_read: false, is_starred: true, received_at: '2026-09-06T11:00:00Z', subject: 'Message one', body_text: 'Full body with searchable words', body_html: '<p>Full <b>HTML</b> body</p>', attachments: [{ id: 'attachment', offline_available: false }] },
    { id: 'two', mail_account_id: 'mail-2', folder: 'archive', is_read: false, is_starred: true, received_at: '2026-09-06T10:00:00Z', body_text: 'Archived' },
    { id: 'three', mail_account_id: 'mail-1', folder: 'inbox', is_read: true, is_starred: false, received_at: '2026-09-06T09:00:00Z', body_text: 'Read' },
  ],
});
const data = (endpoint: string) => {
  const result = resolveOfflineEndpoint(snapshot(), endpoint);
  if (!result || !('data' in result)) throw new Error('Expected an offline response');
  return result.data as Record<string, unknown>;
};
let database: ReturnType<typeof controlledIndexedDB>;
beforeEach(() => {
  localStorage.clear();
  database = controlledIndexedDB();
  vi.stubGlobal('indexedDB', database.factory);
  setOfflineAccount('A');
  setOfflineMode(false);
});
afterEach(() => { setOfflineAccount(null); setOfflineMode(false); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('offline endpoint parity', () => {
  it('reads complete message bodies without serving authentication from the snapshot', () => {
    expect(data('/mail/emails/one').email).toMatchObject({ body_html: '<p>Full <b>HTML</b> body</p>', body_text: 'Full body with searchable words' });
    expect(resolveOfflineEndpoint(snapshot(), '/auth/me')).toBeNull();
    expect(resolveOfflineEndpoint(snapshot(), '/mail/emails/not-saved'), 'not the server saying that it is gone').toMatchObject({ status: 503 });
    expect(resolveOfflineEndpoint(snapshot(), '/mail/attachments/attachment')).toMatchObject({ status: 503 });
  });
  it('previews a text part that holds HTML as its words, and opens the message as it was sent', () => {
    const saved = snapshot();
    const html = `<html><head><style>${'p{color:red}'.repeat(200)}</style></head><body><p>Your order</p></body></html>`;
    saved.emails = [html, '<b@example.test> wrote: use <b>'].map((body_text, index) => ({ id: `m${index}`, mail_account_id: 'mail-1', folder: 'inbox', received_at: `2026-09-06T1${2 - index}:00:00Z`, body_text }));
    expect(resolveOfflineEndpoint(saved, '/mail/emails')).toMatchObject({ data: { emails: [{ body_text: 'Your order' }, { body_text: '<b@example.test> wrote: use <b>' }] } });
    expect(resolveOfflineEndpoint(saved, '/mail/emails/m0')).toMatchObject({ data: { email: { body_text: html } } });
  });
  it('handles virtual starred, account filters, search, pagination and count opt-out', () => {
    expect(data('/mail/emails?folder=starred&account_id=all').emails).toHaveLength(2);
    expect(data('/mail/emails?folder=starred&account_id=mail-1&search=searchable').emails).toHaveLength(1);
    expect(data('/mail/emails?limit=1&offset=1').emails).toMatchObject([{ id: 'two' }]);
    expect(data('/mail/emails?include_count=false').pagination).toMatchObject({ total: null, totalPages: null });
    expect(data('/mail/unread-counts?include_by_account=true')).toMatchObject({ unreadByFolder: { inbox: 1, archive: 1, starred: 2 }, unreadByFolderAccount: { starred: { 'mail-1': 1, 'mail-2': 1 } } });
    expect(data('/mail/unread-counts?account_id=mail-1')).toEqual({ unreadByFolder: { inbox: 1, starred: 1 } });
  });
  it('groups the saved messages into conversations and opens one, as the server does (0.24 threaded view)', () => {
    const saved = snapshot();
    saved.emails = [
      { id: 'reply', thread_key: 'k1', mail_account_id: 'mail-1', folder: 'inbox', is_read: false, received_at: '2026-09-06T12:00:00Z', from_address: 'b@example.test', from_name: 'B' },
      { id: 'sent', thread_key: 'k1', mail_account_id: 'mail-1', folder: 'sent', is_read: true, received_at: '2026-09-06T11:30:00Z', from_address: 'me@example.test', from_name: null },
      { id: 'solo', mail_account_id: 'mail-1', folder: 'inbox', is_read: true, received_at: '2026-09-06T11:00:00Z', from_address: 'c@example.test' },
      { id: 'first', thread_key: 'k1', mail_account_id: 'mail-1', folder: 'inbox', is_read: true, received_at: '2026-09-06T10:00:00Z', from_address: 'a@example.test', from_name: 'A' },
    ];
    type Threads = { threads: Array<{ latest: { id: string } }>; pagination: { hasMore: boolean; next_cursor: string | null } };
    const resolve = <T = Record<string, unknown>>(endpoint: string) => (resolveOfflineEndpoint(saved, endpoint) as { data: T }).data;
    const inbox = resolve<Threads>('/mail/threads?folder=inbox&include_count=true');
    expect(inbox.threads).toMatchObject([
      { thread_key: 'k1', latest: { id: 'reply', body_html: null }, message_count: 2, unread_count: 1, total_count: 3,
        participants: [{ address: 'b@example.test' }, { address: 'me@example.test' }, { address: 'a@example.test' }] },
      { thread_key: null, latest: { id: 'solo' }, message_count: 1, unread_count: 0, total_count: 1 },
    ]);
    expect(inbox.pagination).toMatchObject({ total: 2, hasMore: false, next_cursor: null });
    const first = resolve<Threads>('/mail/threads?folder=inbox&limit=1');
    expect(first.threads.map(thread => thread.latest.id)).toEqual(['reply']);
    expect(first.pagination.hasMore).toBe(true);
    expect(resolve<Threads>(`/mail/threads?folder=inbox&limit=1&cursor=${first.pagination.next_cursor}`).threads.map(thread => thread.latest.id)).toEqual(['solo']);
    expect(resolve<{ messages: Array<{ id: string }> }>('/mail/emails/first/thread').messages.map(row => row.id)).toEqual(['first', 'sent', 'reply']);
    expect(resolve('/mail/emails/solo/thread')).toMatchObject({ thread_key: null, messages: [{ id: 'solo' }] });
    expect(resolveOfflineEndpoint(saved, '/mail/emails/missing/thread')).toMatchObject({ status: 404 });
  });
  it('hides snoozed messages from the lists, counts and conversations unless the snapshot says the user keeps them there', () => {
    const later = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const saved = snapshot();
    saved.emails = [
      { id: 'snoozed', thread_key: 'k1', mail_account_id: 'mail-1', folder: 'inbox', is_read: false, received_at: '2026-09-06T12:00:00Z', from_address: 'b@example.test', snoozed_until: later },
      { id: 'first', thread_key: 'k1', mail_account_id: 'mail-1', folder: 'inbox', is_read: false, received_at: '2026-09-06T10:00:00Z', from_address: 'a@example.test' },
    ];
    const view = (keepSnoozed: boolean | undefined) => {
      const resolve = <T,>(endpoint: string) => (resolveOfflineEndpoint({ ...saved, keepSnoozed }, endpoint) as { data: T }).data;
      return {
        inbox: resolve<{ emails: Array<{ id: string }> }>('/mail/emails?folder=inbox').emails.map(row => row.id),
        snoozed: resolve<{ emails: Array<{ id: string }> }>('/mail/emails?folder=snoozed').emails.map(row => row.id),
        unread: resolve<{ unreadByFolder: Record<string, number> }>('/mail/unread-counts').unreadByFolder.inbox,
        badge: resolve<{ accounts: Array<{ unread_count: number }> }>('/mail/accounts').accounts[0].unread_count,
        conversation: resolve<{ threads: Array<{ total_count: number }> }>('/mail/threads?folder=inbox').threads[0].total_count,
        opened: resolve<{ messages: Array<{ id: string }> }>('/mail/emails/first/thread').messages.map(row => row.id),
      };
    };
    // A snapshot saved before 0.25 has no keepSnoozed: hidden, as before.
    expect(view(undefined)).toEqual({ inbox: ['first'], snoozed: ['snoozed'], unread: 1, badge: 1, conversation: 1, opened: ['first'] });
    expect(view(true)).toEqual({ inbox: ['snoozed', 'first'], snoozed: ['snoozed'], unread: 2, badge: 2, conversation: 2, opened: ['first', 'snoozed'] });
  });
  it('keeps cached folders readable in snapshots saved before folder account metadata existed', () => {
    expect(data('/mail/folders?account_id=mail-1').folders).toMatchObject([{ slug: 'inbox', total_count: 2, unread_count: 1 }]);
    expect(data('/mail/folders?account_id=mail-2').folders).toMatchObject([{ slug: 'archive', total_count: 1, unread_count: 1 }]);
  });
  it('uses receiving accounts and keeps Legacy counts and folders separate', () => {
    const saved = snapshot();
    saved.folders = [
      { slug: 'inbox', is_system: true },
      { slug: 'owned', mail_account_id: 'mail-1', is_system: false },
      { slug: 'connected', is_system: false, connected_account_ids: ['mail-2'] },
    ];
    saved.emails = [
      { id: 'recovered', source_mail_account_id: 'mail-1', mail_account_id: 'mail-2', filing_account_id: 'mail-2', folder: 'connected', is_read: false },
      { id: 'legacy', mail_account_id: 'mail-1', folder: 'missing', is_legacy: true, is_read: false },
      { id: 'original', mail_account_id: 'mail-1', folder: 'owned', is_read: false },
    ];
    const resolve = (endpoint: string) => resolveOfflineEndpoint(saved, endpoint);
    expect(resolve('/mail/emails?account_id=mail-2')).toMatchObject({ data: { emails: [{ id: 'recovered', mail_account_id: 'mail-2', source_mail_account_id: 'mail-1' }] } });
    expect(resolve('/mail/emails/recovered')).toMatchObject({ data: { email: { mail_account_id: 'mail-2', source_mail_account_id: 'mail-1' } } });
    expect(resolve('/mail/emails?account_id=mail-1')).toMatchObject({ data: { emails: [{ id: 'original' }], pagination: { total: 1 } } });
    expect(resolve('/mail/emails?account_id=legacy')).toMatchObject({ data: { emails: [{ id: 'legacy', is_legacy: true }], pagination: { total: 1 } } });
    expect(resolve('/mail/folders?account_id=mail-2')).toEqual({ data: { folders: [
      { slug: 'inbox', is_system: true, connected_account_ids: [], total_count: 0, unread_count: 0, legacy_count: 0 },
      { slug: 'connected', is_system: false, connected_account_ids: ['mail-2'], total_count: 1, unread_count: 1, legacy_count: 0 },
    ] } });
    expect(resolve('/mail/folders?account_id=legacy')).toMatchObject({ data: { folders: [{ slug: 'missing', total_count: 1, unread_count: 1, legacy_count: 1 }] } });
    expect(resolve('/mail/accounts')).toMatchObject({ data: { accounts: [{ id: 'mail-1', unread_count: 1 }, { id: 'mail-2', unread_count: 1 }] } });
    expect(resolve('/mail/unread-counts?include_by_account=true')).toMatchObject({ data: { unreadByFolderAccount: { connected: { 'mail-2': 1 }, missing: { legacy: 1 }, owned: { 'mail-1': 1 } } } });
  });
  it('counts only upcoming unfinished calendar events in dashboard stats', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-06T09:00:00Z'));
    expect(data('/stats')).toMatchObject({ upcomingEvents: 2, contacts: 3, unreadEmails: 2 });
  });
  it('searches a 0.26 snapshot contact by every email, phone digits, organisation and category', () => {
    const value = (text: string) => ({ id: text, value: text, label: '', custom_label: null, preferred: false });
    const modern = { ...snapshot(), contacts: [
      { id: 'many', display_name: 'Cleo Example', name: { given: 'Cleo', family: 'Example' }, organization: { name: 'Northwind', department: null },
        emails: ['one', 'two', 'three', 'fourth@example.test'].map(value), phones: [value('+49 171 1234567')], categories: ['Choir'], nicknames: [] },
      { id: 'orgonly', display_name: 'Example Labs', name: { given: null, family: null }, organization: { name: 'Example Labs', department: null }, emails: [], phones: [value('555')], categories: [], nicknames: [] },
    ] };
    const read = (endpoint: string) => (resolveOfflineEndpoint(modern, endpoint) as { data: { contacts: { id: string }[] } }).data.contacts.map(contact => contact.id);
    expect(read('/contacts?q=fourth@')).toEqual(['many']);
    expect(read('/contacts?q=171%20123')).toEqual(['many']);
    expect(read('/contacts?q=northwind')).toEqual(['many']);
    expect(read('/contacts?q=choir')).toEqual(['many']);
    expect(read('/contacts?group=number_or_email_only')).toEqual(['orgonly']);
  });
  it('preserves contact groups and calendar filters, attendees and subtasks', () => {
    expect(data('/contacts?group=name_only').contacts).toMatchObject([{ id: 'name' }]);
    expect(data('/contacts?group=number_or_email_only&q=second').contacts).toMatchObject([{ id: 'address' }]);
    expect(data('/contacts?limit=2').has_more).toBe(true);
    expect(data('/contacts?limit=2&offset=2').contacts).toMatchObject([{ id: 'both' }]);
    expect(data('/calendar/events?visible_only=true&include_done=false').events).toMatchObject([{ id: 'event', subtasks: [{ id: 'subtask' }], attendees: [{ email: 'guest@example.test' }] }]);
    expect(data('/calendar/events?include_todos=true&respect_auto_todo=true&include_done=false').events).toHaveLength(2);
    expect(data('/calendar/events?calendar_ids=hidden').events).toMatchObject([{ id: 'hidden' }]);
    expect(data('/calendar/events?range_start=2026-09-07T00:00:00Z').events).toEqual([]);
    expect(data('/calendar/events/event').event).toMatchObject({ id: 'event', subtasks: [{ id: 'subtask' }], attendees: [{ email: 'guest@example.test' }] });
    expect(resolveOfflineEndpoint(snapshot(), '/calendar/events/not-saved')).toMatchObject({ status: 404 });
  });
});

describe('offline account ownership and durable clearing', () => {
  it('keeps content inaccessible to another account and after a storage-failed clear', async () => {
    await saveOfflineSnapshot(snapshot(), user);
    expect(await readOfflineResponse('/mail/emails/one')).toMatchObject({ data: { email: { id: 'one' } } });
    setOfflineAccount('B');
    expect(await readOfflineResponse('/mail/emails/one')).toBeNull();
    database.disable();
    await expect(clearOfflineData()).rejects.toThrow('Offline access is disabled');
    expect(await loadOfflineSession()).toBeNull();
  });
  it('keeps a calendar others share and its events, but no other person\'s row', async () => {
    const shared = { ...snapshot(), calendars: [...snapshot().calendars, { id: 'team', user_id: 'B', permission: 'read', is_visible: true, auto_todo_enabled: true }],
      events: [...snapshot().events, { id: 'meeting', user_id: 'B', calendar_id: 'team', start_time: '2026-09-06T10:00:00Z', end_time: '2026-09-06T11:00:00Z' }] };
    await saveOfflineSnapshot(shared, user);
    expect(await readOfflineResponse('/calendar/events/meeting')).toMatchObject({ data: { event: { id: 'meeting' } } });
    const foreign = { ...snapshot(), events: [...snapshot().events, { id: 'stray', user_id: 'B', calendar_id: 'visible', start_time: '2026-09-06T10:00:00Z', end_time: '2026-09-06T11:00:00Z' }] };
    await expect(saveOfflineSnapshot(foreign, user)).rejects.toThrow('invalid offline snapshot');
  });
  it('preserves the previous snapshot if the replacement exceeds browser quota', async () => {
    await saveOfflineSnapshot(snapshot(), user);
    database.failNextPut();
    await expect(saveOfflineSnapshot({ ...snapshot(), savedAt: '2026-09-06T12:00:00Z' }, user)).rejects.toThrow('previous snapshot was kept');
    expect((await getOfflineSnapshotInfo())?.savedAt).toBe('2026-09-06T10:00:00Z');
    expect(database.records.size).toBe(1);
  });
  it('cannot restore offline access when a delayed write completes after clear/logout', async () => {
    await saveOfflineSnapshot(snapshot(), user);
    database.pauseNextWrite();
    const pending = saveOfflineSnapshot({ ...snapshot(), savedAt: '2026-09-06T12:00:00Z' }, user);
    const rejected = expect(pending).rejects.toThrow('changed');
    await vi.waitFor(() => expect(database.pendingWrites()).toBe(1));
    await clearOfflineData();
    setOfflineAccount(null);
    database.releaseWrite();
    await rejected;
    expect(await loadOfflineSession()).toBeNull();
    expect(database.records.size).toBe(0);
  });
  it('does not re-enable offline reading when a pre-clear network response arrives late', async () => {
    await saveOfflineSnapshot(snapshot(), user);
    const token = captureOfflineSave(user.id);
    await clearOfflineData();
    await expect(saveOfflineSnapshot(snapshot(), user, undefined, token)).rejects.toThrow('changed');
    expect(await loadOfflineSession()).toBeNull();
  });
  it('never deletes a newer account snapshot when an older tab finishes late', async () => {
    await saveOfflineSnapshot(snapshot(), user);
    database.pauseNextWrite();
    const pending = saveOfflineSnapshot(snapshot(), user);
    const rejected = expect(pending).rejects.toThrow('changed');
    await vi.waitFor(() => expect(database.pendingWrites()).toBe(1));
    vi.resetModules();
    const otherTab = await import('@/lib/offline');
    otherTab.setOfflineAccount('B');
    await otherTab.clearOfflineData();
    await otherTab.saveOfflineSnapshot(snapshot('B'), { id: 'B', email: 'b@example.test' });
    database.releaseWrite();
    await rejected;
    expect(await otherTab.loadOfflineSession()).toMatchObject({ user: { id: 'B' } });
    expect(await readOfflineResponse('/mail/emails/one')).toBeNull();
    expect(database.records.size).toBe(1);
  });
});

describe('offline copies forbidden by a policy (0.30)', () => {
  const rules = (allowed: boolean) => new Response(JSON.stringify({
    policies: { 'offline.copies': { value: allowed ? 'allowed' : 'forbidden', source: allowed ? 'default' : 'policy', allowed, reason: allowed ? null : 'Your administrator does not allow offline copies.' } },
    revision: 2, acknowledged_revision: 2, rules: [],
    two_factor: { required: true, grace_ends_at: '2026-11-21T10:00:00.000Z' },
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });

  it('the page deletes the person’s own copy when it reads the rule, and keeps it while copies are allowed', async () => {
    await saveOfflineSnapshot(snapshot(), user);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(rules(true)).mockResolvedValueOnce(rules(false)));
    await fetchEffectivePolicies();
    expect(await loadOfflineSession()).toMatchObject({ user: { id: 'A' } });
    const answer = await fetchEffectivePolicies();
    expect(answer.policies['offline.copies']).toMatchObject({ allowed: false });
    expect(answer.two_factor).toEqual({ required: true, grace_ends_at: '2026-11-21T10:00:00.000Z' });
    expect(await loadOfflineSession()).toBeNull();
    expect(database.records.size).toBe(0);
  });

  it('a copy that is not the signed-in person’s is not theirs to delete', async () => {
    await saveOfflineSnapshot(snapshot(), user);
    setOfflineAccount('B');
    expect(await deleteOwnOfflineCopy()).toBe(false);
    setOfflineAccount(null);
    expect(await deleteOwnOfflineCopy()).toBe(false);
    expect(database.records.size).toBe(1);
  });
});

describe('offline API boundary', () => {
  it('uses saved content only for network failure, never for HTTP authentication or server errors', async () => {
    await saveOfflineSnapshot(snapshot(), user);
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);
    expect(await api.get('/mail/emails/one')).toMatchObject({ data: { email: { id: 'one' } } });
    expect(isOfflineMode()).toBe(true);
    expect(await api.get('/auth/me')).toMatchObject({ error: expect.any(String) });
    for (const status of [401, 403, 500]) {
      fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: 'Unavailable' }), { status, headers: { 'Content-Type': 'application/json' } }));
      const response = await api.get('/mail/emails/one');
      expect(response.status).toBe(status);
      expect(response.data).toBeUndefined();
    }
  });
  it('refuses state changes even when the browser claims to be online', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    setOfflineMode(true);
    expect(await api.put('/mail/emails/one/read', { is_read: true })).toMatchObject({ error: expect.stringContaining('read-only') });
    expect(await api.post('/auth/2fa/disable', {})).toMatchObject({ error: expect.stringContaining('read-only') });
    expect(await api.uploadBlob('/recordings', new Blob(['audio']))).toMatchObject({ error: expect.stringContaining('read-only') });
    // Only the side-effect-free connection check may go out, never the write.
    expect(fetchMock.mock.calls.map(([url, init]) => [String(url), init?.method])).toEqual(
      Array(3).fill(['/api/auth/signup-mode', 'GET']));
  });
});


describe('offline module preferences', () => {
  it('projects saved preferences and blocks disabled module reads', () => {
    const stored = snapshot();
    stored.modules = [{ id: 'mail', label: 'Mail', enabled: false, visible: true, background: false }];
    expect(resolveOfflineEndpoint(stored, '/modules')).toEqual({ data: { modules: stored.modules, pages: expect.any(Array) } });
    expect(resolveOfflineEndpoint(stored, '/mail/emails')).toEqual(expect.objectContaining({ status: 403 }));
  });
  it('keeps the saved pages and derives them for snapshots saved before pages existed', () => {
    const stored = snapshot();
    stored.modules = [{ id: 'calendar', label: 'Calendar and ToDo', enabled: true, visible: false, background: true }];
    const derived = resolveOfflineEndpoint(stored, '/modules') as { data: { pages: { id: string; visible: boolean }[] } };
    expect(derived.data.pages.filter(page => !page.visible).map(page => page.id)).toEqual(['calendar', 'todo']);
    stored.pages = [{ id: 'todo', label: 'ToDo', module: 'calendar', visible: true }, { id: 'old' as never, label: 'Old', module: null, visible: true }];
    expect(resolveOfflineEndpoint(stored, '/modules')).toEqual({ data: { modules: stored.modules, pages: [stored.pages[0]] } });
  });
  it('preserves default access for old snapshots', () => {
    const result = resolveOfflineEndpoint(snapshot(), '/modules') as { data: { modules: { enabled: boolean }[] } };
    expect(result.data.modules).toHaveLength(5);
    expect(result.data.modules.every(module => module.enabled)).toBe(true);
  });
  it('drops removed Games and Notes modules saved by an older snapshot', () => {
    const stored = snapshot();
    const mail = { id: 'mail' as const, label: 'Mail', enabled: true, visible: true, background: true };
    stored.modules = [mail, { ...mail, id: 'games' as never, label: 'Games' }, { ...mail, id: 'notes' as never, label: 'Notes' }];
    expect(resolveOfflineEndpoint(stored, '/modules')).toEqual({ data: { modules: [mail], pages: expect.any(Array) } });
  });
});
