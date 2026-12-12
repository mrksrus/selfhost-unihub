// A made-up Exchange on a real HTTPS socket on loopback, for the transport
// and real-database tests: https://localhost:<port>/EWS/Exchange.asmx with a
// self-signed certificate the test process trusts (unless `trust: false`).
// It asks for a sign-in the way Exchange does (a 401 naming its methods),
// checks Basic and NTLMv2 against its known password (the NTLM answer
// recomputed by the server's rule, and accepted only on the connection that
// carried its challenge), and refuses Basic when it offers only Windows
// sign-in. It holds the person's calendar folders (some in Deleted Items) and
// colleagues' calendars with their rights, and answers FindFolder and
// GetFolder, and CreateFolder below the Calendar folder. Faults: a redirect, an HTML page, busy answers, a closed
// connection after the challenge, an answer over the size limit.
// Events: singles and series whose dates (with ids unrelated to their
// series') are listed only in a calendar view; it refuses what Exchange
// refuses: a write that may tell attendees, an update without its current
// change key or NeverOverwrite, a view over two years. Faults: a listing
// without its end mark, a stopped batch, an item refused, a lost create answer.
import type { FixtureValue } from './test-types.cts';
const https = require('node:https') as typeof import('node:https');
const tls = require('node:tls') as typeof import('node:tls');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { selfSigned } = require('./mail-peers.cts') as import('./mail-peers.cts').MailPeerHelpers;

const LOGIN = 'blair@exchange.example.test';
const PASSWORD = 'made-up-exchange-password';
type Auth = 'ntlm' | 'basic' | 'both' | 'negotiate' | 'bearer';
interface Folder { id: string; name: string; deleted?: boolean; write?: boolean; read?: boolean }
interface Request { connection: number; auth: string; operation: string | null; body: string }
/** A date of a series; with its own subject, notes or time it is a changed date. */
interface EventDate { id: string; start: number; end: number; original: number; subject?: string; body?: string; cancelled?: boolean }
interface FakeEvent {
  id: string; changeKey: string; folder: string; uid: string; unihubUid?: string; subject: string; body?: string; location?: string;
  start: number; end: number; allDay?: boolean; reminder?: number; meeting?: boolean; joinUrl?: string; dates?: EventDate[];
}
const UID_PROPERTY = '<t:ExtendedFieldURI PropertySetId="9f3a1c52-6d2e-4b8a-a7c1-3e5d0b4f8a21" PropertyName="UniHubUid" PropertyType="String"/>';
// The Windows zones the tests write all-day events in.
const ZONES: Record<string, string> = { UTC: 'UTC', 'New Zealand Standard Time': 'Pacific/Auckland', 'Pacific Standard Time': 'America/Los_Angeles' };
const esc = (value: unknown) => String(value ?? '').replace(/[<>&"]/g, char => `&#${char.charCodeAt(0)};`);
const unesc = (value: string) => value.replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code))).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const tag = (xml: string, name: string) => { const found = new RegExp(`<t:${name}(?:\\s[^>]*)?>([\\s\\S]*?)</t:${name}>`).exec(xml); return found ? unesc(found[1]) : undefined; };
const attribute = (xml: string, name: string) => { const found = new RegExp(`\\b${name}="([^"]*)"`).exec(xml); return found ? unesc(found[1]) : undefined; };
const utc = (ms: number) => Number.isFinite(ms) ? new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z') : 'not a time';

