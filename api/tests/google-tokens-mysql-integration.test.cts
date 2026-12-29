'use strict';
import type { FixtureValue } from './helpers/test-types.cts';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;
const { installGoogleFake, registerGoogle } = require('./helpers/google-fake.cts') as import('./helpers/google-fake.cts').GoogleFakeHelpers;
const { installMicrosoftFake, registerFake } = require('./helpers/microsoft-fake.cts') as import('./helpers/microsoft-fake.cts').MicrosoftFakeHelpers;

// The access token of a Google mailbox on the disposable database with a
// made-up Google: one token for mail and the linked calendar, renewed without
// a scope; what each failure does to the account; one person's Google
// and Microsoft mailboxes side by side, each untouched by the other's failures;
// and the Calendar API calls that create a calendar and set its colour.
test('a Google mailbox\'s token serves mail and calendar; "sign in again" only when Google ended the grant; Microsoft beside it untouched', async t => {
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  t.after(captureLog(() => {}));
  const pool = await withTestDatabase(t);
  const people = await seedPeople(t, pool);
  const userId = people.ids.member;
  const oauth = require('../dist/src/services/google-oauth') as FixtureValue;
  const microsoft = require('../dist/src/services/microsoft-oauth') as FixtureValue;
  const { mailLogin } = require('../dist/src/services/mail-host-policy') as typeof import('../src/services/mail-host-policy');
  const calendarSync = require('../dist/src/services/calendar-sync') as typeof import('../src/services/calendar-sync');
  const { encrypt } = require('../dist/src/security/encryption') as typeof import('../src/security/encryption');
  const google = installGoogleFake(oauth);
  t.after(google.restore);
  const ms = installMicrosoftFake(microsoft);
  t.after(ms.restore);
  await registerGoogle(oauth);
  await registerFake(microsoft);
  for (const id of [userId, people.ids.admin]) {
    const [[session]] = await pool.query<FixtureValue[]>('SELECT id FROM sessions WHERE user_id = ?', [id]);
    await pool.execute(`INSERT INTO push_subscriptions (id, user_id, session_id, endpoint, endpoint_hash, p256dh, auth)
      VALUES (UUID(), ?, ?, ?, SHA2(?, 256), 'p256dh', 'auth')`, [id, session.id, `https://push.example.test/${id}`, id]);
  }

  const row = async (id: string) => (await pool.query<FixtureValue[]>('SELECT * FROM mail_accounts WHERE id = ?', [id]))[0][0];
  const mailbox = async (name: string, provider: 'google' | 'microsoft' = 'google') => {
    const id = crypto.randomUUID(), grant = provider === 'google' ? google.grant(name) : ms.grant(name);
    await pool.execute(`INSERT INTO mail_accounts (id, user_id, email_address, provider, username, imap_host, smtp_host, encrypted_password)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [id, userId, name, provider, name, provider === 'google' ? 'imap.gmail.com' : 'outlook.office365.com',
      provider === 'google' ? 'smtp.gmail.com' : 'smtp.office365.com', encrypt(grant)]);
    return row(id);
  };
  const calendarOf = async (mail: FixtureValue) => {
    const id = crypto.randomUUID(), home = `${oauth.ENDPOINTS.caldav}/caldav/v2/${encodeURIComponent(mail.email_address)}/user/`;
    await pool.execute(`INSERT INTO calendar_accounts (id, user_id, provider, account_email, display_name, username, base_url, provider_config, is_active, mail_account_id)
      VALUES (?, ?, 'caldav', ?, 'Google', ?, ?, ?, TRUE, ?)`, [id, userId, mail.email_address, mail.email_address, home,
      JSON.stringify({ server: { url: home, source: 'google', label: 'Google' }, mailLinked: true }), mail.id]);
    return { id, user_id: userId, provider: 'caldav', base_url: home } as FixtureValue;
  };
  const refreshes = () => google.requests.filter(request => request.form.grant_type === 'refresh_token');

  await t.test('one renewal gives the token IMAP, SMTP and the linked calendar use; no scope is sent, the refresh token stays', async () => {
    const pat = await mailbox('pat@gmail.com');
    const calendar = await calendarOf(pat);
    const login = await calendarSync.resolveLogin(calendar);
    assert.equal(login.google, true);
    const forMail = await mailLogin(pat) as { accessToken: string };
    assert.equal(google.holder(forMail.accessToken), 'pat@gmail.com');
    const [renewal] = refreshes();
    assert.equal(refreshes().length, 1);
    assert.equal(renewal.url, 'https://oauth2.googleapis.com/token');
    assert.deepEqual(Object.keys(renewal.form).sort(), ['client_id', 'client_secret', 'grant_type', 'refresh_token']);
    assert.equal((await row(pat.id)).encrypted_password, pat.encrypted_password);
    const { accessToken } = oauth;
    assert.equal(await accessToken({ id: pat.id, user_id: userId, encrypted_password: login.encryptedPassword }, 'mail'), forMail.accessToken);
    assert.equal(refreshes().length, 1, 'the calendar uses the same token');
  });

  await t.test('a grant Google ended pauses the account once, keeps its mail, stops its calendar and tells the person; Microsoft\'s mailbox goes on', async () => {
    const rory = await mailbox('rory@gmail.com');
    const calendar = await calendarOf(rory);
    const outlook = await mailbox('rory@contoso.example.test', 'microsoft');
    const outlookToken = await microsoft.accessToken(outlook, 'mail');
    google.revoke('rory@gmail.com');
    await assert.rejects(mailLogin(rory), (error: FixtureValue) => error.authenticationFailed === true && error.kind === 'grant');
    const paused = await row(rory.id);
    assert.deepEqual([paused.is_active, paused.encrypted_password, paused.disconnected_at], [0, null, null]);
    await assert.rejects(calendarSync.resolveLogin(calendar), { code: 'MAIL_ACCOUNT_DISCONNECTED' });
    const [notices] = await pool.query<FixtureValue[]>("SELECT payload FROM notification_events WHERE kind = 'mail-sign-in' AND source_id = ?", [rory.id]);
    assert.deepEqual(notices.map(notice => [notice.payload.title, notice.payload.body]),
      [['Sign in to rory@gmail.com again', 'Google ended UniHub\'s access to this mailbox. Your mail is kept.']]);
    assert.equal(await microsoft.accessToken(await row(outlook.id), 'mail'), outlookToken);
    assert.equal((await row(outlook.id)).is_active, 1);
  });

  await t.test('a refused client or an outage touches no account; the refusal marks only Google\'s registration', async () => {
    const tess = await mailbox('tess@gmail.com');
    const outlook = await mailbox('tess@contoso.example.test', 'microsoft');
    for (const error of ['invalid_client', 'deleted_client', 'unauthorized_client']) {
      google.outage = { status: 401, body: { error, error_description: 'refused for tess@gmail.com' } };
      await assert.rejects(oauth.accessToken(tess, 'mail'), (failure: FixtureValue) => failure.kind === 'wrong_secret' && !failure.authenticationFailed && !failure.message.includes('tess@'));
    }
    assert.ok((await oauth.loadRegistration()).refused_since);
    const [notices] = await pool.query<FixtureValue[]>("SELECT payload FROM notification_events WHERE kind = 'provider-registration' AND user_id = ?", [people.ids.admin]);
    assert.deepEqual(notices.map(notice => [notice.payload.title, notice.payload.url]), [['Google sign-in', '/admin/google']], 'once a day');
    for (const outage of ['unreachable', { status: 503, body: {} }, { status: 429, body: { error: 'rate_limit_exceeded' } }]) {
      google.outage = outage as FixtureValue;
      await assert.rejects(oauth.accessToken(tess, 'mail'), (failure: FixtureValue) => failure.kind === 'unreachable');
    }
    google.outage = null;
    assert.deepEqual([(await row(tess.id)).is_active, (await row(tess.id)).encrypted_password], [1, tess.encrypted_password]);
    assert.equal((await microsoft.loadRegistration()).refused_since, null);
    assert.match(await microsoft.accessToken(outlook, 'mail'), /^at-/);
    assert.equal(google.holder(await oauth.accessToken(tess, 'mail')), 'tess@gmail.com');
    assert.equal((await oauth.loadRegistration()).refused_since, null, 'a success clears the mark');
  });

  await t.test('an organisation that restricted the app pauses the mailbox; Microsoft not set up leaves Google working', async () => {
    const uma = await mailbox('uma@example.test');
    google.outage = { status: 400, body: { error: 'admin_policy_enforced' } };
    await assert.rejects(oauth.accessToken(uma, 'mail'), { authenticationFailed: true });
    google.outage = null;
    assert.equal((await row(uma.id)).is_active, 0);
    await microsoft.saveRegistration(null);
    const vic = await mailbox('vic@gmail.com');
    assert.equal(google.holder(await oauth.accessToken(vic, 'mail')), 'vic@gmail.com');
  });

  await t.test('a Google calendar is created and coloured through the Calendar API, its token only at Google; the API switched off has its own answer', async () => {
    const caldav = require('../dist/src/services/caldav') as FixtureValue;
    const listCalendars = caldav.listCalendars;
    t.after(() => { caldav.listCalendars = listCalendars; });
    // Google's CalDAV lists the calendars the Calendar API made, at /caldav/v2/<id>/events/.
    caldav.listCalendars = async ({ homeUrl }: FixtureValue) => [...google.calendars].filter(([, item]) => item.holder === 'wes@gmail.com')
      .map(([id, item]) => ({ href: `/caldav/v2/${id}/events/`, url: new URL(`/caldav/v2/${encodeURIComponent(id)}/events/`, homeUrl).href,
        displayName: item.summary, ctag: '1', readOnly: false, color: item.backgroundColor }));
    const wes = await mailbox('wes@gmail.com');
    const calendar = await calendarOf(wes);
    const blair = people.clients.member;
    const sent = google.requests.length;
    const made = await blair.request('POST', '/api/calendar/calendars', { account_id: calendar.id, name: 'Allotment', color: '#2dd4bf' });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const calendarMade = made.body.calendar as FixtureValue;
    const [id] = google.calendars.keys();
    assert.deepEqual(google.calendars.get(id), { holder: 'wes@gmail.com', summary: 'Allotment', backgroundColor: '#2dd4bf' });
    assert.deepEqual([calendarMade.external_id, calendarMade.color], [`/caldav/v2/${id}/events/`, '#2dd4bf'], 'in UniHub at once');
    assert.equal((await blair.request('PUT', `/api/calendar/calendars/${calendarMade.id}`, { color: '#f97316' })).status, 200);
    assert.equal(google.calendars.get(id)!.backgroundColor, '#f97316');
    const withToken = google.requests.slice(sent).filter(request => request.authorization);
    assert.equal(withToken.length, 3, 'create, its colour, the change');
    assert.ok(withToken.every(request => request.url.startsWith('https://www.googleapis.com/calendar/v3/') && google.holder(request.authorization!.slice(7)) === 'wes@gmail.com'));

    google.calendarApiOff = true;
    const sentence = "Google refused: the Google Calendar API is not switched on for this server's Google registration. An administrator switches it on in the Google Cloud console.";
    const off = await blair.request('POST', '/api/calendar/calendars', { account_id: calendar.id, name: 'More' });
    assert.deepEqual([off.status, off.body.code, off.body.error], [403, 'GOOGLE_CALENDAR_API_OFF', sentence]);
    const offColor = await blair.request('PUT', `/api/calendar/calendars/${calendarMade.id}`, { color: '#0ea5e9' });
    assert.equal(offColor.status, 200);
    google.calendarApiOff = false;
    const [[view]] = await pool.query<FixtureValue[]>('SELECT color FROM calendar_views WHERE calendar_id = ? AND color IS NOT NULL', [calendarMade.id]);
    assert.deepEqual([view?.color, google.calendars.get(id)!.backgroundColor], ['#0ea5e9', '#f97316'], 'kept as the person\'s own while the API is off');
  });

  await t.test('Google replies update only the verified guest, with the current REST ETag', async () => {
    google.calendarApiOff = false;
    const address = 'invitee@example.test';
    const account = await calendarOf(await mailbox(address));
    const calendar = crypto.randomUUID(), event = crypto.randomUUID(), object = crypto.randomUUID();
    await pool.execute(`INSERT INTO calendar_calendars (id, user_id, account_id, name, external_id, read_only)
      VALUES (?, ?, ?, 'Primary', ?, FALSE)`, [calendar, userId, account.id, `/caldav/v2/${address}/events/`]);
    await pool.execute(`INSERT INTO calendar_events (id, user_id, calendar_id, title, start_time, end_time)
      VALUES (?, ?, ?, 'Appointment', '2031-02-02 09:00:00', '2031-02-02 10:00:00')`, [event, userId, calendar]);
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:meeting-one', 'DTSTART:20310202T090000Z',
      'DTEND:20310202T100000Z', `ATTENDEE:mailto:${address}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    await pool.execute(`INSERT INTO calendar_remote_objects (id, user_id, account_id, calendar_id, href, href_hash, etag, uid, ics)
      VALUES (?, ?, ?, ?, 'meeting.ics', SHA2('meeting.ics', 256), 'caldav-version', 'meeting-one', ?)`, [object, userId, account.id, calendar, ics]);
    await pool.execute(`INSERT INTO calendar_event_external_refs
      (id,user_id,event_id,calendar_id,account_id,provider,external_event_id,remote_object_id)
      VALUES (UUID(), ?, ?, ?, ?, 'caldav', 'meeting-one', ?)`, [userId, event, calendar, account.id, object]);
    const originalFetch = oauth.googleFetch;
    const service = require('../dist/src/services/calendar-sync') as FixtureValue;
    const background = service.syncCalendarAccountInBackground;
    const sent: { url: string; version: string | null; body: unknown }[] = [];
    // The test uses no CalDAV server. Do not start a network sync after the response.
    service.syncCalendarAccountInBackground = () => {};
    let summary = 'Appointment', known = false, deleted = false;
    oauth.googleFetch = async (url: string, init: RequestInit) => {
      if (!url.startsWith('https://www.googleapis.com/calendar/v3/')) return originalFetch(url, init);
      if (init.method === 'GET' && !url.includes('?')) return Response.json({ id: url.split('/').at(-1), status: deleted ? 'cancelled' : 'confirmed' });
      if (init.method === 'GET') return Response.json({ items: [{ id: 'guestcopy', iCalUID: 'meeting-one', etag: '"rest-version"', summary,
        organizer: { email: 'host@example.test' }, attendees: [{ email: address, self: true, responseStatus: 'needsAction' }, { email: 'other@example.test' }],
        start: { dateTime: '2031-02-02T09:00:00Z' }, end: { dateTime: '2031-02-02T10:00:00Z' } }] });
      sent.push({ url, version: new Headers(init.headers).get('if-match'), body: JSON.parse(String(init.body)) });
      if (known) return Response.json({ error: { errors: [{ reason: 'duplicate' }] } }, { status: 409 });
      return Response.json({ id: 'meeting-one', role: 'reader' });
    };
    try {
      const client = people.clients.member;
      const path = `/api/calendar/events/${event}/rsvp`;
      // The organiser renamed the meeting without moving it: no reply on the old title.
      summary = 'Appointment cancelled, see mail';
      assert.equal((await client.request('PUT', path, { preview: true })).status, 409);
      summary = 'Appointment';
      const preview = await client.request('PUT', path, { preview: true });
      assert.equal(preview.status, 200, JSON.stringify(preview.body));
      summary = 'Appointment cancelled, see mail';
      assert.equal((await client.request('PUT', path, { version: preview.body.version, response_status: 'accepted' })).status, 409);
      assert.equal(sent.length, 0, 'no reply on details the person did not see');
      summary = 'Appointment';
      assert.equal(preview.body.mailbox, address);
      assert.equal((await client.request('PUT', path, { version: 'caldav-version', response_status: 'accepted' })).status, 409);
      assert.equal((await client.request('PUT', path, { version: preview.body.version, response_status: 'accepted' })).status, 200);
      assert.equal(sent.length, 1);
      assert.deepEqual(sent[0], { url: 'https://www.googleapis.com/calendar/v3/calendars/invitee%40example.test/events/guestcopy',
        version: '"rest-version"', body: { attendeesOmitted: true, attendees: [{ email: address, responseStatus: 'accepted' }] } });
      const invite = { mailbox: address, guests: ['other@example.test'], requestId: crypto.randomUUID().replaceAll('-', ''), conference: true };
      const created = await client.request('POST', '/api/calendar/events', { calendar_id: calendar, title: 'Review',
        start_time: '2031-02-02T09:00:00Z', end_time: '2031-02-02T10:00:00Z', invitation: invite });
      assert.equal(created.status, 200, JSON.stringify(created.body));
      assert.match(sent[1].url, /sendUpdates=all/);
      assert.equal((sent[1].body as FixtureValue).conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet');
      // Sent again after a lost answer: Google has the id, so it went out.
      known = true;
      const repeated = await client.request('POST', '/api/calendar/events', { calendar_id: calendar, title: 'Review',
        start_time: '2031-02-02T09:00:00Z', end_time: '2031-02-02T10:00:00Z', invitation: invite });
      assert.deepEqual([repeated.status, repeated.body.submitted], [200, true], JSON.stringify(repeated.body));
      // Its event was deleted at Google meanwhile: no mail goes out, and UniHub says so.
      deleted = true;
      const gone = await client.request('POST', '/api/calendar/events', { calendar_id: calendar, title: 'Review',
        start_time: '2031-02-02T09:00:00Z', end_time: '2031-02-02T10:00:00Z', invitation: invite });
      assert.deepEqual([gone.status, gone.body.code], [409, 'INVITATION_DELETED']);
      known = false;
      sent.length = 2;
      const share = `/api/calendar/calendars/${calendar}/provider-share`;
      const recipient = { mailbox: address, email: 'reader@example.test' };
      assert.equal((await client.request('POST', share, { ...recipient, role: 'subjectAndLocation' })).status, 400);
      assert.equal((await client.request('POST', share, { ...recipient, role: 'read' })).status, 200);
      assert.deepEqual(sent[2].body, { scope: { type: 'user', value: recipient.email }, role: 'reader' });
    } finally { oauth.googleFetch = originalFetch; service.syncCalendarAccountInBackground = background; }
  });
});
