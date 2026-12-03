// The calendars of a mailbox on a company's own Exchange server, over
// Exchange Web Services at the address the person entered (login.ews, the
// calendar row's base_url), with the mail account's name and password
// (security/ews-transport.ts). Requests are fixed SOAP texts; answers are read
// by tag. Exchange's own error texts can carry names: only its codes are kept.
import type { EwsLogin } from '../security/ews-transport';
import { setTimeout as wait } from 'node:timers/promises';
import { ewsError, ewsRequest } from '../security/ews-transport';
import { decodeXml, getFirstTag, getTagContent, tagPattern } from './caldav';

interface Login extends EwsLogin { ews?: string | null }
/** A colleague's calendar the person added by address, and the folder id Exchange gave it. */
interface Colleague { address: string; id: string }

const RETRIES = 3;
const GONE = ['ErrorFolderNotFound', 'ErrorItemNotFound'];
const PASSWORD_EXPIRED = ['ErrorPasswordExpired', 'ErrorPasswordChangeRequired'];
const FOLDER_SHAPE = '<m:FolderShape><t:BaseShape>IdOnly</t:BaseShape><t:AdditionalProperties><t:FieldURI FieldURI="folder:DisplayName"/>'
  + '<t:FieldURI FieldURI="folder:EffectiveRights"/></t:AdditionalProperties></m:FolderShape>';

