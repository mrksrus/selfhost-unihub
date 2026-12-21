import type { CalendarEvent } from '../types/calendar';
import { badRequest, conflict, forbidden } from '../http/errors';
import { parseDatetimeToMillis } from './calendar';
import { graphRequest } from './calendar-graph';
import { calendarIdOf, googleRequest } from './google-calendar-api';
import { objectUid } from './calendar-ical';
import { atGoogleCalDav } from './google-oauth';
import * as sync from './calendar-sync';

const enc = encodeURIComponent;
const unavailable = () => forbidden('CALENDAR_FORBIDDEN', 'No supported invitation for this mailbox. Check the original calendar.');
const changed = () => conflict('CALDAV_CONFLICT', 'The meeting has changed. Sync the calendar and review it before replying.');
const actions = { accepted: 'accept', tentative: 'tentativelyAccept', declined: 'decline' } as const;
type Answer = keyof typeof actions;
type Slot = { start: string; end: string };

function proposal(value: unknown, answer: Answer) {
  if (value === undefined) return;
  const { start, end } = (value ?? {}) as Partial<Slot>;
  const valid = (date: unknown): date is string => typeof date === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(date) && Number.isFinite(Date.parse(date));
  if (answer === 'accepted' || !valid(start) || !valid(end) || Date.parse(end) <= Date.parse(start)) {
    throw badRequest('INVALID_INPUT', 'Choose Maybe or Decline and a valid alternative time.');
  }
  const time = (date: string) => ({ dateTime: new Date(date).toISOString().slice(0, -1), timeZone: 'UTC' });
  return { start: time(start), end: time(end) };
}

interface GoogleEvent {
  id: string; etag: string; iCalUID: string; status: string; recurringEventId?: string; recurrence?: string[];
  summary?: string; location?: string; description?: string;
  organizer?: { self?: boolean; email?: string }; start?: { dateTime?: string }; end?: { dateTime?: string };
  attendees?: { self?: boolean; email?: string; responseStatus?: string }[];
}

// Always resolve the recipient from the provider. The local attendee array is never proof of an invitation.
export async function meetingReply(userId: string, event: CalendarEvent, input: Record<string, unknown>) {
  const target = await sync.describeEventWrite(userId, event);
  if (!target.remote || !target.meeting || target.recurring || !target.link || target.link.recurrenceId ||
      target.link.calendarId !== event.calendar_id || input.email !== undefined) throw unavailable();
  const { ctx, link } = target;
  sync.assertWritable(ctx);
  const mailbox = ctx.account.account_email?.toLowerCase();
  const calendar = ctx.calendar.external_id;
  if (!mailbox || !calendar || !ctx.account.mail_account_id) throw unavailable();
  const preview = input.preview === true;
  const answer = input.response_status as Answer;
  if (!preview && (typeof answer !== 'string' || !Object.hasOwn(actions, answer))) throw badRequest('INVALID_INPUT', 'Choose an invitation response.');
  const proposed = proposal(input.proposed_time, answer);
  const result = await sync.withWriteContext(ctx, async ({ login }) => {
    if (ctx.account.provider === 'graph') {
      const root = `/me/calendars/${enc(calendar)}`;
      const owner = await graphRequest<{ owner?: { address?: string } }>(login, 'GET', root + '?$select=owner');
      if (owner?.owner?.address?.toLowerCase() !== mailbox) throw unavailable();
      const path = `${root}/events/${enc(link.object.href)}`;
      const current = await graphRequest<{
        changeKey: string; type: string; isOrganizer: boolean; isCancelled: boolean; responseStatus?: { response?: string };
        attendees?: { emailAddress?: { address?: string } }[]; allowNewTimeProposals?: boolean; isAllDay?: boolean;
      }>(login, 'GET', path + '?$select=changeKey,type,isOrganizer,isCancelled,responseStatus,attendees,allowNewTimeProposals,isAllDay');
      if (!current || current.type !== 'singleInstance' || current.isOrganizer !== false || current.isCancelled ||
          !current.attendees?.some(a => a.emailAddress?.address?.toLowerCase() === mailbox)) throw unavailable();
      if (!current.changeKey || current.changeKey !== link.object.etag) throw changed();
      const canPropose = current.allowNewTimeProposals === true && !current.isAllDay;
      if (preview) return { mailbox, version: current.changeKey, canPropose, response: current.responseStatus?.response };
      if (current.changeKey !== input.version) throw changed();
      if (proposed && !canPropose) throw unavailable();
      await graphRequest(login, 'POST', `/me/events/${enc(link.object.href)}/${actions[answer]}`, {
        body: { sendResponse: true, proposedNewTime: proposed },
      });
    } else {
      if (proposed || !login.bearer || !atGoogleCalDav(ctx.account.base_url) || calendarIdOf(calendar).toLowerCase() !== mailbox) throw unavailable();
      const uid = objectUid(link.object.ics);
      if (!uid) throw unavailable();
      const root = `/calendars/${enc(mailbox)}/events`;
      const page = await googleRequest<{ items?: GoogleEvent[]; nextPageToken?: string }>(login, 'GET', `${root}?iCalUID=${enc(uid)}&maxResults=2`);
      const current = page.items?.[0];
      if (!current || page.items?.length !== 1 || page.nextPageToken || current.iCalUID !== uid || !current.id ||
          current.status === 'cancelled' || !current.organizer?.email || current.organizer.self || current.recurrence || current.recurringEventId) throw unavailable();
      const self = current.attendees?.find(a => a.self && a.email?.toLowerCase() === mailbox);
      if (!self || !current.etag || !current.start?.dateTime || !current.end?.dateTime) throw unavailable();
      if (Date.parse(current.start.dateTime) !== parseDatetimeToMillis(event.start_time) ||
          Date.parse(current.end.dateTime) !== parseDatetimeToMillis(event.end_time) ||
          // The REST version is not the synced one: compare what the person sees, the way sync stores it.
          (current.summary?.trim().slice(0, 255) || 'Untitled event') !== event.title ||
          (current.location?.trim().slice(0, 500) || null) !== (event.location || null) ||
          (current.description?.trim() || null) !== (event.description || null)) throw changed();
      if (preview) return { mailbox, version: current.etag, canPropose: false, response: self.responseStatus };
      if (current.etag !== input.version) throw changed();
      await googleRequest(login, 'PATCH', `${root}/${enc(current.id)}`,
        { attendeesOmitted: true, attendees: [{ email: self.email, responseStatus: answer }] }, current.etag);
    }
    return { submitted: true };
  }, { linking: !preview });
  if (!preview) sync.syncCalendarAccountInBackground(ctx.account.id, { userId, reason: 'reply' });
  return result;
}
