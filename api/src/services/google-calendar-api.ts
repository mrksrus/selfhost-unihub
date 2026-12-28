// Google's Calendar API, for what Google's CalDAV cannot do: create a calendar
// and set a calendar's colour. Events stay on CalDAV. The mailbox's token goes
// only to the API's fixed address (google-oauth.ts ENDPOINTS.calendarApi),
// checked before every request.
import * as google from './google-oauth';

interface Login { bearer?: () => Promise<string>; signal?: AbortSignal }

const API_OFF = "Google refused: the Google Calendar API is not switched on for this server's Google registration. An administrator switches it on in the Google Cloud console.";
const failure = (message: string, status: number, code: string) => Object.assign(new Error(message), { status, code });

/** The text colour Google shows on a calendar of this colour: white on a dark one. */
function textOn(color: string) {
  const [r, g, b] = [1, 3, 5].map(at => parseInt(color.slice(at, at + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b < 140 ? '#ffffff' : '#000000';
}

async function call<T>(login: Login, method: string, path: string, body?: unknown, etag?: string): Promise<T> {
  const url = `${google.ENDPOINTS.calendarApi}${path}`;
  if (!login.bearer || !google.atGoogleCalendarApi(url)) throw failure('This calendar does not use a Google sign-in.', 409, 'GOOGLE_CALENDAR_API_REFUSED');
  const token = await login.bearer();
  let response: Response;
  try {
    response = await google.googleFetch(url, { method, signal: login.signal, body: JSON.stringify(body),
      headers: { ...(etag ? { 'if-match': etag } : {}), authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' } });
  } catch {
    login.signal?.throwIfAborted();
    throw failure('Google could not be reached. Try again later.', 502, 'GOOGLE_UNREACHABLE');
  }
  const answer = await response.json().catch(() => ({})) as { error?: { errors?: { reason?: string }[]; details?: { reason?: string }[] } };
  if (response.ok) return answer as T;
  // Only Google's reason is read; its message can name the project.
  const reasons = [...answer.error?.errors ?? [], ...answer.error?.details ?? []].map(item => item?.reason);
  if (response.status === 412) throw failure('This meeting changed. Refresh it before replying.', 409, 'CALDAV_CONFLICT');
  if (response.status === 403 && reasons.some(reason => reason === 'accessNotConfigured' || reason === 'SERVICE_DISABLED')) throw failure(API_OFF, 403, 'GOOGLE_CALENDAR_API_OFF');
  if (response.status === 401) throw failure('Google refused the sign-in of this mailbox. Sign in with Google again.', 409, 'GOOGLE_SIGN_IN_REFUSED');
  if (response.status >= 500 || response.status === 429) throw failure('Google could not be reached. Try again later.', 502, 'GOOGLE_UNREACHABLE');
  throw Object.assign(failure('Google refused the change.', 403, 'GOOGLE_CALENDAR_REFUSED'), { answered: response.status });
}

/**
 * Google's id of a calendar from its CalDAV address (/caldav/v2/<id>/events).
 * shortcut: any other address gives its last segment, which only the e2e
 * stack's made-up Google uses; real Google addresses always match the pattern.
 */
function calendarIdOf(href: string) {
  const match = /\/caldav\/v2\/([^/]+)\/events\/?$/.exec(href);
  return match ? decodeURIComponent(match[1]) : href.split('/').filter(Boolean).pop() ?? '';
}

/** Creates a calendar of the signed-in person; answers Google's id. */
async function createCalendar(login: Login, name: string) {
  const created = await call<{ id?: string }>(login, 'POST', '/calendars', { summary: name });
  if (!created.id) throw failure('Google did not answer the new calendar.', 502, 'GOOGLE_UNREACHABLE');
  return created.id;
}

/** Sets the person's colour of a calendar at Google; answers the colour Google keeps. */
async function setCalendarColor(login: Login, calendarId: string, color: string) {
  const answer = await call<{ backgroundColor?: string }>(login, 'PATCH', `/users/me/calendarList/${encodeURIComponent(calendarId)}?colorRgbFormat=true`,
    { backgroundColor: color, foregroundColor: textOn(color) });
  return /^#[0-9a-f]{6}$/i.test(answer.backgroundColor ?? '') ? answer.backgroundColor!.toLowerCase() : color;
}

export { call as googleRequest, calendarIdOf, createCalendar, setCalendarColor, API_OFF };
