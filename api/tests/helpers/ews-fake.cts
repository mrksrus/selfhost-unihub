// A made-up Exchange on a real HTTPS socket on loopback, for the transport
// and real-database tests: https://localhost:<port>/EWS/Exchange.asmx with a
// self-signed certificate the test process trusts (unless `trust: false`).
// It asks for a sign-in the way Exchange does (a 401 naming its methods),
// checks Basic and NTLMv2 against its known password (the NTLM answer
// recomputed by the server's rule, and accepted only on the connection that
// carried its challenge), and refuses Basic when it offers only Windows
// sign-in. It holds the person's calendar folders (some in Deleted Items) and
// colleagues' calendars with their rights, and answers FindFolder and
// GetFolder. Faults: a redirect, an HTML page, busy answers, a closed
// connection after the challenge, an answer over the size limit.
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
      send(200, { 'Content-Type': 'text/xml; charset=utf-8' }, answer(operation, body));
    });
  });
  function answer(operation: string | null, body: string) {
    if (operation === 'FindFolder') {
      const parents = [...body.matchAll(/<t:DistinguishedFolderId Id="(\w+)"/g)].map(match => match[1]);
      return envelope('FindFolder', parents.map(parent => success('FindFolder', '<m:RootFolder IncludesLastItemInRange="true"><t:Folders>'
        + fake.folders.filter(folder => !!folder.deleted === (parent === 'deleteditems')).map(folderXml).join('') + '</t:Folders></m:RootFolder>')).join(''));
    }
    if (operation === 'GetFolder') {
      const mailbox = /<t:Mailbox><t:EmailAddress>([^<]*)</.exec(body)?.[1];
      const asked = mailbox ? [fake.colleagues.get(mailbox) ?? 'ErrorNonExistentMailbox']
        : [...body.matchAll(/<t:FolderId Id="([^"]*)"/g)].map(([, id]) =>
          [...fake.folders, ...[...fake.colleagues.values()].filter(item => typeof item !== 'string')].find(folder => folder.id === id) ?? 'ErrorFolderNotFound');
      return envelope('GetFolder', asked.map(item => typeof item === 'string' ? failure('GetFolder', item) : success('GetFolder', `<m:Folders>${folderXml(item)}</m:Folders>`)).join(''));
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

export type EwsFake = Awaited<ReturnType<typeof startEwsFake>>;
export type EwsFakeHelpers = { startEwsFake: typeof startEwsFake };
module.exports = { startEwsFake };
