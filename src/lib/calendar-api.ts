import { parseISO, startOfDay } from 'date-fns';
import { fromZonedTime } from 'date-fns-tz';
import type { QueryClient } from '@tanstack/react-query';
import { api, type ApiResponse } from '@/lib/api';
import { ApiError } from '@/lib/api-error';
import type { BinnedResponse } from '../../api/src/contracts/bin';
import type { CalendarAccessFields, SharedEventFields, SubtaskAuthorFields } from '../../api/src/contracts/calendar-shares';
import type { SeriesDetail } from '../../api/src/contracts/calendar-series';
import type { CalendarColorFields, ProviderCalendarsResponse, ProviderCalendarSwitchRequest, ProviderCalendarSwitchResponse } from '../../api/src/contracts/calendar-providers';
import type { AssigneeCandidate, AssigneeCandidatesResponse, AssigneeFields, CalendarChoiceFields, CalendarWriteBlock, MailCalendarRequest, TaskAssignRequest, TaskMoveCancelResponse, TaskMovePending, TaskMoveRequest, TaskMoveResponse, TaskPositionRequest, TaskPositionResponse, TaskRankFields } from '../../api/src/contracts/tasks';
import { t } from '@/i18n';
import { formatPattern } from '@/i18n/format';

export type { AssigneeCandidate, CalendarWriteBlock, TaskAssignee, TaskPositionRequest, TaskPositionResponse } from '../../api/src/contracts/tasks';

/** The answer of a move (contracts/tasks.ts TaskMoveResponse) with the event normalized for the browser. */
export interface TaskMove { event: CalendarEvent | null; pending?: TaskMoveResponse['pending']; sourceKept?: boolean }
export type { TaskMovePending };

/** The answer of DELETE …/move: `cancelled` false when there was nothing to cancel (the item is in its new list already). */
export interface TaskMoveCancelled { event: CalendarEvent | null; cancelled: boolean }

/** An ordering write whose answer did not come within its deadline: the outcome is unknown until the lists are fetched again. */
export const WRITE_TIMEOUT = 'WRITE_TIMEOUT';
export const isWriteTimeout = (error: unknown) => error instanceof CalendarRequestError && error.code === WRITE_TIMEOUT;

/** What a refused write tells the person; `reload` when the lists must be fetched again first. */
export interface WriteRefusal { title: string; description: string; reload?: boolean }

/**
 * A write the server refused for a reason the person can act on, by its
 * error code (api/src/services/calendar-move.ts, task-order.ts), as a plain
 * notice rather than a failure: the row and the cache stay as they are.
 * Null for anything else.
 */
export function writeRefusal(error: unknown): WriteRefusal | null {
  if (!(error instanceof CalendarRequestError)) return null;
  switch (error.code) {
    case 'CALENDAR_MOVE_PENDING': return MOVE_PENDING_NOTICE;
    // A shared calendar entry (several components in one object) or a repeating event: the server says which.
    case 'CALENDAR_MOVE_UNSUPPORTED': return { title: t('This item cannot be moved on its own'), description: error.message };
    case 'CALENDAR_RECURRING_MOVE': return { title: t('Repeating events stay in their calendar'), description: error.message };
    // The server copy changed, or the server reports no versions: the lists are fetched again before another try.
    case 'CALDAV_CONFLICT': return { title: t('Changed on the calendar server'), description: error.message, reload: true };
    // The item moved to another calendar or changed while the dialog was open: its lists are fetched again, the draft stays.
    case 'CALENDAR_EVENT_CHANGED': return { title: t('Changed in the meantime'), description: error.message, reload: true };
    // A meeting, a read-only calendar: the server says which, and where it is changed.
    case 'CALENDAR_READ_ONLY': return { title: t('Not changed here'), description: error.message };
    case 'CALENDAR_SERIES_TIME': return { title: t('The time of all dates is changed in Outlook'), description: t('UniHub can move one date of a repeating Microsoft 365 or Exchange event, not all of them. Nothing was changed.') };
    // Someone took the task or point first, or it closed: the board is fetched again.
    case 'TASK_UNAVAILABLE': return { title: t('Changed in the meantime'), description: error.message, reload: true };
    case 'ORDER_STALE': return { title: t('The list changed in the meantime'), description: t('It has been reloaded. Try again.'), reload: true };
    case WRITE_TIMEOUT: return { title: t('Could not confirm the change'), description: t('The server has not answered. The list is being reloaded.'), reload: true };
    default: return null;
  }
}
/** What to say then, instead of a failure: the row and the cache stay as they are. */
export const MOVE_PENDING_NOTICE = { title: t('Still being moved to another list'), description: t('UniHub finishes the move when the calendar server answers. Try again in a moment.') } as const;

export type TodoStatus = 'done' | 'changed' | 'time_moved' | 'cancelled' | 'in_progress' | null;

