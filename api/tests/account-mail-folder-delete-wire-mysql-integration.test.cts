import type { FixtureValue } from './helpers/test-types.cts';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const http = (require('node:http') as typeof import('node:http'));
const net = (require('node:net') as typeof import('node:net'));
const fs = (require('node:fs/promises') as typeof import('node:fs/promises'));
const os = (require('node:os') as typeof import('node:os'));
const path = (require('node:path') as typeof import('node:path'));
const crypto = (require('node:crypto') as typeof import('node:crypto'));
const { createBackupRuntime } = require('./helpers/isolated-backup-runtime.cts');

// Deleting a mail folder at the provider, through the real request handler,
// MariaDB and ImapFlow talking to a synthetic IMAP server on loopback: the
// copies the person was shown carry their generation (UIDVALIDITY, MAILBOXID
// with OBJECTID), a folder created again under the same name is never
// deleted, absence counts with the NONEXISTENT code or a listing without the folder, wildcard names are
// literal, and only the owner's own accounts are reached.

// uids: the messages a sync can read in it (EXAMINE and UID FETCH). The message at UID u is message n = u - (shift ?? 0)
// of `mail`: Message-ID <mail-n@example.test> (none with noId), subject "Subject n", 1000 + n bytes.
interface Box { uidvalidity: number; mailboxId?: string; uids?: number[]; mail?: string; shift?: number; noId?: boolean }
// deleteReply: a tagged answer, or 'DROP' to close the connection without one.
// statusItems: the STATUS item list a server sends instead of the right one.
// delimiter: the hierarchy delimiter the server lists ("/" unless set).
// renameReply: a tagged answer, 'DROP' to rename and close the connection, 'LOST' to close it without renaming.
// refuseLogin: every LOGIN is refused (the server cannot be reached).
// prefix: the server keeps every folder under it, says so (NAMESPACE) and refuses another name.
// noCode: a missing mailbox is answered "does not exist" without the NONEXISTENT code.
interface Login { boxes: Map<string, Box>; objectId: boolean; deleteReply?: (name: string) => string | null; list?: string; statusItems?: (name: string) => string | null; delimiter?: string;
  renameReply?: (from: string, to: string) => string | null; refuseLogin?: boolean; noCode?: boolean; prefix?: string }

