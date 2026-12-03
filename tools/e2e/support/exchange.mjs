import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import https from 'node:https';
import { readFileSync } from 'node:fs';
import { adminApi, stack } from './microsoft.mjs';

// Helpers for tests on the stack's made-up Exchange (support/ews-fake.mjs,
// README "Exchange"). Run directly (`stack.sh exchange-check`) it checks the
// made-up Exchange's refusals and a calendar turned on through the stack's API.

/** The EWS address a person types; the mail of its mailboxes is on the stack's IMAPS and SMTPS. */
export const exchangeAddress = `${stack.UNIHUB_E2E_EXCHANGE}/EWS/Exchange.asmx`;
const ca = readFileSync(stack.UNIHUB_E2E_CA);

function exchange(path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    https.request(new URL(path, stack.UNIHUB_E2E_EXCHANGE), { method: 'POST', ca, headers: { 'content-type': 'application/json', ...headers } }, async (res) => {
      const text = Buffer.concat(await Array.fromAsync(res)).toString('utf8');
      resolve({ status: res.statusCode, headers: res.headers, text });
    }).on('error', reject).end(body);
  });
}
async function control(path, body) {
  const answer = await exchange(`/e2e/exchange/${path}`, JSON.stringify(body));
  assert.equal(answer.status, 200, answer.text);
  return JSON.parse(answer.text);
}

/** A mailbox at the made-up Exchange whose mail lives on GreenMail with the same password; returns the password. */
export async function exchangeMailbox(address, password = `exchange-${crypto.randomBytes(6).toString('hex')}`) {
  await control('mailbox', { address, password });
  return password;
}
/** Changes the mailbox's password at Exchange (GreenMail keeps the old one): the next calendar sign-in is refused. */
export const changeExchangePassword = (address, password) => control('password', { address, password });
/** `colleague` shares their calendar with `address`, to read only unless `write`; returns the calendar's folder. */
export const shareExchangeCalendar = (address, colleague, { write = false } = {}) => control('colleague', { address, colleague, write });
/**
 * An event at Exchange, an hour long from `start` (ISO), in the mailbox's own
 * calendar or in `folder` (a shared calendar's id): `fields` such as `subject`,
 * `allDay`, `meeting`; `dates` (ISO starts) make it a series. Returns it with its id and change key.
 */
export const exchangeEvent = (address, start, fields = {}, { folder, dates } = {}) => control('event', { address, folder, start, fields, dates });
/** What reached the mailbox: its events, those in Deleted Items, and the operations it was asked, in order. */
export const exchangeMailboxState = (address) => control('mailbox/read', { address });