/** A refused request with the server's error code, so a caller can tell a stale list (ORDER_STALE) from a failure. */
export class CalendarRequestError extends Error {
  code: string | null;
  status: number | null;
  constructor(response: ApiResponse<unknown>, fallback: string) {
    super(response.error || fallback);
    this.name = 'CalendarRequestError';
    this.code = typeof response.code === 'string' ? response.code : null;
    this.status = typeof response.status === 'number' ? response.status : null;
  }
}
export type CalendarRsvpStatus = 'needsAction' | 'accepted' | 'tentative' | 'declined';
export type CalendarProvider = 'local' | 'caldav' | 'graph' | 'ews' | 'ics';
export type CalendarSyncStatus = 'pending' | 'syncing' | 'ok' | 'error' | 'paused' | null;
/** How an edit or delete of one occurrence of a synced series applies. */
export type RecurrenceScope = 'occurrence' | 'series';

export interface CalendarSubtask extends Partial<SubtaskAuthorFields>, Partial<AssigneeFields> {
  id: string;
  event_id: string;
  user_id: string;
  title: string;
  is_done: boolean;
  /** To do, in progress or done; an answer from an older server has only is_done. */
  state?: 'open' | 'in_progress' | 'done';
  /** A day without a time ('YYYY-MM-DD'), or null. */
  due_date?: string | null;
  position: number;
  created_at: string;
  updated_at: string;
}

/** What a subtask write may carry: its title, place and tick, and in UniHub's own lists its state, due day and assignee. */
export type SubtaskUpdate = Partial<Pick<CalendarSubtask, 'title' | 'is_done' | 'position' | 'state' | 'due_date'>> & Partial<Omit<TaskAssignRequest, 'claim'>> & { claim?: true; release?: true };

export interface CalendarAttendee {
  id?: string;
  event_id?: string;
  user_id?: string;
  email: string;
  display_name?: string | null;
  response_status?: CalendarRsvpStatus;
  is_organizer?: boolean;
  optional_attendee?: boolean;
  comment?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface CalendarAccount {
  id: string;
  user_id: string;
  provider: CalendarProvider;
  account_email: string | null;
  display_name: string | null;
  username?: string | null;
  discovery_url?: string | null;
  base_url?: string | null;
  token_expires_at: null;
  provider_config: {
    server?: { url: string; source: 'manual' | 'provider' | 'dns' | 'well-known' | 'subscription' | 'microsoft' | 'google'; label: string };
    hint?: string | null;
    timeZone?: string | null;
    /** Exchange: the colleagues whose calendars were added by address. */
    shared?: { address: string; id: string }[];
  };
  capabilities: Record<string, unknown>;
  is_active: boolean;
  sync_status?: CalendarSyncStatus;
  sync_error?: string | null;
  last_synced_at: string | null;
  next_sync_at?: string | null;
  mail_account_id?: string | null;
  created_at: string;
  updated_at: string;
}

/** Calendar of a mail account, as shown on the mail account's edit page. */
export interface MailCalendarLink {
  enabled: boolean;
  account: CalendarAccount | null;
  calendars: Pick<CalendarCalendar, 'id' | 'name' | 'color' | 'read_only' | 'is_visible'>[];
  event_count: number;
  provider: { id: string; label: string; supported: boolean; hint: string | null } | null;
  /** The account is a restored calendar not yet linked to this mail account; it links on the next change or sync. */
  link_pending?: boolean;
}

export const isRemoteCalendarAccount = (account?: Pick<CalendarAccount, 'provider'> | null) => (
  account?.provider === 'caldav' || account?.provider === 'graph' || account?.provider === 'ews' || account?.provider === 'ics'
);

// i18n-skip: product names
const SERVER_LABELS: Record<string, string> = { local: t('On this server'), caldav: 'CalDAV', graph: 'Microsoft 365', ews: 'Exchange', ics: t('Subscription') };
/** What an account's server is called; Google's calendars are a CalDAV account. */
export const calendarServerLabel = (account?: Pick<CalendarAccount, 'provider' | 'provider_config'> | null) => (
  account?.provider_config?.server?.source === 'google' ? 'Google' /* i18n-skip: a product name */ : SERVER_LABELS[account?.provider ?? ''] ?? ''
);

/** The browser's zone, used for floating and all-day times of synced events. */
export const browserTimeZone = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined; } catch { return undefined; }
};

/**
 * A calendar (a "list" in ToDo). The choice fields (where new items go and
 * what a calendar can take) come from the server (contracts/tasks.ts); an
 * answer from an older server lacks them and gets the fallback in
 * `normalizeCalendar`.
 */
