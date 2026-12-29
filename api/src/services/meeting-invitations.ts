import { badRequest, forbidden, conflict } from '../http/errors';
import { graphFields, graphRequest } from './calendar-graph';
import { calendarIdOf, googleRequest } from './google-calendar-api';
import { atGoogleCalDav } from './google-oauth';
import { assertWritable, loadCalendarContext, syncCalendarAccountInBackground, withWriteContext } from './calendar-sync';

// The organizer's provider owns delivery. A regular create, copy, move or restore never takes this path.
export async function inviteGuests(userId: string, input: Record<string, unknown>) {
  const invalid = () => badRequest('INVALID_INPUT', 'Choose a timed meeting, a connected work calendar and valid guest addresses.');
  const denied = () => forbidden('CALENDAR_FORBIDDEN', 'Choose your own Microsoft 365 or primary Google calendar.');
  const values = input.invitation as { guests?: unknown; conference?: unknown; requestId?: unknown; mailbox?: unknown };
  if (!values || typeof values.requestId !== 'string' || !/^[a-f0-9]{32}$/.test(values.requestId) ||
      !Array.isArray(values.guests) || !values.guests.length || values.guests.length > 200 ||
      typeof values.conference !== 'boolean' || typeof input.calendar_id !== 'string' ||
      typeof input.title !== 'string' || !input.title.trim() || input.title.length > 255 ||
      input.repeat || input.recurrence || input.is_todo_only || input.source_email_id || input.all_day) throw invalid();
  const id = values.requestId;
  const guests = [...new Set(values.guests.map((value: unknown) => {
    if (typeof value !== 'string' || value.length > 254 || !/^[^\s<>,;@]+@[^\s<>,;@]+\.[^\s<>,;@]+$/.test(value)) throw invalid();
    return value.toLowerCase();
  }))];
  const startMs = Date.parse(String(input.start_time)), endMs = Date.parse(String(input.end_time));
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) throw invalid();
  const target = await loadCalendarContext(userId, input.calendar_id);
  if (!target || !target.calendar.external_id || !target.account.mail_account_id) throw denied();
  assertWritable(target);
  const mailbox = target.account.account_email?.toLowerCase();
  if (!mailbox || mailbox !== values.mailbox || guests.includes(mailbox)) throw invalid();
  const externalId = target.calendar.external_id;
  // An AI connection's invitation (ai-access.ts): refused under "drafts only", else marked in its subject and SUMMARY.
  const ai = require('./ai-access') as typeof import('./ai-access');
  const outgoing = await ai.aiOutgoing(userId);
  if (outgoing?.mode === 'drafts') throw ai.draftsOnly();
  const title = outgoing?.mode === 'notice' ? `${ai.aiInvitationPrefix(outgoing.name, outgoing.lang)} ${input.title.trim()}` : input.title.trim();
  // i18n-skip: only an AI client's call reaches it, and the model reads it
  if (title.length > 255) throw badRequest('AI_TITLE_TOO_LONG', `The title is longer than 255 characters with "${title.slice(0, title.indexOf(']') + 1)}" in front of it. Shorten it.`);
  const description = String(input.description ?? ''), location = String(input.location ?? '');
  const reminders: number[] = Array.isArray(input.reminders) ? input.reminders : [];
  if (reminders.length > 3 || reminders.some(m => !Number.isInteger(m) || m < 0 || m > 40320)) throw invalid();
  const conference = values.conference;
  const confirmed = await withWriteContext(target, async ({ login, timeZone }) => {
    if (target.account.provider === 'graph') {
      const root = `/me/calendars/${encodeURIComponent(externalId)}`;
      const calendar = await graphRequest<{ owner?: { address?: string }; allowedOnlineMeetingProviders?: string[] }>(
        login, 'GET', root + '?$select=owner,allowedOnlineMeetingProviders');
      if (calendar?.owner?.address?.toLowerCase() !== mailbox) throw denied();
      if (reminders.length > 1) throw invalid();
      if (conference && !calendar.allowedOnlineMeetingProviders?.includes('teamsForBusiness')) {
        throw conflict('CONFERENCE_UNAVAILABLE', 'Teams meetings are unavailable on this calendar.');
      }
      const result = await graphRequest<{ id: string; onlineMeeting?: { joinUrl?: string } }>(login, 'POST', root + '/events', { body: {
        ...graphFields({ title, description, location, startMs, endMs, reminders }, timeZone),
        transactionId: id, attendees: guests.map(address => ({ emailAddress: { address }, type: 'required' })),
        ...(conference ? { isOnlineMeeting: true, onlineMeetingProvider: 'teamsForBusiness' } : {}),
      } });
      if (!result?.id) throw new Error('Unconfirmed meeting');
      return !conference || !!result.onlineMeeting?.joinUrl;
    }
    if (!login.bearer || !atGoogleCalDav(target.account.base_url) || calendarIdOf(externalId).toLowerCase() !== mailbox) throw denied();
    const result = await googleRequest<{ id?: string; hangoutLink?: string }>(login, 'POST',
      '/calendars/primary/events?sendUpdates=all&conferenceDataVersion=1', {
        id, summary: title, description, location, attendees: guests.map(email => ({ email })),
        start: { dateTime: new Date(startMs).toISOString() }, end: { dateTime: new Date(endMs).toISOString() },
        reminders: { useDefault: false, overrides: reminders.map(minutes => ({ method: 'popup', minutes })) },
        ...(conference ? { conferenceData: { createRequest: { requestId: id, conferenceSolutionKey: { type: 'hangoutsMeet' } } } } : {}),
      }).catch(async (error: { answered?: number }) => {
        if (error.answered !== 409) throw error;
        // The id is this invitation's own: Google has it from an earlier try whose answer was lost. It also keeps the id of an event deleted since.
        const known = await googleRequest<{ id?: string; status?: string; hangoutLink?: string }>(login, 'GET', `/calendars/primary/events/${id}`);
        if (known.status === 'cancelled') throw conflict('INVITATION_DELETED', 'Nothing was sent: this invitation had reached Google, and its event was deleted there. To invite the guests after all, create the event again.');
        return known;
      });
    if (!result.id) throw new Error('Unconfirmed meeting');
    return !conference || !!result.hangoutLink;
  });
  syncCalendarAccountInBackground(target.account.id, { userId, reason: 'meeting' });
  return { submitted: true, conferencePending: !confirmed };
}
