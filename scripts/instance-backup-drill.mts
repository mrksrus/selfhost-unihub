// Release gate: an instance backup restores the whole installation
// (docs/DATA_RECOVERY.md "Instance backup").
//
//   node scripts/instance-backup-drill.mts --image unihub:ci   (CI, Docker)
//   node scripts/instance-backup-drill.mts --local             (npm --prefix api run build first; needs bubblewrap)
//
// The source is an installation as it starts by default: backups in
// /app/uploads/instance-backups, the key the server makes once the first run
// is over, the default scope (provider copies of Sync accounts left out).
// Three people (the administrator and a second person, each with the
// synthetic data of every recovery section from scripts/recovery-data.mts:
// a Download-and-delete, a Sync and a Download mail account, a local draft
// of the Sync account, a CalDAV account; and a second administrator), an
// installation policy, a sign-up setting, earlier instance backup runs and
// mail upgrade progress.
//  1. An administrator reveals the key, presses "Back up now" and downloads
//     the file through its ticket with the password.
//  2. The source is deleted with its database and storage.
//  3. In-app restore: a new installation with an ENCRYPTION_KEY and JWT
//     secret of its own; the file is put into its backup folder; its first
//     administrator sees the first run, a wrong key is refused, the restore
//     runs with the key, the process exits and the drill starts it again.
//  4. Compare: the installation (api/tests/helpers/instance-drill-state.cts,
//     scripts/instance-drill-compare.mts) and each person's data, with the
//     documented resets (docs/DATA_RECOVERY.md#after-an-instance-restore),
//     and minus exactly the provider copies the scope leaves out: the Sync
//     account's draft and all Download mail are there with their files;
//     no foreign-key orphan; stored passwords read under the new key.
//  5. Mail comes back: the administrator reconnects the accounts and confirms
//     the Sync policy; the provider's messages arrive once with their
//     originals, the draft is still one draft, every restored password signs
//     in, the calendar syncs, and no destructive IMAP command is sent.
//  6. By command: the same file into a second empty installation (new keys
//     too) with instance-restore.js: a wrong key and --verify-only first, a
//     second restore refused; compared as in 4.
// CI runs it once more on MariaDB 11.8 (step 7).
// Optional: UNIHUB_INSTANCE_DRILL_EVIDENCE=<file> writes a JSON summary.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPeerCertificates, installationFactory, Session, type Installation } from './fresh-installations.mts';
import { helper, inspect, providerAccounts, providerSecrets, publicView, seedProviders, seedSource, sha256, sleep, type Inspection, type PublicView, type Row } from './recovery-data.mts';
import { installationProblems, type InstallationReport } from './instance-drill-compare.mts';
import { backUpNow, drillSchedule, restoreHere, waitForQuietSchedule } from './instance-drill-schedule.mts';
import { startProviders, type Providers } from './test-providers.mts';

// The default backup folder is /app/uploads itself: only a private /app/uploads (container or sandbox) will do.
const factory = installationFactory(process.argv.slice(2));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'unihub-instance-drill-'));
const certificates = createPeerCertificates(work);
const secrets = providerSecrets();
const evidence: Record<string, unknown> = { check: 'instance-backup-drill', kind: factory.describe, started_at: new Date().toISOString() };
const keyFile = path.join(work, 'instance.key'), wrongKeyFile = path.join(work, 'wrong.key');
const wrongKey = crypto.randomBytes(32).toString('base64');
fs.writeFileSync(wrongKeyFile, `${wrongKey}\n`, { mode: 0o644 });
const randomPassword = () => `drill-${crypto.randomBytes(9).toString('hex')}`;

interface InstallationState {
  users: { id: string; email: string; role: string; is_active: number; row: string }[];
  mailAccounts: { id: string; user_id: string; email_address: string; is_active: number; delete_emails_on_server: number; server_delete_enabled_at: string | null;
    server_delete_grace_until: string | null; sync_policy_confirmed_at: string | null; kept: string }[];
  installation: InstallationReport; policies: Row[]; resets: Record<string, number>;
}
const state = (installation: Installation, mode = 'report', extra: Record<string, string> = {}) =>
  JSON.parse(installation.exec(helper('instance-drill-state.cts'), { DRILL_MODE: mode, ...extra })) as InstallationState;