export interface CalendarCalendar extends CalendarChoiceFields, Partial<CalendarAccessFields>, Partial<CalendarColorFields> {
  id: string;
  user_id: string;
  account_id: string;
  name: string;
  external_id: string | null;
  color: string;
  is_visible: boolean;
  auto_todo_enabled: boolean;
  read_only: boolean;
  is_primary: boolean;
  sync_token: string | null;
  account_provider?: CalendarProvider;
  account_display_name?: string | null;
  account_email?: string | null;
  created_at: string;
  updated_at: string;
}

/** The calendar as the server lists it; the choice fields may be missing from an older server. */
type CalendarCalendarRow = Omit<CalendarCalendar, keyof CalendarChoiceFields> & Partial<CalendarChoiceFields>;

/**
 * Fills the choice fields an older server leaves out, from the rules it
 * applies anyway: a subscription or a read-only calendar takes nothing new,
 * and only UniHub's own lists hold tasks without a date. Nothing is marked as
 * a default then; the chooser falls back to the first list that qualifies.
 */
export function normalizeCalendar(calendar: CalendarCalendarRow): CalendarCalendar {
  const provider = calendar.account_provider ?? 'local';
  const write_block: CalendarWriteBlock | null = calendar.write_block !== undefined ? calendar.write_block
    : provider === 'ics' || calendar.read_only ? 'read_only' : null;
  return {
    ...calendar,
    write_block,
    takes_undated_tasks: calendar.takes_undated_tasks ?? (provider === 'local' && !write_block),
    takes_assignees: calendar.takes_assignees ?? false,
    default_for_tasks: calendar.default_for_tasks ?? false,
    default_for_events: calendar.default_for_events ?? false,
  };
}

/** A date of a repeating local event also answers its rule and zone, which create and update take (contracts/calendar-series.ts). */
export interface CalendarEvent extends Partial<TaskRankFields>, Partial<SharedEventFields>, Partial<SeriesDetail>, Partial<AssigneeFields> {
  id: string;
  user_id: string;
  calendar_id: string | null;
  title: string;
  description: string | null;
  start_time: string;
  end_time: string;
  all_day: boolean;
  /** An all-day event's dates (YYYY-MM-DD, both inclusive), the same for everyone; absent where the server does not know the zone it was written in. */
  start_date?: string;
  end_date?: string;
  location: string | null;
  color: string;
  recurrence: string | null;
  reminder_minutes: number | null;
  reminders: number[] | null;
  todo_status: TodoStatus;
  is_todo_only: boolean;
  done_at: string | null;
  created_at: string;
  updated_at: string;
  subtasks: CalendarSubtask[];
  attendees: CalendarAttendee[];
  /** It has other people in it at its provider: shown, and changed there. */
  meeting?: boolean;
  /** The email this task or event was made from, if any. */
  source_email?: import('@/lib/email-tasks').SourceEmail | null;
  /** A move to another list not finished yet (contracts/tasks.ts); absent in an answer from an older server. */
  move_pending?: TaskMovePending | null;
}

/** What creates an event or task; `source_email_id` links it to the email it came from. */
export type NewCalendarEvent = Partial<CalendarEvent> & { title: string; source_email_id?: string };

export interface CalendarEventFilters {
  includeTodos?: boolean;
  includeDone?: boolean;
  respectAutoTodo?: boolean;
  visibleOnly?: boolean;
  rangeStart?: string;
  rangeEnd?: string;
  calendarIds?: string[];
}

const normalizeEvent = (event: CalendarEvent): CalendarEvent => ({
  ...event,
  move_pending: event.move_pending ?? null,
  subtasks: Array.isArray(event.subtasks) ? event.subtasks : [],
  attendees: Array.isArray(event.attendees) ? event.attendees : [],
  reminders: Array.isArray(event.reminders) ? event.reminders : (event.reminders ?? null),
});

const buildEventsQuery = (filters: CalendarEventFilters = {}) => {
  const params = new URLSearchParams();
  if (filters.includeTodos) params.set('include_todos', 'true');
  if (filters.includeDone !== undefined) params.set('include_done', filters.includeDone ? 'true' : 'false');
  if (filters.respectAutoTodo) params.set('respect_auto_todo', 'true');
  if (filters.visibleOnly) params.set('visible_only', 'true');
  if (filters.rangeStart) params.set('range_start', filters.rangeStart);
  if (filters.rangeEnd) params.set('range_end', filters.rangeEnd);
  if (filters.calendarIds && filters.calendarIds.length > 0) {
    params.set('calendar_ids', [...filters.calendarIds].sort().join(','));
  }
  return params.toString();
};

const stableFilterKey = (filters: CalendarEventFilters = {}) => (
  [
    `includeTodos=${filters.includeTodos ? '1' : '0'}`,
    `includeDone=${filters.includeDone === undefined ? 'x' : (filters.includeDone ? '1' : '0')}`,
    `respectAutoTodo=${filters.respectAutoTodo ? '1' : '0'}`,
    `visibleOnly=${filters.visibleOnly ? '1' : '0'}`,
    `rangeStart=${filters.rangeStart || ''}`,
    `rangeEnd=${filters.rangeEnd || ''}`,
    // The set, not the strips' order, names the request.
    `calendarIds=${[...(filters.calendarIds || [])].sort().join('|')}`,
  ].join(';')
);

