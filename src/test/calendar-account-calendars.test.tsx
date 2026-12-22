import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { MeetingReply } from '@/components/calendar/MeetingReply';
import { ProviderShare } from '@/components/calendar/CalendarConnections';
import { useCalendarAccounts } from '@/hooks/use-calendar-accounts';
import { AccountCalendarsDialog, CalendarSettingsDialog } from '@/components/calendar/CalendarAccountDialogs';
import type { CalendarAccount, CalendarCalendar } from '@/lib/calendar-api';
import { mountSignedIn, policiesAnswer, stubBrowserApis } from './helpers/data-safety';

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }), clearToasts: vi.fn() }));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

const GOOGLE = { id: 'acct-g', provider: 'caldav', account_email: 'ada@example.com', display_name: 'Ada Example', is_active: true, provider_config: { server: { source: 'google' } } } as unknown as CalendarAccount;
const MICROSOFT = { id: 'acct-m', provider: 'graph', account_email: 'ada@example.org', display_name: 'Ada at work', is_active: true, provider_config: {} } as unknown as CalendarAccount;
const NINE = ['#5194f0', '#5ec75a', '#ffb055', '#b4b4b4', '#ffe16e', '#5ed3c4', '#ff8dc7', '#c29a7b', '#ff5a5c'];
const TEAM = { id: 'cal-team', account_id: 'acct-m', name: 'Team calendar', color: '#0078d4', color_kept: 'provider', own_color: false, color_choices: NINE,
  is_visible: true, auto_todo_enabled: true, read_only: false, mine: true, permission: 'manage' } as unknown as CalendarCalendar;
const LISTED = { kind: 'google', create_refusal: null, calendars: [{ external_id: '/family/', name: 'Family', color: '#facc15', read_only: false, in_unihub: true, calendar_id: 'cal-family' }] };

const lists = () => vi.mocked(api.get).mock.calls.filter(([path]) => path === '/calendar/accounts/acct-g/calendars').length;

