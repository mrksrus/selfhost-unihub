import { badRequest, forbidden } from '../http/errors';
import { assertWritable, loadCalendarContext, withWriteContext } from './calendar-sync';
import { graphRequest } from './calendar-graph';
import { calendarIdOf, googleRequest } from './google-calendar-api';
import { atGoogleCalDav } from './google-oauth';

const googleRoles = { freebusy: 'freeBusyReader', read: 'reader', edit: 'writer' } as const;
const microsoftRoles = { freebusy: 'freeBusyRead', subjectAndLocation: 'limitedRead', read: 'read', edit: 'write' } as const;

// A separate explicit provider command. A native share or group grant can never invoke it.
export async function shareAtProvider(userId: string, calendarId: string, body: { email?: unknown; role?: unknown; mailbox?: unknown }) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const invalid = () => badRequest('INVALID_INPUT', 'Choose one email address and a supported sharing level.');
  const denied = () => forbidden('CALENDAR_FORBIDDEN', 'Choose the connected mailbox’s own primary calendar.');
  if (!/^[^\s<>,;@]+@[^\s<>,;@]+\.[^\s<>,;@]+$/.test(email) || email.length > 254 || typeof body.role !== 'string') throw invalid();
  const role = body.role;
  // The provider mails its own invitation, which cannot carry UniHub's notice (ai-access.ts aiOutgoing).
  const outgoing = await (require('./ai-access') as typeof import('./ai-access')).aiOutgoing(userId);
  if (outgoing && outgoing.mode !== 'unmarked') {
    // i18n-skip: only an AI client's call reaches it, and the model reads it
    throw forbidden('AI_PROVIDER_SHARE_REFUSED', 'Google or Microsoft would send this invitation without UniHub\'s notice that an AI assistant sent it. Share the calendar in UniHub instead, or ask the person to share it themselves.');
  }
  const target = await loadCalendarContext(userId, calendarId);
  if (!target || !target.account.mail_account_id || !target.calendar.external_id) throw denied();
  const mailbox = target.account.account_email?.toLowerCase();
  if (!mailbox || mailbox !== body.mailbox || email === mailbox) throw denied();
  const externalId = target.calendar.external_id;
  assertWritable(target);
  return withWriteContext(target, async ({ login }) => {
    if (target.account.provider === 'graph') {
      if (!Object.hasOwn(microsoftRoles, role)) throw invalid();
      const primary = await graphRequest<{ id: string; owner?: { address?: string } }>(login, 'GET', '/me/calendar?$select=id,owner');
      if (primary?.id !== externalId || primary.owner?.address?.toLowerCase() !== mailbox) throw denied();
      const result = await graphRequest<{ role?: string }>(login, 'POST', '/me/calendar/calendarPermissions', {
        body: { emailAddress: { address: email }, role: microsoftRoles[role as keyof typeof microsoftRoles] },
      });
      return { granted: result?.role };
    }
    if (!login.bearer || !atGoogleCalDav(target.account.base_url) || calendarIdOf(externalId).toLowerCase() !== mailbox) throw denied();
    if (!Object.hasOwn(googleRoles, role)) throw invalid();
    const result = await googleRequest<{ role?: string }>(login, 'POST', '/calendars/primary/acl?sendNotifications=true', {
      scope: { type: 'user', value: email }, role: googleRoles[role as keyof typeof googleRoles],
    });
    return { granted: result.role };
  });
}