async function selfCheck() {
  const id = crypto.randomBytes(4).toString('hex');
  const address = `check-${id}@exchange.example.test`, colleague = `lee-${id}@exchange.example.test`;
  const password = await exchangeMailbox(address);
  const shared = await shareExchangeCalendar(address, colleague);
  const start = new Date(Date.now() + 86400000).toISOString();
  const placed = await exchangeEvent(address, start, { subject: `Check ${id}` });
  await exchangeEvent(address, start, { subject: `Shared ${id}` }, { folder: shared.id });

  const ews = async (body, secret = password) => {
    const answer = await exchange('/EWS/Exchange.asmx', '<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"'
      + ' xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types" xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages">'
      + `<soap:Body>${body}</soap:Body></soap:Envelope>`, { 'content-type': 'text/xml', authorization: `Basic ${Buffer.from(`${address}:${secret}`).toString('base64')}` });
    return { ...answer, code: /<m:ResponseCode>(\w+)</.exec(answer.text)?.[1] };
  };
  const create = (folder, invitations = ' SendMeetingInvitations="SendToNone"') => ews(`<m:CreateItem${invitations}><m:SavedItemFolderId><t:FolderId Id="${folder}"/>`
    + `</m:SavedItemFolderId><m:Items><t:CalendarItem><t:Subject>Refused</t:Subject><t:Start>${start}</t:Start><t:End>${start}</t:End></t:CalendarItem></m:Items></m:CreateItem>`);
  const wrong = await ews('<m:FindFolder/>', 'wrong-password');
  assert.ok(wrong.status === 401 && /^Basic /.test(wrong.headers['www-authenticate']), 'a wrong password is asked to sign in again');
  assert.equal((await create('own-calendar', '')).code, 'ErrorInvalidRequest', 'a write without SendToNone is refused');
  assert.equal((await create(shared.id)).code, 'ErrorAccessDenied', 'a write to a calendar shared to read only is refused');
  assert.equal((await ews(`<m:UpdateItem ConflictResolution="NeverOverwrite" SendMeetingInvitationsOrCancellations="SendToNone"><m:ItemChanges><t:ItemChange>`
    + `<t:ItemId Id="${placed.id}" ChangeKey="stale"/><t:Updates/></t:ItemChange></m:ItemChanges></m:UpdateItem>`)).code, 'ErrorIrresolvableConflict', 'a stale change key is refused');
  const unknown = await ews('<m:SyncFolderItems/>');
  assert.ok(unknown.status === 500 && unknown.text.includes('does not answer SyncFolderItems'), 'a request it does not know fails loudly');
  console.log('exchange-check: the made-up Exchange refuses a wrong password, a write without SendToNone, a read-only calendar, a stale change key');

  // Through the stack: a mail account on the mailbox, its calendar turned on with the address, a colleague's calendar beside it.
  const api = await adminApi();
  const { account } = await api('POST', '/api/mail/accounts', { email_address: address, display_name: 'Exchange check', provider: 'custom', username: address,
    encrypted_password: password, imap_host: stack.UNIHUB_E2E_PROVIDER_HOST, imap_port: 993, smtp_host: stack.UNIHUB_E2E_PROVIDER_HOST, smtp_port: 465,
    sync_mode: 'sync', sync_fetch_limit: 'all' });
  await api('PUT', `/api/mail/accounts/${account.id}/calendar`, { enabled: true, ews_url: exchangeAddress, shared: [colleague] });
  const range = `range_start=${encodeURIComponent(new Date().toISOString())}&range_end=${encodeURIComponent(new Date(Date.now() + 2 * 86400000).toISOString())}`;
  for (let tries = 0; ; tries++) {
    const listed = JSON.stringify(await api('GET', `/api/calendar/events?${range}`));
    if (listed.includes(`Check ${id}`) && listed.includes(`Shared ${id}`)) break;
    assert.ok(tries < 60, 'the Exchange events did not reach the calendar within a minute');
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  console.log('exchange-check: the own and the colleague\'s Exchange events read through the API');

  const { accounts } = await api('GET', '/api/calendar/accounts');
  const calendarAccount = accounts.find((item) => item.provider === 'ews' && item.mail_account_id === account.id);
  const { calendars } = await api('GET', '/api/calendar/calendars');
  const own = calendars.find((item) => item.account_id === calendarAccount.id && item.external_id === 'own-calendar');
  await api('POST', '/api/calendar/events', { title: `Made in UniHub ${id}`, calendar_id: own.id, start_time: start,
    end_time: new Date(Date.parse(start) + 1800000).toISOString() });
  const state = await exchangeMailboxState(address);
  assert.ok(state.events.some((event) => event.subject === `Made in UniHub ${id}` && event.folder === 'own-calendar'), 'the event reached Exchange');
  console.log('exchange-check: an event made through the API reached the made-up Exchange');

  await changeExchangePassword(address, 'changed-password');
  const synced = await api('POST', `/api/calendar/accounts/${calendarAccount.id}/sync`, {});
  assert.match(JSON.stringify(synced.result), /Exchange rejected the login/, 'a changed password is named');
  console.log('exchange-check: a changed password refused and named');

  await api('DELETE', `/api/mail/accounts/${account.id}?purge=true&disconnect=true&confirm_purge=${encodeURIComponent(address)}`);
  console.log('exchange-check: passed');
}

if (import.meta.main) await selfCheck();
