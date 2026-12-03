process.env.TRUSTED_MAIL_HOSTS = 'localhost';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { startEwsFake } = require('./helpers/ews-fake.cts') as import('./helpers/ews-fake.cts').EwsFakeHelpers;
const { ewsRequest } = require('../dist/src/security/ews-transport') as typeof import('../src/security/ews-transport');

// The EWS transport against a made-up Exchange on a real HTTPS socket: where
// the mailbox's password can go, how many sign-ins it tries, and which
// connection NTLM's messages travel on.
test('EWS transport: Basic or NTLMv2 on one connection, one sign-in, no redirect, the checked host and certificate', { timeout: 60000 }, async t => {
  const ews = await startEwsFake();
  t.after(ews.close);
  const login = { username: ews.login, password: ews.password };
  const body = '<soap:Envelope><soap:Body><m:FindFolder/></soap:Body></soap:Envelope>';
  const reset = (changes: Partial<typeof ews> = {}) => { Object.assign(ews, { auth: 'ntlm', password: login.password, redirect: null, fault: null, requests: [] }, changes); };
  const signIns = () => ews.requests.map(request => request.auth);

  await t.test('Basic when offered, preferred over NTLM; NTLM\'s three messages on one connection otherwise', async () => {
    reset({ auth: 'both' });
    assert.equal((await ewsRequest(ews.address, login, body)).status, 200);
    assert.deepEqual(signIns(), ['anonymous', 'basic']);
    assert.equal(ews.requests[0].body, '', 'the question for the methods carries nothing');
    for (const name of [ews.login, 'EXAMPLE\\blair']) {
      reset();
      assert.equal((await ewsRequest(ews.address, { ...login, username: name }, body)).status, 200);
      assert.deepEqual(signIns(), ['anonymous', 'negotiate', 'ntlm']);
      assert.equal(ews.requests[1].connection, ews.requests[2].connection);
      assert.equal(ews.requests[2].body, body, 'the body goes with the signed-in message only');
    }
  });

  await t.test('a refused sign-in is one attempt, never followed by another method', async () => {
    for (const auth of ['ntlm', 'both', 'basic'] as const) {
      reset({ auth, password: 'the-new-password' });
      await assert.rejects(ewsRequest(ews.address, login, body), { status: 401, code: 'EWS_LOGIN_REJECTED', message: 'Exchange rejected the login. Update the password of the mail account.' });
      assert.deepEqual(signIns(), auth === 'ntlm' ? ['anonymous', 'negotiate', 'refused'] : ['anonymous', 'refused']);
    }
    reset({ fault: 'close-after-challenge' });
    await assert.rejects(ewsRequest(ews.address, login, body), { code: 'EWS_CONNECTION_CHANGED' });
    assert.deepEqual(signIns(), ['anonymous', 'negotiate'], 'no answer is sent on a new connection');
  });

  await t.test('a redirect is never followed, to another host or the same, before or after the sign-in', async () => {
    for (const location of ['https://login.example.test/adfs/ls/', '/owa/auth/logon.aspx', `${ews.origin}/EWS/Other.asmx`]) {
      for (const signedIn of [false, true]) {
        reset({ auth: 'both', redirect: { location, signedIn } });
        await assert.rejects(ewsRequest(ews.address, login, body), { code: 'EWS_REDIRECT', message: 'Exchange sent UniHub to another address. A sign-in page may stand in front of it.' });
        assert.equal(ews.requests.length, signedIn ? 2 : 1);
      }
    }
  });

  await t.test('methods UniHub cannot use are named, without sending the login', async () => {
    reset({ auth: 'negotiate' });
    await assert.rejects(ewsRequest(ews.address, login, body), { code: 'EWS_KERBEROS_ONLY' });
    reset({ auth: 'bearer' });
    await assert.rejects(ewsRequest(ews.address, login, body), { code: 'EWS_OAUTH_ONLY' });
    reset({ fault: 'html', auth: 'basic' });
    assert.equal((await ewsRequest(ews.address, login, body)).status, 200, 'the adapter decides that a page is not Exchange');
    assert.deepEqual(signIns(), ['anonymous', 'basic']);
    reset({ fault: 'oversize', auth: 'basic' });
    await assert.rejects(ewsRequest(ews.address, login, body), { code: 'DAV_RESPONSE_TOO_LARGE' });
  });

  await t.test('only HTTPS, a private address only when trusted, and only a trusted certificate', async () => {
    reset();
    const port = new URL(ews.origin).port;
    await assert.rejects(ewsRequest(`http://localhost:${port}/EWS/Exchange.asmx`, login, body), /HTTPS/);
    await assert.rejects(ewsRequest(`https://127.0.0.1:${port}/EWS/Exchange.asmx`, login, body), { code: 'OUTBOUND_HOST_BLOCKED' });
    assert.equal(ews.requests.length, 0);
    const untrusted = await startEwsFake({ trust: false });
    t.after(untrusted.close);
    await assert.rejects(ewsRequest(untrusted.address, login, body), /certificate/);
    assert.equal(untrusted.requests.length, 0);
  });
});
