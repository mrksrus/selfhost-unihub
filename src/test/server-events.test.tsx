import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { api } from '@/lib/api';
import { ServerEventsProvider } from '@/components/ServerEventsProvider';
import { SessionQueryProvider } from '@/components/SessionQueryProvider';
import { useServerEventsConnected } from '@/hooks/use-server-events';
import { useMailSyncJobs, type MailSyncJob } from '@/hooks/use-mail-sync-jobs';
import { useMailList } from '@/hooks/use-mail-queries';
import { setOfflineMode } from '@/lib/offline';
import { mailQueryKeys, showRequestedFlagInMailLists, type MailAccount } from '@/lib/mail-api';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

class MockEventSource {
  static instances: MockEventSource[] = [];
  listeners = new Map<string, ((event: MessageEvent) => void)[]>();
  onerror: ((event: Event) => void) | null = null;
  closed = false;
  constructor(public url: string, public init?: EventSourceInit) { MockEventSource.instances.push(this); }
  addEventListener(type: string, listener: (event: MessageEvent) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  close() { this.closed = true; }
  emit(type: string, data: unknown = {}) {
    for (const listener of this.listeners.get(type) ?? []) listener(new MessageEvent(type, { data: JSON.stringify(data) }));
  }
  fail() { this.onerror?.(new Event('error')); }
  static get latest() { return MockEventSource.instances[MockEventSource.instances.length - 1]; }
}

let client: QueryClient;
let hidden = false;
const tick = (ms = 10) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const emit = (type: string, data: unknown = {}) => act(() => { MockEventSource.latest.emit(type, data); });

function Status() {
  return <div>{useServerEventsConnected() ? 'live' : 'polling'}</div>;
}
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}><ServerEventsProvider enabled>{children}</ServerEventsProvider></QueryClientProvider>
);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-01T12:00:00Z'));
  vi.clearAllMocks();
  MockEventSource.instances = [];
  vi.stubGlobal('EventSource', MockEventSource);
  hidden = false;
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => hidden ? 'hidden' : 'visible' });
  setOfflineMode(false);
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('live status stream', () => {
  it('opens one credentialed stream per session and reports when it is live', async () => {
    render(<Status />, { wrapper });
    expect(MockEventSource.instances).toHaveLength(1);
    expect(MockEventSource.latest.url).toBe('/api/events');
    expect(MockEventSource.latest.init).toEqual({ withCredentials: true });
    expect(screen.getByText('polling')).toBeInTheDocument();
    await emit('ready', { v: 1 });
    expect(screen.getByText('live')).toBeInTheDocument();
  });

  it('opens no stream unless the session asks for live updates, and closes it with the session', () => {
    const view = render(<SessionQueryProvider><Status /></SessionQueryProvider>);
    expect(MockEventSource.instances).toHaveLength(0);
    view.rerender(<SessionQueryProvider key="b" liveUpdates><Status /></SessionQueryProvider>);
    expect(MockEventSource.instances).toHaveLength(1);
    view.rerender(<SessionQueryProvider key="c" liveUpdates><Status /></SessionQueryProvider>);
    expect(MockEventSource.instances[0].closed).toBe(true);
    expect(MockEventSource.instances).toHaveLength(2);
    view.unmount();
    expect(MockEventSource.instances[1].closed).toBe(true);
  });

  it('turns job, operation and list events into coalesced query invalidations', async () => {
    renderHook(() => useQueryClient(), { wrapper });
    await emit('ready');
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await emit('mail.job', { accountId: 'a', state: 'running' });
    await emit('mail.job', { accountId: 'a', state: 'running' });
    await emit('mail.job', { accountId: 'a', state: 'idle' });
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenLastCalledWith({ queryKey: ['mail-sync-jobs'] });
    await tick(1500);
    expect(invalidate).toHaveBeenCalledTimes(2);
    await emit('mail.operation', { accountId: 'a', operationIds: ['op'], state: 'confirmed' });
    expect(invalidate).toHaveBeenLastCalledWith({ queryKey: ['mail-writebacks'] });
  });

  it('refreshes only the lists of the changed account plus counts', async () => {
    const queries = [['emails', 'a', 'inbox', 1, '', false], ['emails', 'b', 'inbox', 1, '', false], ['emails', 'all', 'inbox', 1, '', false],
      ['mail-unread-counts', 'a'], ['mail-folders'], ['contacts']];
    renderHook(() => useQueryClient(), { wrapper });
    await emit('ready');
    for (const key of queries) client.setQueryData(key, { emails: [] });
    await emit('mail.changed', { accountId: 'a', reason: 'import' });
    const stale = queries.filter(key => client.getQueryState(key)?.isInvalidated).map(key => key.slice(0, 2).join(':'));
    expect(stale).toEqual(['emails:a', 'emails:all', 'mail-unread-counts:a']);
  });

  it('refreshes calendar queries and the mail account calendar section after a calendar change', async () => {
    const queries = [['calendar-events', 'x'], ['calendar-accounts'], ['calendar-calendars'], ['upcoming-events'], ['mail-calendar', 'm1'],
      ['calendar-provider-calendars', 'c1'], ['emails', 'a', 'inbox', 1, '', false]];
    renderHook(() => useQueryClient(), { wrapper });
    await emit('ready');
    for (const key of queries) client.setQueryData(key, []);
    const stale = () => queries.filter(key => client.getQueryState(key)?.isInvalidated).map(key => String(key[0]));
    // A sync that changed no event refreshes only the account status.
    await emit('calendar.changed', { accountId: 'c1', reason: 'status' });
    expect(stale()).toEqual(['calendar-accounts', 'mail-calendar']);
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    await emit('calendar.changed', { accountId: 'c1', reason: 'sync' });
    expect(stale()).toEqual(['calendar-events', 'calendar-accounts', 'calendar-calendars', 'upcoming-events', 'mail-calendar', 'calendar-provider-calendars']);
  });

  it('refreshes the shared books, their bins and personal contact details after a books hint, nothing else', async () => {
    const queries = [['address-books', 'list'], ['address-books', 'book', 'b1', 'contacts'], ['bin', 'book', 'b1'], ['contacts', 'detail', 'c1'], ['contacts'], ['emails', 'a']];
    renderHook(() => useQueryClient(), { wrapper });
    await emit('ready');
    for (const key of queries) client.setQueryData(key, []);
    await emit('contacts.books', {});
    const stale = queries.filter(key => client.getQueryState(key)?.isInvalidated).map(key => key.join(':'));
    expect(stale).toEqual(['address-books:list', 'address-books:book:b1:contacts', 'bin:book:b1', 'contacts:detail:c1']);
  });

  it('does not refetch while the tab is hidden and catches up when it is shown', async () => {
    renderHook(() => useQueryClient(), { wrapper });
    await emit('ready');
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    hidden = true;
    await emit('mail.job', { accountId: 'a', state: 'running' });
    await tick(5000);
    expect(invalidate).not.toHaveBeenCalled();
    hidden = false;
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['mail-sync-jobs'] });
  });

  it('backs off exponentially after errors and catches up after reconnecting', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(1);
    render(<Status />, { wrapper });
    await emit('ready');
    act(() => MockEventSource.latest.fail());
    expect(screen.getByText('polling')).toBeInTheDocument();
    expect(MockEventSource.instances[0].closed).toBe(true);
    await tick(1999);
    expect(MockEventSource.instances).toHaveLength(1);
    await tick(1);
    expect(MockEventSource.instances).toHaveLength(2);
    act(() => MockEventSource.latest.fail());
    await tick(3999);
    expect(MockEventSource.instances).toHaveLength(2);
    await tick(1);
    expect(MockEventSource.instances).toHaveLength(3);
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await emit('ready');
    expect(screen.getByText('live')).toBeInTheDocument();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['mail-sync-jobs'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['mail-writebacks'] });
  });

  it('asks again for what failed on the open page once the stream is there, also a query that neither retries nor refetches by itself', async () => {
    const queryFn = vi.fn().mockRejectedValueOnce(new Error('no connection')).mockResolvedValue('answer');
    function Page() {
      const { data, isLoadingError } = useQuery({ queryKey: ['page'], queryFn, retry: false, refetchOnReconnect: false });
      return <p>{isLoadingError ? 'failed' : data}</p>;
    }
    render(<SessionQueryProvider liveUpdates><Page /></SessionQueryProvider>);
    await tick();
    expect(screen.getByText('failed')).toBeInTheDocument();
    await emit('ready');
    await tick();
    expect(screen.getByText('answer')).toBeInTheDocument();
    expect(queryFn).toHaveBeenCalledTimes(2);
  });

  it('never reconnects a stream the server ended for a signed-out session', async () => {
    render(<Status />, { wrapper });
    await emit('ready');
    await emit('end', { reason: 'session_ended' });
    expect(screen.getByText('polling')).toBeInTheDocument();
    await tick(10 * 60_000);
    expect(MockEventSource.instances).toHaveLength(1);
  });

  it('waits before reconnecting after a server shutdown', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    render(<Status />, { wrapper });
    await emit('ready');
    await emit('end', { reason: 'shutdown' });
    await tick(4999);
    expect(MockEventSource.instances).toHaveLength(1);
    await tick(1);
    expect(MockEventSource.instances).toHaveLength(2);
  });
});