function itemXml(event: FakeEvent, date?: EventDate) {
  const kind = !date ? (event.dates ? 'RecurringMaster' : 'Single')
    : date.subject !== undefined || date.body !== undefined || date.start !== date.original ? 'Exception' : 'Occurrence';
  return `<t:CalendarItem><t:ItemId Id="${esc(date?.id ?? event.id)}" ChangeKey="${esc(event.changeKey)}"/><t:Subject>${esc(date?.subject ?? event.subject)}</t:Subject>`
    + `<t:Body BodyType="Text">${esc(date?.body ?? event.body)}</t:Body><t:ReminderIsSet>${event.reminder !== undefined}</t:ReminderIsSet>`
    + `<t:ReminderMinutesBeforeStart>${event.reminder ?? 15}</t:ReminderMinutesBeforeStart>`
    + (event.unihubUid ? `<t:ExtendedProperty>${UID_PROPERTY}<t:Value>${esc(event.unihubUid)}</t:Value></t:ExtendedProperty>` : '')
    + `<t:Start>${utc(date?.start ?? event.start)}</t:Start><t:End>${utc(date?.end ?? event.end)}</t:End>${date ? `<t:OriginalStart>${utc(date.original)}</t:OriginalStart>` : ''}`
    + `<t:IsAllDayEvent>${!!event.allDay}</t:IsAllDayEvent><t:Location>${esc(event.location)}</t:Location><t:IsMeeting>${!!event.meeting}</t:IsMeeting>`
    + `<t:IsCancelled>${!!date?.cancelled}</t:IsCancelled><t:CalendarItemType>${kind}</t:CalendarItemType><t:UID>${esc(event.uid)}</t:UID>`
    + (event.meeting ? '<t:Organizer><t:Mailbox><t:Name>Sam Lee</t:Name><t:EmailAddress>sam@exchange.example.test</t:EmailAddress></t:Mailbox></t:Organizer>' : '')
    + (event.joinUrl ? `<t:JoinOnlineMeetingUrl>${esc(event.joinUrl)}</t:JoinOnlineMeetingUrl>` : '') + '</t:CalendarItem>';
}

const OFFERS: Record<Auth, string[]> = {
  ntlm: ['Negotiate', 'NTLM'], basic: ['Basic realm="mail.example.test"'], both: ['Negotiate', 'NTLM', 'Basic realm="mail.example.test"'],
  negotiate: ['Negotiate'], bearer: ['Bearer authorization_uri="https://login.example.test/"'],
};
const TYPES = 'http://schemas.microsoft.com/exchange/services/2006/types';
const MESSAGES = 'http://schemas.microsoft.com/exchange/services/2006/messages';

function folderXml(folder: Folder) {
  return `<t:CalendarFolder><t:FolderId Id="${folder.id}" ChangeKey="AgAAAA=="/><t:DisplayName>${folder.name}</t:DisplayName><t:EffectiveRights>`
    + `<t:CreateAssociated>false</t:CreateAssociated><t:CreateContents>${folder.write !== false}</t:CreateContents><t:CreateHierarchy>false</t:CreateHierarchy>`
    + `<t:Delete>${folder.write !== false}</t:Delete><t:Modify>${folder.write !== false}</t:Modify><t:Read>${folder.read !== false}</t:Read>`
    + '<t:ViewPrivateItems>false</t:ViewPrivateItems></t:EffectiveRights></t:CalendarFolder>';
}
const success = (operation: string, inner: string) =>
  `<m:${operation}ResponseMessage ResponseClass="Success"><m:ResponseCode>NoError</m:ResponseCode>${inner}</m:${operation}ResponseMessage>`;
// Exchange's own texts can carry names: the adapter must keep only the code.
const failure = (operation: string, code: string) =>
  `<m:${operation}ResponseMessage ResponseClass="Error"><m:MessageText>Refused for ${LOGIN}.</m:MessageText><m:ResponseCode>${code}</m:ResponseCode>`
  + `<m:DescriptiveLinkKey>0</m:DescriptiveLinkKey></m:${operation}ResponseMessage>`;
const envelope = (operation: string, messages: string) => '<?xml version="1.0" encoding="utf-8"?>'
  + '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Header><h:ServerVersionInfo MajorVersion="15" MinorVersion="2"'
  + ' xmlns:h="http://schemas.microsoft.com/exchange/services/2006/types"/></s:Header><s:Body>'
  + `<m:${operation}Response xmlns:m="${MESSAGES}" xmlns:t="${TYPES}"><m:ResponseMessages>${messages}</m:ResponseMessages></m:${operation}Response></s:Body></s:Envelope>`;
const fault = (code: string, backOff?: number) => '<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><s:Fault>'
  + `<faultcode xmlns:a="${TYPES}">a:${code}</faultcode><faultstring xml:lang="en-US">Refused for ${LOGIN}.</faultstring><detail>`
  + `<e:ResponseCode xmlns:e="http://schemas.microsoft.com/exchange/services/2006/errors">${code}</e:ResponseCode>`
  + (backOff ? `<t:MessageXml xmlns:t="${TYPES}"><t:Value Name="BackOffMilliseconds">${backOff}</t:Value></t:MessageXml>` : '')
  + '</detail></s:Fault></s:Body></s:Envelope>';

