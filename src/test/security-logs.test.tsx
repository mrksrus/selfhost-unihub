import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { ActivityNotice } from '@/components/settings/ActivityNotice';
import { LogsAppLog } from '@/components/security/LogsAppLog';
import { SecurityEvents } from '@/components/security/SecurityEvents';
import { ADMIN, mountSignedIn, stubBrowserApis } from './helpers/data-safety';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

const today = new Date().toISOString();

beforeEach(() => stubBrowserApis());
afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe('Admin › Security › Events', () => {
  it('pages back through older entries with the server cursor and keeps the chosen kind', async () => {
    const entry = (id: string, action: string, details: Record<string, string> | null = null) => ({
      id, createdAt: today, action, details, ipAddress: '203.0.113.5', requestId: null, label: { name: 'Office', mode: 'allowed' },
      actor: { id: 'admin-1', email: 'admin@example.test' }, target: { id: 'user-2', email: 'person@example.test' },
    });
    vi.mocked(api.get).mockImplementation(async (path: string) => path.startsWith('/admin/users') ? { data: { users: [] } }
      : path.includes('before=') ? { data: { entries: [entry('e2', 'admin.password_reset')], cursor: null } }
      : { data: { entries: [entry('e1', 'admin.role_changed', { role: 'admin' })], cursor: `${today}|e1` } });
    mountSignedIn(<SecurityEvents />, { user: ADMIN });

    expect(await screen.findByText('Changed the role to admin')).toBeInTheDocument();
    expect(screen.getByText('person@example.test · by admin@example.test')).toBeInTheDocument();
    expect(screen.getByText('203.0.113.5 (Office)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Administration' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Show older' }));
    expect(await screen.findByText('Set a new password')).toBeInTheDocument();
    expect(api.get).toHaveBeenLastCalledWith(`/admin/audit?kind=administration&before=${encodeURIComponent(`${today}|e1`)}`, expect.anything());
    expect(screen.queryByRole('button', { name: 'Show older' })).not.toBeInTheDocument();
  });
});

describe('Admin › Logs › App log', () => {
  const line = (msg: string, level: string) => ({ time: '2026-12-06T14:02:00.000Z', level, area: 'MAIL', section: 'mail', msg });
  // The ten days up to 6 December, newest first.
  const days = Array.from({ length: 10 }, (_, index) => ({ day: new Date(Date.UTC(2026, 11, 6 - index)).toISOString().slice(0, 10), bytes: 2048 }));
  const summary = { data: { settings: { activity_retention_days: 90, level: 'normal', debug_until: null }, activity: false, days } };
  const page = (lines: unknown[], next: string | null = null, scanned_bytes = 2048) => ({ data: { from: days[0].day, to: days[0].day, lines, next, scanned_bytes } });
  const asked = () => vi.mocked(api.get).mock.calls.map(([path]) => String(path)).filter(path => path.startsWith('/admin/logs/app'));

  it('never shows a late answer for a level that is no longer chosen', async () => {
    let answerWarnings: (answer: { data: unknown }) => void = () => {};
    vi.mocked(api.get).mockImplementation((path: string) => {
      if (path === '/admin/logs') return Promise.resolve(summary);
      if (path.startsWith('/admin/users')) return Promise.resolve({ data: { users: [] } });
      if (/level=error%2Cwarn(&|$)/.test(path)) return new Promise(resolve => { answerWarnings = resolve; });
      return Promise.resolve(page([line('Sync failed', 'error')]));
    });
    mountSignedIn(<LogsAppLog />, { user: ADMIN });

    // It opens on the newest day, errors and warnings.
    await waitFor(() => expect(asked()).toEqual(['/admin/logs/app?from=2026-12-06&to=2026-12-06&level=error%2Cwarn']));
    fireEvent.click(screen.getByRole('radio', { name: 'Errors' }));
    expect(await screen.findByText('Sync failed')).toBeInTheDocument();
    await act(async () => { answerWarnings(page([line('Slow answer for the level left behind', 'warn')])); });
    expect(screen.queryByText('Slow answer for the level left behind')).not.toBeInTheDocument();
    expect(screen.getByText('Sync failed')).toBeInTheDocument();
  });

  it('asks before searching more than 7 days, says how much a short page searched, and loads more from the server\'s cursor', async () => {
    vi.mocked(api.get).mockImplementation(async (path: string) => path === '/admin/logs' ? summary
      : path.startsWith('/admin/users') ? { data: { users: [] } }
      : path.includes('before=') ? page([line('Older line', 'warn')], null, 1024 * 1024)
      : page([line('Newest line', 'error')], path.includes('from=2026-11-') ? '2026-12-02:4096' : null, 4 * 1024 * 1024));
    mountSignedIn(<LogsAppLog />, { user: ADMIN });
    expect(await screen.findByText('Newest line')).toBeInTheDocument();

    // Ten days back: nothing is asked of the server until the question is answered.
    fireEvent.click(screen.getByRole('combobox', { name: 'From' }));
    fireEvent.click(await screen.findByRole('option', { name: /27 November|November 27/ }));
    const question = await screen.findByRole('alertdialog');
    expect(question).toHaveTextContent('Searching more than 7 days can take a while.');
    expect(asked()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(asked().at(-1)).toBe('/admin/logs/app?from=2026-11-27&to=2026-12-06&level=error%2Cwarn'));

    // The server stopped reading before 200 lines: the page says so and offers the rest.
    expect(await screen.findByText('1 line from 4.0 MB searched. Older lines are not searched yet.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Older line')).toBeInTheDocument();
    expect(asked().at(-1)).toBe(`/admin/logs/app?from=2026-11-27&to=2026-12-06&level=error%2Cwarn&before=${encodeURIComponent('2026-12-02:4096')}`);
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });
});

describe('The Activity log notice', () => {
  const facts = { turned_on_by: 'Avery Admin', turned_on_at: '2026-12-06T10:00:00.000Z', retention_days: 90, ip_retention_days: 30 };
  const details = () => screen.queryByText(/Entries are deleted after 90 days, addresses and device details after 30 days\./);

  it('opens for the keyboard\'s focus and closes with Escape, the focus still on the button', async () => {
    mountSignedIn(<ActivityNotice notice={facts} />);
    const button = screen.getByRole('button', { name: 'What is recorded' });
    expect(details()).not.toBeInTheDocument();
    act(() => button.focus());
    expect(await screen.findByText(/Turned on by Avery Admin on/)).toBeInTheDocument();
    expect(button).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(details()).not.toBeInTheDocument());
    expect(button).toHaveFocus();
  });

  it('opens on a tap, takes the focus, and hands it back on Escape without opening again', async () => {
    mountSignedIn(<ActivityNotice notice={facts} />);
    const button = screen.getByRole('button', { name: 'What is recorded' });
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(details()).not.toBeInTheDocument());
    await waitFor(() => expect(button).toHaveFocus());
    expect(details()).not.toBeInTheDocument();
  });
});
