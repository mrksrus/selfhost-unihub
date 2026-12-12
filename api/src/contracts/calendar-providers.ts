// The calendars of an account from a calendar server, and where a calendar's
// colour is kept (docs/CALENDAR.md, "Calendars of an account" and "Colour").

/** The kind of server, for the dialog's sentences ("Deleting a calendar is done at Google."). */
export type CalendarServerKind = 'caldav' | 'google' | 'microsoft' | 'exchange' | 'subscription';

/** One calendar the server lists now. */
export interface ProviderCalendar {
  /** The calendar's identity at the server; what the switch names. */
  external_id: string;
  name: string;
  color: string | null;
  read_only: boolean;
  in_unihub: boolean;
  /** UniHub's copy; null when taken out or not synced yet. */
  calendar_id: string | null;
}

/** GET /api/calendar/accounts/:id/calendars */
export interface ProviderCalendarsResponse {
  kind: CalendarServerKind;
  calendars: ProviderCalendar[];
  /** Why no calendar can be created here (a subscription); null when one can. */
  create_refusal: string | null;
}

/**
 * PUT /api/calendar/accounts/:id/calendars. Taking a calendar out removes its
 * copy and what UniHub added to its events; while there is any, the answer is
 * 409 CALENDAR_OUT_CONFIRM with ProviderCalendarOutDetails until `confirm`
 * repeats its `additions`.
 */
export interface ProviderCalendarSwitchRequest { external_id: string; in_unihub: boolean; confirm?: number }
export interface ProviderCalendarOutDetails { events: number; additions: number }
export interface ProviderCalendarSwitchResponse { in_unihub: boolean; removed_events: number }

/**
 * Where an own calendar's colour is kept, answered with each calendar of a
 * server account by GET /api/calendar/calendars: 'provider', the server's
 * (changed there first); 'unihub', the person's own (the server keeps none
 * or refused). `color_choices`: the only colours the server takes (Outlook's
 * nine), null for any. PUT /api/calendar/calendars/:id with `color: null`
 * removes the person's own colour.
 */
export interface CalendarColorFields {
  color_kept: 'provider' | 'unihub' | null;
  own_color: boolean;
  color_choices: string[] | null;
}