export const calendarQueryKeys = {
  all: ['calendar-events'] as const,
  list: (filters: CalendarEventFilters = {}) => ['calendar-events', stableFilterKey(filters)] as const,
  accounts: ['calendar-accounts'] as const,
  calendars: ['calendar-calendars'] as const,
  upcomingEvents: ['upcoming-events'] as const,
  stats: ['stats'] as const,
};

/**
 * Refreshes everything that shows events, tasks or calendars. Every change to
 * an event or task goes through this, from any feature (Calendar, ToDo, and
 * later mail turned into a task).
 */
export function invalidateCalendarQueries(client: QueryClient) {
  return Promise.all([
    // Shares and shared calendars (calendar-shares-api.ts).
    client.invalidateQueries({ queryKey: ['calendar-shares'] }),
    client.invalidateQueries({ queryKey: calendarQueryKeys.all }),
    client.invalidateQueries({ queryKey: calendarQueryKeys.accounts }),
    client.invalidateQueries({ queryKey: calendarQueryKeys.calendars }),
    client.invalidateQueries({ queryKey: calendarQueryKeys.upcomingEvents }),
    client.invalidateQueries({ queryKey: calendarQueryKeys.stats }),
  ]);
}

/** Choices for event and task reminders, in minutes before the start. */
export const REMINDER_OPTIONS = [
  { value: 0, label: t('At event time') },
  { value: 5, label: t('5 minutes before') },
  { value: 15, label: t('15 minutes before') },
  { value: 30, label: t('30 minutes before') },
  { value: 60, label: t('1 hour before') },
  { value: 120, label: t('2 hours before') },
  { value: 1440, label: t('1 day before') },
] as const;

/** The lengths offered as buttons for an event, in minutes. */
export const EVENT_LENGTHS = [
  { minutes: 15, label: t('15 min') },
  { minutes: 30, label: t('30 min') },
  { minutes: 60, label: t('1 h') },
  { minutes: 120, label: t('2 h') },
] as const;

/** Colors offered for events and tasks without their own calendar color. */
export const EVENT_COLOR_OPTIONS = [
  { value: '#22c55e', label: t('Green') },
  { value: '#3b82f6', label: t('Blue') },
  { value: '#8b5cf6', label: t('Purple') },
  { value: '#f59e0b', label: t('Orange') },
  { value: '#ef4444', label: t('Red') },
  { value: '#06b6d4', label: t('Cyan') },
] as const;

