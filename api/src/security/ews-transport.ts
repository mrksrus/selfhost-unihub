// One request to Exchange Web Services at the address the person entered.
// The mailbox's password goes to that origin only: the host is checked by the
// outbound network policy and connected to at the checked address with strict
// TLS, and no redirect is followed. A first request without a login asks which
// sign-ins the server offers; then exactly one sign-in is tried: Basic when
// offered, else NTLMv2, whose three messages share one connection.
import type { IncomingMessage, RequestOptions } from 'node:http';

import https from 'node:https';
import { parseCalDavUrl, requestOnce } from './caldav-transport';
import { resolveMailConnectionTarget } from './outbound-network';
import * as ntlm from './ntlm';
import { refusalError, type Message } from '../http/errors';

interface EwsLogin { username?: string | null; password?: string | null; signal?: AbortSignal }

const TIMEOUT_MS = 30000;
const MAX_EWS_RESPONSE_BYTES = 16 * 1024 * 1024;
const USER_AGENT = `UniHub/${(require('../../package.json') as { version: string }).version}`;

const ewsError = (message: Message, status: number, code: string) => refusalError(message, { status, code });
const NOT_EXCHANGE = () => ewsError('This address did not answer as Exchange.', 502, 'EWS_NOT_EXCHANGE');

// The schemes of a WWW-Authenticate header (Node joins repeated ones with commas).
function schemes(header: string | string[] | undefined) {
  return new Set(([] as string[]).concat(header || []).join(',').split(',')
    .map(part => part.trim().split(/\s+/)[0].toLowerCase()).filter(name => name && !name.includes('=')));
}

async function ewsRequest(address: string, { username, password, signal }: EwsLogin, body: string) {
  const url = parseCalDavUrl(address);
  // Per message: a large answer over a slow link does not eat the sign-in's time.
  const stop = () => AbortSignal.any([AbortSignal.timeout(TIMEOUT_MS), ...(signal ? [signal] : [])]);
  const target = await resolveMailConnectionTarget(url.hostname, { timeoutMs: 10000 });
  signal?.throwIfAborted();
  const agent = new https.Agent({ keepAlive: true, maxSockets: 1 });
  let socket: unknown = null;
  // sameConnection: NTLM's answer goes only on the connection that carried its challenge.
  const send = async (authorization: string | null, withBody: boolean, sameConnection = false) => {
    const request = ((options: RequestOptions, onResponse: (response: IncomingMessage) => void) => {
      const req = https.request({ ...options, agent }, onResponse);
      req.once('socket', assigned => {
        if (sameConnection && assigned !== socket) req.destroy(ewsError('Exchange closed the connection during the sign-in.', 502, 'EWS_CONNECTION_CHANGED'));
        socket = assigned;
      });
      return req;
    }) as typeof https.request;
    const response = await requestOnce(url, target, {
      method: 'POST', anonymous: !authorization, authorization: authorization ?? undefined, body: withBody ? body : undefined,
      contentType: 'text/xml; charset=utf-8', accept: 'text/xml', signal: stop(), maxBytes: MAX_EWS_RESPONSE_BYTES,
      headers: { 'User-Agent': USER_AGENT, ...(withBody ? {} : { 'Content-Length': 0 }) },
    }, request);
    if (response.status >= 300 && response.status < 400) {
      throw ewsError('Exchange sent UniHub to another address. A sign-in page may stand in front of it.', 502, 'EWS_REDIRECT');
    }
    return response;
  };
  try {
    const offer = await send(null, false);
    // Busy before any sign-in: the caller waits and asks again.
    if (offer.status === 503) return offer;
    if (offer.status !== 401) throw NOT_EXCHANGE();
    const offered = schemes(offer.headers['www-authenticate']);
    let answer;
    if (offered.has('basic')) {
      answer = await send(`Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`, true);
    } else if (offered.has('ntlm')) {
      const reply = await send(`NTLM ${ntlm.negotiateMessage()}`, false);
      const token = /(?:^|,)\s*NTLM\s+([A-Za-z0-9+/]+=*)/i.exec(([] as string[]).concat(reply.headers['www-authenticate'] || []).join(','));
      const challenge = reply.status === 401 && token ? ntlm.parseChallenge(token[1]) : null;
      if (!challenge) throw ewsError('Exchange did not complete the Windows sign-in.', 502, 'EWS_NTLM_FAILED');
      answer = await send(`NTLM ${ntlm.authenticateMessage(challenge, String(username), String(password))}`, true, true);
    } else if (offered.has('negotiate')) {
      throw ewsError('This server accepts only Kerberos sign-ins, which UniHub cannot use.', 502, 'EWS_KERBEROS_ONLY');
    } else if (offered.has('bearer')) {
      throw ewsError('This server accepts only sign-ins through the company\'s sign-in page, which UniHub cannot use.', 502, 'EWS_OAUTH_ONLY');
    } else throw NOT_EXCHANGE();
    if (answer.status === 401) throw ewsError('Exchange rejected the login. Update the password of the mail account.', 401, 'EWS_LOGIN_REJECTED');
    if (answer.status === 403) {
      throw ewsError('Exchange does not allow this mailbox to be used by other programs. Its administrator can allow UniHub.', 403, 'EWS_BLOCKED');
    }
    return answer;
  } finally {
    agent.destroy();
  }
}

export { ewsRequest, ewsError, MAX_EWS_RESPONSE_BYTES };
export type { EwsLogin };
