// Release gate: an installation of an earlier release upgrades to the
// candidate with its data.
//
//   node scripts/upgrade-check.mts --previous <k> --image <candidate> [--evidence <file>]
//   node scripts/upgrade-check.mts --from <version> --image <candidate> [--evidence <file>]
//   node scripts/upgrade-check.mts --list-previous <count>
//
// --previous k takes the k-th newest published release up to the candidate's
// version (package.json): previousReleases() in scripts/published-image.mts.
// The release's image is pulled by its version tag from the registry. Needs
// Docker, the test providers of scripts/test-providers.mts, and port 465 for
// their SMTP (the API uses implicit TLS for SMTP only there).
//
//  1. The earlier release starts as in production with its own MariaDB,
//     storage and keys, and the instance backup set up as releases before
//     0.42 needed it (INSTANCE_BACKUP_DIR and a key file, from 0.28.0), and
//     gets synthetic data through its API: contacts with
//     a photo, local tasks with done state and subtasks (one moved to another
//     list, from 0.27.0), a recording, a Sync and a Download mail account and a
//     CalDAV account at the test providers, and UniHub's state on the synced
//     event. It makes a personal backup (its job row and file; before 0.42.0,
//     which removed them) and an instance backup, which is copied off.
//  2. The app stops; the database and the storage are copied with the
//     database stopped (a snapshot, kept until the end for diagnosis).
//  3. The candidate starts on the same database, storage, keys and settings:
//     every upgrade step runs, the data inventory check passes, the session
//     from before the upgrade still works on a device of its own with its push
//     channel (0.29), and everything the person saw reads
//     the same. Writes work: a contact, an event, a task with a subtask, a
//     recording, and a message sent through the Sync account that arrives at
//     the provider and in the Download account.
//  4. The personal backup's file is still there and recorded; the
//     administrator's "Remove old personal backups" removes it and no other
//     file. An export completes, opens in 7-Zip and holds no stored password.
//     The upgrade leaves no security finding and no notice for the administrator.
//  5. The earlier release's instance backup restores into a new candidate
//     installation (its ENCRYPTION_KEY, as a backup without keys needs)
//     through the first run; everything reads as before, and the restored
//     passwords sign in to the providers again.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPeerCertificates, PEER_HOST, repo, Session, startContainerInstallation, type Installation } from './fresh-installations.mts';
import { backUpNow, restoreHere } from './instance-drill-schedule.mts';
import { compareVersions, IMAGE_REPOSITORY, isPublished, previousReleases } from './published-image.mts';
import { helper, openExport, png, sevenZip, sleep, uploadRecording, waitForJob, wav, type Row } from './recovery-data.mts';
import { icsEvent, startProviders, type ProviderAccount, type Providers } from './test-providers.mts';
import { assertSeededMail, coreView as readView, seedMessage, seededMailProblems, type RawEntry } from './upgrade-view.mts';

const argument = (name: string) => { const index = process.argv.indexOf(name); return index >= 0 ? process.argv[index + 1] : undefined; };
const candidateVersion = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')).version as string;

function releaseTags() {
  const result = spawnSync('git', ['ls-remote', '--tags', '--refs', 'origin', 'refs/tags/v*'], { cwd: repo, encoding: 'utf8', timeout: 60000 });
  if (result.status !== 0) throw new Error(`Listing the release tags failed: ${result.stderr}`);
  return result.stdout.split('\n').map(line => line.split('refs/tags/')[1]).filter((tag): tag is string => !!tag);
}
const releasesUpToCandidate = (count: number) => previousReleases(candidateVersion, releaseTags(), count, version => isPublished(version));

if (argument('--list-previous')) {
  console.log((await releasesUpToCandidate(Number(argument('--list-previous')))).join(' '));
  process.exit(0);
}
const candidateImage = argument('--image');
if (!candidateImage) throw new Error('usage: --previous <k> | --from <version>, and --image <candidate image>');
let from = argument('--from');
if (!from) {
  const k = Number(argument('--previous'));
  if (!Number.isInteger(k) || k < 1) throw new Error('--previous needs 1, 2, 3, ...');
  const releases = await releasesUpToCandidate(k);
  if (releases.length < k) throw new Error(`Only ${releases.length} published releases up to ${candidateVersion}: ${releases.join(', ')}`);
  from = releases[k - 1];
}
const oldImage = `${IMAGE_REPOSITORY}:${from}`;
const atLeast = (version: string) => compareVersions(from!, version) >= 0;

