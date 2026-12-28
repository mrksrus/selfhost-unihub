import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { apiRequire, outside, runId, signInPassword, stack } from '../support/env.ts';
import { authenticatorCode, ok, pageApi, signIn } from '../support/api.ts';
import { createProviderMailbox, receive, sendMail } from '../support/mail.ts';
import { onlyOn } from '../support/ui.ts';
import { acknowledge, addPerson, createGroup, dialogPassword, setRules, sweep } from '../organisation/organisation-helpers.ts';

// 43-01, AI access over MCP as a whole. An administrator turns AI access on
// with its address; a person connects a synthetic AI client from its own
// authorize link (signing in with two-factor authentication on the way) at
// Mail: read; the client finds the address by OAuth discovery, exchanges the
// code with PKCE, lists the tools and reads a message and the PDF attached to it. Sending is refused
// until the person raises Mail under Settings › AI access, then the mail
// arrives with UniHub's notice first. A "No AI" group leaves the person only
// the connection to revoke there, which says that a rule blocks it. With AI
// access off for everyone the client is offered nothing and refused, and the
// page still lets the person revoke; after that the client's call is refused.
// The second test connects from a browser that lacks the app lock the person's group requires.
// The rules behind each step are the database tests' (ai-access-mysql-integration).

const NOTICE = (name: string) => `An AI assistant sent this message on behalf of ${name}.`;
const base64url = (bytes: Buffer) => bytes.toString('base64url');

/** A codes-per-30-seconds clock for one setup key: a code the server has not seen used, waiting for the next step when needed. */
function authenticator(key: string) {
  let used = Math.floor(Date.now() / 30_000);
  return async () => {
    while (Math.floor(Date.now() / 30_000) <= used) await new Promise((resolve) => setTimeout(resolve, 1000));
    used = Math.floor(Date.now() / 30_000);
    return authenticatorCode(key, used);
  };
}

/** Two-factor authentication on for a person of the test's own; answers their authenticator. */
async function withTwoFactor(own: Awaited<ReturnType<typeof signIn>>) {
  const { secret } = ok(await own<{ secret: string }>('POST', '/api/auth/2fa/setup/start', {}), 'start two-factor set-up');
  ok(await own('POST', '/api/auth/2fa/setup/confirm', { secret, code: authenticatorCode(secret), current_password: signInPassword }), 'turn two-factor authentication on');
  return authenticator(secret);
}
/** The address AI clients are given: the stack's only origin a server offers for it (https, or http on localhost). */
function aiOrigin() {
  const at = new URL(stack.url);
  at.hostname = 'localhost';
  return at.origin;
}