// One IMAP server for every test account, keyed by login. It records every
// command per login; a command it does not expect fails the test.
async function folderServer() {
  const logins = new Map<string, Login>(), commands: string[] = [], errors: string[] = [], sockets = new Set<import('node:net').Socket>();
  const quoted = (value: string) => `"${value.replace(/["\\]/g, match => `\\${match}`)}"`;
  // A mailbox argument: a quoted string or an atom, then the rest of the line.
  const mailbox = (text: string): [string, string] => {
    const string = /^"((?:[^"\\]|\\.)*)"(.*)$/.exec(text);
    if (string) return [string[1].replace(/\\(.)/g, '$1'), string[2]];
    const atom = /^(\S+)(.*)$/.exec(text);
    if (!atom) throw new Error(`No mailbox in: ${text}`);
    return [atom[1], atom[2]];
  };
  const server = net.createServer(socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    socket.write('* OK synthetic IMAP folder server\r\n');
    let input = '', chain = Promise.resolve(), login = '', state: Login | undefined, selected: Box | undefined;
    const send = (value: string) => { if (!socket.destroyed) socket.write(value); };
    socket.on('data', chunk => {
      input += chunk.toString('latin1');
      let index;
      while ((index = input.indexOf('\r\n')) !== -1) {
        const line = input.slice(0, index); input = input.slice(index + 2);
        const match = /^([0-9A-Z.]+) (.*)$/.exec(line);
        if (!match) { errors.push(`unrecognized request: ${line.slice(0, 60)}`); socket.destroy(); break; }
        const [, tag, cmd] = match;
        chain = chain.then(async () => {
          commands.push(`${login || '-'} ${cmd}`);
          const ok = (text = 'done') => send(`${tag} OK ${text}\r\n`);
          // OBJECTID is advertised once logged in, for a login that has it.
          const capabilities = () => `IMAP4rev1${state?.objectId ? ' OBJECTID' : ''}${state?.prefix ? ' NAMESPACE' : ''}`;
          if (cmd === 'CAPABILITY') { send(`* CAPABILITY ${capabilities()}\r\n`); ok(); return; }
          if (cmd.startsWith('LOGIN ')) {
            login = mailbox(cmd.slice(6))[0];
            state = logins.get(login);
            if (state?.refuseLogin) state = undefined;
            if (!state) { send(`${tag} NO [AUTHENTICATIONFAILED] unknown login\r\n`); return; }
            ok(`[CAPABILITY ${capabilities()}] logged in`); return;
          }
          if (cmd === 'LOGOUT') { send('* BYE bye\r\n'); ok(); return; }
          if (cmd === 'NOOP') { ok(); return; } // a parked session's check before the next job reuses it
          if (!state) throw new Error(`${cmd} before LOGIN`);
          if (cmd === 'NAMESPACE' && state.prefix) { send(`* NAMESPACE (("${state.prefix}" "${state.delimiter ?? '/'}")) NIL NIL\r\n`); ok(); return; }
          // ImapFlow's question for the hierarchy delimiter after login: no namespace prefix.
          if (cmd === 'LIST "" ""') { send(`* LIST (\\Noselect) "${state.delimiter ?? '/'}" ""\r\n`); ok(); return; }
          if (cmd.startsWith('LIST ') || cmd.startsWith('LSUB ')) {
            // As configured (a listing that leaves folders out), else every mailbox.
            send(cmd.startsWith('LSUB ') ? '' : state.list ?? [...state.boxes.keys()].map(name => `* LIST (\\HasNoChildren) "${state!.delimiter ?? '/'}" ${quoted(name)}\r\n`).join(''));
            ok(); return;
          }
          if (cmd.startsWith('STATUS ')) {
            const [name, rest] = mailbox(cmd.slice(7));
            const box = state.boxes.get(name);
            if (!box) { send(`${tag} NO ${state.noCode ? '' : '[NONEXISTENT] '}Mailbox doesn't exist\r\n`); return; }
            const mailboxId = /MAILBOXID/.test(rest) && box.mailboxId ? ` MAILBOXID (${box.mailboxId})` : '';
            send(`* STATUS ${quoted(name)} (${state.statusItems?.(name) ?? `UIDVALIDITY ${box.uidvalidity}${mailboxId}`})\r\n`); ok(); return;
          }
          if (cmd.startsWith('EXAMINE ')) {
            const [name] = mailbox(cmd.slice(8));
            const box = state.boxes.get(name);
            if (!box) { send(`${tag} NO [NONEXISTENT] Mailbox doesn't exist\r\n`); return; }
            selected = box;
            const uids = box.uids ?? [];
            send(`* FLAGS (\\Seen)\r\n* ${uids.length} EXISTS\r\n* OK [UIDVALIDITY ${box.uidvalidity}] valid\r\n* OK [UIDNEXT ${Math.max(0, ...uids) + 1}] next\r\n`
              + (state.objectId && box.mailboxId ? `* OK [MAILBOXID (${box.mailboxId})] id\r\n` : ''));
            ok('[READ-ONLY] examined'); return;
          }
          // ImapFlow also asks for EMAILID when the server has OBJECTID.
          const fetch = /^UID FETCH (\d+):(\d+) \(UID FLAGS INTERNALDATE( EMAILID)?\)$/.exec(cmd);
          if (fetch && selected) {
            const [low, high] = [Number(fetch[1]), Number(fetch[2])];
            (selected.uids ?? []).forEach((uid, index) => {
              if (uid >= low && uid <= high) send(`* ${index + 1} FETCH (UID ${uid} FLAGS () INTERNALDATE "01-Nov-2026 09:00:00 +0000"${fetch[3] ? ` EMAILID (M${uid})` : ''})\r\n`);
            });
            ok(); return;
          }
          const envelopes = /^UID FETCH ([\d,:*]+) \(UID ENVELOPE INTERNALDATE RFC822\.SIZE\)$/.exec(cmd);
          if (envelopes && selected) {
            const box = selected, wanted = (uid: number) => envelopes[1].split(',').some(part => part === '1:*' || Number(part) === uid);
            box.uids?.forEach((uid, index) => {
              const n = uid - (box.shift ?? 0), id = box.noId ? 'NIL' : `"<${box.mail ?? 'm'}-${n}@example.test>"`;
              if (wanted(uid)) send(`* ${index + 1} FETCH (UID ${uid} INTERNALDATE "01-Nov-2026 09:00:00 +0000" RFC822.SIZE ${1000 + n} ENVELOPE (NIL "Subject ${n}" NIL NIL NIL NIL NIL NIL NIL ${id}))\r\n`);
            });
            ok(); return;
          }
          if (cmd.startsWith('CREATE ')) {
            const [name] = mailbox(cmd.slice(7));
            if (state.boxes.has(name)) { send(`${tag} NO [ALREADYEXISTS] Mailbox exists\r\n`); return; }
            if (state.prefix && !name.startsWith(state.prefix)) { send(`${tag} NO Invalid mailbox name\r\n`); return; }
            state.boxes.set(name, { uidvalidity: 4000 + state.boxes.size }); ok(); return;
          }
          if (cmd.startsWith('SUBSCRIBE ')) { ok(); return; }
          if (cmd.startsWith('DELETE ')) {
            const [name] = mailbox(cmd.slice(7));
            const reply = state.deleteReply?.(name);
            if (reply === 'DROP') { state.boxes.delete(name); socket.destroy(); return; }
            if (reply) { send(`${tag} ${reply}\r\n`); return; }
            if (!state.boxes.delete(name)) { send(`${tag} NO ${state.noCode ? '' : '[NONEXISTENT] '}Mailbox doesn't exist\r\n`); return; }
            ok(); return;
          }
          if (cmd.startsWith('RENAME ')) {
            const [from, rest] = mailbox(cmd.slice(7)), [to] = mailbox(rest.trim()), level = from + (state.delimiter ?? '/');
            // The server takes the subfolders along, each keeping its UIDVALIDITY and UIDs.
            const rename = () => { for (const [name, box] of [...state!.boxes]) if (name === from || name.startsWith(level)) { state!.boxes.delete(name); state!.boxes.set(to + name.slice(from.length), box); } };
            const reply = state.renameReply?.(from, to);
            if (reply === 'LOST' || reply === 'DROP') { if (reply === 'DROP') rename(); socket.destroy(); return; }
            if (reply) { send(`${tag} ${reply}\r\n`); return; }
            if (!state.boxes.has(from) || state.boxes.has(to)) { send(`${tag} NO Cannot rename\r\n`); return; }
            rename(); ok(); return;
          }
          throw new Error(`Unexpected IMAP command: ${cmd}`);
        }).catch(error => { errors.push(error.message); socket.destroy(); });
      }
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as import('node:net').AddressInfo).port;
  return {
    commands, errors, port,
    account(login: string, boxes: Record<string, Box>, objectId = false) { logins.set(login, { boxes: new Map(Object.entries(boxes)), objectId }); return logins.get(login)!; },
    login(login: string) { return logins.get(login)!; },
    /** The folder commands one login sent (STATUS, DELETE, LIST), with the mailbox name as the server read it. */
    sent(login: string) {
      return commands.filter(command => command.startsWith(`${login} `)).map(command => command.slice(login.length + 1)).filter(command => /^(STATUS|DELETE|LIST|RENAME) /.test(command))
        .filter(command => command !== 'LIST "" ""')
        .map(command => { const verb = command.split(' ')[0]; if (verb === 'LIST') return command; const [name, rest] = mailbox(command.slice(verb.length + 1)); return `${verb} ${name}${rest}`; });
    },
    close: () => new Promise<void>(resolve => { for (const socket of sockets) socket.destroy(); server.close(() => resolve()); }),
  };
}

test('deleting a mail folder at the provider deletes only the copy shown, of the generation shown, of the owner\'s accounts', { skip: !process.env.MYSQL_TEST_HOST, timeout: 300000 }, async t => {
  const mysql = require('mysql2/promise') as typeof import('mysql2/promise');
  assert.match((process.env.MYSQL_TEST_DATABASE as string), /_test$/);
  const pool = mysql.createPool({ host: process.env.MYSQL_TEST_HOST, port: Number(process.env.MYSQL_TEST_PORT || 3306), database: process.env.MYSQL_TEST_DATABASE,
    user: process.env.MYSQL_TEST_USER, password: process.env.MYSQL_TEST_PASSWORD, connectionLimit: 8, timezone: 'Z' });
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'unihub-folder-delete-'));
  const imap = await folderServer();
  let server: FixtureValue; let owned = false;
  t.after(async () => {
    try {
      await imap.close();
      if (server) await new Promise(resolve => server.close(resolve));
      if (owned) {
        const connection = await pool.getConnection();
        try {
          await connection.execute('SET FOREIGN_KEY_CHECKS = 0');
          const [tables] = await connection.query<RowDataPacket[]>('SHOW TABLES');
          for (const row of tables) {
            const table = Object.values(row)[0];
            assert.match((table as string), /^[a-z_]+$/);
            await connection.execute('DROP TABLE `' + table + '`');
          }
          await connection.execute('SET FOREIGN_KEY_CHECKS = 1');
        } finally { connection.release(); }
      }
    } finally {
      await pool.end();
      await fs.rm(directory, { recursive: true, force: true });
    }
  });
  const [tables] = await pool.query<RowDataPacket[]>('SHOW TABLES'); assert.equal(tables.length, 0, 'Use an empty disposable test database'); owned = true;
  const runtime = createBackupRuntime(directory, 'folder-delete-synthetic-key', pool);
  await runtime('services/database').ensureSchema();

  const password = 'folder-delete-fixture-password';
  const passwordHash = await require('bcryptjs').hash(password, 10);
  const users: Record<string, string> = {};
  for (const name of ['owner', 'stranger']) {
    users[name] = crypto.randomUUID();
    await pool.execute<ResultSetHeader>('INSERT INTO users (id,email,password_hash,full_name) VALUES (?,?,?,?)', [users[name], `${name}@example.test`, passwordHash, name]);
  }

  // Every connection goes to the synthetic server, logged in as the account's address; which accounts were reached is recorded.
  const { connectImap } = runtime('services/mail-imap-client');
  const { guardImapConnection } = runtime('services/mail-imap-guard');
  const reached: string[] = [];
  const service = runtime('services/mail-folder-delete'), deleteMailFolder = service.deleteMailFolder;
  service.deleteMailFolder = (request: FixtureValue, options: FixtureValue = {}) => deleteMailFolder(request, { ...options, connect: async (account: FixtureValue) => {
    reached.push(account.email_address);
    return guardImapConnection(await connectImap({ imap: { host: '127.0.0.1', port: imap.port, user: account.email_address, password: 'fixture',
      tls: false, keepalive: false, connTimeout: 2000, authTimeout: 2000, socketTimeout: 3000 } }), { timeoutMs: 5000 });
  } });
  t.after(() => { service.deleteMailFolder = deleteMailFolder; });

  const { handleRequest } = runtime('request-handler');
  server = http.createServer((req, res) => handleRequest(req, res).catch((error: FixtureValue) => res.destroy(error)));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  function session() {
    const cookies = new Map<string, string>(); let csrf: string | undefined;
    return async (method: string, route: string, body?: unknown, expected = 200) => {
      const response = await fetch(base + '/api' + route, { method, headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(cookies.size ? { Cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join('; ') } : {}),
        ...(csrf && method !== 'GET' ? { 'X-CSRF-Token': csrf } : {}),
      }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) });
      for (const cookie of response.headers.getSetCookie()) { const pair = cookie.split(';')[0]; const separator = pair.indexOf('='); cookies.set(pair.slice(0, separator), pair.slice(separator + 1)); }
      const result = await response.json();
      assert.equal(response.status, expected, `${method} ${route}: ${JSON.stringify(result)}`);
      if (result.csrfToken) csrf = result.csrfToken;
      return result;
    };
  }
  const signIn = async (name: string) => {
    const request = session();
    await request('POST', '/auth/signin', { email: `${name}@example.test`, password });
    await request('GET', '/auth/me');
    return request;
  };
  const owner = await signIn('owner');
  const stranger = await signIn('stranger');

  const repository = runtime('services/mail-engine/repository');
  async function account(userId: string, address: string, { active = true, mode = 'sync' } = {}) {
    const id = crypto.randomUUID();
    await pool.execute<ResultSetHeader>(`INSERT INTO mail_accounts (id,user_id,email_address,provider,sync_mode,is_active,disconnected_at)
      VALUES (?,?,?,'custom',?,?,?)`, [id, userId, address, mode, active, active ? null : '2026-11-01 00:00:00']);
    return id;
  }
  // A folder UniHub knows on each account, at the generation its last read saw, with one message whose only copy is there.
  async function folder(userId: string, slug: string, name: string, copies: [string, number, string?][]) {
    const id = crypto.randomUUID();
    await pool.execute<ResultSetHeader>('INSERT INTO mail_folders (id,user_id,slug,display_name,is_system,mail_account_id) VALUES (?,?,?,?,FALSE,?)',
      [id, userId, slug, name, copies.length === 1 ? copies[0][0] : null]);
    const mail: string[] = [];
    for (const [accountId, epoch, providerMailboxId] of copies) {
      await pool.execute<ResultSetHeader>('INSERT INTO mail_folder_remote_boxes (folder_id,mail_account_id,remote_name) VALUES (?,?,?)', [id, accountId, name]);
      const box = await repository.withTransaction((cx: FixtureValue) => repository.ensureMailbox({ userId, accountId, folderName: name, epoch,
        metadata: providerMailboxId ? { providerMailboxId } : {} }, cx), pool);
      const email = crypto.randomUUID();
      await pool.execute<ResultSetHeader>(`INSERT INTO emails (id,user_id,mail_account_id,from_address,to_addresses,folder,message_id,is_read,is_starred,is_draft,remote_folder,remote_uid,remote_uidvalidity)
        VALUES (?,?,?,'fixture@example.test','[]',?,?,FALSE,FALSE,FALSE,?,5,?)`, [email, userId, accountId, slug, `${email}@example.test`, name, epoch]);
      await repository.withTransaction((cx: FixtureValue) => repository.upsertOccurrence({ userId, accountId, mailboxId: box.id, epoch, uid: 5, emailId: email }, cx), pool);
      mail.push(email);
    }
    return { id, mail };
  }
  const count = async (sql: string, params: unknown[]) => Number((await pool.query<RowDataPacket[]>(sql, params))[0][0].count);
  const folderExists = (id: string) => count('SELECT COUNT(*) AS count FROM mail_folders WHERE id = ?', [id]);
  const mailExists = (ids: string[]) => count(`SELECT COUNT(*) AS count FROM emails WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
  const linked = async (id: string) => (await pool.query<RowDataPacket[]>('SELECT mail_account_id FROM mail_folder_remote_boxes WHERE folder_id = ? ORDER BY mail_account_id', [id]))[0].map(row => row.mail_account_id);
  // The copies of a folder as the person's folder list shows them.
  const shown = async (request: FixtureValue, slug: string) => (await request('GET', '/mail/folders')).folders.find((item: FixtureValue) => item.slug === slug)?.server_copies;
  const remove = (request: FixtureValue, slug: string, copies: unknown, expected = 200) =>
    request('DELETE', `/mail/folders/${slug}?server=1`, copies === undefined ? undefined : { copies }, expected);

  const ownerMail = await account(users.owner, 'owner-mail@example.test');
  const ownerWork = await account(users.owner, 'owner-work@example.test');
  const ownerOld = await account(users.owner, 'owner-old@example.test', { active: false });
  const strangerMail = await account(users.stranger, 'stranger-mail@example.test');
  imap.account('owner-mail@example.test', { INBOX: { uidvalidity: 1 } });
  imap.account('owner-work@example.test', { INBOX: { uidvalidity: 1 } });
  imap.account('owner-old@example.test', { INBOX: { uidvalidity: 1 } });
  imap.account('stranger-mail@example.test', { INBOX: { uidvalidity: 1 } });

  await t.test('a folder created again under the same name is not deleted, whether UniHub has read it again or not', async () => {
    const projects = await folder(users.owner, 'projects', 'Projects', [[ownerMail, 17]]);
    imap.login('owner-mail@example.test').boxes.set('Projects', { uidvalidity: 17 });
    const before = await shown(owner, 'projects');
    assert.deepEqual(before, [{ account_id: ownerMail, remote_name: 'Projects', uidvalidity: '17', mailbox_id: null }]);
    // Another mail client deleted Projects and created it again: the server's new Projects is another folder.
    imap.login('owner-mail@example.test').boxes.set('Projects', { uidvalidity: 18 });
    const refused = await remove(owner, 'projects', before, 409);
    assert.equal(refused.code, 'FOLDER_CHANGED');
    assert.match(refused.error, /Sync the account, then refresh the folders and try again\.$/, 'a refresh alone shows the same generation again');
    assert.deepEqual(imap.sent('owner-mail@example.test'), ['STATUS Projects (UIDVALIDITY)'], 'its generation read; no DELETE');
    assert.ok(imap.login('owner-mail@example.test').boxes.has('Projects'), 'the new Projects is still there');
    assert.equal(await folderExists(projects.id), 1);
    assert.equal(await mailExists(projects.mail), 1);
    // A sync has read the new Projects since: a request with the old generation (a second one queued, a retry) is refused before any connection.
    await repository.withTransaction((cx: FixtureValue) => repository.ensureMailbox({ userId: users.owner, accountId: ownerMail, folderName: 'Projects', epoch: 18 }, cx), pool);
    reached.length = 0;
    assert.equal((await remove(owner, 'projects', before, 409)).code, 'FOLDER_CHANGED');
    assert.deepEqual(reached, [], 'no server reached');
    // Shown again, the new Projects is the one deleted.
    const now = await shown(owner, 'projects');
    assert.equal(now[0].uidvalidity, '18');
    imap.commands.length = 0;
    const deleted = await remove(owner, 'projects', now);
    assert.deepEqual(deleted.server.map((item: FixtureValue) => item.remoteName), ['Projects']);
    assert.deepEqual(imap.sent('owner-mail@example.test'), ['STATUS Projects (UIDVALIDITY)', 'STATUS Projects (UIDVALIDITY)', 'DELETE Projects']);
    assert.ok(!imap.login('owner-mail@example.test').boxes.has('Projects'));
    assert.equal(await folderExists(projects.id), 0);
    // A retry of the same request finds nothing to delete.
    assert.equal((await remove(owner, 'projects', now, 404)).error, 'Folder not found');
  });

  await t.test('a folder created in UniHub can be deleted at once, before any sync', async () => {
    // Creating connects as the account does, to the synthetic server.
    const hostPolicy = runtime('services/mail-host-policy'), buildConfig = hostPolicy.buildImapConnectionConfig;
    hostPolicy.buildImapConnectionConfig = async (account: FixtureValue) => ({ imap: { host: '127.0.0.1', port: imap.port, user: account.email_address,
      password: 'fixture', tls: false, keepalive: false, connTimeout: 2000, authTimeout: 2000, socketTimeout: 3000 } });
    try {
      const created = await owner('POST', '/mail/folders', { mail_account_id: ownerMail, display_name: 'Typo' });
      assert.equal(created.remoteFolder.created, 1);
    } finally { hostPolicy.buildImapConnectionConfig = buildConfig; }
    const box = imap.login('owner-mail@example.test').boxes.get('Typo')!;
    const copies = await shown(owner, 'typo');
    assert.deepEqual(copies, [{ account_id: ownerMail, remote_name: 'Typo', uidvalidity: String(box.uidvalidity), mailbox_id: null }]);
    imap.commands.length = 0;
    await remove(owner, 'typo', copies);
    assert.deepEqual(imap.sent('owner-mail@example.test'), ['STATUS Typo (UIDVALIDITY)', 'STATUS Typo (UIDVALIDITY)', 'DELETE Typo']);
    assert.ok(!imap.login('owner-mail@example.test').boxes.has('Typo'));
  });

  await t.test('subfolders stand under their parent, on a server with "/" and on one that keeps every folder under "INBOX."; a folder is made inside another; one with subfolders is not deleted', async () => {
    // Syncing and creating connect as the account does, to the synthetic server.
    const hostPolicy = runtime('services/mail-host-policy'), buildConfig = hostPolicy.buildImapConnectionConfig;
    hostPolicy.buildImapConnectionConfig = async (account: FixtureValue) => ({ imap: { host: '127.0.0.1', port: imap.port, user: account.email_address,
      password: 'fixture', tls: false, keepalive: false, connTimeout: 2000, authTimeout: 2000, socketTimeout: 3000 } });
    const jobs = runtime('services/mail-durable-jobs'), engine = runtime('services/mail-engine/runtime');
    // The folder discovery of a sync, as the mail worker runs it.
    const discover = async (accountId: string) => {
      await engine.enqueueJob({ userId: users.owner, accountId, kind: 'sync' }, pool);
      const claimed = await engine.claimDueJob({ workerId: 'tree-worker', accountId, kinds: ['sync'] }, pool);
      const result = await jobs.runDurableMailJob(claimed, new AbortController().signal, async () => {});
      assert.equal(result?.success, true, JSON.stringify(result));
      await engine.completeJob({ jobId: claimed.id, accountId, workerId: 'tree-worker', generation: Number(claimed.worker_generation) }, pool);
      return result;
    };
    // The folders of one account as the folder list answers them: own name, the parent's name, whether it can be opened.
    const listed = async (accountId: string) => {
      const rows = (await owner('GET', '/mail/folders')).folders.filter((row: FixtureValue) => row.mail_account_id === accountId);
      return { rows, tree: rows.map((row: FixtureValue) => [row.name, rows.find((parent: FixtureValue) => parent.id === row.parent_id)?.name ?? null, row.selectable]).sort() };
    };
    const at = (rows: FixtureValue[], path: string) => rows.find(row => row.display_name === path);
    try {
      // "/": Lists and Lists/2026 are no folders, only the path of News names them.
      const slash = await account(users.owner, 'owner-slash@example.test');
      const server = imap.account('owner-slash@example.test', { INBOX: { uidvalidity: 1 }, Clients: { uidvalidity: 2 }, 'Clients/Acme': { uidvalidity: 3 }, 'Lists/2026/News': { uidvalidity: 4 } });
      await discover(slash);
      const first = await listed(slash);
      let rows = first.rows;
      assert.deepEqual(first.tree, [['2026', 'Lists', false], ['Acme', 'Clients', true], ['Clients', null, true], ['Lists', null, false], ['News', '2026', true]]);
      assert.deepEqual(at(rows, 'Lists/2026').server_copies, [], 'a level that is no folder has nothing to delete');

      const inside = await owner('POST', '/mail/folders', { mail_account_id: slash, display_name: 'Birchwood', parent_id: at(rows, 'Clients').id });
      assert.ok(server.boxes.has('Clients/Birchwood'), 'created inside Clients on the server');
      assert.deepEqual([inside.folder.name, inside.folder.parent_id], ['Birchwood', at(rows, 'Clients').id]);
      await owner('POST', '/mail/folders', { mail_account_id: slash, display_name: 'Old', parent_id: at(rows, 'Lists/2026').id });
      assert.ok(server.boxes.has('Lists/2026/Old'), 'created inside a level that is no folder');
      assert.match((await owner('POST', '/mail/folders', { mail_account_id: slash, display_name: 'Clients/Typed' }, 400)).error, /cannot contain "\/"/);
      // Another person's folder, or a folder of another account, is no parent.
      await stranger('POST', '/mail/folders', { mail_account_id: strangerMail, display_name: 'Theirs', parent_id: at(rows, 'Clients').id }, 400);
      await owner('POST', '/mail/folders', { mail_account_id: ownerMail, display_name: 'Elsewhere', parent_id: at(rows, 'Clients').id }, 400);
      assert.ok(!server.boxes.has('Clients/Theirs') && !imap.login('owner-mail@example.test').boxes.has('Clients/Elsewhere'));

      imap.commands.length = 0;
      const refused = await remove(owner, at(rows, 'Clients').slug, at(rows, 'Clients').server_copies, 409);
      assert.equal(refused.error, 'This folder has 2 subfolders. Delete them first.');
      assert.deepEqual(imap.sent('owner-slash@example.test'), [], 'the server is not asked');
      assert.ok(server.boxes.has('Clients'));
      // A folder without subfolders goes as before.
      ({ rows } = await listed(slash));
      await remove(owner, at(rows, 'Clients/Acme').slug, at(rows, 'Clients/Acme').server_copies);
      assert.ok(!server.boxes.has('Clients/Acme'));
      assert.equal((await remove(owner, at(rows, 'Clients').slug, at(rows, 'Clients').server_copies, 409)).error, 'This folder has a subfolder. Delete the subfolder first.');
      // A discovery says whether it changed the folders, so a quiet one does not make every open list reload.
      await discover(slash);
      assert.equal((await discover(slash)).changed, false);
      server.boxes.set('Discovered', { uidvalidity: 9 });
      assert.equal((await discover(slash)).changed, true);
      server.boxes.delete('Discovered');
      assert.equal((await discover(slash)).changed, true, 'a folder gone from the server');

      // ".", every folder under the inbox: that level is not shown, and a new folder goes beside the others.
      const dot = await account(users.owner, 'owner-dot@example.test');
      const courier = imap.account('owner-dot@example.test', { INBOX: { uidvalidity: 1 }, 'INBOX.Clients': { uidvalidity: 2 }, 'INBOX.Clients.Acme': { uidvalidity: 3 } });
      courier.delimiter = '.';
      await discover(dot);
      assert.deepEqual((await listed(dot)).tree, [['Acme', 'Clients', true], ['Clients', null, true]]);
      const beside = await owner('POST', '/mail/folders', { mail_account_id: dot, display_name: 'Receipts' });
      assert.ok(courier.boxes.has('INBOX.Receipts'));
      assert.deepEqual([beside.folder.name, beside.folder.parent_id], ['Receipts', null]);
      // A slash is an ordinary character here.
      await owner('POST', '/mail/folders', { mail_account_id: dot, display_name: 'In/Out' });
      assert.ok(courier.boxes.has('INBOX.In/Out'));
      // Another program changed the server's delimiter since the last sync: nothing is created under a path built with the old one.
      courier.delimiter = '/';
      assert.match((await owner('POST', '/mail/folders', { mail_account_id: dot, display_name: 'Late' }, 502)).error, /Sync the account, then try again/);
      assert.ok(![...courier.boxes.keys()].some(name => name.includes('Late')));
    } finally { hostPolicy.buildImapConnectionConfig = buildConfig; }
  });

  await t.test('"does not exist" without NONEXISTENT settles a folder only when the server no longer lists it', async () => {
    const notes = await folder(users.owner, 'notes', 'Notes', [[ownerMail, 5]]);
    const login = imap.login('owner-mail@example.test');
    login.boxes.set('Notes', { uidvalidity: 5 });
    // The server says the folder is missing, without the code, while it still lists it.
    login.deleteReply = name => name === 'Notes' ? 'NO Mailbox does not exist' : null;
    imap.commands.length = 0;
    const refused = await remove(owner, 'notes', await shown(owner, 'notes'), 409);
    assert.equal(refused.code, 'FOLDER_CHANGED');
    assert.match(refused.error, /does not exist, but without confirming it.*Sync the account, then refresh the folders and try again/);
    assert.deepEqual(imap.sent('owner-mail@example.test').filter(command => !command.startsWith('LIST')), ['STATUS Notes (UIDVALIDITY)', 'STATUS Notes (UIDVALIDITY)', 'DELETE Notes']);
    assert.equal(await folderExists(notes.id), 1);
    assert.equal(await mailExists(notes.mail), 1);
    assert.equal(await count("SELECT COUNT(*) AS count FROM mail_remote_mailboxes WHERE mail_account_id = ? AND remote_name = 'Notes' AND state = 'active'", [ownerMail]), 1);
    // The server's own word that it is gone (NONEXISTENT to STATUS) settles it, with no DELETE sent.
    login.deleteReply = undefined;
    login.boxes.delete('Notes');
    imap.commands.length = 0;
    await remove(owner, 'notes', await shown(owner, 'notes'));
    assert.deepEqual(imap.sent('owner-mail@example.test'), ['STATUS Notes (UIDVALIDITY)', 'STATUS Notes (UIDVALIDITY)']);
    assert.equal(await folderExists(notes.id), 0);
    assert.equal(await mailExists(notes.mail), 0, 'its only copy was there');
    // A server that never sends the code, the folder gone there: its listing lacks it too, so it is settled the same way.
    const old = await folder(users.owner, 'old-notes', 'Old notes', [[ownerMail, 6]]);
    login.noCode = true;
    imap.commands.length = 0;
    await remove(owner, 'old-notes', await shown(owner, 'old-notes'));
    assert.ok(!imap.sent('owner-mail@example.test').some(command => command.startsWith('DELETE')));
    assert.equal(await folderExists(old.id), 0);
    assert.equal(await mailExists(old.mail), 0, 'its only copy was there');
    login.noCode = undefined;
  });

  await t.test('a wildcard name is read and deleted literally; its siblings stay', async () => {
    const wild = await folder(users.owner, 'archive-any', 'Archive/%', [[ownerMail, 30]]);
    const login = imap.login('owner-mail@example.test');
    login.boxes.set('Archive/%', { uidvalidity: 31 }); // created again under the name
    login.boxes.set('Archive/2026', { uidvalidity: 40 });
    imap.commands.length = 0;
    const before = await shown(owner, 'archive-any');
    assert.equal((await remove(owner, 'archive-any', before, 409)).code, 'FOLDER_CHANGED');
    assert.deepEqual(imap.sent('owner-mail@example.test'), ['STATUS Archive/% (UIDVALIDITY)']);
    assert.equal(await folderExists(wild.id), 1);
    // Read again by a sync, then deleted: only Archive/% goes.
    await repository.withTransaction((cx: FixtureValue) => repository.ensureMailbox({ userId: users.owner, accountId: ownerMail, folderName: 'Archive/%', epoch: 31 }, cx), pool);
    imap.commands.length = 0;
    await remove(owner, 'archive-any', await shown(owner, 'archive-any'));
    assert.deepEqual(imap.sent('owner-mail@example.test'), ['STATUS Archive/% (UIDVALIDITY)', 'STATUS Archive/% (UIDVALIDITY)', 'DELETE Archive/%']);
    // A quoted string on the wire, never a pattern.
    assert.ok(imap.commands.includes('owner-mail@example.test DELETE "Archive/%"'));
    assert.deepEqual([...login.boxes.keys()].filter(name => name.startsWith('Archive')), ['Archive/2026']);
    assert.equal(await folderExists(wild.id), 0);
  });

  await t.test('with OBJECTID, the same UIDVALIDITY under another MAILBOXID is another folder', async () => {
    imap.account('owner-objectid@example.test', { INBOX: { uidvalidity: 1 }, Receipts: { uidvalidity: 50, mailboxId: 'F-receipts-new' } }, true);
    const objectAccount = await account(users.owner, 'owner-objectid@example.test');
    const receipts = await folder(users.owner, 'receipts', 'Receipts', [[objectAccount, 50, 'F-receipts-old']]);
    const before = await shown(owner, 'receipts');
    assert.deepEqual(before, [{ account_id: objectAccount, remote_name: 'Receipts', uidvalidity: '50', mailbox_id: 'F-receipts-old' }]);
    assert.equal((await remove(owner, 'receipts', before, 409)).code, 'FOLDER_CHANGED');
    assert.deepEqual(imap.sent('owner-objectid@example.test'), ['STATUS Receipts (UIDVALIDITY MAILBOXID)']);
    assert.equal(await folderExists(receipts.id), 1);
    // The server's MAILBOXID as the person saw it: deleted.
    imap.login('owner-objectid@example.test').boxes.set('Receipts', { uidvalidity: 50, mailboxId: 'F-receipts-old' });
    await remove(owner, 'receipts', before);
    assert.equal(await folderExists(receipts.id), 0);
  });

  await t.test('on two servers: one created again deletes nothing anywhere; one failing after the other leaves a result for each', async () => {
    const shared = await folder(users.owner, 'shared', 'Shared', [[ownerMail, 4], [ownerWork, 9]]);
    const [first, second] = [ownerMail, ownerWork].sort() as [string, string];
    const address = (id: string) => id === ownerMail ? 'owner-mail@example.test' : 'owner-work@example.test';
    imap.login('owner-mail@example.test').boxes.set('Shared', { uidvalidity: 4 });
    imap.login('owner-work@example.test').boxes.set('Shared', { uidvalidity: 9 });
    const before = await shown(owner, 'shared');
    assert.equal(before.length, 2);
    // The second server's Shared was created again: no DELETE goes to either.
    imap.login(address(second)).boxes.set('Shared', { uidvalidity: second === ownerMail ? 5 : 10 });
    imap.commands.length = 0;
    const refused = await remove(owner, 'shared', before, 409);
    assert.equal(refused.code, 'FOLDER_CHANGED');
    assert.deepEqual(refused.details, { changed_on: [address(second)] });
    for (const id of [first, second]) assert.ok(!imap.sent(address(id)).some(command => command.startsWith('DELETE')), 'no DELETE anywhere');
    assert.deepEqual(await linked(shared.id), [ownerMail, ownerWork].sort());
    // As shown, but the second server fails its DELETE after the first deleted its copy.
    imap.login(address(second)).boxes.set('Shared', { uidvalidity: second === ownerMail ? 4 : 9 });
    imap.login(address(second)).deleteReply = () => 'NO [SERVERBUG] Synthetic failure';
    const partly = await remove(owner, 'shared', before, 409);
    assert.equal(partly.code, 'FOLDER_PARTLY_DELETED');
    assert.deepEqual(partly.details, { deleted_on: [address(first)], remaining_on: [address(second)], settled: true, copies: [
      { account_id: first, email_address: address(first), outcome: 'deleted' }, { account_id: second, email_address: address(second), outcome: 'failed' }] });
    assert.doesNotMatch(partly.error, /Synthetic failure/, 'the server\'s own text stays in the log');
    assert.deepEqual(await linked(shared.id), [second], 'the deleted copy settled; the folder stays for the other');
    // The list now shows only the copy left; deleting it again finishes the folder.
    imap.login(address(second)).deleteReply = undefined;
    const left = await shown(owner, 'shared');
    assert.deepEqual(left.map((copy: FixtureValue) => copy.account_id), [second]);
    await remove(owner, 'shared', left);
    assert.equal(await folderExists(shared.id), 0);
    assert.equal(await mailExists(shared.mail), 0);
  });

  // A provider's identity UniHub learns after the list was read, or never stored, is no consent.
  await t.test('a list read before UniHub learned the MAILBOXID, or a MAILBOXID UniHub never read, deletes nothing', async () => {
    imap.account('owner-ids@example.test', { INBOX: { uidvalidity: 1 }, Ledger: { uidvalidity: 90, mailboxId: 'F-ledger-new' }, Unread: { uidvalidity: 92, mailboxId: 'F-unread' } }, true);
    const ids = await account(users.owner, 'owner-ids@example.test');
    const ledger = await folder(users.owner, 'ledger', 'Ledger', [[ids, 90]]);
    const before = await shown(owner, 'ledger');
    assert.deepEqual(before, [{ account_id: ids, remote_name: 'Ledger', uidvalidity: '90', mailbox_id: null }]);
    // A sync reads the folder now and stores its MAILBOXID: the open dialog's list is not that snapshot.
    await repository.withTransaction((cx: FixtureValue) => repository.ensureMailbox({ userId: users.owner, accountId: ids, folderName: 'Ledger', epoch: 90,
      metadata: { providerMailboxId: 'F-ledger-new' } }, cx), pool);
    reached.length = 0;
    assert.equal((await remove(owner, 'ledger', before, 409)).code, 'FOLDER_CHANGED');
    assert.deepEqual(reached, [], 'refused before any server is reached');
    assert.ok(imap.login('owner-ids@example.test').boxes.has('Ledger'));
    // Shown again, with its id, it is deleted.
    await remove(owner, 'ledger', await shown(owner, 'ledger'));
    assert.equal(await folderExists(ledger.id), 0);
    // The server has an id UniHub never stored for this folder: refused until a sync has read it.
    const unread = await folder(users.owner, 'unread', 'Unread', [[ids, 92]]);
    imap.commands.length = 0;
    const refused = await remove(owner, 'unread', await shown(owner, 'unread'), 409);
    assert.equal(refused.code, 'FOLDER_CHANGED');
    assert.match(refused.error, /not read this folder's identity/);
    assert.ok(!imap.sent('owner-ids@example.test').some(command => command.startsWith('DELETE')), 'no DELETE');
    assert.equal(await folderExists(unread.id), 1);
  });

  await t.test('a STATUS without the MAILBOXID asked for, or with UIDVALIDITY twice, deletes nothing', async () => {
    imap.account('owner-status@example.test', { INBOX: { uidvalidity: 1 }, Audit: { uidvalidity: 77, mailboxId: 'F-audit-new' } }, true);
    imap.account('owner-twice@example.test', { INBOX: { uidvalidity: 1 }, Audit: { uidvalidity: 78 } });
    const withIds = await account(users.owner, 'owner-status@example.test'), plain = await account(users.owner, 'owner-twice@example.test');
    const audit = await folder(users.owner, 'audit', 'Audit', [[withIds, 77, 'F-audit-old']]);
    const twice = await folder(users.owner, 'audit-twice', 'Audit', [[plain, 77]]);
    // The server holds a replacement (F-audit-new) but leaves MAILBOXID out of its answer.
    imap.login('owner-status@example.test').statusItems = () => 'UIDVALIDITY 77';
    const missing = await remove(owner, 'audit', await shown(owner, 'audit'), 502);
    assert.equal(missing.code, 'MAIL_SERVER_ERROR');
    assert.ok(imap.login('owner-status@example.test').boxes.has('Audit'), 'the replacement stays');
    assert.equal(await folderExists(audit.id), 1);
    assert.equal(await mailExists(audit.mail), 1);
    // The server holds 78 and answers both 78 and the 77 the person saw.
    imap.login('owner-twice@example.test').statusItems = () => 'UIDVALIDITY 78 UIDVALIDITY 77';
    assert.equal((await remove(owner, 'audit-twice', await shown(owner, 'audit-twice'), 502)).code, 'MAIL_SERVER_ERROR');
    assert.ok(imap.login('owner-twice@example.test').boxes.has('Audit'));
    assert.equal(await mailExists(twice.mail), 1);
    for (const login of ['owner-status@example.test', 'owner-twice@example.test'])
      assert.ok(!imap.sent(login).some(command => command.startsWith('DELETE')), `no DELETE to ${login}`);
  });

  await t.test('Delete on a Sync account uses the trash folder the server has: the marked one, else one by its name; else UniHub makes Trash', async trash => {
    const hostPolicy = runtime('services/mail-host-policy'), buildConfig = hostPolicy.buildImapConnectionConfig;
    hostPolicy.buildImapConnectionConfig = async (account: FixtureValue) => ({ imap: { host: '127.0.0.1', port: imap.port, user: account.email_address,
      password: 'fixture', tls: false, keepalive: false, connTimeout: 2000, authTimeout: 2000, socketTimeout: 3000 } });
    const jobs = runtime('services/mail-durable-jobs'), engine = runtime('services/mail-engine/runtime');
    await jobs.durableScheduler.stop();
    // A sync's folder discovery and the scans it queues.
    const sync = async (accountId: string) => {
      await engine.enqueueJob({ userId: users.owner, accountId, kind: 'sync' }, pool);
      for (const kind of ['sync', 'recent']) for (let claimed; (claimed = await engine.claimDueJob({ workerId: 'trash-worker', accountId, kinds: [kind] }, pool));) {
        const result = await jobs.runDurableMailJob(claimed, new AbortController().signal, async () => {});
        assert.equal(result?.success, true, JSON.stringify(result));
        await engine.completeJob({ jobId: claimed.id, accountId, workerId: 'trash-worker', generation: Number(claimed.worker_generation) }, pool);
      }
    };
    const box = async (accountId: string, name: string) => (await pool.query<RowDataPacket[]>(`SELECT f.slug, m.special_use FROM mail_folder_remote_boxes b JOIN mail_folders f ON f.id = b.folder_id
      JOIN mail_remote_mailboxes m ON m.mail_account_id = b.mail_account_id AND BINARY m.remote_name = BINARY b.remote_name WHERE b.mail_account_id = ? AND b.remote_name = ?`, [accountId, name]))[0].map(row => ({ ...row }))[0];
    const inboxMail = async (accountId: string) => (await pool.query<RowDataPacket[]>("SELECT id FROM emails WHERE mail_account_id = ? AND remote_folder = 'INBOX'", [accountId]))[0][0].id as string;
    // Where the server is asked to move a deleted message, and the folder it is then shown in.
    const deleted = async (id: string) => { await owner('POST', '/mail/emails/bulk-delete', { email_ids: [id] }); return asked(id); };
    const asked = async (id: string) => Object.values({ ...(await pool.query<RowDataPacket[]>("SELECT target_value, target_folder FROM mail_writebacks WHERE email_id = ? AND action = 'move' AND is_current = TRUE", [id]))[0][0] });
    // Settings' Sort now with a rule into Trash.
    const sorted = async (accountId: string, id: string) => {
      await pool.execute("UPDATE emails SET from_address = 'news@sender.example' WHERE id = ?", [id]);
      await owner('POST', '/mail/sender-rules', { match_type: 'email', match_value: 'news@sender.example', target_folder: 'trash', mail_account_id: accountId });
      const { applied, skipped } = await owner('POST', '/mail/sender-rules/backfill', { account_id: accountId, mode: 'apply' });
      assert.deepEqual({ applied, skipped }, { applied: 1, skipped: 0 });
      return asked(id);
    };
    const cases: { name: string; boxes: string[]; to: string; delimiter?: string; prefix?: string; marked?: string; makes?: boolean; rule?: boolean }[] = [
      { name: 'papierkorb', boxes: ['Papierkorb', 'Projects'], to: 'Papierkorb' },
      { name: 'inbox-level', boxes: ['INBOX.Sent', 'INBOX.Trash'], delimiter: '.', prefix: 'INBOX.', to: 'INBOX.Trash' },
      { name: 'upper', boxes: ['INBOX/DELETED ITEMS'], to: 'INBOX/DELETED ITEMS' },
      { name: 'two', boxes: ['Papierkorb', 'Deleted Items'], to: 'Deleted Items' },
      { name: 'marked', boxes: ['Trash', 'Removed'], marked: 'Removed', to: 'Removed' },
      { name: 'inside', boxes: ['Colleague/Trash', 'Papierkorb 2019'], to: 'Trash', makes: true },
      { name: 'rule', boxes: ['Projects'], to: 'Trash', makes: true, rule: true },
      { name: 'inbox-only', boxes: [], delimiter: '.', prefix: 'INBOX.', to: 'INBOX.Trash', makes: true },
    ];
    try {
      for (const { name, boxes, to, delimiter = '/', prefix, marked, makes = false, rule = false } of cases) await trash.test(name, async () => {
        const address = `owner-trash-${name}@example.test`, accountId = await account(users.owner, address);
        const server = imap.account(address, { INBOX: { uidvalidity: 1, uids: [5], mail: name }, ...Object.fromEntries(boxes.map((path, index) => [path, { uidvalidity: 10 + index }])) });
        Object.assign(server, { delimiter, prefix });
        if (marked) server.list = ['INBOX', ...boxes].map(path => `* LIST (${path === marked ? '\\Trash' : '\\HasNoChildren'}) "${delimiter}" "${path}"\r\n`).join('');
        await sync(accountId);
        assert.deepEqual(rule ? await sorted(accountId, await inboxMail(accountId)) : await deleted(await inboxMail(accountId)), [to, 'trash']);
        assert.deepEqual([...server.boxes.keys()], ['INBOX', ...boxes, ...(makes ? [to] : [])], makes ? 'made there' : 'no second folder');
        await sync(accountId);
        assert.equal((await box(accountId, to)).slug, 'trash', 'and it stays the Trash of the account');
        if (marked) assert.deepEqual(await box(accountId, 'Trash'), { slug: 'trash_2', special_use: null }, 'the unmarked one is an ordinary folder');
      });

      // Accounts UniHub synced before it knew the name: the person has had it as an ordinary folder.
      for (const [name, path, delimiter] of [['known', 'Papierkorb', '/'], ['known-inbox', 'INBOX.Trash', '.']]) await trash.test(`${path} already synced as an ordinary folder stays one, and deleted mail goes there`, async () => {
        const address = `owner-trash-${name}@example.test`, accountId = await account(users.owner, address);
        const server = imap.account(address, { INBOX: { uidvalidity: 1, uids: [5], mail: name }, [path]: { uidvalidity: 41, uids: [5], mail: name, shift: 1 } });
        server.delimiter = delimiter;
        const known = await folder(users.owner, name, path, [[accountId, 41]]);
        await pool.execute("UPDATE emails SET received_at = '2020-01-01 00:00:00' WHERE id = ?", [known.mail[0]]);
        await sync(accountId);
        assert.deepEqual(await box(accountId, path), { slug: name, special_use: null }, 'no role, so neither the Trash window nor another view');
        const arrived = await inboxMail(accountId);
        await owner('POST', '/mail/emails/bulk-delete', { email_ids: [arrived, known.mail[0]] });
        assert.deepEqual((await pool.query<RowDataPacket[]>("SELECT email_id, target_value, target_folder FROM mail_writebacks WHERE mail_account_id = ? AND action = 'move'", [accountId]))[0].map(row => ({ ...row })),
          [{ email_id: arrived, target_value: path, target_folder: name }], 'of a conversation, only the message that is not there yet moves');
        assert.deepEqual([...server.boxes.keys()], ['INBOX', path], 'no second folder');
        const refused = await owner('POST', '/mail/emails/bulk-delete', { email_ids: known.mail }, 409);
        assert.match(refused.error, new RegExp(`already in "${path}"`));
        assert.equal(await mailExists(known.mail), 1);

        const settle = async (shownIn: string) => {
          await pool.execute("UPDATE mail_writebacks SET state = 'confirmed', status = 'done' WHERE email_id = ? AND action = 'move'", [arrived]);
          await pool.execute('UPDATE emails SET folder = ? WHERE id = ?', [shownIn, arrived]);
        };
        await settle(name);
        await owner('POST', '/mail/emails/bulk-move', { email_ids: [arrived], folder: 'inbox' });
        await owner('POST', '/mail/emails/bulk-delete', { email_ids: [arrived, known.mail[0]] });
        assert.deepEqual(await asked(arrived), [path, name], 'deleted again while its Undo is under way');
        await settle('inbox');
        assert.deepEqual(await sorted(accountId, arrived), [path, name], 'a rule into Trash files it there too');
      });

      await trash.test('of several deleted together, one whose place a finishing move changes meanwhile keeps its new place', async () => {
        const address = 'owner-trash-meanwhile@example.test', accountId = await account(users.owner, address);
        imap.account(address, { INBOX: { uidvalidity: 1, uids: [5, 6], mail: 'meanwhile' }, Papierkorb: { uidvalidity: 41, uids: [5], mail: 'meanwhile', shift: 2 } });
        await folder(users.owner, 'meanwhile', 'Papierkorb', [[accountId, 41]]);
        await sync(accountId);
        const ids = (await pool.query<RowDataPacket[]>("SELECT id FROM emails WHERE mail_account_id = ? AND remote_folder = 'INBOX' ORDER BY id", [accountId]))[0].map(row => row.id as string);
        assert.equal(ids.length, 2);
        const worker = await pool.getConnection();
        try {
          await worker.beginTransaction();
          await worker.execute('SELECT id FROM emails WHERE id = ? FOR UPDATE', [ids[1]]);
          const request = owner('POST', '/mail/emails/bulk-delete', { email_ids: ids });
          await new Promise(resolve => setTimeout(resolve, 1000));
          await worker.execute('UPDATE mail_remote_occurrences SET uid = uid + 900 WHERE email_id = ?', [ids[1]]);
          await worker.execute('UPDATE emails SET remote_uid = remote_uid + 900 WHERE id = ?', [ids[1]]);
          await worker.commit();
          await request;
        } finally { worker.release(); }
        assert.ok(Number((await pool.query<RowDataPacket[]>('SELECT remote_uid FROM emails WHERE id = ?', [ids[1]]))[0][0].remote_uid) > 900);
      });
    } finally { hostPolicy.buildImapConnectionConfig = buildConfig; }
  });

  await t.test('a sync that reads a new MAILBOXID under the same UIDVALIDITY keeps the old folder\'s Download mail when the new one is deleted', async () => {
    imap.account('owner-download@example.test', { INBOX: { uidvalidity: 1 }, Kept: { uidvalidity: 91, mailboxId: 'F-kept-new' } }, true);
    const download = await account(users.owner, 'owner-download@example.test', { mode: 'download' });
    const kept = await folder(users.owner, 'kept', 'Kept', [[download, 91, 'F-kept-old']]);
    // Another program replaced Kept; the provider kept UIDVALIDITY 91, only MAILBOXID tells. A sync reads it.
    await repository.withTransaction((cx: FixtureValue) => repository.ensureMailbox({ userId: users.owner, accountId: download, folderName: 'Kept', epoch: 91,
      metadata: { providerMailboxId: 'F-kept-new' } }, cx), pool);
    const [[occurrence]] = await pool.query<RowDataPacket[]>('SELECT presence FROM mail_remote_occurrences WHERE email_id = ?', [kept.mail[0]]);
    assert.equal(occurrence.presence, 'quarantined', 'the old folder\'s copy no longer counts as the new folder\'s');
    const copies = await shown(owner, 'kept');
    assert.equal(copies[0].mailbox_id, 'F-kept-new');
    const deleted = await remove(owner, 'kept', copies);
    assert.equal(deleted.deletedMessages, 0, 'the old folder\'s message is not deleted with the new folder');
    assert.equal(await mailExists(kept.mail), 1);
    assert.ok(!imap.login('owner-download@example.test').boxes.has('Kept'));
  });

  // The provider gives the new folder's messages UIDs the old one had used. A
  // UID of the new folder never stands for an old message: the sync reads it as
  // new mail, whether the old copy was still there or already gone, and deleting
  // the new folder keeps the old folder's Download mail.
  const { scanMailboxSlice } = runtime('services/mail-engine/sync');
  const { closeImapConnection } = runtime('services/mail-imap-guard');
  async function scan(address: string, accountId: string, slug: string, name: string) {
    const connection = guardImapConnection(await connectImap({ imap: { host: '127.0.0.1', port: imap.port, user: address, password: 'fixture',
      tls: false, keepalive: false, connTimeout: 2000, authTimeout: 2000, socketTimeout: 3000 } }), { timeoutMs: 5000 });
    try {
      return await scanMailboxSlice({ db: pool, connection, account: { id: accountId, user_id: users.owner, sync_mode: 'download' },
        folder: { folderName: name, dbFolderName: slug }, stream: 'recent' });
    } finally { closeImapConnection(connection); }
  }
  for (const [label, uid, before] of [['present', 5, 'present'], ['absent', 5, 'absent'], ['present, another UID', 6, 'present']] as const) {
    await t.test(`a new MAILBOXID under the same UIDVALIDITY, the old copy ${label}: a sync reads its UID ${uid} as new mail, and deleting it keeps the old`, async () => {
      const address = `owner-reuse-${uid}-${before}@example.test`, slug = `reuse-${uid}-${before}`, name = `Reused-${uid}-${before}`;
      imap.account(address, { INBOX: { uidvalidity: 1 }, [name]: { uidvalidity: 91, mailboxId: 'F-reused-new', uids: [uid] } }, true);
      const download = await account(users.owner, address, { mode: 'download' });
      const old = await folder(users.owner, slug, name, [[download, 91, 'F-reused-old']]);
      if (before === 'absent') await pool.execute("UPDATE mail_remote_occurrences SET presence = 'absent', absent_at = UTC_TIMESTAMP() WHERE email_id = ?", [old.mail[0]]);

      const scanned = await scan(address, download, slug, name);
      assert.equal(scanned.inserted, 1, 'the new folder\'s message is read as a message of its own');
      const [bound] = await pool.query<RowDataPacket[]>(`SELECT o.email_id, o.presence FROM mail_remote_occurrences o JOIN mail_remote_mailboxes m ON m.id = o.mailbox_id
        WHERE m.mail_account_id = ? AND BINARY m.remote_name = BINARY ? AND o.uid = ?`, [download, name, uid]);
      assert.equal(bound.length, 1);
      assert.notEqual(bound[0].email_id, old.mail[0], 'the old message is not bound to the new folder\'s UID');
      assert.equal(bound[0].presence, 'present');
      const [[kept]] = await pool.query<RowDataPacket[]>('SELECT presence FROM mail_remote_occurrences WHERE email_id = ?', [old.mail[0]]);
      assert.equal(kept.presence, before === 'present' ? 'quarantined' : 'absent', 'the old copy keeps what UniHub knew of it');

      const deleted = await remove(owner, slug, await shown(owner, slug));
      assert.equal(deleted.deletedMessages, 1, 'only the new folder\'s message goes with it');
      assert.equal(await mailExists(old.mail), 1, 'the old folder\'s Download mail is kept');
      assert.equal(await mailExists([bound[0].email_id]), 0);
      assert.ok(!imap.login(address).boxes.has(name));
    });
  }

  // A MOVE into Destination that UniHub could not settle keeps the server's
  // COPYUID (UIDVALIDITY 91, UID 5). Destination is then replaced; the new one
  // gives out UID 5 again. That COPYUID describes the old folder: neither a
  // sync nor the recovered MOVE check may bind the new UID 5 to the moved
  // message or count the MOVE as done. A new UIDVALIDITY was already safe (the
  // COPYUID names its UIDVALIDITY); the reset now takes such a COPYUID out of
  // use for both.
  const engine = runtime('services/mail-engine/runtime');
  const { runRecoveredReconcileJob } = runtime('services/mail-durable-jobs');
  async function incomingMove(label: string, { occupied, state }: { occupied: boolean; state: 'needs_attention' | 'reconciling' }) {
    const address = `owner-incoming-${label}@example.test`;
    const login = imap.account(address, { INBOX: { uidvalidity: 1 }, Source: { uidvalidity: 90, mailboxId: 'F-source' },
      Destination: { uidvalidity: 91, mailboxId: 'F-dest-old', uids: [5] } }, true);
    const accountId = await account(users.owner, address);
    const source = await folder(users.owner, `incoming-source-${label}`, 'Source', [[accountId, 90, 'F-source']]);
    const destination = occupied ? await folder(users.owner, `incoming-destination-${label}`, 'Destination', [[accountId, 91, 'F-dest-old']])
      : await folder(users.owner, `incoming-destination-${label}`, 'Destination', []);
    if (!occupied) {
      await pool.execute<ResultSetHeader>('INSERT INTO mail_folder_remote_boxes (folder_id,mail_account_id,remote_name) VALUES (?,?,?)', [destination.id, accountId, 'Destination']);
      await repository.ensureMailbox({ userId: users.owner, accountId, folderName: 'Destination', epoch: 91, metadata: { providerMailboxId: 'F-dest-old' } }, pool);
    } else {
      // The old Destination's UID 5 is a message with another copy, so the MOVE could not adopt it.
      const other = await repository.ensureMailbox({ userId: users.owner, accountId, folderName: 'Other', epoch: 92 }, pool);
      await repository.upsertOccurrence({ userId: users.owner, accountId, mailboxId: other.id, epoch: 92, uid: 8, emailId: destination.mail[0] }, pool);
    }
    const [[from]] = await pool.query<RowDataPacket[]>('SELECT id FROM mail_remote_occurrences WHERE email_id = ?', [source.mail[0]]);
    await pool.execute('UPDATE mail_remote_occurrences SET presence = \'absent\', absent_at = UTC_TIMESTAMP() WHERE id = ?', [from.id]);
    await pool.execute("UPDATE emails SET subject = 'The moved message', body_text = 'Moved message body.', import_complete = TRUE, content_state = 'complete' WHERE id = ?", [source.mail[0]]);
    const operation = crypto.randomUUID(), mapping = { uidvalidity: 91, sourceUids: [5], destinationUids: [5] };
    await pool.execute(`INSERT INTO mail_writebacks (id,user_id,mail_account_id,email_id,action,target_value,base_value,target_folder,remote_folder,remote_uid,remote_uidvalidity,
        source_occurrence_id,status,state,is_current,dispatched,intent_revision,evidence_json)
      VALUES (?,?,?,?,'move','Destination','Source',?,'Source',5,90,?,?,?,TRUE,TRUE,1,?)`,
    [operation, users.owner, accountId, source.mail[0], `incoming-destination-${label}`, from.id, state === 'reconciling' ? 'pending' : 'conflict', state,
      JSON.stringify({ kind: 'move_outcome', completion: 'ok', mappingStatus: 'valid', mapping })]);
    return { address, login, accountId, source, destination, operation };
  }
  // What UID 5 of the live Destination is bound to, and the MOVE's state.
  async function incomingOutcome(move: Awaited<ReturnType<typeof incomingMove>>) {
    const [[bound]] = await pool.query<RowDataPacket[]>(`SELECT o.email_id, e.import_complete FROM mail_remote_occurrences o
      JOIN mail_remote_mailboxes m ON m.id = o.mailbox_id JOIN emails e ON e.id = o.email_id
      WHERE m.mail_account_id = ? AND BINARY m.remote_name = 'Destination' AND o.uid = 5`, [move.accountId]);
    const [[operation]] = await pool.query<RowDataPacket[]>('SELECT state, status, evidence_json FROM mail_writebacks WHERE id = ?', [move.operation]);
    const evidence = typeof operation.evidence_json === 'string' ? JSON.parse(operation.evidence_json) : operation.evidence_json;
    return { bound, operation, evidence };
  }
  for (const [label, replacement] of [['mailboxid', { uidvalidity: 91, mailboxId: 'F-dest-new' }], ['uidvalidity', { uidvalidity: 92, mailboxId: 'F-dest-old' }]] as const) {
    await t.test(`a sync of a Destination replaced with another ${label === 'mailboxid' ? 'MAILBOXID' : 'UIDVALIDITY'} does not bind a saved COPYUID to its reused UID`, async () => {
      const move = await incomingMove(`scan-${label}`, { occupied: true, state: 'needs_attention' });
      move.login.boxes.set('Destination', { ...replacement, uids: [5] });
      const connection = guardImapConnection(await connectImap({ imap: { host: '127.0.0.1', port: imap.port, user: move.address, password: 'fixture',
        tls: false, keepalive: false, connTimeout: 2000, authTimeout: 2000, socketTimeout: 3000 } }), { timeoutMs: 5000 });
      try {
        const scanned = await scanMailboxSlice({ db: pool, connection, account: { id: move.accountId, user_id: users.owner, sync_mode: 'sync' },
          folder: { folderName: 'Destination', dbFolderName: `incoming-destination-scan-${label}` }, stream: 'recent' });
        assert.equal(scanned.inserted, 1, 'the new folder\'s UID 5 is read as a new message');
      } finally { closeImapConnection(connection); }
      const { bound, operation, evidence } = await incomingOutcome(move);
      assert.notEqual(bound.email_id, move.source.mail[0], 'the moved message is not bound to the new folder\'s UID 5');
      assert.equal(Number(bound.import_complete), 0, 'the new message is downloaded, not shown with the moved message\'s content');
      assert.deepEqual([operation.state, operation.status], ['needs_attention', 'conflict'], 'the MOVE is not proven by an unrelated message');
      assert.deepEqual(evidence.mapping, { uidvalidity: 91, sourceUids: [5], destinationUids: [5] }, 'the COPYUID is kept as evidence');
      assert.equal(await mailExists([move.source.mail[0], move.destination.mail[0]]), 2);
    });
  }
  await t.test('the recovered MOVE check does not settle a saved COPYUID in a Destination replaced since', async () => {
    const move = await incomingMove('recovered', { occupied: false, state: 'reconciling' });
    move.login.boxes.set('Destination', { uidvalidity: 91, mailboxId: 'F-dest-new', uids: [5] });
    const queued = await engine.enqueueJob({ userId: users.owner, accountId: move.accountId, operationId: move.operation, kind: 'reconcile', priority: 0 }, pool);
    const job = await engine.claimDueJob({ workerId: 'incoming-recovered', kinds: ['reconcile'] }, pool);
    assert.equal(job.id, queued.id);
    const connection = guardImapConnection(await connectImap({ imap: { host: '127.0.0.1', port: imap.port, user: move.address, password: 'fixture',
      tls: false, keepalive: false, connTimeout: 2000, authTimeout: 2000, socketTimeout: 3000 } }), { timeoutMs: 5000 });
    try {
      assert.equal((await runRecoveredReconcileJob({ job, account: { id: move.accountId, user_id: users.owner, sync_mode: 'sync' }, connection,
        signal: new AbortController().signal, report() {} })).success, true);
    } finally { closeImapConnection(connection); }
    const { bound, operation, evidence } = await incomingOutcome(move);
    assert.equal(bound, undefined, 'the moved message is not bound to the new folder\'s UID 5');
    assert.deepEqual([operation.state, operation.status], ['needs_attention', 'conflict'], 'the MOVE is not proven by an unrelated message');
    assert.deepEqual(evidence.mapping, { uidvalidity: 91, sourceUids: [5], destinationUids: [5] }, 'the COPYUID is kept as evidence');
    await engine.completeJob({ jobId: job.id, accountId: move.accountId, workerId: 'incoming-recovered', generation: Number(job.worker_generation) }, pool);
  });

  await t.test('a DELETE whose answer never comes is reported as unknown, not as refused', async () => {
    imap.account('owner-lost-a@example.test', { INBOX: { uidvalidity: 1 }, Pending: { uidvalidity: 5 } });
    imap.account('owner-lost-b@example.test', { INBOX: { uidvalidity: 1 }, Pending: { uidvalidity: 6 } });
    const lostA = await account(users.owner, 'owner-lost-a@example.test'), lostB = await account(users.owner, 'owner-lost-b@example.test');
    const [first, second] = [lostA, lostB].sort();
    const address = (id: string) => id === lostA ? 'owner-lost-a@example.test' : 'owner-lost-b@example.test';
    const pending = await folder(users.owner, 'pending', 'Pending', [[lostA, 5], [lostB, 6]]);
    // The second server takes the DELETE and closes the connection before it answers.
    imap.login(address(second)).deleteReply = () => 'DROP';
    const partly = await remove(owner, 'pending', await shown(owner, 'pending'), 409);
    assert.equal(partly.code, 'FOLDER_PARTLY_DELETED');
    assert.deepEqual(partly.details.copies, [{ account_id: first, email_address: address(first), outcome: 'deleted' },
      { account_id: second, email_address: address(second), outcome: 'unknown' }]);
    assert.match(partly.error, /did not answer whether it deleted the folder/);
    assert.deepEqual(await linked(pending.id), [second], 'the unanswered copy is not settled');
    // A single copy whose DELETE goes unanswered: nothing confirmed, the answer still says so.
    imap.login(address(second)).deleteReply = () => 'DROP';
    imap.login(address(second)).boxes.set('Pending', { uidvalidity: second === lostA ? 5 : 6 });
    const alone = await remove(owner, 'pending', await shown(owner, 'pending'), 502);
    assert.deepEqual(alone.details?.copies, [{ account_id: second, email_address: address(second), outcome: 'unknown' }]);
    assert.equal(await folderExists(pending.id), 1);
  });

  await t.test('only the owner\'s own, connected accounts are reached; a request without copies is refused', async () => {
    const team = await folder(users.owner, 'team', 'Team', [[ownerMail, 7]]);
    const old = await folder(users.owner, 'old-team', 'Old', [[ownerOld, 8]]);
    const theirs = await folder(users.stranger, 'team', 'Team', [[strangerMail, 3]]);
    imap.login('owner-mail@example.test').boxes.set('Team', { uidvalidity: 7 });
    imap.login('owner-old@example.test').boxes.set('Old', { uidvalidity: 8 });
    imap.login('stranger-mail@example.test').boxes.set('Team', { uidvalidity: 3 });
    const ownersCopies = await shown(owner, 'team'), strangersCopies = await shown(stranger, 'team');
    // Each person's list shows their own copies only.
    assert.deepEqual(ownersCopies.map((copy: FixtureValue) => copy.account_id), [ownerMail]);
    assert.deepEqual(strangersCopies.map((copy: FixtureValue) => copy.account_id), [strangerMail]);
    reached.length = 0;
    // The stranger names the owner's copy: their own Team is not it, and the owner's server is never reached.
    assert.equal((await remove(stranger, 'team', ownersCopies, 409)).code, 'FOLDER_CHANGED');
    // The stranger cannot reach a folder only the owner has.
    assert.equal((await remove(stranger, 'old-team', await shown(owner, 'old-team'), 404)).error, 'Folder not found');
    // The owner names the stranger's account (a foreign account): refused.
    assert.equal((await remove(owner, 'team', [...ownersCopies, ...strangersCopies], 409)).code, 'FOLDER_CHANGED');
    assert.equal((await remove(owner, 'team', strangersCopies, 409)).code, 'FOLDER_CHANGED');
    // A disconnected (revoked) account of the owner is not reached either.
    const refused = await remove(owner, 'old-team', await shown(owner, 'old-team'), 409);
    assert.match(refused.error, /disconnected/);
    // A page from before the copies were shown sends none: refused, never deleted by name.
    assert.equal((await remove(owner, 'team', undefined, 400)).code, 'FOLDER_COPIES_REQUIRED');
    assert.deepEqual(reached, [], 'no server reached by any of these');
    assert.equal(await folderExists(team.id), 1);
    assert.equal(await folderExists(old.id), 1);
    assert.equal(await folderExists(theirs.id), 1);
    assert.ok(imap.login('stranger-mail@example.test').boxes.has('Team'));
    assert.ok(imap.login('owner-old@example.test').boxes.has('Old'));
    // The owner, with the copy shown: deleted, and only there.
    await remove(owner, 'team', ownersCopies);
    assert.deepEqual(reached, ['owner-mail@example.test']);
    assert.equal(await folderExists(team.id), 0);
    assert.equal(await folderExists(theirs.id), 1);
    assert.ok(imap.login('stranger-mail@example.test').boxes.has('Team'));
  });

  // Moving and renaming: PUT /mail/folders/:slug queues a folder_rename job;
  // the test is the mail worker and runs each job while the request waits.
  await t.test('moving and renaming folders', async moves => {
    const hostPolicy = runtime('services/mail-host-policy'), buildConfig = hostPolicy.buildImapConnectionConfig;
    hostPolicy.buildImapConnectionConfig = async (account: FixtureValue) => ({ imap: { host: '127.0.0.1', port: imap.port, user: account.email_address,
      password: 'fixture', tls: false, keepalive: false, connTimeout: 2000, authTimeout: 2000, socketTimeout: 3000 } });
    const jobs = runtime('services/mail-durable-jobs'), engine = runtime('services/mail-engine/runtime');
    await jobs.durableScheduler.stop();
    const work = async (accountId: string, kinds: string[]) => {
      const claimed = await engine.claimDueJob({ workerId: 'move-worker', accountId, kinds }, pool);
      if (!claimed) return null;
      const result = await jobs.runDurableMailJob(claimed, new AbortController().signal, async () => {});
      await engine.completeJob({ jobId: claimed.id, accountId, workerId: 'move-worker', generation: Number(claimed.worker_generation),
        state: result?.paused ? 'paused' : result?.success ? 'idle' : 'error', error: result?.error || null }, pool);
      return claimed;
    };
    const discover = async (accountId: string) => {
      await engine.enqueueJob({ userId: users.owner, accountId, kind: 'sync' }, pool);
      await work(accountId, ['sync']);
      while (await work(accountId, ['recent'])); // the scans a discovery queues: a known UID is no new message
    };
    const queued = async (accountId: string) => {
      for (let tries = 0; tries < 100; tries++) {
        if (await count("SELECT COUNT(*) AS count FROM mail_engine_jobs WHERE mail_account_id = ? AND kind = 'folder_rename' AND state = 'queued'", [accountId])) return;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      throw new Error('no folder_rename job queued');
    };
    // The request, its job run by the worker, the answer.
    const move = async (accountId: string, slug: string, body: unknown, expected = 200) => {
      const answer = owner('PUT', `/mail/folders/${encodeURIComponent(slug)}`, body, expected);
      await queued(accountId);
      await work(accountId, ['folder_rename']);
      return answer;
    };
    const rows = async (accountId: string) => (await owner('GET', '/mail/folders')).folders.filter((row: FixtureValue) => row.mail_account_id === accountId);
    const tree = async (accountId: string) => { const list = await rows(accountId); return list.map((row: FixtureValue) => [row.name, list.find((parent: FixtureValue) => parent.id === row.parent_id)?.name ?? null, row.slug]).sort(); };
    const at = (list: FixtureValue[], path: string) => list.find(row => row.display_name === path);
    const renames = (address: string) => imap.sent(address).filter(command => command.startsWith('RENAME')).length;
    const notes = () => count("SELECT COUNT(*) AS count FROM mail_engine_quarantine WHERE reason = 'folder_rename'", []);
    // The message the discovery's scan read in the folder (UID 5), then read, starred and snoozed.
    const item = async (accountId: string, path: string) => {
      const [[email]] = await pool.query<RowDataPacket[]>('SELECT id FROM emails WHERE mail_account_id = ? AND remote_folder = ? ORDER BY remote_uid LIMIT 1', [accountId, path]);
      await pool.execute("UPDATE emails SET is_read = TRUE, is_starred = TRUE, snoozed_until = '2030-01-01 00:00:00' WHERE id = ?", [email.id]);
      return email.id as string;
    };
    try {
      for (const [mode, objectId] of [['download', false], ['download', true], ['sync', false], ['sync', true]] as const) {
        await moves.test(`${mode} mode, ${objectId ? 'with' : 'without'} MAILBOXID: every message, its state, the slugs, a pin, a rule and an unsettled change stay; nothing is read again`, async () => {
          const address = `owner-move-${mode}-${objectId}@example.test`, accountId = await account(users.owner, address, { mode });
          // A parent and its subfolder with the same UIDVALIDITY, as a real server can give them.
          const server = imap.account(address, { INBOX: { uidvalidity: 1 }, Clients: { uidvalidity: 21, mailboxId: 'F-clients', uids: [5] },
            'Clients/Acme': { uidvalidity: 21, mailboxId: 'F-acme', uids: [5] } }, objectId);
          await discover(accountId);
          let list = await rows(accountId);
          const clients = at(list, 'Clients'), acme = at(list, 'Clients/Acme');
          const mail = [await item(accountId, 'Clients'), await item(accountId, 'Clients/Acme')];
          const [[mailbox]] = await pool.query<RowDataPacket[]>('SELECT id FROM mail_remote_mailboxes WHERE mail_account_id = ? AND remote_name = ?', [accountId, 'Clients/Acme']);
          await owner('PUT', `/settings/values/mail-accounts/${accountId}`, { values: { pinned_folders: [`folder:${clients.id}`] } });
          await owner('POST', '/mail/sender-rules', { match_type: 'domain', match_value: 'acme.example', target_folder: acme.slug, mail_account_id: accountId });
          const change = crypto.randomUUID();
          await pool.execute<ResultSetHeader>(`INSERT INTO mail_writebacks (id,user_id,mail_account_id,email_id,action,target_value,base_value,target_folder,remote_folder,remote_uid,remote_uidvalidity,state)
            VALUES (?,?,?,?,'move','Clients','Clients/Acme',?,'Clients/Acme',5,21,'queued')`, [change, users.owner, accountId, mail[1], clients.slug]);
          // A folder Customers that UniHub deleted earlier: its retired mailbox row holds the name.
          const retired = (await repository.withTransaction((cx: FixtureValue) => repository.ensureMailbox({ userId: users.owner, accountId, folderName: 'Customers', epoch: 9 }, cx), pool)).id;
          await pool.execute("UPDATE mail_remote_mailboxes SET state = 'missing' WHERE id = ?", [retired]);
          imap.commands.length = 0;

          await move(accountId, clients.slug, { name: 'Customers' });
          assert.equal(renames(address), 1);
          assert.deepEqual([...server.boxes.keys()].sort(), ['Customers', 'Customers/Acme', 'INBOX']);
          assert.deepEqual(await tree(accountId), [['Acme', 'Customers', acme.slug], ['Customers', null, clients.slug]], 'the subfolder came along; both keep their slugs');
          list = await rows(accountId);
          assert.deepEqual(at(list, 'Customers').pins, { [accountId]: 0 });
          assert.equal(at(list, 'Customers').moving, false);
          const [[moved]] = await pool.query<RowDataPacket[]>('SELECT id FROM mail_remote_mailboxes WHERE mail_account_id = ? AND remote_name = ?', [accountId, 'Customers/Acme']);
          assert.equal(moved.id, mailbox.id, 'the same mailbox row, so its occurrences and cursors follow');
          assert.match((await pool.query<RowDataPacket[]>('SELECT remote_name FROM mail_remote_mailboxes WHERE id = ?', [retired]))[0][0].remote_name, /\0renamed /);
          const [[writeback]] = await pool.query<RowDataPacket[]>('SELECT remote_folder, target_value, base_value FROM mail_writebacks WHERE id = ?', [change]);
          assert.deepEqual({ ...writeback }, { remote_folder: 'Customers/Acme', target_value: 'Customers', base_value: 'Customers/Acme' });

          await move(accountId, acme.slug, { parent_id: null });
          assert.deepEqual([...server.boxes.keys()].sort(), ['Acme', 'Customers', 'INBOX']);
          assert.deepEqual(await tree(accountId), [['Acme', null, acme.slug], ['Customers', null, clients.slug]]);
          assert.equal(await notes(), 0);

          await discover(accountId);
          assert.deepEqual(await tree(accountId), [['Acme', null, acme.slug], ['Customers', null, clients.slug]], 'no new folder');
          const [items] = await pool.query<RowDataPacket[]>('SELECT id, folder, remote_folder, source_folder, is_read, is_starred, snoozed_until FROM emails WHERE mail_account_id = ? ORDER BY remote_folder', [accountId]);
          assert.deepEqual(items.map(row => [row.id, row.folder, row.remote_folder, row.source_folder, row.is_read, row.is_starred, !!row.snoozed_until]),
            [[mail[1], acme.slug, 'Acme', 'Acme', 1, 1, true], [mail[0], clients.slug, 'Customers', 'Customers', 1, 1, true]], 'the same two messages, nothing read again');
          assert.equal(await count("SELECT COUNT(*) AS count FROM mail_sender_rules WHERE user_id = ? AND target_folder = ?", [users.owner, acme.slug]), 1);
        });
      }

      const address = 'owner-moves@example.test', accountId = await account(users.owner, address);
      const server = imap.account(address, { INBOX: { uidvalidity: 1 }, Projects: { uidvalidity: 31 }, 'Projects/Q1': { uidvalidity: 32 },
        Notes: { uidvalidity: 33 }, 'Lists/2026/News': { uidvalidity: 34 } });
      await discover(accountId);
      let list = await rows(accountId);
      const projects = at(list, 'Projects'), q1 = at(list, 'Projects/Q1'), notesFolder = at(list, 'Notes');

      await moves.test('every refusal is answered before anything is sent', async () => {
        imap.commands.length = 0;
        const refused = async (slug: string, body: unknown, status: number) => (await owner('PUT', `/mail/folders/${encodeURIComponent(slug)}`, body, status)).error;
        assert.equal(await refused('inbox', { parent_id: projects.id }, 400), 'System folders cannot be moved or renamed.');
        await pool.execute("UPDATE mail_folders SET special_use = 'junk' WHERE id = ?", [notesFolder.id]);
        assert.equal(await refused(notesFolder.slug, { name: 'Spam' }, 400), 'System folders cannot be moved or renamed.');
        await pool.execute('UPDATE mail_folders SET special_use = NULL WHERE id = ?', [notesFolder.id]);
        assert.match(await refused(projects.slug, { parent_id: q1.id }, 400), /into itself/);
        assert.match(await refused(projects.slug, { parent_id: projects.id }, 400), /into itself/);
        assert.equal(await refused(q1.slug, { name: 'notes', parent_id: null }, 409), 'A folder with this name exists there.');
        assert.equal(await refused(notesFolder.slug, { name: 'lists' }, 409), 'A folder with this name exists there.', 'also a level that holds only folders');
        assert.match(await refused(notesFolder.slug, { name: 'A/B' }, 400), /cannot contain "\/"/);
        assert.match(await refused(notesFolder.slug, { parent_id: at(await rows(ownerMail), 'Projects')?.id ?? 'path:elsewhere' }, 400), /not on this account/);
        assert.equal(await refused(at(list, 'Lists').id, { parent_id: null }, 400), 'Move its folders one by one.');
        assert.equal((await stranger('PUT', `/mail/folders/${projects.slug}`, { name: 'Mine' }, 404)).error, 'Folder not found');
        // A folder made in UniHub that no sync has read yet.
        const unread = crypto.randomUUID();
        await pool.execute("INSERT INTO mail_folders (id,user_id,slug,display_name,is_system,mail_account_id) VALUES (?,?,'never-read','Unread',FALSE,?)", [unread, users.owner, accountId]);
        await pool.execute("INSERT INTO mail_folder_remote_boxes (folder_id,mail_account_id,remote_name) VALUES (?,?,'Unread')", [unread, accountId]);
        assert.match(await refused('never-read', { name: 'Read' }, 409), /Sync the account, then try again/);
        const old = await folder(users.owner, 'old-move', 'Old Move', [[ownerOld, 8]]);
        assert.match(await refused('old-move', { name: 'Older' }, 409), /disconnected/);
        assert.equal(await folderExists(old.id), 1);
        // The server replaced Notes since UniHub read it: the job's own STATUS tells, and nothing is renamed.
        server.boxes.set('Notes', { uidvalidity: 99 });
        assert.equal((await move(accountId, notesFolder.slug, { name: 'Notebook' }, 409)).code, 'FOLDER_CHANGED');
        server.boxes.set('Notes', { uidvalidity: 33 });
        // The server says no: its reason, nothing changed.
        server.renameReply = () => 'NO [CANNOT] Shared folders cannot be renamed';
        assert.match((await move(accountId, notesFolder.slug, { name: 'Notebook' }, 502)).error, /did not rename the folder: .*Shared folders/);
        server.renameReply = undefined;
        assert.equal(renames(address), 1, 'only the RENAME the server refused');
        assert.ok(server.boxes.has('Notes'));
        assert.equal(at(await rows(accountId), 'Notes').slug, notesFolder.slug);
        assert.equal(await notes(), 0);
      });

      await moves.test('an answer that never comes: the server is asked again whether it renamed, never told again', async () => {
        imap.commands.length = 0;
        // Renamed, then the connection dropped: a new connection's listing shows it, and UniHub follows.
        server.renameReply = () => 'DROP';
        await move(accountId, notesFolder.slug, { name: 'Ideas' });
        assert.deepEqual(await tree(accountId).then(all => all.find((row: FixtureValue[]) => row[2] === notesFolder.slug)), ['Ideas', null, notesFolder.slug]);
        // Dropped without renaming: nothing changed.
        server.renameReply = () => 'LOST';
        assert.match((await move(accountId, notesFolder.slug, { name: 'Later' }, 502)).error, /did not rename the folder/);
        assert.ok(server.boxes.has('Ideas'));
        assert.equal(renames(address), 2);
        // Renamed, then the server cannot be reached: the note stays, the folder shows as moving, and no other move starts.
        server.renameReply = (_from, _to) => { server.refuseLogin = true; return 'DROP'; };
        assert.match((await move(accountId, notesFolder.slug, { name: 'Goals' }, 502)).error, /did not answer/);
        server.renameReply = undefined;
        assert.equal(at(await rows(accountId), 'Ideas').moving, true);
        assert.equal((await owner('PUT', `/mail/folders/${projects.slug}`, { name: 'Plans' }, 409)).error, 'A folder of this account is still being moved. Wait until it is done.');
        // The next discovery settles it from its own listing before it registers any folder.
        server.refuseLogin = false;
        await discover(accountId);
        list = await rows(accountId);
        assert.deepEqual([at(list, 'Goals')?.slug, at(list, 'Goals')?.moving, list.filter((row: FixtureValue) => row.display_name === 'Ideas' || row.slug === 'goals').length],
          [notesFolder.slug, false, 0]);
        assert.equal(renames(address), 3, 'each RENAME sent once');
        assert.equal(await notes(), 0);
      });

      await moves.test('a job run again after a lost lease sends nothing', async () => {
        imap.commands.length = 0;
        const answer = owner('PUT', `/mail/folders/${projects.slug}`, { name: 'Plans' }, 409);
        await queued(accountId);
        // The first run took the job and was lost before it sent anything; recovery gives it to a second run.
        const first = await engine.claimDueJob({ workerId: 'lost-worker', accountId, kinds: ['folder_rename'] }, pool);
        await pool.execute('UPDATE mail_engine_jobs SET lease_until = UTC_TIMESTAMP(), started_at = started_at - INTERVAL 40 SECOND WHERE id = ?', [first.id]);
        await pool.execute('UPDATE mail_engine_accounts SET lease_until = UTC_TIMESTAMP() WHERE mail_account_id = ?', [accountId]);
        await engine.recoverExpiredJobs(pool);
        await work(accountId, ['folder_rename']);
        assert.match((await answer).error, /waited too long/);
        assert.equal(renames(address), 0);
        assert.ok(server.boxes.has('Projects') && server.boxes.has('Projects/Q1'));
        assert.equal(await notes(), 0);
      });

      // What the body import stored for the messages of a box UniHub read: Message-ID, subject and size.
      const imported = (accountId: string, path: string, { mail = 'm', shift = 0, noId = false }: Box) => pool.execute(`UPDATE emails
        SET message_id = IF(?, NULL, CONCAT('<', ?, '-', remote_uid - ?, '@example.test>')), subject = CONCAT('Subject ', remote_uid - ?), raw_bytes = 1000 + remote_uid - ?
        WHERE mail_account_id = ? AND BINARY remote_folder = BINARY ?`, [noId, mail, shift, shift, shift, accountId, path]);
      const items = (accountId: string) => count('SELECT COUNT(*) AS count FROM emails WHERE mail_account_id = ?', [accountId]);
      // Another mail program renames on the server: the box keeps its UIDVALIDITY, UIDs, mail and MAILBOXID.
      const renameAt = (login: Login, from: string, to: string) => {
        for (const [name, box] of [...login.boxes]) if (name === from || name.startsWith(from + '/')) { login.boxes.delete(name); login.boxes.set(to + name.slice(from.length), box); }
      };
      for (const [mode, objectId] of [['download', false], ['download', true], ['sync', false], ['sync', true]] as const) {
        await moves.test(`${mode} mode, ${objectId ? 'with' : 'without'} MAILBOXID: a parent with its subfolder and a second folder renamed in another mail program are followed; nothing is read again`, async () => {
          const address = `owner-outside-${mode}-${objectId}@example.test`, accountId = await account(users.owner, address, { mode });
          // All three with one UIDVALIDITY, as a real server can give them: only their mail tells them apart.
          const server = imap.account(address, { INBOX: { uidvalidity: 1 },
            Clients: { uidvalidity: 21, mailboxId: 'F-clients', uids: [5, 6], mail: 'clients' },
            'Clients/Acme': { uidvalidity: 21, mailboxId: 'F-acme', uids: [5], mail: 'acme' },
            Plain: { uidvalidity: 21, mailboxId: 'F-plain', uids: [5], mail: 'plain' } }, objectId);
          await discover(accountId);
          for (const path of ['Clients', 'Clients/Acme', 'Plain']) await imported(accountId, path, server.boxes.get(path)!);
          const before = await rows(accountId), clients = at(before, 'Clients'), acme = at(before, 'Clients/Acme'), plain = at(before, 'Plain');
          const state = [await item(accountId, 'Clients'), await item(accountId, 'Clients/Acme'), await item(accountId, 'Plain')];
          await owner('PUT', `/settings/values/mail-accounts/${accountId}`, { values: { pinned_folders: [`folder:${acme.id}`] } });
          const mailboxes = (await pool.query<RowDataPacket[]>('SELECT id FROM mail_remote_mailboxes WHERE mail_account_id = ? ORDER BY id', [accountId]))[0].map(row => row.id);
          const stored = await items(accountId);

          renameAt(server, 'Clients', 'Customers');
          renameAt(server, 'Plain', 'Renamed');
          await discover(accountId);
          assert.deepEqual(await tree(accountId), [['Acme', 'Customers', acme.slug], ['Customers', null, clients.slug], ['Renamed', null, plain.slug]],
            'the same folders under the new names, nothing left behind');
          assert.deepEqual(at(await rows(accountId), 'Customers/Acme').pins, { [accountId]: 0 });
          assert.deepEqual((await pool.query<RowDataPacket[]>("SELECT id FROM mail_remote_mailboxes WHERE mail_account_id = ? AND state = 'active' ORDER BY id", [accountId]))[0].map(row => row.id), mailboxes,
            'the same mailbox rows, none retired');
          assert.equal(await items(accountId), stored, 'nothing read again');
          const [kept] = await pool.query<RowDataPacket[]>(`SELECT remote_folder, is_read, is_starred, snoozed_until FROM emails WHERE id IN (?, ?, ?) ORDER BY FIELD(id, ?, ?, ?)`, [...state, ...state]);
          assert.deepEqual(kept.map(row => [row.remote_folder, row.is_read, row.is_starred, !!row.snoozed_until]),
            [['Customers', 1, 1, true], ['Customers/Acme', 1, 1, true], ['Renamed', 1, 1, true]]);
        });
      }

      for (const mode of ['download', 'sync']) {
        await moves.test(`${mode} mode: without proof for the folder, its mail is followed message by message and the new folder takes the old one's place`, async () => {
          const address = `owner-outside-mail-${mode}@example.test`, accountId = await account(users.owner, address, { mode });
          const server = imap.account(address, { INBOX: { uidvalidity: 1, uids: [5], mail: 'inbox' }, Old: { uidvalidity: 41, uids: [5, 6], mail: 'old' },
            Bare: { uidvalidity: 45, uids: [5], mail: 'bare', noId: true } });
          await discover(accountId);
          for (const path of ['INBOX', 'Old', 'Bare']) await imported(accountId, path, server.boxes.get(path)!);
          const before = await rows(accountId), old = at(before, 'Old'), bare = at(before, 'Bare');
          const state = [await item(accountId, 'Old'), await item(accountId, 'Bare')];
          await owner('PUT', `/settings/values/mail-accounts/${accountId}`, { values: { pinned_folders: [`folder:${old.id}`] } });
          const stored = await items(accountId);
          // Another program rebuilt Old as New: the same UIDVALIDITY by chance, the messages under new UIDs. Bare (no Message-IDs)
          // moved to another UIDVALIDITY, and the message in INBOX was also copied to a new folder: a second copy, not a move.
          server.boxes.delete('Old'); server.boxes.set('New', { uidvalidity: 41, uids: [7, 8], mail: 'old', shift: 2 });
          server.boxes.delete('Bare'); server.boxes.set('Bare 2', { uidvalidity: 46, uids: [9], mail: 'bare', shift: 4, noId: true });
          server.boxes.set('Copies', { uidvalidity: 47, uids: [1], mail: 'inbox', shift: -4 });
          await discover(accountId);
          const after = await rows(accountId);
          assert.deepEqual([at(after, 'New')?.id, at(after, 'New')?.slug, at(after, 'Bare 2')?.slug], [old.id, old.slug, bare.slug], 'the new folders took the old ones\' place');
          assert.deepEqual(at(after, 'New').pins, { [accountId]: 0 });
          assert.ok(!at(after, 'Old') && !at(after, 'Bare'), 'no old folder left behind');
          assert.equal(await items(accountId), stored + 1, 'only the copy in Copies is new');
          const local = mode === 'download' ? 1 : 0;
          const [kept] = await pool.query<RowDataPacket[]>(`SELECT remote_folder, remote_uid, folder, is_read, is_starred, snoozed_until FROM emails WHERE id IN (?, ?) ORDER BY FIELD(id, ?, ?)`, [...state, ...state]);
          assert.deepEqual(kept.map(row => [row.remote_folder, Number(row.remote_uid), row.folder, row.is_read, row.is_starred, !!row.snoozed_until]),
            // Sync mode then shows the server's read and star (this server has none), as for any message.
            [['New', 7, old.slug, local, local, true], ['Bare 2', 9, bare.slug, local, local, true]]);
          assert.equal(await count("SELECT COUNT(*) AS count FROM emails WHERE mail_account_id = ? AND remote_folder = 'INBOX'", [accountId]), 1, 'the INBOX copy stays its own item');
        });
      }

      await moves.test('not followed without proof: a look-alike, two candidates, an empty folder', async () => {
        const address = 'owner-outside-doubt@example.test', accountId = await account(users.owner, address, { mode: 'download' });
        const server = imap.account(address, { INBOX: { uidvalidity: 1 }, Old: { uidvalidity: 41, uids: [5], mail: 'old' },
          Twin: { uidvalidity: 42, uids: [5], mail: 'twin' }, Empty: { uidvalidity: 43 } });
        await discover(accountId);
        for (const path of ['Old', 'Twin']) await imported(accountId, path, server.boxes.get(path)!);
        const before = await rows(accountId), stored = await items(accountId);
        // A different folder with the same UIDVALIDITY and UID; a folder copied and renamed both answering the same mail; an empty folder renamed.
        server.boxes.delete('Old'); server.boxes.set('New', { uidvalidity: 41, uids: [5], mail: 'other' });
        const twin = server.boxes.get('Twin')!; server.boxes.delete('Twin'); server.boxes.set('Twin A', twin); server.boxes.set('Twin B', { ...twin });
        renameAt(server, 'Empty', 'Vacant');
        await discover(accountId);
        const after = await rows(accountId);
        for (const name of ['New', 'Twin A', 'Twin B', 'Vacant']) assert.ok(!before.some((row: FixtureValue) => row.slug === at(after, name)?.slug), `${name} is a new folder`);
        assert.equal(await count("SELECT COUNT(*) AS count FROM mail_remote_mailboxes WHERE mail_account_id = ? AND state = 'missing'", [accountId]), 3, 'Old, Twin and Empty retired, as before');
        assert.equal(await items(accountId), stored + 3, 'their mail read as new, nothing lost');
      });

      await moves.test('no takeover in doubt: a new folder with part of the old one\'s mail and other mail, or mail of a folder retired earlier', async () => {
        const address = 'owner-outside-takeover@example.test', accountId = await account(users.owner, address, { mode: 'download' });
        const server = imap.account(address, { INBOX: { uidvalidity: 1 }, Old: { uidvalidity: 41, uids: [5, 6], mail: 'old' }, Past: { uidvalidity: 51, uids: [5], mail: 'past' } });
        await discover(accountId);
        for (const path of ['Old', 'Past']) await imported(accountId, path, server.boxes.get(path)!);
        // Past is deleted on the server, and a listing retires it.
        server.boxes.delete('Past');
        await discover(accountId);
        const before = await rows(accountId), old = at(before, 'Old'), past = at(before, 'Past'), stored = await items(accountId);
        // Old goes; New holds one of its two messages and one more. Past's message turns up in Later.
        server.boxes.delete('Old'); server.boxes.set('New', { uidvalidity: 61, uids: [7, 9], mail: 'old', shift: 2 });
        server.boxes.set('Later', { uidvalidity: 62, uids: [5], mail: 'past' });
        await discover(accountId);
        const after = await rows(accountId);
        assert.deepEqual([at(after, 'Old')?.id, at(after, 'Past')?.id], [old.id, past.id], 'the old folders keep their own place');
        assert.ok(![old.slug, past.slug].includes(at(after, 'New')?.slug) && ![old.slug, past.slug].includes(at(after, 'Later')?.slug), 'New and Later are new folders');
        assert.equal(await items(accountId), stored + 1, 'the matched mail followed; only the message that was never in Old is new');
      });
    } finally { hostPolicy.buildImapConnectionConfig = buildConfig; }
  });

  assert.deepEqual(imap.errors, []);
});