const xmlText = (value: string) => value.replace(/[<>&"']/g, char => `&#${char.charCodeAt(0)};`);
const envelope = (body: string) => '<?xml version="1.0" encoding="utf-8"?>'
  + '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types"'
  + ' xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages">'
  + `<soap:Header><t:RequestServerVersion Version="Exchange2013"/></soap:Header><soap:Body>${body}</soap:Body></soap:Envelope>`;

function refusal(code: string | null | undefined) {
  if (PASSWORD_EXPIRED.includes(code!)) {
    return ewsError('Your Exchange password has expired. Change it in Outlook on the web, then enter it in the mail account.', 401, 'EWS_PASSWORD_EXPIRED');
  }
  return ewsError(`Exchange answered ${code && /^\w+$/.test(code) ? code : 'with an error'}.`, 502, 'EWS_ERROR');
}

/** One request's answer, waiting out Exchange's back-off at most a minute, three times. */
async function call(login: Login, body: string) {
  if (!login.ews) throw ewsError('This calendar has no Exchange address.', 409, 'EWS_NO_ADDRESS');
  for (let attempt = 0; ; attempt += 1) {
    login.signal?.throwIfAborted();
    const { status, text } = await ewsRequest(login.ews, login, envelope(body));
    const code = getFirstTag(text, 'ResponseCode');
    if (status === 503 || code === 'ErrorServerBusy') {
      if (attempt >= RETRIES) throw ewsError('Exchange is busy. UniHub tries again later.', 503, 'EWS_BUSY');
      const backOff = Number(/Name="BackOffMilliseconds"[^>]*>\s*(\d+)/.exec(text)?.[1]) || 2 ** attempt * 1000;
      await wait(Math.min(60000, backOff), undefined, { signal: login.signal });
      continue;
    }
    if (PASSWORD_EXPIRED.includes(code!)) throw refusal(code);
    if (!new RegExp(`<${tagPattern('Envelope')}[\\s>]`).test(text)) throw ewsError('This address did not answer as Exchange.', 502, 'EWS_NOT_EXCHANGE');
    if (status !== 200) throw refusal(code);
    return messages(text);
  }
}

// Each operation's answer per item: success or warning, with Exchange's code.
function messages(text: string) {
  return [...text.matchAll(/<(?:[\w-]+:)?(\w+ResponseMessage)\b([^>]*)>([\s\S]*?)<\/(?:[\w-]+:)?\1>/g)]
    .map(match => ({ ok: /ResponseClass="(Success|Warning)"/.test(match[2]), code: getFirstTag(match[3], 'ResponseCode'), xml: match[3] }));
}

function folders(xml: string) {
  return [...xml.matchAll(new RegExp(`<${tagPattern('CalendarFolder')}(?:\\s[^>]*)?>([\\s\\S]*?)</${tagPattern('CalendarFolder')}>`, 'g'))].map(([, folder]) => {
    const id = decodeXml(new RegExp(`<${tagPattern('FolderId')}\\s[^>]*?\\bId="([^"]*)"`).exec(folder)?.[1]);
    // Stored in a column of 500 characters: refused, never cut.
    if (!id || id.length > 500) throw ewsError('Exchange sent a calendar UniHub cannot store.', 502, 'EWS_ERROR');
    const right = (name: string) => getFirstTag(getTagContent(folder, 'EffectiveRights') || '', name) === 'true';
    return { id, name: getFirstTag(folder, 'DisplayName') || 'Calendar', read: right('Read'), write: right('CreateContents') };
  });
}

// The calendar folders below each distinguished folder, one answer per folder.
const findCalendars = (login: Login, parents: string[]) => call(login, `<m:FindFolder Traversal="Deep">${FOLDER_SHAPE}<m:Restriction><t:IsEqualTo>`
  + '<t:FieldURI FieldURI="folder:FolderClass"/><t:FieldURIOrConstant><t:Constant Value="IPF.Appointment"/></t:FieldURIOrConstant></t:IsEqualTo></m:Restriction>'
  + `<m:ParentFolderIds>${parents.map(id => `<t:DistinguishedFolderId Id="${id}"/>`).join('')}</m:ParentFolderIds></m:FindFolder>`);
const folderById = (ids: string[]) => `<m:GetFolder>${FOLDER_SHAPE}<m:FolderIds>${ids.map(id => `<t:FolderId Id="${xmlText(id)}"/>`).join('')}</m:FolderIds></m:GetFolder>`;

/**
 * The person's own calendars (those in Deleted Items left out) and the
 * colleagues' calendars added by address, as the sync's calendar list takes
 * them. A colleague's calendar that does not answer is left out here;
 * calendarGone decides whether it goes.
 */
async function listCalendars(login: Login, shared: readonly Colleague[] = []) {
  const [own, deleted, ...rest] = await findCalendars(login, ['msgfolderroot', 'deleteditems']);
  if (!own?.ok || !deleted?.ok || rest.length) throw refusal((!own?.ok ? own : deleted)?.code);
  const binned = new Set(folders(deleted.xml).map(folder => folder.id));
  const mine = folders(own.xml).filter(folder => !binned.has(folder.id));
  const theirs = shared.length ? await call(login, folderById(shared.map(colleague => colleague.id))) : [];
  return [
    ...mine,
    ...theirs.flatMap((message, index) => message.ok && shared[index]
      ? folders(message.xml).filter(folder => !mine.some(item => item.id === folder.id)).map(folder => ({ ...folder, name: `${folder.name} (${shared[index].address})` })) : []),
  ].map(folder => ({ href: folder.id, url: folder.id, ctag: null, color: null, readOnly: !folder.write, displayName: folder.name.slice(0, 255) }));
}

/** A colleague's main calendar by their address, as their own server answers it; refused with the reason. */
async function findColleagueCalendar(login: Login, address: string): Promise<Colleague> {
  const [message] = await call(login, `<m:GetFolder>${FOLDER_SHAPE}<m:FolderIds><t:DistinguishedFolderId Id="calendar"><t:Mailbox>`
    + `<t:EmailAddress>${xmlText(address)}</t:EmailAddress></t:Mailbox></t:DistinguishedFolderId></m:FolderIds></m:GetFolder>`);
  const [folder] = message?.ok ? folders(message.xml) : [];
  if (folder?.read) return { address, id: folder.id };
  const reason = folder ? 'shares only free and busy times'
    : message?.code === 'ErrorNonExistentMailbox' ? 'has no mailbox on this Exchange server'
      : message?.code === 'ErrorAccessDenied' || message?.code === 'ErrorItemNotFound' || message?.code === 'ErrorFolderNotFound' ? 'has not shared a calendar with you' : null;
  if (!reason) throw refusal(message?.code);
  throw ewsError(`${address} ${reason}.`, 409, 'EWS_SHARED_REFUSED');
}

/** Gone when Exchange answers "not found" or the calendar lies in Deleted Items; any other answer keeps it. */
async function calendarGone(login: Login, calendarId: string) {
  const [message] = await call(login, folderById([calendarId]));
  if (!message?.ok) return !!message && GONE.includes(message.code!);
  // Deleted in Outlook: moved to Deleted Items, with its id.
  const [binned] = await findCalendars(login, ['deleteditems']);
  return !!binned?.ok && folders(binned.xml).some(folder => folder.id === calendarId);
}

export { listCalendars, findColleagueCalendar, calendarGone };
export type { Login as EwsCalendarLogin, Colleague };