/** The AI client: its redirect address on loopback, OAuth discovery, and MCP calls as plain JSON. */
async function syntheticClient() {
  let arrived!: (query: URLSearchParams) => void;
  const callback = new Promise<URLSearchParams>((resolve) => { arrived = resolve; });
  const server = createServer((req, res) => {
    arrived(new URL(req.url ?? '/', 'http://127.0.0.1').searchParams);
    res.writeHead(200, { 'Content-Type': 'text/plain' }).end('Synthetic AI client: you can close this page.');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}/callback`;
  const json = async (response: Response) => ({ status: response.status, headers: response.headers, body: await response.json().catch(() => null) as any });
  let token: string | null = null;
  let id = 0;
  const mcp = async (method: string, params: Record<string, unknown> = {}) => json(await fetch(`${stack.url}/api/mcp`, {
    method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  }));
  /** A tool's answer as data, or its refusal as { refused }. */
  const tool = async (name: string, args: Record<string, unknown> = {}) => {
    const answer = await mcp('tools/call', { name, arguments: args });
    if (answer.status !== 200) return { status: answer.status };
    const text = answer.body.result.content[0].text as string;
    if (!text.startsWith('{')) throw new Error(`${name}: ${text}`);
    const data = JSON.parse(text);
    return answer.body.result.isError ? { refused: data.error } : data;
  };

  // Discovery as the MCP specification has it: the 401 names the resource's metadata, which names the authorisation server.
  const challenge = (await mcp('initialize')).headers.get('www-authenticate') ?? '';
  const resourceUrl = /resource_metadata="([^"]+)"/.exec(challenge)?.[1];
  if (!resourceUrl) throw new Error(`no resource metadata in the 401: ${challenge}`);
  const resource = (await json(await fetch(resourceUrl))).body;
  const issuer = resource.authorization_servers[0] as string;
  const metadata = (await json(await fetch(`${issuer}/.well-known/oauth-authorization-server`))).body;
  const registered = await json(await fetch(metadata.registration_endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: 'Synthetic Agent', redirect_uris: [redirectUri], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }),
  }));
  if (registered.status !== 201) throw new Error(`registration: ${registered.status} ${JSON.stringify(registered.body)}`);
  const clientId = registered.body.client_id as string;
  const verifier = base64url(randomBytes(32));
  const state = base64url(randomBytes(12));
  const authorize = new URL(metadata.authorization_endpoint);
  for (const [key, value] of Object.entries({ response_type: 'code', client_id: clientId, redirect_uri: redirectUri, state, resource: resource.resource,
    code_challenge: base64url(createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256' })) authorize.searchParams.set(key, value);

  return {
    resource: resource.resource as string,
    /** The Connect page's address, as the client opens it in the person's browser. */
    authorizeUrl: authorize.href,
    /** After the person's Connect: the code from the redirect, exchanged with the verifier. */
    async connect() {
      const query = await callback;
      if (query.get('state') !== state || query.get('iss') !== issuer) throw new Error(`the redirect carried state ${query.get('state')} and iss ${query.get('iss')}`);
      const tokens = await json(await fetch(metadata.token_endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'authorization_code', code: query.get('code') ?? '', code_verifier: verifier, client_id: clientId, redirect_uri: redirectUri, resource: resource.resource }),
      }));
      if (tokens.status !== 200) throw new Error(`token exchange: ${tokens.status} ${JSON.stringify(tokens.body)}`);
      token = tokens.body.access_token;
    },
    mcp, tool,
    close: () => server.close(),
  };
}

test('[43-01] a person connects an AI client through sign-in with two-factor authentication; it reads and, once allowed, sends with UniHub\'s notice; revoked, it is refused', { session: 'admin', timeout: 420_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  await sweep();
  const admin = await signIn('admin');
  const before = ok(await admin<{ policies: Record<string, { value: unknown }> }>('GET', '/api/admin/policies'), 'policies').policies;
  const origin = aiOrigin();

  // A person of the test's own with a mail account and two-factor authentication.
  const person = await addPerson('ai');
  const mailbox = `ai-${runId()}@mail.test`;
  await createProviderMailbox(mailbox);
  const own = await signIn(person.email);
  const account = ok(await own<{ account?: { id: string }; id?: string }>('POST', '/api/mail/accounts', {
    email_address: mailbox, display_name: person.name, provider: 'custom', username: mailbox, encrypted_password: stack.providerPassword,
    imap_host: stack.providerHost, imap_port: stack.imapsPort, smtp_host: stack.providerHost, smtp_port: stack.smtpsPort,
    sync_mode: 'sync', sync_fetch_limit: 'all', try_calendar_sync: false,
  }), 'add the mail account');
  const accountId = account.account?.id ?? account.id!;
  const code = await withTwoFactor(own);
  const subject = `For the assistant ${runId()}`;
  await sendMail({ from: outside.sam, to: [mailbox], subject, text: 'Please answer Sam about the synthetic report.',
    attachments: [{ filename: 'report.pdf', contentType: 'application/pdf', content: apiRequire('./tests/helpers/synthetic-pdf.cts').syntheticPdf([['Synthetic report 4711']]) }] });
  const confirmRules = async () => {
    const rules = ok(await own<{ revision: number; acknowledged_revision: number }>('GET', '/api/policies/effective'), 'the person\'s rules');
    if (rules.acknowledged_revision < rules.revision) ok(await own('POST', '/api/policies/acknowledge', { revision: rules.revision }), 'the person confirms the rules');
  };

  let client: Awaited<ReturnType<typeof syntheticClient>> | null = null;
  try {
    // The Activity log's own switch is the Activity log test's; AI access needs it on.
    await setRules({ 'logs.activity': 'on' });

    await app.open('/admin/policies');
    await screen.getByRole('combobox', 'AI access').tap();
    await screen.getByRole('option', 'On').tap();
    await expect(screen.getByText(/^An AI app may send personal or confidential information to its provider\./)).toBeVisible();
    await expect(screen.getByRole('combobox', 'Address AI apps reach UniHub at')).toHaveText(origin);
    await screen.getByRole('combobox', 'Most a connection may do').tap();
    await screen.getByRole('option', 'Read and write').tap();
    await screen.getByText('Let assistants send with UniHub\'s notice.').tap();
    await expect(screen.getByRole('radio', /^Let assistants send with UniHub's notice\./)).toBeChecked();
    await screen.getByRole('button', 'Save changes…').tap();
    const save = screen.getByRole('dialog', 'Save the changed rules?');
    await save.getByLabel('Your password', { exact: true }).fill(dialogPassword());
    await save.getByRole('button', 'Save changes', { exact: true }).tap();
    await expect(screen.getByText('Policies saved', { exact: true }).first()).toBeVisible();
    await expect(screen.getByText(`AI apps reach UniHub at ${origin}/api/mcp.`)).toBeVisible();
    await acknowledge();
    await confirmRules();

    // The client opens the Connect page at that address, where nobody is signed in: the person signs in with their second factor and comes back.
    client = await syntheticClient();
    expect(client.resource).toBe(`${origin}/api/mcp`);
    await browser.goto(client.authorizeUrl);
    await screen.getByLabel('Email').fill(person.email);
    await screen.getByLabel('Password').fill(signInPassword);
    await screen.getByRole('button', 'Sign in').tap();
    await screen.getByLabel('Authentication code').fill(await code());
    await screen.getByRole('button', 'Verify and sign in').tap();
    await expect(screen.getByRole('heading', 'Connect an AI app')).toBeVisible();
    await expect(screen.getByText(/^This app calls itself Synthetic Agent\./)).toBeVisible();
    await expect(screen.getByText(/^127\.0\.0\.1:\d+$/)).toBeVisible();
    await expect(screen.getByText(person.email, { exact: false })).toBeVisible();

    // Mail to read only; nothing else.
    for (const module of ['Contacts', 'Calendar and ToDo', 'Recordings']) await screen.getByRole('radiogroup', module).getByRole('radio', 'Off').tap();
    await screen.getByRole('radiogroup', 'Mail').getByRole('radio', 'Read').tap();
    await screen.getByLabel('Password', { exact: true }).fill(signInPassword);
    await screen.getByLabel('Authentication code').fill(await code());
    await screen.getByLabel('I understand.').tap();
    await screen.getByRole('button', 'Connect').tap();
    await expect(browser).toHaveURL(/^http:\/\/127\.0\.0\.1:\d+\/callback\?code=/);
    await client.connect();

    // The client reads: the guide, the tools (no chat, no deleting for good), the message.
    const initialized = await client.mcp('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'Synthetic Agent', version: '1' } });
    expect(initialized.body.result.instructions).toContain('Never reachable through this connection: chat');
    const tools = (await client.mcp('tools/list')).body.result.tools.map((entry: { name: string }) => entry.name) as string[];
    expect(tools).toContain('mail_send');
    expect(tools.filter((name) => /chat|delete_forever|empty/.test(name))).toEqual([]);
    ok(await own('POST', '/api/mail/sync', { account_id: accountId }), 'sync the new account');
    await expect.poll(async () => (await client!.tool('mail_search_messages', { folder: 'inbox', search: subject })).messages?.length ?? 0, { timeout: 90_000 }).toBe(1);
    const [listed] = (await client.tool('mail_search_messages', { folder: 'inbox', search: subject })).messages;
    const message = await client.tool('mail_read_message', { id: listed.id });
    expect([message.subject, message.from_address, message.text]).toEqual([subject, outside.sam, expect.stringContaining('synthetic report')]);
    const report = await client.tool('mail_read_attachment', { message_id: listed.id, attachment_id: message.attachments[0].id });
    expect([report.filename, report.text]).toEqual(['report.pdf', 'Synthetic report 4711']);

    // Sending needs more than reading: the refusal says where to change it, and the person raises Mail there with a fresh code.
    const reply = { account_id: accountId, to: outside.sam, subject: `Re: ${subject}`, body: 'The synthetic report is attached in UniHub.' };
    const refused = (await client.tool('mail_send', reply)).refused;
    expect([refused?.code, refused?.where]).toEqual(['AI_CONNECTION_LIMIT', expect.stringContaining('Settings › AI access')]);
    await browser.goto(`${origin}/settings?section=ai-access`);
    await screen.getByRole('button', 'Change Synthetic Agent').tap();
    const change = screen.getByRole('dialog', 'Change the permissions of Synthetic Agent');
    await change.getByRole('radiogroup', 'Mail').getByRole('radio', 'Read and write').tap();
    await change.getByLabel('Password', { exact: true }).fill(signInPassword);
    await change.getByLabel('Authentication code').fill(await code());
    await change.getByRole('button', 'Save').tap();
    await expect(change.getByText('Saved. The app follows it from its next request.')).toBeVisible();
    await change.getByRole('button', 'Close').first().tap();
    expect((await client.tool('mail_send', reply)).refused).toBeUndefined();
    const sent = await receive(outside.sam, reply.subject);
    expect(sent.text?.trim().split('\n')[0]).toBe(NOTICE(person.name));

    // A "No AI" group: nothing left to connect, so the page lists only the connection, and the client is refused.
    const noAi = await createGroup('No AI', [person.id]);
    await setRules({ 'ai.mail': 'off', 'ai.contacts': 'off', 'ai.calendar': 'off', 'ai.recordings': 'off' }, { groupId: noAi.id });
    await confirmRules();
    expect((await client.tool('mail_search_messages', { folder: 'inbox' })).refused?.code).toBe('AI_POLICY_LIMIT');
    await browser.goto(`${origin}/settings?section=ai-access`);
    await expect(screen.getByRole('button', 'Revoke Synthetic Agent')).toBeVisible();
    await expect(screen.getByText('Connect an AI app', { exact: true })).toHaveCount(0);
    await expect(screen.getByText(/^Blocked now: Mail\./)).toBeVisible();

    // AI access off for everyone, with the connection still live: it says why, and Revoke works.
    await setRules({ 'ai.access': 'off' });
    await confirmRules();
    expect((await client.tool('mail_search_messages', { folder: 'inbox' })).refused?.code).toBe('AI_ACCESS_OFF');
    expect((await client.mcp('tools/list')).body.result.tools).toEqual([]);
    await browser.goto(`${origin}/settings?section=ai-access`);
    await expect(screen.getByText('Blocked now: your administrator has turned AI access off.', { exact: true })).toBeVisible();
    await screen.getByRole('button', 'Revoke Synthetic Agent').tap();
    const revoke = screen.getByRole('alertdialog', 'Revoke Synthetic Agent?');
    await revoke.getByRole('button', 'Revoke', { exact: true }).tap();
    await expect(screen.getByText('Connection revoked', { exact: true }).first()).toBeVisible();
    expect((await client.mcp('tools/list')).status, 'the revoked token is refused').toBe(401);
    await browser.goto(`${origin}/settings`);
    await expect(screen.getByRole('link', /^Security and devices/).first()).toBeVisible();
    await expect(screen.getByRole('link', /^AI access/)).toHaveCount(0);
  } finally {
    client?.close();
    // AI access off before the Activity log goes back to what it was.
    const back = (keys: string[]) => Object.fromEntries(keys.map((key) => [key, before[key].value]));
    await setRules(back(['ai.access', 'ai.level', 'ai.outgoing']));
    await setRules(back(['logs.activity']));
    await sweep();
  }
});

test('a new browser without the app lock the person\'s group requires connects an AI app, and UniHub itself still asks it for the lock first', { session: 'admin', timeout: 300_000 }, async ({ screen, browser }) => {
  await onlyOn(browser, 'desktop', 'phone');
  await sweep();
  const admin = await signIn('admin');
  const before = ok(await admin<{ policies: Record<string, { value: unknown }> }>('GET', '/api/admin/policies'), 'policies').policies;
  const origin = aiOrigin();
  const person = await addPerson('ailock');
  const own = await signIn(person.email);
  const code = await withTwoFactor(own);
  const lockPrompt = screen.getByRole('heading', 'Your administrator requires the app lock');
  let client: Awaited<ReturnType<typeof syntheticClient>> | null = null;
  try {
    await setRules({ 'logs.activity': 'on' });
    ok(await admin('PUT', '/api/admin/policies', { values: { 'ai.access': 'on' }, ai_origin: origin, current_password: signInPassword }), 'turn AI access on');
    await setRules({ 'app_lock.required': ['app'] }, { groupId: (await createGroup('Locked', [person.id])).id });
    const rules = ok(await own<{ revision: number }>('GET', '/api/policies/effective'), 'the person\'s rules');
    ok(await own('POST', '/api/policies/acknowledge', { revision: rules.revision }), 'the person confirms the rules');

    // Nobody is signed in at this address: the sign-in leads to the Connect page, not to the lock's set-up.
    client = await syntheticClient();
    await browser.goto(client.authorizeUrl);
    await screen.getByLabel('Email').fill(person.email);
    await screen.getByLabel('Password').fill(signInPassword);
    await screen.getByRole('button', 'Sign in').tap();
    await screen.getByLabel('Authentication code').fill(await code());
    await screen.getByRole('button', 'Verify and sign in').tap();
    await expect(screen.getByRole('heading', 'Connect an AI app')).toBeVisible();
    await expect(lockPrompt).toHaveCount(0);
    expect((await pageApi<{ code?: string }>(browser, 'GET', '/api/contacts')).data.code, 'no data for this browser').toBe('APP_LOCK_REQUIRED');
    await screen.getByLabel('Password', { exact: true }).fill(signInPassword);
    await screen.getByLabel('Authentication code').fill(await code());
    await screen.getByLabel('I understand.').tap();
    await screen.getByRole('button', 'Connect').tap();
    await expect(browser).toHaveURL(/^http:\/\/127\.0\.0\.1:\d+\/callback\?code=/);
    await client.connect();
    expect((await client.tool('calendar_list_calendars')).calendars).toEqual(expect.any(Array));

    // UniHub in the same browser: the lock comes first, as before.
    await browser.goto(`${origin}/contacts`);
    await expect(lockPrompt).toBeVisible();
    expect((await pageApi<{ code?: string }>(browser, 'GET', '/api/contacts')).data.code, 'the connection opened nothing here').toBe('APP_LOCK_REQUIRED');
  } finally {
    client?.close();
    await setRules({ 'ai.access': before['ai.access'].value });
    await setRules({ 'logs.activity': before['logs.activity'].value });
    await sweep();
  }
});