const originals = (installation: Installation, email: string) => JSON.parse(installation.exec(helper('upgrade-mail-raw.cts'), { RAW_USER_EMAIL: email })) as Record<string, { stored: string | null }>;
interface Person { email: string; password: string; id: string; session: Session; view: PublicView; server: Inspection; originals: Record<string, unknown> }

/** What a default backup brings back of a person's view: everything but the provider copies it leaves out. */
function withoutLeftOut(view: PublicView, leftOut: Inspection['leftOut']): PublicView {
  const emails = [...view.emails];
  for (const message of leftOut) {
    const at = emails.findIndex(email => email.account === message.account && email.message_id === message.message_id && email.folder === message.folder);
    assert.ok(at >= 0, `The left-out message ${JSON.stringify(message)} is in the source's view`);
    emails.splice(at, 1);
  }
  return { ...view, emails, ids: { ...view.ids, emails: emails.length } };
}
const scopedTables = (server: Inspection) => Object.fromEntries(Object.entries(server.tables).map(([table, count]) => [table, count - (server.mirror[table] ?? 0)]));

const installations: Installation[] = [];
let providers: Providers | null = null;
let failed = true;
try {
  const peerHost = factory.describe.startsWith('container') ? '0.0.0.0' : '127.0.0.1';
  // Down while the source runs: its accounts are active, and nothing may change their data between the backup and the comparison.
  providers = await startProviders({ work, certificates, host: peerHost, ...providerAccounts(secrets) });
  providers.outage(true);
  const admin = { email: 'drill-admin@example.test', password: randomPassword() };
  // The daily run's time is half a day away; the catch-up run for its slot is awaited below.
  const schedule = drillSchedule(new Date());
  evidence.schedule = { time_utc: schedule.time, slot: schedule.slot.toISOString(), next: schedule.next.toISOString() };
  console.log(`Starting the source installation (${factory.describe}) with the default backup settings, daily at ${schedule.time} UTC`);
  const source = await factory.start({ name: 'drill-source', adminEmail: admin.email, adminPassword: admin.password, caFile: certificates.ca, instanceBackupTime: schedule.time });
  installations.push(source);
  const owner = new Session(source.url);
  const ownerId = (await owner.signIn(admin.email, admin.password)).user.id;
  const seeded = await seedSource(source, owner, ownerId, secrets, providers);
  // The rest of the installation: sign-ups open (a system setting), a second
  // person with data of every section and mail accounts, a second
  // administrator, and an installation policy.
  await owner.json('PUT', '/api/admin/settings/signup-mode', { signup_mode: 'open' });
  const signUp = async (email: string, full_name: string) => {
    const password = randomPassword();
    await new Session(source.url).json('POST', '/api/auth/signup', { email, password, full_name }, { expected: [200, 201] });
    const session = new Session(source.url);
    return { email, password, session, id: (await session.signIn(email, password)).user.id };
  };
  const second = await signUp('drill-person@example.test', 'Drill Person');
  await seedSource(source, second.session, second.id, secrets, providers);
  const secondAdmin = await signUp('drill-second-admin@example.test', 'Drill Second Admin');
  await owner.json('PUT', `/api/admin/users/${secondAdmin.id}/role`, { role: 'admin', current_password: admin.password });
  await secondAdmin.session.json('POST', '/api/contacts', { name: { given: 'Admin', family: 'Contact' }, emails: ['admin.contact@example.test'] });
  state(source, 'seed', { DRILL_ADMIN_ID: ownerId });
  const refused = async (session: Session) => !(await session.json<{ allowed: boolean }>('GET', '/api/export')).allowed;
  assert.equal(await refused(second.session), true, 'The installation policy applies on the source');

  // Nothing configured: the first run is over (a second person), so the schedule's next tick makes the key and backups are on, in the default folder and scope.
  let settings = await owner.json<Row>('GET', '/api/admin/instance-backup');
  for (const deadline = Date.now() + 180000; !settings.key_source && Date.now() < deadline; settings = await owner.json<Row>('GET', '/api/admin/instance-backup')) await sleep(2000);
  assert.deepEqual({ enabled: settings.enabled, destination_source: settings.destination_source, destination_problem: settings.destination_problem, key_source: settings.key_source,
    key_shown: settings.key_shown, include_synced_mail: settings.include_synced_mail, scheduled: settings.scheduled, first_run: settings.first_run },
  { enabled: true, destination_source: 'default', destination_problem: null, key_source: 'generated', key_shown: false, include_synced_mail: false, scheduled: true, first_run: false },
  `The instance backup is on by default: ${JSON.stringify(settings)}`);
  // 1. The key, as an administrator reveals it once.
  const revealed = await owner.json<{ key: string; key_fingerprint: string }>('POST', '/api/admin/instance-backup/key/reveal', { current_password: admin.password });
  await owner.send('POST', '/api/admin/instance-backup/key/reveal', { current_password: admin.password }, { expected: 409 });
  fs.writeFileSync(keyFile, `${revealed.key}\n`, { mode: 0o644 });

  // The schedule's catch-up run for the current slot finishes before anything is compared; then no run starts until the next slot.
  await waitForQuietSchedule(owner, schedule.slot, { timeoutMs: 600000, pollMs: 2000 });

  const people: Person[] = [];
  for (const person of [{ email: admin.email, password: admin.password, id: ownerId, session: owner }, second, secondAdmin]) {
    // The view first: reading the folders makes a person's default ones.
    const view = await publicView(person.session);
    const server = inspect(source, person.id, secrets);
    assert.deepEqual(server.problems, [], `${person.email}: source data must be consistent before the backup`);
    people.push({ ...person, view, server, originals: originals(source, person.email) });
  }
  assert.ok(people.every(person => person.server.sessions > 0), 'Everyone is signed in on the source');
  for (const person of people.slice(0, 2)) {
    const accounts = new Set(person.server.leftOut.map(message => message.account));
    assert.ok(person.server.leftOut.length === seeded.providerMail.length && accounts.size === 1 && accounts.has('fresh-mail-1@example.test'),
      `${person.email}: the default scope leaves out exactly the Sync account's provider copies: ${JSON.stringify(person.server.leftOut)}`);
  }
  assert.ok(Object.keys(people[1].originals).length >= 6, 'The second person has mail with originals');

  // Back up now, as an administrator, and download the file through its ticket.
  const { run, fingerprint } = await backUpNow(owner);
  const file = String(run.file_name);
  assert.match(file, /^unihub-instance-.+\.uhib$/, `Backup file name: ${file}`);
  assert.equal(fingerprint, revealed.key_fingerprint, 'The backup is made with the revealed key');
  // As the backup left it, before the download writes its security entry: the providers are down and nobody else signs in.
  for (const person of people) assert.deepEqual(inspect(source, person.id, secrets).tables, person.server.tables, `${person.email}: the source did not change during the backup`);
  const sourceState = state(source);
  await owner.send('POST', '/api/files/tickets', { kind: 'instance-backup', id: run.id }, { expected: 400 });
  const ticket = await owner.json<{ url: string; size: number }>('POST', `/api/admin/instance-backup/runs/${run.id}/download`, { current_password: admin.password });
  const bytes = await new Session(source.url).bytes(ticket.url);
  assert.equal(bytes.length, ticket.size, 'The whole file downloads');
  const ranged = await new Session(source.url).bytes(ticket.url, { expected: 206, headers: { Range: 'bytes=1024-2047' } });
  assert.ok(ranged.equals(bytes.subarray(1024, 2048)), 'A download resumes with a range');
  const copied = path.join(work, 'off-site', file);
  fs.mkdirSync(path.dirname(copied), { recursive: true });
  fs.writeFileSync(copied, bytes);
  for (const secret of [...secrets.mail, secrets.calendar, admin.password, revealed.key, source.keys.ENCRYPTION_KEY, source.keys.BACKUP_MASTER_KEY, source.keys.JWT_SECRET]) {
    assert.equal(bytes.includes(Buffer.from(secret)), false, 'The instance backup holds no password or key in plain text');
  }
  evidence.backup = { file, bytes: bytes.length, sha256: sha256(bytes), key_fingerprint: fingerprint, app_version: run.app_version, scope: 'default' };
  const keys = source.keys;
  assert.ok(Date.now() < schedule.next.getTime() - 3600 * 1000, 'The snapshot is taken well before the next scheduled run');
  assert.equal(sourceState.users.length, 3);
  assert.ok(sourceState.resets.sessions > 0 && sourceState.resets.runnableWritebacks > 0 && sourceState.resets.invites > 0, `The source has sessions, setup links and provider work to reset: ${JSON.stringify(sourceState.resets)}`);
  assert.ok(sourceState.policies.some(policy => policy.setting_key === 'policy.data.export' && policy.setting_value === 'forbidden'), 'The seeded policy was there to compare');
  // Read through the driver as the comparison reads it, a BIGINT past 2^53 keeps its last digit.
  const progress = (report: InstallationState) => report.installation.mail_engine_migration_progress?.rows.find(row => row.key === 'emails')?.plain.processed;
  assert.equal(progress(sourceState), '9007199254740993', 'The seeded mail upgrade progress reads with every digit');
  assert.ok(sourceState.mailAccounts.some(account => account.is_active === 1 && account.delete_emails_on_server === 1), 'The source had an active account deleting at its provider');

  // 2. The source goes with its database and storage.
  await source.destroy();
  installations.splice(installations.indexOf(source), 1);
  console.log(`Backed up and downloaded ${bytes.length} bytes; the source installation, its database and storage are deleted.`);

  /** 4. A restored installation against the source: the whole installation, and each person's data minus the left-out provider copies. */
  async function compareRestored(target: Installation, restore: { from: Date; to: Date }, inFolder: boolean) {
    assert.notEqual(target.keys.ENCRYPTION_KEY, keys.ENCRYPTION_KEY);
    assert.notEqual(target.keys.JWT_SECRET, keys.JWT_SECRET);
    const targetState = state(target);
    assert.deepEqual(targetState.users, sourceState.users, 'Every person comes back with their account as it was (role, password, two-step sign-in)');
    assert.deepEqual(installationProblems(sourceState.installation, targetState.installation, { backupFile: file, inFolder, restore }), [],
      'What belongs to the installation (activity log, settings, policies, push identity, backup runs, upgrade history, organisation, chat) comes back, with only the documented changes');
    assert.deepEqual(targetState.resets, { sessions: 0, devices: 0, chatDevices: 0, invites: 0, fileTickets: 0, signInChallenges: 0, leases: 0, runnableEngineJobs: 0, runnableWritebacks: 0,
      calendarMoves: 0, scheduledSends: 0, providerDeletions: 0 }, 'Nothing of the old installation\'s running life or provider work is left');
    assert.deepEqual(targetState.mailAccounts.map(({ kept, id, user_id, email_address }) => ({ kept, id, user_id, email_address })),
      sourceState.mailAccounts.map(({ kept, id, user_id, email_address }) => ({ kept, id, user_id, email_address })), 'Every mail account comes back as it was, but for the resets');
    assert.ok(targetState.mailAccounts.every(account => account.is_active === 0 && account.delete_emails_on_server === 0 && !account.server_delete_enabled_at
      && !account.server_delete_grace_until && !account.sync_policy_confirmed_at), 'Mail accounts are paused, with provider deletion off, until each person reconnects');
    const stored: Inspection['credentials']['mail'] = [];
    for (const person of people) {
      const server = inspect(target, person.id, secrets);
      assert.equal(server.sessions, 0, `${person.email}: no session of the old installation is restored`);
      assert.deepEqual(server.problems, [], `${person.email}: restored files and references (no foreign-key orphan)`);
      assert.deepEqual(server.leftOut, [], `${person.email}: no provider copy of a Sync account is in the restore`);
      assert.deepEqual(server.tables, scopedTables(person.server), `${person.email}: every table holds the source's rows but the left-out provider copies`);
      assert.deepEqual(server.files.map(file => `${file.kind}:${file.sha256}:${file.size}`).sort(),
        person.server.files.filter(file => !file.mirror).map(file => `${file.kind}:${file.sha256}:${file.size}`).sort(), `${person.email}: every kept file has its bytes; the provider copies' files are not there`);
      if (target.kind === 'container') assert.ok(server.files.every(file => file.uid === 10001) && server.uploadsOwner === 10001, 'Restored files belong to the API user');
      // The same ciphertexts, readable through the restored key ring; paused with deletion off as documented.
      assert.deepEqual(server.credentials, { ...person.server.credentials,
        mail: person.server.credentials.mail.map(account => ({ ...account, is_active: 0, delete_emails_on_server: 0 })) }, `${person.email}: stored passwords`);
      assert.ok(server.writebacks.every(row => row.status !== 'pending' && !row.is_current), `${person.email}: no accepted provider change can run`);
      const leftOut = new Set(person.server.leftOut.map(message => message.id));
      assert.deepEqual(originals(target, person.email), Object.fromEntries(Object.entries(person.originals).filter(([id]) => !leftOut.has(id))),
        `${person.email}: every kept original message comes back byte for byte`);
      stored.push(...server.credentials.mail);
    }
    assert.ok(stored.length >= 6 && stored.every(account => account.matches), 'Every stored mail password reads under the new ENCRYPTION_KEY');
    await new Session(target.url).send('POST', '/api/auth/signin', { email: admin.email, password: 'not-the-password' }, { expected: [400, 401] });
    const sessions = new Map<string, Session>();
    for (const person of people) {
      const session = new Session(target.url);
      const signedIn = await session.signIn(person.email, person.password);
      assert.equal(signedIn.user.id, person.id, `${person.email} signs in again as the same person`);
      assert.deepEqual(await publicView(session), withoutLeftOut(person.view, person.server.leftOut), `${person.email} sees the source's data under the same ids, but the Sync account's provider copies`);
      if (person === people[1]) assert.equal(await refused(session), true, 'The installation policy still applies');
      if (person === people[2]) await session.json('GET', '/api/admin/instance-backup');
      sessions.set(person.email, session);
    }
    return { targetState, sessions };
  }

  // 3. In-app restore through the first run of a new installation with keys of its own.
  const restorer = { email: 'drill-restorer@example.test', password: randomPassword() };
  // The source's daily time: the restored runs cover its slot, so no catch-up run starts during the comparison.
  const inApp = await factory.start({ name: 'drill-in-app', adminEmail: restorer.email, adminPassword: restorer.password, caFile: certificates.ca, instanceBackupTime: schedule.time });
  installations.push(inApp);
  inApp.placeInstanceBackup(copied);
  const firstOwner = new Session(inApp.url);
  await firstOwner.signIn(restorer.email, restorer.password);
  assert.equal((await firstOwner.json<{ first_run?: boolean }>('GET', '/api/start')).first_run, true, 'The new installation\'s owner sees the first run');
  const offered = await firstOwner.json<{ candidates: Row[]; state: string }>('GET', '/api/admin/instance-backup/restore');
  assert.ok(offered.candidates.some(candidate => candidate.file_name === file && candidate.restorable === true && candidate.key_fingerprint === fingerprint),
    `The backup is offered for the restore: ${JSON.stringify(offered)}`);
  await restoreHere(firstOwner, { file_name: file, key: wrongKey, current_password: restorer.password }, 400);
  const inAppWindow = { from: new Date() };
  await restoreHere(firstOwner, { file_name: file, key: revealed.key, current_password: restorer.password }, 202);
  // The file is checked while the server runs, then restored; the process ends for its restart.
  for (const deadline = Date.now() + 900000; !(await inApp.exited(2));) {
    if (Date.now() > deadline) throw new Error('The in-app restore did not end within 15 minutes');
    const response = await firstOwner.send('GET', '/api/admin/instance-backup/restore', undefined, { expected: [200, 503] }).catch(() => null);
    const status = response?.status === 200 ? await response.json() as { state: string; error: string | null } : null;
    if (status?.state === 'failed') throw new Error(`The in-app restore failed its check: ${status.error}`);
  }
  await inApp.start();
  const inAppRestore = { ...inAppWindow, to: new Date() };
  const { targetState, sessions } = await compareRestored(inApp, inAppRestore, true);
  await new Session(inApp.url).send('POST', '/api/auth/signin', { email: restorer.email, password: restorer.password }, { expected: [400, 401] });
  const user = sessions.get(admin.email)!;
  // The server loads the key once it runs its background work, a little after it answers.
  let after = await user.json<Row>('GET', '/api/admin/instance-backup');
  for (const deadline = Date.now() + 180000; !after.key_source && Date.now() < deadline; after = await user.json<Row>('GET', '/api/admin/instance-backup')) await sleep(2000);
  assert.deepEqual({ last_restore: { ok: (after.last_restore as Row | null)?.ok, file: (after.last_restore as Row | null)?.file }, key_fingerprint: after.key_fingerprint, key_source: after.key_source, first_run: after.first_run },
    { last_restore: { ok: true, file }, key_fingerprint: fingerprint, key_source: 'generated', first_run: false }, `The restored installation keeps the source's key and reports the restore: ${JSON.stringify(after)}`);
  console.log('The in-app restore matches the source; reconnecting the mail.');

  // 5. Mail comes back from the providers, which hold what the source's providers held.
  const restoredView = await publicView(user);
  await seedProviders(providers, seeded, secrets);
  providers.outage(false);
  const accounts = (await user.json<{ accounts: Row[] }>('GET', '/api/mail/accounts')).accounts;
  const syncAccount = accounts.find(account => account.sync_mode === 'sync')!;
  // Paused by the restore: the owner reconnects each, which signs in with the stored password, and confirms the Sync policy.
  for (const account of accounts) await user.json('PUT', `/api/mail/accounts/${account.id}`, { is_active: true });
  await user.json('POST', `/api/mail/accounts/${syncAccount.id}/confirm-sync-policy`, { confirm_address: syncAccount.email_address });
  const signedInto = () => new Set(providers!.log.logins.filter(login => login.ok).map(login => login.user));
  for (let waited = 0; accounts.some(account => !signedInto().has(String(account.email_address))) && waited < 60; waited++) await sleep(1000);
  assert.deepEqual([...signedInto()].sort(), accounts.map(account => String(account.email_address)).sort(), 'Every restored mail password signs in');
  const providerOriginals = seeded.providerMail.map(message => sha256(Buffer.from(message.raw, 'base64')));
  const providerIds = new Set(seeded.providerMail.map(message => /^Message-ID: (.+?)\r?$/im.exec(Buffer.from(message.raw, 'base64').toString())![1]));
  const onceEach = () => { const stored = Object.values(originals(inApp, admin.email)).map(entry => entry.stored); return providerOriginals.every(hash => stored.filter(item => item === hash).length === 1); };
  for (let attempt = 0, deadline = Date.now() + 240000; !onceEach(); attempt++) {
    if (Date.now() > deadline) throw new Error(`The Sync account's mail did not come back once each within four minutes: ${JSON.stringify(originals(inApp, admin.email))}`);
    if (attempt % 20 === 0) await user.json('POST', '/api/mail/sync', { account_id: syncAccount.id }, { expected: [200, 202, 409] });
    await sleep(1500);
  }
  const resynced = await publicView(user);
  const fromProvider = (email: Row) => email.account === syncAccount.email_address && providerIds.has(String(email.message_id));
  assert.equal(resynced.emails.filter(fromProvider).length, providerOriginals.length, `The provider's messages are there once each: ${JSON.stringify(resynced.emails.filter(fromProvider))}`);
  assert.deepEqual(resynced.emails.filter(email => !fromProvider(email)), restoredView.emails, 'Reconnecting changes no restored message; the Sync account\'s draft is still one draft');
  assert.equal(resynced.emails.filter(email => email.account === syncAccount.email_address && email.folder === 'drafts').length, 1, 'One draft');
  assert.equal(providers.log.logins.filter(login => !login.ok).length, 0, 'No wrong password was sent');
  const calendarAccount = (await user.json<{ accounts: Row[] }>('GET', '/api/calendar/accounts')).accounts.find(account => account.provider === 'caldav')!;
  const calendarSync = await user.json<{ result: Row }>('POST', `/api/calendar/accounts/${calendarAccount.id}/sync`, {});
  assert.equal(calendarSync.result.ok, true, `The restored calendar account syncs: ${JSON.stringify(calendarSync.result)}`);
  assert.equal(providers.log.dav.filter(request => !request.ok && request.method !== 'OPTIONS').length, 0, 'No wrong calendar password was sent');
  assert.deepEqual(providers.log.destructive, [], 'No destructive IMAP command was sent after the restore');

  // 6. The restore command into a second new installation, with keys of its own too.
  const byCommand = await factory.start({ name: 'drill-command', adminEmail: 'drill-unused@example.test', adminPassword: randomPassword(), caFile: certificates.ca,
    instanceBackupTime: schedule.time, deferStart: true });
  installations.push(byCommand);
  const wrong = byCommand.instanceRestore({ file: copied, keyFile: wrongKeyFile });
  assert.equal(wrong.status, 1, `A wrong key is refused:\n${wrong.output}`);
  assert.match(wrong.output, /Instance restore refused/);
  const verified = byCommand.instanceRestore({ file: copied, keyFile, verifyOnly: true });
  assert.equal(verified.status, 0, `--verify-only checks the file:\n${verified.output}`);
  const commandWindow = { from: new Date() };
  const restored = byCommand.instanceRestore({ file: copied, keyFile });
  const commandRestore = { ...commandWindow, to: new Date() };
  assert.equal(restored.status, 0, `The restore succeeds:\n${restored.output}`);
  console.log(restored.output.trim());
  const again = byCommand.instanceRestore({ file: copied, keyFile });
  assert.equal(again.status, 1, `A second restore into the now full installation is refused:\n${again.output}`);
  await byCommand.start();
  await compareRestored(byCommand, commandRestore, false);

  evidence.restored = { people: people.length, paths: ['in-app', 'command'], installation_rows: Object.fromEntries(Object.entries(targetState.installation).map(([table, { rows }]) => [table, rows.length])),
    mail_accounts: targetState.mailAccounts.length, recovery_rows: people.map(person => Object.values(scopedTables(person.server)).reduce((sum, count) => sum + count, 0)),
    left_out: people.map(person => person.server.leftOut.length), files: people.map(person => person.server.files.filter(file => !file.mirror).length),
    resets_on_source: sourceState.resets, logins: [...signedInto()].length, resynced: providerOriginals.length, imap_commands: [...new Set(providers.log.commands)],
    output: restored.output.trim().split('\n').slice(-3) };
  failed = false;
  console.log('Instance backup drill passed: a default backup restored in the app and by command into new installations with keys of their own, and the mail came back.');
} finally {
  if (failed && providers) console.error('Provider log:', JSON.stringify(providers.log, null, 1));
  await providers?.close().catch(error => console.error(error));
  if (failed) for (const installation of installations) console.error(`--- ${installation.name} log ---\n${installation.logs()}`);
  for (const installation of installations) await installation.destroy().catch(error => console.error(error));
  fs.rmSync(work, { recursive: true, force: true });
  evidence.result = failed ? 'failed' : 'passed';
  evidence.finished_at = new Date().toISOString();
  if (process.env.UNIHUB_INSTANCE_DRILL_EVIDENCE) fs.writeFileSync(process.env.UNIHUB_INSTANCE_DRILL_EVIDENCE, JSON.stringify(evidence, null, 2) + '\n');
}