beforeEach(() => {
  stubBrowserApis();
  vi.mocked(api.get).mockImplementation(async (path: string) => {
    if (path === '/calendar/accounts/acct-g/calendars') return { data: LISTED };
    if (path === '/calendar/accounts') return { data: { accounts: [MICROSOFT] } };
    if (path === '/calendar/calendars') return { data: { calendars: [TEAM] } };
    if (path === '/policies/effective') return policiesAnswer();
    return { data: {} };
  });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('calendars of an account', () => {
  it('a sync in the way is tried again; a refused create greys the field out with the server\'s sentence', { timeout: 20_000 }, async () => {
    mountSignedIn(<AccountCalendarsDialog account={GOOGLE} onClose={() => {}} />);
    vi.mocked(api.put).mockResolvedValueOnce({ status: 409, error: 'This account is syncing. Try again in a moment.', code: 'CALENDAR_SYNC_RUNNING' } as never)
      .mockResolvedValueOnce({ data: { in_unihub: false, removed_events: 2 } } as never);
    fireEvent.click(await screen.findByRole('switch', { name: 'Family in UniHub' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.put).mock.calls[1]).toEqual(['/calendar/accounts/acct-g/calendars', { external_id: '/family/', in_unihub: false, confirm: undefined }]);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull());

    vi.mocked(api.post).mockResolvedValueOnce({ status: 403, error: 'Google refused: the Google Calendar API is not switched on.', code: 'GOOGLE_CALENDAR_API_OFF' } as never);
    const name = screen.getByLabelText('New calendar at Google');
    fireEvent.change(name, { target: { value: 'Allotment' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText(/the Google Calendar API is not switched on/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'How' })).toHaveAttribute('href', expect.stringContaining('GOOGLE_SETUP'));
    expect(name).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
  });

  it('a create without an answer says the calendar may exist and reads the list again; one not listed yet shows the server\'s message', { timeout: 20_000 }, async () => {
    mountSignedIn(<AccountCalendarsDialog account={GOOGLE} onClose={() => {}} />);
    const name = await screen.findByLabelText('New calendar at Google');
    // Offline nothing was sent: a plain error, not "may already exist".
    vi.mocked(api.post).mockResolvedValueOnce({ error: 'Offline mode is read-only.', code: 'OFFLINE_WRITE' } as never);
    fireEvent.change(name, { target: { value: 'Allotment' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline mode is read-only.');
    expect(screen.queryByText(/may already exist/)).toBeNull();

    const before = lists();
    vi.mocked(api.post).mockResolvedValueOnce({ error: 'No network connection.' } as never);
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText(/The calendar may already exist at Google/)).toBeInTheDocument();
    await waitFor(() => expect(lists()).toBeGreaterThan(before));
    expect(name).toBeEnabled();
    expect(name).toHaveValue('Allotment');

    vi.mocked(api.post).mockResolvedValueOnce({ data: { calendar: null, message: 'Created at the server; it appears in UniHub with the next sync.' } } as never);
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByRole('status')).toHaveTextContent('it appears in UniHub with the next sync');
    // The try after a lost answer repeats the key, so the server makes no second calendar.
    const keys = vi.mocked(api.post).mock.calls.map(([, , options]) => (options as { headers: Record<string, string> }).headers['Idempotency-Key']);
    expect(keys[2]).toBe(keys[1]);
    expect(screen.queryByText(/may already exist/)).toBeNull();
    expect(name).toHaveValue('');
  });
});

function Settings() {
  const data = useCalendarAccounts();
  return data.calendars.length ? <CalendarSettingsDialog calendar={data.calendars[0]} onClose={() => {}} data={data} strips={[]} onPlace={() => {}} /> : null;
}

describe('the colour of a Microsoft 365 calendar', () => {
  it('shows the colour Microsoft answers when it is none of the nine, and writes the one picked', { timeout: 20_000 }, async () => {
    vi.mocked(api.put).mockResolvedValueOnce({ data: { calendar: { ...TEAM, color: NINE[5] } } } as never);
    mountSignedIn(<Settings />);
    const group = await screen.findByRole('radiogroup', { name: 'Colour' });
    expect(within(group).getAllByRole('radio')).toHaveLength(10);
    expect(within(group).getByRole('radio', { checked: true })).toHaveAccessibleName('The colour Outlook shows now');
    fireEvent.click(within(group).getByRole('radio', { name: 'Light teal' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/calendar/calendars/cal-team', { color: '#5ed3c4' }));
  });
});

describe('provider calendar actions', () => {
  const path = '/calendar/events/one/rsvp';
  const review = { mailbox: 'guest@example.test', version: 'v1', response: 'needsAction' };

  it('only offers a time proposal when the invited mailbox can make one', async () => {
    mountSignedIn(<MeetingReply id="one" provider="Outlook" timezone="UTC" />);
    vi.mocked(api.put).mockResolvedValueOnce({ data: { ...review, canPropose: true } })
      .mockResolvedValueOnce({ data: { submitted: true } });
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Check invitation in Outlook' }));
    expect(await screen.findByText(/Reply as guest@example.test/)).toBeInTheDocument();
    expect(api.put).toHaveBeenCalledWith(path, { preview: true });
    fireEvent.click(screen.getByRole('button', { name: 'Suggest another time' }));
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    const propose = screen.getByRole('button', { name: 'Maybe and propose' });
    expect(propose).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Proposed start (UTC)'), { target: { value: '2031-07-14T12:15' } });
    fireEvent.change(screen.getByLabelText('Proposed end'), { target: { value: '2031-07-14T13:15' } });
    fireEvent.click(propose);
    expect(await screen.findByText(/Reply submitted to Outlook/)).toBeInTheDocument();
    expect(api.put).toHaveBeenLastCalledWith(path, { response_status: 'tentative', version: 'v1',
      proposed_time: { start: '2031-07-14T12:15:00.000Z', end: '2031-07-14T13:15:00.000Z' } });
  });

  it('requires a new review after a stale response and never offers a Google counterproposal', async () => {
    mountSignedIn(<MeetingReply id="one" provider="Google Calendar" />);
    vi.mocked(api.put).mockResolvedValueOnce({ data: review })
      .mockResolvedValueOnce({ error: 'Meeting changed', status: 409 })
      .mockResolvedValueOnce({ data: { ...review, version: 'v2' } })
      .mockResolvedValueOnce({ data: { submitted: true } });
    const check = () => fireEvent.click(screen.getByRole('button', { name: 'Check invitation in Google Calendar' }));
    check();
    const accept = await screen.findByRole('button', { name: 'Accept' });
    expect(screen.queryByText('Suggest another time')).toBeNull();
    fireEvent.click(accept);
    expect(await screen.findByRole('alert')).toHaveTextContent('Meeting changed');
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    check();
    fireEvent.click(await screen.findByRole('button', { name: 'Decline' }));
    expect(await screen.findByText(/Reply submitted to Google Calendar/)).toBeInTheDocument();
    expect(api.put).toHaveBeenLastCalledWith(path, { response_status: 'declined', version: 'v2' });
  });

  it('makes one explicit provider grant and never posts a native share', async () => {
    mountSignedIn(<ProviderShare id="mine" mailbox="Owner@example.test" microsoft />);
    vi.mocked(api.post).mockResolvedValueOnce({ data: { granted: 'freeBusyRead' } });
    fireEvent.click(screen.getByText('Share my primary calendar at Microsoft'));
    const grant = screen.getByRole('button', { name: 'Grant access at Microsoft' });
    expect(grant).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Recipient'), { target: { value: 'friend@example.test' } });
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(grant);
    expect(await screen.findByRole('status')).toHaveTextContent('freeBusyRead');
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith('/calendar/calendars/mine/provider-share', {
      mailbox: 'owner@example.test', email: 'friend@example.test', role: 'freebusy',
    });
    expect(grant).toBeDisabled();
  });
});