export const calendarApi = {
  async fetchEvent(id: string, signal?: AbortSignal): Promise<CalendarEvent> {
    const response = await api.get<{ event: CalendarEvent }>(`/calendar/events/${encodeURIComponent(id)}`, { signal });
    if (response.error) throw new Error(response.error);
    if (!response.data?.event || response.data.event.id !== id) throw new Error(t('Event not found'));
    return normalizeEvent(response.data.event);
  },

  async fetchEvents(filters: CalendarEventFilters = {}, signal?: AbortSignal): Promise<CalendarEvent[]> {
    const query = buildEventsQuery(filters);
    const endpoint = query ? `/calendar/events?${query}` : '/calendar/events';
    const response = await api.get<{ events: CalendarEvent[] }>(endpoint, { signal });
    if (response.error) throw new Error(response.error);
    return (response.data?.events || []).map(normalizeEvent);
  },

  async discoverFeed(input: { html: string } | { url: string }) {
    const response = await api.post<{ url: string }>('/calendar/discover-feed', input);
    if (response.error || !response.data?.url) throw new Error(response.error || t('Could not find a calendar link.'));
    return response.data.url;
  },

  async importCalendar(ics: string, name: string) {
    const response = await api.post<{ calendarId: string; count: number; name: string }>('/calendar/import', {
      ics, name, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    if (response.error || !response.data) throw new Error(response.error || t('Could not import the calendar.'));
    return response.data;
  },

  async shareAtProvider(id: string, mailbox: string, email: string, role: string) {
    const response = await api.post<{ granted?: string }>(`/calendar/calendars/${id}/provider-share`, { mailbox, email, role });
    if (response.error || !response.data?.granted) throw new Error(response.error || t('The permission could not be confirmed. Check it at the provider.'));
    return response.data.granted;
  },

  async inviteGuests(payload: NewCalendarEvent, invitation: { guests: string[]; conference: boolean; requestId: string; mailbox: string }) {
    const response = await api.post<{ submitted: boolean; conferencePending: boolean }>('/calendar/events', { ...payload, invitation });
    if (response.error || !response.data?.submitted) throw new Error(response.error || t('Meeting submission unconfirmed. Check the organizer calendar.'));
    return response.data;
  },

  async createEvent(payload: NewCalendarEvent): Promise<CalendarEvent> {
    const response = await api.post<{ event: CalendarEvent }>('/calendar/events', payload);
    if (response.error) throw new Error(response.error);
    const event = response.data?.event;
    if (!event) throw new Error(t('Event response missing'));
    return normalizeEvent(event);
  },

  async fetchAccounts(signal?: AbortSignal): Promise<CalendarAccount[]> {
    const response = await api.get<{ accounts: CalendarAccount[] }>('/calendar/accounts', { signal });
    if (response.error) throw new Error(response.error);
    return response.data?.accounts || [];
  },

  async createAccount(payload: {
    provider: CalendarProvider;
    account_email?: string | null;
    display_name?: string | null;
    username?: string | null;
    password?: string;
    /** CalDAV server address (optional) or iCalendar subscription address. */
    url?: string | null;
    time_zone?: string;
    is_active?: boolean;
    default_calendar_name?: string;
    default_calendar_color?: string;
  }): Promise<{ account: CalendarAccount; calendars?: CalendarCalendar[]; server?: { url: string; label: string }; hint?: string | null }> {
    const response = await api.post<{ account: CalendarAccount; calendars?: CalendarCalendar[]; server?: { url: string; label: string }; hint?: string | null }>('/calendar/accounts', payload);
    if (response.error) throw new ApiError(response);
    if (!response.data?.account) throw new Error(t('Calendar account response missing'));
    return response.data;
  },

  async syncAccount(id: string): Promise<CalendarAccount | null> {
    const response = await api.post<{ account: CalendarAccount | null }>(`/calendar/accounts/${encodeURIComponent(id)}/sync`, {});
    if (response.error) throw new Error(response.error);
    return response.data?.account ?? null;
  },

  async fetchMailCalendar(mailAccountId: string, signal?: AbortSignal): Promise<MailCalendarLink> {
    const response = await api.get<{ calendar: MailCalendarLink }>(`/mail/accounts/${encodeURIComponent(mailAccountId)}/calendar`, { signal });
    if (response.error) throw new Error(response.error);
    if (!response.data?.calendar) throw new Error(t('Calendar settings response missing'));
    return response.data.calendar;
  },

  /** caldav_url: omitted keeps the current address, '' finds it automatically. ews_url makes it an Exchange calendar. */
  async setMailCalendar(mailAccountId: string, payload: MailCalendarRequest): Promise<MailCalendarLink> {
    const response = await api.put<{ calendar: MailCalendarLink }>(`/mail/accounts/${encodeURIComponent(mailAccountId)}/calendar`, payload);
    // With the server's code: a 409 MAIL_CALENDAR_CHANGED wrote nothing and asks for another try.
    if (response.error) throw new ApiError(response);
    if (!response.data?.calendar) throw new Error(t('Calendar settings response missing'));
    return response.data.calendar;
  },

  async updateAccount(id: string, payload: Partial<{
    account_email: string | null;
    display_name: string | null;
    is_active: boolean;
    password: string;
  }>): Promise<CalendarAccount> {
    const response = await api.put<{ account: CalendarAccount }>(`/calendar/accounts/${id}`, payload);
    if (response.error) throw new ApiError(response);
    if (!response.data?.account) throw new Error(t('Calendar account response missing'));
    return response.data.account;
  },

  async deleteAccount(id: string): Promise<void> {
    const response = await api.delete(`/calendar/accounts/${id}`);
    if (response.error) throw new ApiError(response);
  },

  async fetchCalendars(signal?: AbortSignal): Promise<CalendarCalendar[]> {
    const response = await api.get<{ calendars: CalendarCalendarRow[] }>('/calendar/calendars', { signal });
    if (response.error) throw new Error(response.error);
    return (response.data?.calendars || []).map(normalizeCalendar);
  },

  async createCalendar(payload: {
    account_id: string;
    name: string;
    color?: string;
    external_id?: string | null;
    is_visible?: boolean;
    auto_todo_enabled?: boolean;
    read_only?: boolean;
    is_primary?: boolean;
  }): Promise<CalendarCalendar> {
    const response = await api.post<{ calendar: CalendarCalendarRow }>('/calendar/calendars', payload);
    if (response.error) throw new Error(response.error);
    if (!response.data?.calendar) throw new Error(t('Calendar response missing'));
    return normalizeCalendar(response.data.calendar);
  },

  /** What the account's server lists now, each calendar in UniHub or taken out. */
  async fetchProviderCalendars(accountId: string, signal?: AbortSignal): Promise<ProviderCalendarsResponse> {
    const response = await api.get<ProviderCalendarsResponse>(`/calendar/accounts/${encodeURIComponent(accountId)}/calendars`, { signal });
    if (response.error) throw new ApiError(response);
    if (!response.data?.calendars) throw new Error(t('Calendar list response missing'));
    return response.data;
  },

  /** Takes a calendar of the server out of UniHub or back in; 409 CALENDAR_OUT_CONFIRM asks for `confirm` first. */
  async switchProviderCalendar(accountId: string, payload: ProviderCalendarSwitchRequest): Promise<ProviderCalendarSwitchResponse> {
    const response = await api.put<ProviderCalendarSwitchResponse>(`/calendar/accounts/${encodeURIComponent(accountId)}/calendars`, payload);
    if (response.error || !response.data) throw new ApiError(response);
    return response.data;
  },

  /** Creates a calendar at the account's server; `calendar` is null with a `message` when the server does not list it yet. A repeat with the same `key` creates none. */
  async createProviderCalendar(payload: { account_id: string; name: string; color?: string }, key: string): Promise<{ calendar: CalendarCalendar | null; message?: string }> {
    const response = await api.post<{ calendar: CalendarCalendarRow | null; message?: string }>('/calendar/calendars', payload, { headers: { 'Idempotency-Key': key } });
    if (response.error || !response.data) throw new ApiError(response);
    return { calendar: response.data.calendar ? normalizeCalendar(response.data.calendar) : null, message: response.data.message };
  },

  /** `color: null` removes the person's own colour of a server calendar, so the server's shows again. */
  async updateCalendar(
    id: string,
    payload: Partial<Pick<CalendarCalendar, 'name' | 'is_visible' | 'auto_todo_enabled' | 'read_only' | 'is_primary'> & { color: string | null }>
  ): Promise<CalendarCalendar> {
    const response = await api.put<{ calendar: CalendarCalendarRow }>(`/calendar/calendars/${id}`, payload);
    if (response.error) throw new Error(response.error);
    if (!response.data?.calendar) throw new Error(t('Calendar response missing'));
    return normalizeCalendar(response.data.calendar);
  },

  /**
   * Places a task between the two it is shown next to (`after` above, `before`
   * below; null at a section's end). The answer holds the rank the server
   * stored for it, and for any tasks it had to spread apart. A neighbour that
   * is gone or no longer adjacent is refused with ORDER_STALE: reload the list
   * instead of guessing (contracts/tasks.ts).
   */
  async setTaskPosition(id: string, position: TaskPositionRequest, signal?: AbortSignal): Promise<TaskPositionResponse> {
    const response = await api.put<TaskPositionResponse>(`/calendar/events/${encodeURIComponent(id)}/position`, position, { signal });
    if (response.error || !response.data?.ranks) throw new CalendarRequestError(response, t('Could not reorder the task'));
    return { ranks: response.data.ranks };
  },

  /**
   * Moves a task (or event) to another list or calendar. `pending` means a
   * calendar server has not confirmed yet and UniHub finishes the move in the
   * background: 'creating', the task shows in its new list once it has;
   * 'removing', it is there already and only the old copy waits. `sourceKept`:
   * the old copy was changed elsewhere and stays in its old calendar too.
   */
  async moveTask(id: string, calendarId: string, signal?: AbortSignal): Promise<TaskMove> {
    const body: TaskMoveRequest = { calendar_id: calendarId };
    const response = await api.post<TaskMoveResponse>(`/calendar/events/${encodeURIComponent(id)}/move`, body, { signal });
    if (response.error) throw new CalendarRequestError(response, t('Could not move the task'));
    const event = response.data?.event ?? null;
    const pending = response.data?.pending;
    if (!event && !pending) throw new Error(t('Event response missing'));
    return { event: event ? normalizeEvent(event) : null, ...(pending ? { pending } : {}), ...(response.data?.source_kept ? { sourceKept: true } : {}) };
  },

  /**
   * Cancels a move whose new copy is not confirmed yet ('creating'): the item
   * stays in its old list. `cancelled` false: nothing to cancel, the item is
   * in its new list already. Can take up to about 20 s while a server attempt
   * is in flight.
   */
  async cancelMove(id: string, signal?: AbortSignal): Promise<TaskMoveCancelled> {
    const response = await api.delete<TaskMoveCancelResponse>(`/calendar/events/${encodeURIComponent(id)}/move`, undefined, { signal });
    if (response.error || !response.data) throw new CalendarRequestError(response, t('Could not cancel the move'));
    return { event: response.data.event ? normalizeEvent(response.data.event) : null, cancelled: response.data.cancelled === true };
  },

  /** Deletes a local calendar with its events into the bin; the answer is the bin items to restore for Undo. */
  async deleteCalendar(id: string): Promise<string[]> {
    const response = await api.delete<BinnedResponse>(`/calendar/calendars/${id}`);
    if (response.error) throw new Error(response.error);
    return response.data?.bin_item_ids ?? [];
  },

  async meetingReply(id: string, payload: { preview: true } | {
    version: string; response_status: Exclude<CalendarRsvpStatus, 'needsAction'>; proposed_time?: { start: string; end: string };
  }) {
    const response = await api.put<{ mailbox?: string; version?: string; response?: string; canPropose?: boolean; submitted?: boolean }>(
      `/calendar/events/${id}/rsvp`, payload);
    if (response.error || !response.data) throw new Error(response.error || t('Meeting response missing'));
    return response.data;
  },

  /**
   * A synced recurring event changed for the whole series comes back as
   * `replaced`: its occurrences were rebuilt and the edited id is gone.
   */
  async updateEvent(id: string, payload: Partial<CalendarEvent> & { source_email_id?: string | null }, scope?: RecurrenceScope): Promise<{ event: CalendarEvent | null; replaced: boolean } & Pick<TaskMove, 'pending' | 'sourceKept'>> {
    const response = await api.put<{ event: CalendarEvent | null; replaced?: boolean; pending?: TaskMoveResponse['pending']; source_kept?: boolean }>(`/calendar/events/${id}`, scope ? { ...payload, scope } : payload);
    if (response.error) throw new CalendarRequestError(response, t('Could not update the event'));
    const event = response.data?.event ?? null;
    if (!event && !response.data?.replaced) throw new Error(t('Event response missing'));
    // A changed calendar is a move; a calendar server that has not confirmed answers 202 with `pending`.
    return { event: event ? normalizeEvent(event) : null, replaced: response.data?.replaced === true,
      ...(response.data?.pending ? { pending: response.data.pending } : {}), ...(response.data?.source_kept ? { sourceKept: true } : {}) };
  },

  async updateTodoStatus(
    id: string,
    payload: { todo_status: TodoStatus; start_time?: string; end_time?: string; claim?: true; release?: true }
  ): Promise<CalendarEvent> {
    const response = await api.put<{ event: CalendarEvent }>(`/calendar/events/${id}/todo-status`, payload);
    if (response.error) throw new CalendarRequestError(response, t('Could not update the task'));
    const event = response.data?.event;
    if (!event) throw new Error(t('Event response missing'));
    return normalizeEvent(event);
  },

  /** Gives the task to a person, or to nobody (null); the person it is given to hands it back that way. */
  async assignTask(id: string, payload: TaskAssignRequest): Promise<CalendarEvent> {
    const response = await api.put<{ event: CalendarEvent }>(`/calendar/events/${id}/assignee`, payload);
    if (response.error) throw new CalendarRequestError(response, t('Could not assign the task'));
    if (!response.data?.event) throw new Error(t('Event response missing'));
    return normalizeEvent(response.data.event);
  },

  /** The people a list's items can be given to; with a search text also those within reach who cannot see it yet. */
  async fetchAssignees(calendarId: string, query: string, signal?: AbortSignal): Promise<AssigneeCandidate[]> {
    const response = await api.get<AssigneeCandidatesResponse>(`/calendar/calendars/${calendarId}/assignees?q=${encodeURIComponent(query)}`, { signal });
    if (response.error) throw new CalendarRequestError(response, t('Could not list the people'));
    return response.data?.people ?? [];
  },

  /** Deletes an event or task into the bin (a server event is deleted at the provider first); the answer is the bin items to restore for Undo. */
  async deleteEvent(id: string, scope?: RecurrenceScope): Promise<string[]> {
    const response = await api.delete<BinnedResponse>(`/calendar/events/${id}${scope ? `?scope=${scope}` : ''}`);
    if (response.error) throw new CalendarRequestError(response, t('Could not delete the event'));
    return response.data?.bin_item_ids ?? [];
  },

  async createSubtask(eventId: string, payload: { title: string; position?: number; is_done?: boolean }): Promise<CalendarSubtask> {
    const response = await api.post<{ subtask: CalendarSubtask }>(`/calendar/events/${eventId}/subtasks`, payload);
    if (response.error) throw new CalendarRequestError(response, t('Could not add the subtask'));
    if (!response.data?.subtask) throw new Error(t('Subtask response missing'));
    return response.data.subtask;
  },

  async updateSubtask(
    eventId: string,
    subtaskId: string,
    payload: SubtaskUpdate
  ): Promise<CalendarSubtask> {
    const response = await api.put<{ subtask: CalendarSubtask }>(
      `/calendar/events/${eventId}/subtasks/${subtaskId}`,
      payload
    );
    if (response.error) throw new CalendarRequestError(response, t('Could not update the subtask'));
    if (!response.data?.subtask) throw new Error(t('Subtask response missing'));
    return response.data.subtask;
  },

  async deleteSubtask(eventId: string, subtaskId: string): Promise<void> {
    const response = await api.delete(`/calendar/events/${eventId}/subtasks/${subtaskId}`);
    if (response.error) throw new CalendarRequestError(response, t('Could not delete the subtask'));
  },

  async reorderSubtasks(eventId: string, subtaskIds: string[], signal?: AbortSignal): Promise<CalendarSubtask[]> {
    const response = await api.post<{ subtasks: CalendarSubtask[] }>(`/calendar/events/${eventId}/subtasks/reorder`, {
      subtask_ids: subtaskIds,
    }, { signal });
    if (response.error) throw new CalendarRequestError(response, t('Could not reorder the subtasks'));
    return response.data?.subtasks || [];
  },
};

/**
 * Format a UTC ISO (or datetime) string for use in datetime-local inputs.
 * If timeZone is set, formats in that IANA zone; otherwise uses device local time.
 */
export function toDatetimeLocalValue(isoOrDatetime: string, timeZone?: string | null): string {
  try {
    return formatPattern(parseISO(isoOrDatetime), "yyyy-MM-dd'T'HH:mm", timeZone);
  } catch {
    return '';
  }
}

/**
 * Convert a datetime-local value to UTC ISO string.
 * If timeZone is set, interprets localValue as being in that IANA zone; otherwise device local.
 * A time the clocks skip goes forward by the gap, as on the server and in device local time;
 * fromZonedTime goes back, which for a skipped midnight is the day before.
 */
export function localDatetimeToIso(localValue: string, timeZone?: string | null): string {
  if (timeZone && timeZone.trim()) {
    const at = fromZonedTime(localValue, timeZone);
    const gap = Date.parse(`${localValue}Z`) - Date.parse(`${formatPattern(at, "yyyy-MM-dd'T'HH:mm:ss.SSS", timeZone)}Z`);
    return new Date(at.getTime() + Math.max(0, gap)).toISOString();
  }
  return new Date(localValue).toISOString();
}

type EventTimes = Pick<CalendarEvent, 'all_day' | 'start_time' | 'end_time' | 'start_date' | 'end_date'>;

/** The first and the last day an event stands on ('yyyy-MM-dd'): an all-day event's own dates, else the days in the person's zone; one that ends at midnight does not reach that day. */
export function eventDays(event: EventTimes, timeZone?: string | null): { first: string; last: string } {
  if (event.all_day && event.start_date && event.end_date) return { first: event.start_date, last: event.end_date };
  const first = zonedDayTime(event.start_time, timeZone).day;
  const last = zonedDayTime(new Date(new Date(event.end_time).getTime() - 1), timeZone).day;
  return { first, last: last > first ? last : first };
}

/** An all-day event on these days as the server takes it: whole days in the person's zone, which it names. */
export const allDayTimes = ({ first, last }: { first: string; last: string }, timeZone?: string | null) => ({
  all_day: true, start_time: localDatetimeToIso(`${first}T00:00`, timeZone), end_time: localDatetimeToIso(`${last}T23:59`, timeZone), time_zone: timeZone?.trim() || browserTimeZone(),
});

/** When an event is, in words: "All day", "09:00 to 10:00", or with its days when it runs over several. */
export function eventTimeRange(event: EventTimes, timeZone?: string | null) {
  if (event.all_day) return t('All day');
  const { first, last } = eventDays(event, timeZone);
  const pattern = first === last ? 'HH:mm' : 'EEE d MMM HH:mm';
  return t('{start} to {end}', { start: formatEventTime(event.start_time, pattern, timeZone), end: formatEventTime(event.end_time, pattern, timeZone) });
}

/**
 * Format a UTC ISO string for display, in the page's language. Uses timeZone if set, otherwise device local.
 */
export function formatEventTime(iso: string, formatStr: string, timeZone?: string | null): string {
  try {
    return formatPattern(parseISO(iso), formatStr, timeZone);
  } catch {
    return '';
  }
}

const zoneFormats = new Map<string, Intl.DateTimeFormat>();
/**
 * The day ('yyyy-MM-dd') and time of day ('HH:mm') of an instant, as formatEventTime
 * gives them, from one formatter per zone: formatInTimeZone builds its answer anew on
 * every call, which a list of hundreds of tasks pays for many times over.
 */
export function zonedDayTime(iso: string | Date, timeZone?: string | null): { day: string; time: string } {
  try {
    const zone = timeZone?.trim() || undefined;
    let formatter = zoneFormats.get(zone ?? '');
    if (!formatter) {
      formatter = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
      zoneFormats.set(zone ?? '', formatter);
    }
    const parts: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
    for (const part of formatter.formatToParts(typeof iso === 'string' ? parseISO(iso) : iso)) parts[part.type] = part.value;
    return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
  } catch {
    return { day: '', time: '' };
  }
}

/** The day an instant falls on in the zone, as this device's midnight of that date: the calendar's days are dates, not instants. */
export function zonedDay(instant: string | Date, timeZone?: string | null): Date {
  const { day } = zonedDayTime(instant, timeZone);
  return day ? parseISO(day) : startOfDay(typeof instant === 'string' ? parseISO(instant) : instant);
}