function challengeMessage(serverChallenge: Buffer) {
  const pair = (id: number, value: Buffer) => { const head = Buffer.alloc(4); head.writeUInt16LE(id, 0); head.writeUInt16LE(value.length, 2); return Buffer.concat([head, value]); };
  const time = Buffer.alloc(8);
  time.writeBigUInt64LE((BigInt(Date.now()) + 11644473600000n) * 10000n);
  const info = Buffer.concat([pair(2, Buffer.from('EXAMPLE', 'utf16le')), pair(1, Buffer.from('MAIL', 'utf16le')), pair(7, time), pair(0, Buffer.alloc(0))]);
  const message = Buffer.alloc(48);
  message.write('NTLMSSP\0', 'latin1');
  message.writeUInt32LE(2, 8);
  message.writeUInt32LE(0x00898205, 20);
  serverChallenge.copy(message, 24);
  message.writeUInt16LE(info.length, 40);
  message.writeUInt16LE(info.length, 42);
  message.writeUInt32LE(48, 44);
  return Buffer.concat([message, info]).toString('base64');
}

async function startEwsFake({ trust = true }: { trust?: boolean } = {}) {
  const { md4 } = require('../../dist/src/security/ntlm') as typeof import('../../src/security/ntlm');
  const { zonedWallTimeToUtc } = require('../../dist/src/services/calendar-ical') as typeof import('../../src/services/calendar-ical');
  const cert = selfSigned('localhost');
  if (trust) tls.setDefaultCACertificates([...tls.getCACertificates('default'), cert.cert.toString()]);
  let connections = 0;
  const fake = {
    login: LOGIN, password: PASSWORD,
    auth: 'ntlm' as Auth,
    /** Every request that reached it, in order. */
    requests: [] as Request[],
    /** The person's calendar folders; `deleted` ones are in Deleted Items. */
    folders: [{ id: 'own-calendar', name: 'Calendar' }, { id: 'own-team', name: 'Team' }, { id: 'own-old', name: 'Old plans', deleted: true }] as Folder[],
    /** Colleagues' main calendars by address, or the error code Exchange answers for them. */
    colleagues: new Map<string, Folder | string>(),
    redirect: null as null | { location: string; signedIn: boolean },
    fault: null as null | 'html' | 'close-after-challenge' | 'oversize' | 'expired',
    /** This many requests are answered busy: an ErrorServerBusy fault with a short back-off, or a 503 every other time. */
    busy: 0,
    /** Events of every folder, and those deleted into Deleted Items. */
    events: [] as FakeEvent[],
    deletedItems: [] as FakeEvent[],
    /** Left out of the listing (FindItem without a view) though still there. */
    unlisted: new Set<string>(),
    /** Answered ErrorAccessDenied by GetItem, as a private item may be. */
    refused: new Set<string>(),
    pageWithoutEnd: false,
    stopBatch: false,
    /** At most this many entries in one calendar view answer. */
    viewLimit: 1000,
    loseNextCreate: false,
    event(folder: string, start: number, fields: Partial<FakeEvent> = {}, dates?: number[]) {
      const event: FakeEvent = { id: newId(), changeKey: newId(), folder, uid: newId(), subject: 'Event', start, end: start + 3600000, ...fields };
      if (dates) event.dates = dates.map(at => ({ id: newId(), start: at, end: at + event.end - event.start, original: at }));
      fake.events.push(event);
      return event;
    },
    touch(event: FakeEvent) { event.changeKey = newId(); },
    address: '',
    origin: '',
    close: async () => {},
  };
  const pending = new WeakMap<object, Buffer>();
  const signedIn = (req: import('node:http').IncomingMessage) => {
    const header = String(req.headers.authorization || '');
    const [scheme, token = ''] = header.split(' ');
    if (scheme === 'Basic' && ['basic', 'both'].includes(fake.auth)) return Buffer.from(token, 'base64').toString() === `${LOGIN}:${fake.password}` ? 'basic' : 'refused';
    if (scheme !== 'NTLM' || !['ntlm', 'both'].includes(fake.auth)) return header ? 'refused' : 'anonymous';
    const message = Buffer.from(token, 'base64');
    if (message.readUInt32LE(8) === 1) return 'negotiate';
    const serverChallenge = pending.get(req.socket);
    if (!serverChallenge) return 'refused';
    pending.delete(req.socket);
    const field = (index: number) => message.subarray(message.readUInt32LE(16 + index * 8), message.readUInt32LE(16 + index * 8) + message.readUInt16LE(12 + index * 8));
    const nt = field(1), domain = field(2).toString('utf16le'), user = field(3).toString('utf16le');
    const ntowf = crypto.createHmac('md5', md4(Buffer.from(fake.password, 'utf16le'))).update(Buffer.from(user.toUpperCase() + domain, 'utf16le')).digest();
    const proof = crypto.createHmac('md5', ntowf).update(Buffer.concat([serverChallenge, nt.subarray(16)])).digest();
    const known = [LOGIN, `EXAMPLE\\${LOGIN.split('@')[0]}`].includes(domain ? `${domain}\\${user}` : user);
    return known && nt.length > 16 && proof.equals(nt.subarray(0, 16)) ? 'ntlm' : 'refused';
  };
  const server = https.createServer({ key: cert.key, cert: cert.cert, keepAliveTimeout: 5000 }, (req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString();
      const auth = signedIn(req);
      const operation = /<soap:Body><m:(\w+)/.exec(body)?.[1] ?? null;
      fake.requests.push({ connection: (req.socket as FixtureValue).number, auth, operation, body });
      const send = (status: number, headers: Record<string, string | string[] | number>, text = '') => { res.writeHead(status, headers); res.end(text); };
      if (fake.redirect && fake.redirect.signedIn === !['anonymous', 'negotiate'].includes(auth)) return send(302, { Location: fake.redirect.location });
      if (auth === 'negotiate') {
        const serverChallenge = crypto.randomBytes(8);
        pending.set(req.socket, serverChallenge);
        return send(401, { 'WWW-Authenticate': `NTLM ${challengeMessage(serverChallenge)}`, ...(fake.fault === 'close-after-challenge' ? { Connection: 'close' } : {}) });
      }
      if (auth === 'anonymous' || auth === 'refused') return send(401, { 'WWW-Authenticate': OFFERS[fake.auth], 'Content-Length': 0 });
      if (fake.fault === 'html') return send(200, { 'Content-Type': 'text/html' }, '<html><body>Sign in</body></html>');
      if (fake.fault === 'oversize') return send(200, { 'Content-Type': 'text/xml', 'Content-Length': 17 * 1024 * 1024 });
      if (fake.fault === 'expired') return send(500, { 'Content-Type': 'text/xml' }, fault('ErrorPasswordExpired'));
      if (fake.busy > 0) {
        fake.busy -= 1;
        return fake.busy % 2 ? send(503, { 'Content-Length': 0 }) : send(500, { 'Content-Type': 'text/xml' }, fault('ErrorServerBusy', 20));
      }
      if (operation === 'CreateItem' && fake.loseNextCreate) {
        fake.loseNextCreate = false;
        answer(operation, body);
        return req.socket.destroy();
      }
      send(200, { 'Content-Type': 'text/xml; charset=utf-8' }, answer(operation, body));
    });
  });
  function answer(operation: string | null, body: string) {
    if (operation === 'FindFolder') {
      const parents = [...body.matchAll(/<t:DistinguishedFolderId Id="(\w+)"/g)].map(match => match[1]);
      return envelope('FindFolder', parents.map(parent => success('FindFolder', '<m:RootFolder IncludesLastItemInRange="true"><t:Folders>'
        + fake.folders.filter(folder => !!folder.deleted === (parent === 'deleteditems')).map(folderXml).join('') + '</t:Folders></m:RootFolder>')).join(''));
    }
    if (operation === 'CreateFolder') {
      const name = tag(body, 'DisplayName') ?? '';
      if (fake.folders.some(folder => folder.name === name && !folder.deleted)) return envelope('CreateFolder', failure('CreateFolder', 'ErrorFolderExists'));
      const folder = { id: newId(), name };
      fake.folders.push(folder);
      return envelope('CreateFolder', success('CreateFolder', `<m:Folders><t:CalendarFolder><t:FolderId Id="${folder.id}" ChangeKey="AQAAAA=="/></t:CalendarFolder></m:Folders>`));
    }
    if (operation === 'GetFolder') {
      const mailbox = /<t:Mailbox><t:EmailAddress>([^<]*)</.exec(body)?.[1];
      const asked = mailbox ? [fake.colleagues.get(mailbox) ?? 'ErrorNonExistentMailbox']
        : [...body.matchAll(/<t:FolderId Id="([^"]*)"/g)].map(([, id]) =>
          [...fake.folders, ...[...fake.colleagues.values()].filter(item => typeof item !== 'string')].find(folder => folder.id === id) ?? 'ErrorFolderNotFound');
      return envelope('GetFolder', asked.map(item => typeof item === 'string' ? failure('GetFolder', item) : success('GetFolder', `<m:Folders>${folderXml(item)}</m:Folders>`)).join(''));
    }
    const writes: Record<string, string[]> = { CreateItem: ['SendMeetingInvitations="SendToNone"'],
      UpdateItem: ['SendMeetingInvitationsOrCancellations="SendToNone"', 'ConflictResolution="NeverOverwrite"'],
      DeleteItem: ['SendMeetingCancellations="SendToNone"', 'DeleteType="MoveToDeletedItems"'] };
    if (operation && writes[operation]?.some(required => !body.includes(required))) return envelope(operation, failure(operation, 'ErrorInvalidRequest'));
    const folder = /<m:ParentFolderIds><t:FolderId Id="([^"]*)"/.exec(body)?.[1] ?? /<m:SavedItemFolderId><t:FolderId Id="([^"]*)"/.exec(body)?.[1];
    const ids = [...body.matchAll(/<t:ItemId Id="([^"]*)"/g)].map(([, id]) => unesc(id));
    const find = (id: string) => {
      for (const event of fake.events) {
        if (event.id === id) return { event };
        const date = event.dates?.find(item => item.id === id);
        if (date) return { event, date };
      }
      return null;
    };
    const items = (inner: string) => `<m:Items>${inner}</m:Items>`;
    if (operation === 'FindItem') {
      const view = /<m:CalendarView MaxEntriesReturned="(\d+)" StartDate="([^"]*)" EndDate="([^"]*)"/.exec(body);
      const inFolder = fake.events.filter(event => event.folder === folder);
      let found: string[], last = true;
      if (view) {
        const [from, to] = [Date.parse(view[2]), Date.parse(view[3])];
        if (to - from > 2 * 366 * 86400000) return envelope('FindItem', failure('FindItem', 'ErrorCalendarViewRangeTooBig'));
        const entries = inFolder.flatMap(event => (event.dates ?? [null]).map(date => ({ event, date: date ?? undefined, start: date?.start ?? event.start, end: date?.end ?? event.end })))
          .filter(entry => entry.start < to && entry.end > from).sort((a, b) => a.start - b.start);
        const max = Math.min(Number(view[1]), fake.viewLimit);
        last = entries.length <= max;
        found = entries.slice(0, max).map(entry => itemXml(entry.event, entry.date));
      } else if (body.includes('<m:Restriction>')) {
        const uid = unesc(/<t:Constant Value="([^"]*)"/.exec(body)![1]);
        found = inFolder.filter(event => event.unihubUid === uid).map(event => itemXml(event));
      } else {
        const [offset, max] = [Number(attribute(body, 'Offset')), Number(attribute(body, 'MaxEntriesReturned'))];
        const listed = inFolder.filter(event => !fake.unlisted.has(event.id));
        last = offset + max >= listed.length && !fake.pageWithoutEnd;
        found = listed.slice(offset, offset + max).map(event => itemXml(event));
      }
      return envelope('FindItem', success('FindItem', `<m:RootFolder TotalItemsInView="${found.length}" IncludesLastItemInRange="${last}"><t:Items>${found.join('')}</t:Items></m:RootFolder>`));
    }
    if (operation === 'GetItem') {
      return envelope('GetItem', ids.map((id, index) => {
        if (fake.stopBatch && index > 0) return failure('GetItem', 'ErrorBatchProcessingStopped');
        const found = find(id);
        if (!found) return failure('GetItem', 'ErrorItemNotFound');
        if (fake.refused.has(id)) return failure('GetItem', 'ErrorAccessDenied');
        return success('GetItem', items(itemXml(found.event, found.date)));
      }).join(''));
    }
    if (operation === 'CreateItem') {
      const zone = ZONES[/<t:TimeZoneDefinition Id="([^"]*)"/.exec(body)?.[1] ?? 'UTC'];
      // A time without a zone is read in the request's zone.
      const time = (text = '') => /Z$|[+-]\d\d:\d\d$/.test(text) ? Date.parse(text)
        : zonedWallTimeToUtc({ year: +text.slice(0, 4), month: +text.slice(5, 7), day: +text.slice(8, 10), hour: +text.slice(11, 13), minute: +text.slice(14, 16) }, zone);
      const created = fake.event(folder!, time(tag(body, 'Start')), {
        end: time(tag(body, 'End')), subject: tag(body, 'Subject') ?? '', body: tag(body, 'Body'), location: tag(body, 'Location'), allDay: tag(body, 'IsAllDayEvent') === 'true',
        reminder: tag(body, 'ReminderIsSet') === 'true' ? Number(tag(body, 'ReminderMinutesBeforeStart')) : undefined, unihubUid: tag(body, 'Value') });
      return envelope('CreateItem', success('CreateItem', items(`<t:CalendarItem><t:ItemId Id="${created.id}" ChangeKey="${created.changeKey}"/></t:CalendarItem>`)));
    }
    if (operation === 'UpdateItem') {
      const found = find(ids[0]);
      if (!found) return envelope('UpdateItem', failure('UpdateItem', 'ErrorItemNotFound'));
      if (attribute(/<t:ItemId [^>]*>/.exec(body)![0], 'ChangeKey') !== found.event.changeKey) return envelope('UpdateItem', failure('UpdateItem', 'ErrorIrresolvableConflict'));
      const target = (found.date ?? found.event) as FixtureValue;
      for (const [, field, value] of body.matchAll(/<t:FieldURI FieldURI="\w+:(\w+)"\/><t:CalendarItem><t:\w+[^>]*>([\s\S]*?)<\/t:\w+><\/t:CalendarItem>/g)) {
        const text = unesc(value);
        if (field === 'Start' || field === 'End') target[field.toLowerCase()] = Date.parse(text);
        else if (field === 'Subject' || field === 'Body' || (field === 'Location' && !found.date)) target[field.toLowerCase()] = text;
        else if (field === 'ReminderIsSet' && text === 'false') found.event.reminder = undefined;
        else if (field === 'ReminderMinutesBeforeStart') found.event.reminder = Number(text);
      }
      fake.touch(found.event);
      return envelope('UpdateItem', success('UpdateItem', items(`<t:CalendarItem><t:ItemId Id="${ids[0]}" ChangeKey="${found.event.changeKey}"/></t:CalendarItem>`)));
    }
    if (operation === 'DeleteItem') {
      const found = find(ids[0]);
      if (!found) return envelope('DeleteItem', failure('DeleteItem', 'ErrorItemNotFound'));
      if (found.date) found.event.dates = found.event.dates!.filter(date => date !== found.date);
      else fake.deletedItems.push(...fake.events.splice(fake.events.indexOf(found.event), 1));
      fake.touch(found.event);
      return envelope('DeleteItem', success('DeleteItem', ''));
    }
    return envelope(operation || 'Unknown', failure(operation || 'Unknown', 'ErrorInvalidRequest'));
  }
  server.on('secureConnection', socket => { (socket as FixtureValue).number = ++connections; });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as import('node:net').AddressInfo).port;
  fake.origin = `https://localhost:${port}`;
  fake.address = `${fake.origin}/EWS/Exchange.asmx`;
  fake.close = () => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); });
  return fake;
}

const newId = () => crypto.randomBytes(9).toString('base64');

export type EwsFake = Awaited<ReturnType<typeof startEwsFake>>;
export type { FakeEvent };
export type EwsFakeHelpers = { startEwsFake: typeof startEwsFake };
module.exports = { startEwsFake };