describe('polling fallback', () => {
  const accounts: MailAccount[] = [{ id: 'account', email_address: 'person@example.test', display_name: 'Test', provider: 'custom', is_active: true, last_synced_at: null }];
  const job = (state: MailSyncJob['state']): MailSyncJob => ({ account_id: 'account', state, processed: 0,
    phase: null, total: null, started_at: null, updated_at: null, error: null });

  it('slows status polling while live and restores it when the stream fails', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { accounts: [job('running')] } });
    renderHook(() => useMailSyncJobs(accounts), { wrapper });
    await tick();
    expect(api.get).toHaveBeenCalledTimes(1);
    await emit('ready');
    await tick(30_000);
    expect(api.get).toHaveBeenCalledTimes(1);
    // A job event refetches immediately instead of waiting for a poll.
    await emit('mail.job', { accountId: 'account', state: 'running' });
    await tick();
    expect(api.get).toHaveBeenCalledTimes(2);
    act(() => MockEventSource.latest.fail());
    await tick(3000);
    expect(api.get).toHaveBeenCalledTimes(3);
  });

  it('shows the progress of the running job from its events and refetches only when a job starts or ends', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { accounts: [{ ...job('running'), job_id: 'j1', phase: 'history', processed: 5 }] } });
    const { result } = renderHook(() => useMailSyncJobs(accounts), { wrapper });
    await tick();
    await emit('ready');
    await emit('mail.job', { accountId: 'account', jobId: 'j1', kind: 'history', state: 'running', phase: 'history', processed: 128, total: null });
    await emit('mail.job', { accountId: 'account', jobId: 'j1', kind: 'history', state: 'running', phase: 'history', processed: 256, total: null });
    await tick(2000);
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(result.current.jobs.data?.[0]).toMatchObject({ job_id: 'j1', state: 'running', phase: 'history', processed: 256 });
    // Another job of the account and the end of this one come from the server.
    await emit('mail.job', { accountId: 'account', jobId: 'j2', kind: 'flags', state: 'running', phase: 'flags', processed: 1, total: null });
    await tick();
    expect(api.get).toHaveBeenCalledTimes(2);
    await tick(2000);
    await emit('mail.job', { accountId: 'account', jobId: 'j1', kind: 'history', state: 'idle', phase: null, processed: null, total: null });
    await tick();
    expect(api.get).toHaveBeenCalledTimes(3);
  });

  it('while live, leaves a finished job\'s list refresh to the server\'s change event, but not a failed one\'s', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { accounts: [job('running')] } });
    renderHook(() => useMailSyncJobs(accounts), { wrapper });
    await tick();
    await emit('ready');
    const invalidation = vi.spyOn(client, 'invalidateQueries');
    const lists = () => invalidation.mock.calls.filter(([filter]) => filter?.queryKey === mailQueryKeys.all).length;
    const jobEnds = async (state: MailSyncJob['state']) => {
      vi.mocked(api.get).mockResolvedValue({ data: { accounts: [job(state)] } });
      await emit('mail.job', { accountId: 'account', state });
      await tick(2000);
    };
    await jobEnds('idle');
    expect(lists()).toBe(0);
    await jobEnds('running');
    await jobEnds('error');
    expect(lists()).toBe(1);
  });

  it('while live, an open mail list is not asked again by the clock; without the stream it is', async () => {
    const filters = { account: 'all', folder: 'inbox', page: 1, search: '', unreadOnly: false };
    vi.mocked(api.get).mockImplementation(async (path: string) => path === '/mail/sync/status' ? { data: { accounts: [] } }
      : { data: { emails: [], pagination: { total: 0, limit: 50, offset: 0, page: 1, totalPages: 1 } } });
    const listRequests = () => vi.mocked(api.get).mock.calls.filter(([path]) => String(path).startsWith('/mail/emails?')).length;
    // Opening Mail is the list's query starting to be used again.
    const view = renderHook(({ shown }) => useMailList(filters, shown), { wrapper, initialProps: { shown: false } });
    const show = async (shown: boolean) => { view.rerender({ shown }); await tick(); };
    await emit('ready');
    await show(true);
    await show(false);
    await tick(61_000);
    await show(true);
    expect(listRequests()).toBe(1);
    // A list-change event still asks again.
    await emit('mail.changed', { accountId: 'account', reason: 'import' });
    await tick(2000);
    expect(listRequests()).toBe(2);
    await show(false);
    act(() => MockEventSource.latest.fail());
    await tick(61_000);
    await show(true);
    expect(listRequests()).toBe(3);
  });

  describe('a message that arrives while Mail opens', () => {
    const filters = { account: 'all', folder: 'inbox', page: 1, search: '', unreadOnly: false };
    const page = (...ids: string[]) => ({ data: { emails: ids.map(id => ({ id, is_read: false })), pagination: { total: null, limit: 50, offset: 0, page: 1, totalPages: null } } });
    const open = () => renderHook(({ shown }) => useMailList(filters, shown), { wrapper, initialProps: { shown: true } });
    const shows = (view: ReturnType<typeof open>) => view.result.current.data?.emails.map(email => email.id);

    it('is listed when the first answer was read before it, however the change was told', async () => {
      let answer = (_value: unknown) => {};
      vi.mocked(api.get).mockImplementationOnce(() => new Promise(resolve => { answer = resolve as typeof answer; })).mockResolvedValue(page('new'));
      const view = open();
      await emit('ready');
      await emit('mail.changed', { accountId: 'account', reason: 'import' });
      await tick(2000);
      await act(async () => answer(page()));
      await tick();
      expect(shows(view)).toEqual(['new']);
      expect(api.get).toHaveBeenCalledTimes(2);
    });

    it('is listed when it came between the answer and the stream', async () => {
      vi.mocked(api.get).mockResolvedValueOnce(page()).mockResolvedValue(page('new'));
      const view = open();
      await tick();
      expect(shows(view)).toEqual([]);
      await emit('ready');
      await tick();
      expect(shows(view)).toEqual(['new']);
    });

    it('is listed when another list was changed by hand before this one is opened', async () => {
      vi.mocked(api.get).mockResolvedValueOnce(page('old')).mockResolvedValue(page('new', 'old'));
      const view = renderHook(({ shown }) => useMailList(filters, shown), { wrapper, initialProps: { shown: false } });
      await emit('ready');
      view.rerender({ shown: true });
      await tick();
      view.rerender({ shown: false });
      await emit('mail.changed', { accountId: 'account', reason: 'import' });
      showRequestedFlagInMailLists(client, ['elsewhere'], { is_read: true });
      view.rerender({ shown: true });
      await tick();
      expect(shows(view)).toEqual(['new', 'old']);
    });
  });
});