const work = fs.mkdtempSync(path.join(os.tmpdir(), `unihub-upgrade-${from}-`));
const certificates = createPeerCertificates(work);
const evidence: Record<string, unknown> & { steps: { step: string; seconds: number; result: string }[] } = {
  check: 'upgrade', from, candidate: { version: candidateVersion, image: candidateImage }, started_at: new Date().toISOString(), steps: [],
};
async function step<T>(name: string, run: () => Promise<T>): Promise<T> {
  const started = Date.now();
  console.log(`· ${name}`);
  try {
    const value = await run();
    evidence.steps.push({ step: name, seconds: Math.round((Date.now() - started) / 1000), result: 'passed' });
    return value;
  } catch (error) {
    evidence.steps.push({ step: name, seconds: Math.round((Date.now() - started) / 1000), result: `failed: ${(error as Error).message.split('\n')[0].slice(0, 300)}` });
    throw error;
  }
}
const imageId = (image: string) => spawnSync('docker', ['image', 'inspect', '--format', '{{.Id}}', image], { encoding: 'utf8' }).stdout.trim();
const repoDigest = (image: string) => spawnSync('docker', ['image', 'inspect', '--format', '{{join .RepoDigests " "}}', image], { encoding: 'utf8' }).stdout.trim();

const random = (prefix: string) => `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
// The instance backup's key as an administrator of a release before 0.42 made it: 48 random bytes.
const instanceKey = crypto.randomBytes(48).toString('base64');
const instanceKeyFile = path.join(work, 'instance.key');
fs.writeFileSync(instanceKeyFile, `${instanceKey}\n`, { mode: 0o644 });
// Every file of the installation's storage, and the old personal backup files it records (after the upgrade).
const STORAGE_SCRIPT = `const fs = require('node:fs'), path = require('node:path');
const mysql = require(require.resolve('mysql2/promise', { paths: [process.env.UNIHUB_API_ROOT] }));
(async () => {
  const files = fs.readdirSync('/app/uploads', { recursive: true }).map(name => path.join('/app/uploads', name)).filter(file => fs.lstatSync(file).isFile());
  const db = await mysql.createConnection({ host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT), database: process.env.MYSQL_DATABASE,
    user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD });
  try { const [rows] = await db.query('SELECT path FROM legacy_personal_backups'); console.log(JSON.stringify({ files, recorded: rows.map(row => row.path) })); }
  finally { await db.end(); }
})().catch(error => { console.error(error.stack || error.message); process.exit(1); });`;
const mail = { sync: { user: 'upgrade-sync@example.test', password: random('imap') }, download: { user: 'upgrade-download@example.test', password: random('imap') } };
const dav: ProviderAccount = { user: 'upgrade-dav', password: random('dav') };
const SYNCED_CALENDAR = 'Team calendar';
// Inside the CalDAV sync window of every release (a year back, two years
// ahead): a later date never reaches the installations.
const eventStart = new Date(Date.now() + 30 * 86400000); eventStart.setUTCHours(9, 0, 0, 0);
const providerEvent = { uid: 'upgrade-team-event@example.test', title: 'Team review', start: eventStart.toISOString(), end: new Date(eventStart.getTime() + 3600000).toISOString(),
  description: 'Synthetic agenda', location: 'Room 1', attendees: [{ email: 'colleague@example.test', name: 'Colleague', status: 'ACCEPTED' as const }] };
// MIME mail with an attachment at the providers, by the folder it lands in.
const seeds = {
  sync: [
    { mailbox: 'INBOX', seed: seedMessage({ account: mail.sync.user, folder: 'inbox', id: 'upgrade-sync-1', subject: 'Quarterly numbers' }) },
    { mailbox: 'INBOX', seed: seedMessage({ account: mail.sync.user, folder: 'inbox', id: 'upgrade-sync-2', subject: 'Lunch on Friday' }) },
    { mailbox: 'Projects', seed: seedMessage({ account: mail.sync.user, folder: 'projects', id: 'upgrade-sync-3', subject: 'Project plan' }) },
  ],
  download: [
    { mailbox: 'INBOX', seed: seedMessage({ account: mail.download.user, folder: 'inbox', id: 'upgrade-download-1', subject: 'Invoice 42' }) },
    { mailbox: 'INBOX', seed: seedMessage({ account: mail.download.user, folder: 'inbox', id: 'upgrade-download-2', subject: 'Travel booking' }) },
  ],
};
const allSeeds = [...seeds.sync, ...seeds.download].map(entry => entry.seed);

/** What the person sees, with each message's original as the installation keeps it. */
const coreView = (session: Session, installation: Installation, person: string) => readView(session,
  () => JSON.parse(installation.exec(helper('upgrade-mail-raw.cts'), { RAW_USER_EMAIL: person })) as Record<string, RawEntry>);

async function until<T>(what: string, read: () => Promise<T>, done: (value: T) => boolean, { seconds = 180, nudge }: { seconds?: number; nudge?: () => Promise<unknown> } = {}) {
  const deadline = Date.now() + seconds * 1000;
  let value = await read();
  for (let attempt = 1; !done(value); attempt++) {
    if (Date.now() > deadline) throw new Error(`${what} within ${seconds} seconds: ${JSON.stringify(value).slice(0, 1500)}`);
    if (nudge && attempt % 15 === 0) await nudge();
    await sleep(1500);
    value = await read();
  }
  return value;
}
const syncMail = (session: Session, accountId: unknown) => session.json('POST', '/api/mail/sync', { account_id: accountId }, { expected: [200, 202, 409] });

const installations: Installation[] = [];
let providers: Providers | null = null;
let failed = true;
try {
  assert.ok(imageId(candidateImage), `The candidate image ${candidateImage} is not available`);
  sevenZip();
  await step(`Pull ${oldImage}`, async () => {
    const pulled = spawnSync('docker', ['pull', '--quiet', oldImage], { encoding: 'utf8', timeout: 600000 });
    if (pulled.status !== 0) throw new Error(`docker pull ${oldImage}: ${pulled.stderr}`);
  });
  evidence.old = { version: from, image: oldImage, digest: repoDigest(oldImage), id: imageId(oldImage) };
  (evidence.candidate as Row).id = imageId(candidateImage);
  (evidence.candidate as Row).digest = repoDigest(candidateImage) || null;

  providers = await step('Start the test providers', async () => {
    const started = await startProviders({ work, certificates, host: '0.0.0.0', mail: [mail.sync, mail.download], calendar: [dav], smtpPort: 465 });
    for (const [account, entries] of [[mail.sync, seeds.sync], [mail.download, seeds.download]] as const) {
      for (const { mailbox, seed } of entries) await started.append(account, mailbox, seed.raw);
    }
    await started.createCalendar(dav, 'team', SYNCED_CALENDAR);
    await started.putEvent(dav, 'team', providerEvent.uid, icsEvent(providerEvent));
    return started;
  });
  const peers = providers;
  const admin = { email: 'upgrade-admin@example.test', password: random('admin') };

  // 1. The earlier release with data.
  const installation = await step(`Start ${from}`, async () => {
    const started = await startContainerInstallation(oldImage, { name: `upgrade-${from}`, adminEmail: admin.email, adminPassword: admin.password, caFile: certificates.ca,
      ...atLeast('0.28.0') ? { instanceBackupKeyFile: instanceKeyFile } : {} });
    installations.push(started);
    return started;
  });
  const owner = new Session(installation.url);
  await owner.signIn(admin.email, admin.password);
  const seeded = await step(`Add data through the ${from} API`, async () => {
    await owner.json('PUT', '/api/auth/profile', { full_name: 'Upgrade Grüße', timezone: 'Europe/Vienna' });
    const { contact: zoe } = await owner.json<{ contact: Row }>('POST', '/api/contacts', { name: { given: 'Zoë', family: 'Upgrade' }, emails: ['zoe.upgrade@example.test'], phones: ['+43 1234'], notes: 'Grüße\nSecond line' });
    await owner.json('PUT', `/api/contacts/${zoe.id}/photo`, png(32, 24, [20, 120, 220]), { raw: true, headers: { 'Content-Type': 'image/png' } });
    await owner.json('POST', '/api/contacts', { name: { given: 'Ana', family: 'Upgrade' }, emails: ['ana.upgrade@example.test'] });
    const { event: task } = await owner.json<{ event: Row }>('POST', '/api/calendar/events', { title: 'Write the report', is_todo_only: true }, { expected: [200, 201] });
    for (const title of ['Outline', 'Draft']) await owner.json('POST', `/api/calendar/events/${task.id}/subtasks`, { title }, { expected: [200, 201] });
    const { event: done } = await owner.json<{ event: Row }>('POST', '/api/calendar/events', { title: 'Book the room', is_todo_only: true }, { expected: [200, 201] });
    await owner.json('PUT', `/api/calendar/events/${done.id}/todo-status`, { todo_status: 'done' });
    await owner.json('POST', '/api/calendar/events', { title: 'Local meeting', start_time: '2030-05-07T12:00:00.000Z', end_time: '2030-05-07T13:00:00.000Z', location: 'Graz' }, { expected: [200, 201] });
    if (atLeast('0.27.0')) {
      // A task moved to another list (0.27): the move must survive the upgrade.
      const local = (await owner.json<{ accounts: Row[] }>('GET', '/api/calendar/accounts')).accounts.find(account => account.provider === 'local');
      assert.ok(local, 'The person has a local calendar account');
      const { calendar: errands } = await owner.json<{ calendar: Row }>('POST', '/api/calendar/calendars', { account_id: local.id, name: 'Errands' }, { expected: [200, 201] });
      const { event: moving } = await owner.json<{ event: Row }>('POST', '/api/calendar/events', { title: 'Pick up the parcel', is_todo_only: true }, { expected: [200, 201] });
      await owner.json('POST', `/api/calendar/events/${moving.id}/move`, { calendar_id: errands.id }, { expected: [200, 202] });
      await until('The moved task is in its new list', () => coreView(owner, installation, admin.email), view => view.events.some(event => event.title === 'Pick up the parcel' && event.calendar === 'Errands'));
    }
    await uploadRecording(owner, 'Upgrade tone', 'upgrade-tone.wav', wav(0.5, 523));
    const ids: Record<string, unknown> = {};
    for (const [mode, account] of [['sync', mail.sync], ['download', mail.download]] as const) {
      const created = await owner.json<{ account?: Row; id?: unknown }>('POST', '/api/mail/accounts', { email_address: account.user, display_name: `Upgrade ${mode}`, provider: 'custom',
        username: account.user, encrypted_password: account.password, imap_host: PEER_HOST, imap_port: peers.imapPort, smtp_host: PEER_HOST, smtp_port: peers.smtpPort,
        sync_mode: mode, sync_fetch_limit: 'all' }, { expected: [200, 201] });
      ids[mode] = created.account?.id ?? created.id;
    }
    // In full: bodies, attachments and originals, so the comparisons below compare contents.
    await until('Both mail accounts download their mail in full', () => coreView(owner, installation, admin.email),
      view => seededMailProblems(view.emails, allSeeds).length === 0,
      { nudge: async () => { await syncMail(owner, ids.sync); await syncMail(owner, ids.download); } });
    const { account: calendarAccount } = await owner.json<{ account: Row }>('POST', '/api/calendar/accounts', { provider: 'caldav', username: dav.user, account_email: 'upgrade-dav@example.test',
      password: dav.password, url: peers.davUrl(dav.user), display_name: 'Upgrade CalDAV' }, { expected: [200, 201] });
    const synced = await owner.json<{ result: Row }>('POST', `/api/calendar/accounts/${calendarAccount.id}/sync`, {});
    assert.equal(synced.result.ok, true, `The CalDAV account syncs: ${JSON.stringify(synced.result)}`);
    // UniHub's own state on the synced event: done, with a subtask.
    const events = (await owner.json<{ events: Row[] }>('GET', '/api/calendar/events?include_todos=true&include_done=true&range_start=2000-01-01T00:00:00Z&range_end=2100-01-01T00:00:00Z')).events;
    const team = events.find(event => event.title === providerEvent.title);
    assert.ok(team, 'The CalDAV event arrived');
    await owner.json('PUT', `/api/calendar/events/${team.id}/todo-status`, { todo_status: 'done' });
    await owner.json('POST', `/api/calendar/events/${team.id}/subtasks`, { title: 'Send the minutes' }, { expected: [200, 201] });
    return { ids };
  });
  // A push channel of the signed-in session (the Android app's registration,
  // since 0.22.1): from 0.29 the session and its channel belong to a device.
  const channel = atLeast('0.22.1') ? await step('Register a push channel for the session', () => owner.json<{ device: string; endpoint: string }>('POST', '/api/notifications/android/devices',
    { keys: { p256dh: crypto.createECDH('prime256v1').generateKeys().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } })) : null;
  // 0.42.0 removed personal backups: only an earlier release leaves one to keep.
  const legacyBackup = !atLeast('0.42.0');
  if (!legacyBackup) evidence.personal_backup_files = `skipped: ${from} has no personal backups (removed in 0.42.0)`;
  if (legacyBackup) await step(`Make a personal backup with ${from}`, async () => {
    // From 0.30.3 personal backups are off until the administrator turns them on.
    if (atLeast('0.30.3')) await owner.json('PUT', '/api/admin/policies', { values: { 'backup.create': 'allowed' }, current_password: admin.password });
    const job = (await owner.json<{ job: Row }>('POST', '/api/backup/jobs', { sections: 'full', encrypt: true }, { expected: 202 })).job;
    await waitForJob(owner, `/api/backup/jobs/${job.id}`, 'ready');
  });
  const oldInstanceBackup = atLeast('0.28.0') ? await step(`Make an instance backup with ${from}`, async () => {
    const { run } = await backUpNow(owner);
    return installation.copyInstanceBackup(String(run.file_name), path.join(work, 'off-site'));
  }) : null;
  if (!oldInstanceBackup) evidence.instance_backup = `skipped: ${from} has no instance backup (0.28.0)`;
  const before = await coreView(owner, installation, admin.email);
  assertSeededMail(before.emails, allSeeds, from);
  const beforeSteps = JSON.parse(installation.exec(helper('upgrade-inspect.cts'))) as { latestApplied: number; latestKnown: number };
  assert.equal(beforeSteps.latestApplied, beforeSteps.latestKnown, `${from} finished its own upgrade steps`);
  evidence.seeded = { contacts: before.contacts.length, events: before.events.length, recordings: before.recordings.length, emails: before.emails.length };

  // 2. A copy of the database and the storage, taken with both stopped.
  evidence.snapshot = await step('Snapshot the database and the storage', () => installation.snapshot());

  // 3. The candidate on the same database, storage and keys.
  await step(`Upgrade ${from} to the candidate`, () => installation.upgrade(candidateImage));
  const upgradedAt = Date.now();
  const afterSteps = JSON.parse(installation.exec(helper('upgrade-inspect.cts'))) as { applied: number[]; latestApplied: number; latestKnown: number; inventory: string };
  assert.equal(afterSteps.latestApplied, afterSteps.latestKnown, `Every upgrade step ran: ${JSON.stringify(afterSteps.applied)}`);
  assert.equal(afterSteps.inventory, 'passed', 'The data inventory check passes on the upgraded database');
  evidence.migrations = { before: beforeSteps.latestApplied, after: afterSteps.latestApplied, latest: afterSteps.latestKnown, inventory: afterSteps.inventory };
  await step('The session from before the upgrade still works, on a device of its own, with its push channel', async () => {
    // The only administrator, so the upgrade made them the owner (step 28), with every right.
    const { user: me } = await owner.json<{ user: Row }>('GET', '/api/auth/me');
    assert.equal(me.role, 'owner', 'The earliest active administrator became the owner');
    assert.ok((me.permissions as string[]).includes('owner.transfer') && (me.permissions as string[]).includes('server.settings'), `The owner keeps every right: ${JSON.stringify(me.permissions)}`);
    const { devices } = await owner.json<{ devices: Row[] }>('GET', '/api/devices');
    const current = devices.find(device => device.current);
    assert.ok(current, `The session has a device: ${JSON.stringify(devices)}`);
    if (!channel) return;
    assert.equal(current.notifications, true, 'The device has the session\'s push channel');
    const status = await owner.json<{ subscribed: boolean }>('GET', `/api/notifications/status?endpoint=${encodeURIComponent(channel.endpoint)}`);
    assert.equal(status.subscribed, true, 'The push channel from before the upgrade still works');
  });
  await step('Everything reads the same after the upgrade', async () => {
    const after = await coreView(owner, installation, admin.email);
    assertSeededMail(after.emails, allSeeds, 'After the upgrade');
    assert.deepEqual(after, before);
  });
  await step('Writes work after the upgrade', async () => {
    await owner.json('POST', '/api/contacts', { name: { given: 'Neo', family: 'After' }, emails: ['neo.after@example.test'] });
    await owner.json('POST', '/api/calendar/events', { title: 'After the upgrade', start_time: '2030-06-01T08:00:00.000Z', end_time: '2030-06-01T09:00:00.000Z' }, { expected: [200, 201] });
    const { event: task } = await owner.json<{ event: Row }>('POST', '/api/calendar/events', { title: 'New task after the upgrade', is_todo_only: true }, { expected: [200, 201] });
    await owner.json('POST', `/api/calendar/events/${task.id}/subtasks`, { title: 'First step' }, { expected: [200, 201] });
    await uploadRecording(owner, 'After the upgrade', 'after.wav', wav(0.5, 660));
    const subject = `Sent after the upgrade from ${from}`;
    await owner.json('POST', '/api/mail/send', { account_id: seeded.ids.sync, to: mail.download.user, subject, body: 'Synthetic message', isHtml: false }, { expected: [200, 201, 202] });
    await until('The message arrives at the provider', () => peers.messages(mail.download, 'INBOX'), messages => messages.some(entry => entry.subject === subject), { seconds: 120 });
    // And in the Download account, in full.
    const view = await until('The Download account downloads it', () => coreView(owner, installation, admin.email),
      current => current.emails.some(email => email.account === mail.download.user && email.subject === subject && typeof email.body_text === 'string'
        && email.original?.format === 'exact_octets' && !!email.original.stored && email.original.stored === email.original.recorded),
      { nudge: () => syncMail(owner, seeded.ids.download) });
    for (const title of ['After the upgrade', 'New task after the upgrade']) assert.ok(view.events.some(event => event.title === title), `${title} reads back`);
    assert.ok(view.contacts.some(contact => contact.family === 'After') && view.recordings.some(recording => recording.title === 'After the upgrade'));
  });
  if (legacyBackup) await step('The old personal backup is kept until the administrator removes it, and nothing else goes', async () => {
    const storage = () => JSON.parse(installation.exec(STORAGE_SCRIPT)) as { files: string[]; recorded: string[] };
    const kept = storage();
    const recorded = kept.recorded.filter(file => kept.files.includes(file));
    assert.ok(recorded.length > 0, `The upgrade kept the personal backup's file and recorded it: ${JSON.stringify(kept.recorded)}`);
    const status = await owner.json<{ files: number }>('GET', '/api/admin/personal-backups');
    assert.equal(status.files, kept.recorded.length, 'The administrator\'s page counts the recorded files');
    const removed = await owner.json<{ removed: number; failed: number; refused: number }>('POST', '/api/admin/personal-backups/remove', { current_password: admin.password });
    assert.deepEqual({ removed: removed.removed, failed: removed.failed, refused: removed.refused }, { removed: recorded.length, failed: 0, refused: 0 }, JSON.stringify(removed));
    const after = storage();
    assert.deepEqual(kept.files.filter(file => !after.files.includes(file)).sort(), [...recorded].sort(), 'Only the recorded files are gone');
    assert.equal((await owner.json<{ files: number }>('GET', '/api/admin/personal-backups')).files, 0, 'Nothing is left to remove');
    evidence.personal_backup_files = recorded.length;
  });
  await step('An export completes, opens and holds no stored password', async () => {
    const { sections } = await owner.json<{ sections: { id: string }[] }>('GET', '/api/export');
    const job = (await owner.json<{ job: Row }>('POST', '/api/export/jobs', { sections: sections.map(section => section.id) }, { expected: 202 })).job;
    await waitForJob(owner, `/api/export/jobs/${job.id}`, 'ready');
    const { password } = await owner.json<{ password: string }>('POST', `/api/export/jobs/${job.id}/password`);
    const ticket = await owner.json<{ url: string }>('POST', '/api/files/tickets', { kind: 'export-archive', id: job.id });
    const archive = path.join(work, 'export.zip'), opened = path.join(work, 'export');
    fs.writeFileSync(archive, await new Session(installation.url).bytes(ticket.url));
    const names = openExport(archive, password, opened);
    assert.ok(names.some(name => name.endsWith('.eml')) && names.includes('Contacts/Contacts.vcf') && names.includes('README.txt'), `The export holds the person's data: ${JSON.stringify(names)}`);
    for (const file of [archive, ...names.map(name => path.join(opened, name))]) {
      const content = fs.readFileSync(file);
      for (const secret of [mail.sync.password, mail.download.password, dav.password, admin.password]) assert.equal(content.includes(Buffer.from(secret)), false, `${file} holds no stored password`);
    }
    evidence.export = { files: names.length };
  });
  await step('The upgrade leaves the administrator no finding to review and no notice', async () => {
    // The security rules run every 30 seconds: a finding the upgrade makes is there after one pass.
    await sleep(Math.max(0, upgradedAt + 40000 - Date.now()));
    const findings = await owner.json<{ open: Row[]; unacknowledged: number }>('GET', '/api/admin/security/findings');
    const { security } = await owner.json<{ security: { findings: number; new_sign_ins: { count: number } } }>('GET', '/api/start');
    const backups = await owner.json<Row>('GET', '/api/admin/instance-backup');
    const server = await owner.json<Row>('GET', '/api/admin/settings/signup-mode');
    assert.deepEqual({
      findings: findings.open, unacknowledged: findings.unacknowledged, bell: security.findings, new_sign_ins: security.new_sign_ins.count,
      backups_on: backups.enabled, backup_folder: [backups.destination_problem, backups.destination_warning], last_restore: backups.last_restore,
      old_chat_backups: (backups.kept as Row).legacy, short_keys: server.short_keys, calls_relay_leftover: server.calls_relay_leftover, key_shown: backups.key_shown,
    }, {
      findings: [], unacknowledged: 0, bell: 0, new_sign_ins: 0, backups_on: true, backup_folder: [null, null], last_restore: null,
      old_chat_backups: 0, short_keys: [], calls_relay_leftover: false,
      // By design: a release without the instance backup (before 0.28.0) gets a new key, and "Save the backup key" stays until it was shown.
      key_shown: !!oldInstanceBackup,
    });
  });
  if (oldInstanceBackup) await step(`The ${from} instance backup restores into a new candidate installation through its first run`, async () => {
    // Gone first, so every sign-in at the providers below is the restored installation's.
    await installation.destroy();
    installations.splice(installations.indexOf(installation), 1);
    const restorer = { email: 'upgrade-restorer@example.test', password: random('restorer') };
    // A backup without keys reads stored passwords only with the ENCRYPTION_KEY that sealed them.
    const fresh = await startContainerInstallation(candidateImage, { name: `upgrade-restore-${from}`, adminEmail: restorer.email, adminPassword: restorer.password,
      caFile: certificates.ca, keys: { ENCRYPTION_KEY: installation.keys.ENCRYPTION_KEY } });
    installations.push(fresh);
    fresh.placeInstanceBackup(oldInstanceBackup);
    const first = new Session(fresh.url);
    await first.signIn(restorer.email, restorer.password);
    const file = path.basename(oldInstanceBackup);
    const offered = await first.json<{ candidates: Row[] }>('GET', '/api/admin/instance-backup/restore');
    assert.ok(offered.candidates.some(candidate => candidate.file_name === file && candidate.restorable === true), `The ${from} backup is offered: ${JSON.stringify(offered)}`);
    await restoreHere(first, { file_name: file, key: instanceKey, current_password: restorer.password }, 202);
    for (const deadline = Date.now() + 600000; !(await fresh.exited(2));) {
      if (Date.now() > deadline) throw new Error('The in-app restore did not end within 10 minutes');
      const response = await first.send('GET', '/api/admin/instance-backup/restore', undefined, { expected: [200, 503] }).catch(() => null);
      const status = response?.status === 200 ? await response.json() as { state: string; error: string | null } : null;
      if (status?.state === 'failed') throw new Error(`The in-app restore failed its check: ${status.error}`);
    }
    await fresh.start();
    const restored = new Session(fresh.url);
    await restored.signIn(admin.email, admin.password);
    // From 0.42.0 a default instance backup leaves out the Sync account's provider copies (docs/DATA_RECOVERY.md); they come back below.
    const syncSeeds = seeds.sync.map(entry => entry.seed);
    const leftOut = (email: { account: unknown; message_id: unknown }) => atLeast('0.42.0') && syncSeeds.some(seed => seed.account === email.account && seed.messageId === email.message_id);
    assert.deepEqual(await coreView(restored, fresh, admin.email), { ...before, emails: before.emails.filter(email => !leftOut(email)) },
      `Everything the person had on ${from} reads the same after the restore`);
    // Paused by the restore: reconnecting signs in with the restored passwords.
    const mark = peers.log.logins.length;
    const accounts = (await restored.json<{ accounts: Row[] }>('GET', '/api/mail/accounts')).accounts;
    for (const account of accounts) await restored.json('PUT', `/api/mail/accounts/${account.id}`, { is_active: true });
    const loggedIn = () => new Set(peers.log.logins.slice(mark).filter(login => login.ok).map(login => login.user));
    await until('Every restored mail password signs in', async () => [...loggedIn()].sort(), users => accounts.every(account => users.includes(String(account.email_address))), { seconds: 60 });
    assert.equal(peers.log.logins.slice(mark).filter(login => !login.ok).length, 0, 'No wrong password was sent');
    if (atLeast('0.42.0')) {
      const sync = accounts.find(account => account.email_address === mail.sync.user)!;
      await restored.json('POST', `/api/mail/accounts/${sync.id}/confirm-sync-policy`, { confirm_address: mail.sync.user });
      await until('The Sync account\'s provider copies come back once each in full', () => coreView(restored, fresh, admin.email),
        view => seededMailProblems(view.emails, syncSeeds).length === 0, { seconds: 240, nudge: () => syncMail(restored, sync.id) });
    }
    const calendarAccount = (await restored.json<{ accounts: Row[] }>('GET', '/api/calendar/accounts')).accounts.find(account => account.provider === 'caldav')!;
    const calendarSync = await restored.json<{ result: Row }>('POST', `/api/calendar/accounts/${calendarAccount.id}/sync`, {});
    assert.equal(calendarSync.result.ok, true, `The restored calendar account syncs: ${JSON.stringify(calendarSync.result)}`);
    evidence.instance_backup = { file, restored: 'first run', logins: loggedIn().size };
  });
  evidence.providers = { imapCommands: [...new Set(peers.log.commands)], logins: peers.log.logins.length, smtp: peers.log.smtp.connections, davRequests: peers.log.dav.length };
  failed = false;
  console.log(`Upgrade check passed: ${from} upgraded to the candidate with its data and backups.`);
} finally {
  if (failed && providers) console.error('Provider log:', JSON.stringify(providers.log, null, 1));
  await providers?.close().catch(error => console.error(error));
  if (failed) for (const installation of installations) console.error(`--- ${installation.name} log ---\n${installation.logs()}`);
  for (const installation of installations) await installation.destroy().catch(error => console.error(error));
  fs.rmSync(work, { recursive: true, force: true });
  evidence.result = failed ? 'failed' : 'passed';
  evidence.finished_at = new Date().toISOString();
  const file = argument('--evidence');
  if (file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(evidence, null, 2) + '\n');
  }
}
