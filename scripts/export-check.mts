// Release gate: a person's export opens outside UniHub and holds their data
// (docs/RELEASE_CONTRACT.md).
//
//   node scripts/export-check.mts --image unihub:ci   (CI: the built image, through its nginx)
//   node scripts/export-check.mts --local             (npm --prefix api run build first)
//
// A person with data in every section (scripts/recovery-data.mts: Download,
// Download-and-delete and Sync mail with originals and files, a Sync draft,
// contacts with a photo, local and CalDAV calendars, recordings) and a second
// person with data of their own. The first person makes an export with the
// default settings and one with provider copies; for the first: the ticket is
// refused before the password is shown, the password is shown once (410
// after), the ticket downloads with a range, the old backup-archive ticket
// name still works, and the second person gets 404 for the job, its password
// and its ticket. The system's 7-Zip opens each archive with its password
// (and not with another); the .eml, .vcf, .ics and audio files are counted
// against what the person has, Sync-mode provider copies are inside only with
// the tick, every Download message always, nothing of the second person and
// no stored password. 7-Zip: UNIHUB_TEST_7Z, 7zz or 7z on PATH.
// Optional: UNIHUB_EXPORT_CHECK_EVIDENCE=<file> writes a JSON summary.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPeerCertificates, installationFactory, Session, type Installation } from './fresh-installations.mts';
import { extract, inspect, openExport, providerAccounts, providerSecrets, seedSource, sevenZip, sha256, uploadRecording, waitForJob, wav, type Row } from './recovery-data.mts';
import { startProviders, type Providers } from './test-providers.mts';

// The export's folder and every stored-file root can be set, so this check also runs without the sandbox.
const factory = installationFactory(process.argv.slice(2), { allowWithoutSandbox: true });
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'unihub-export-check-'));
const certificates = createPeerCertificates(work);
const secrets = providerSecrets();
const evidence: Record<string, unknown> = { check: 'export-check', kind: factory.describe, started_at: new Date().toISOString() };
sevenZip();

const AUDIO = /\.(wav|mp3|m4a|aac|ogg|opus|webm|flac)$/i;

const installations: Installation[] = [];
let providers: Providers | null = null;
let failed = true;
try {
  const peerHost = factory.describe.startsWith('container') ? '0.0.0.0' : '127.0.0.1';
  // The seeded accounts point at the providers; down, so nothing changes the data while it is exported.
  providers = await startProviders({ work, certificates, host: peerHost, ...providerAccounts(secrets) });
  providers.outage(true);
  const admin = { email: 'export-owner@example.test', password: `export-${crypto.randomBytes(9).toString('hex')}` };
  const installation = await factory.start({ name: 'export-check', adminEmail: admin.email, adminPassword: admin.password, caFile: certificates.ca });
  installations.push(installation);
  const owner = new Session(installation.url);
  const ownerId = (await owner.signIn(admin.email, admin.password)).user.id;
  const seeded = await seedSource(installation, owner, ownerId, secrets, providers);

  // The second person's data carries a marker in its names and contents.
  await owner.json('PUT', '/api/admin/settings/signup-mode', { signup_mode: 'open' });
  const marker = `Other-person-${crypto.randomBytes(6).toString('hex')}`;
  const other = { email: 'export-other@example.test', password: `export-${crypto.randomBytes(9).toString('hex')}` };
  await new Session(installation.url).json('POST', '/api/auth/signup', { email: other.email, password: other.password, full_name: marker }, { expected: [200, 201] });
  const stranger = new Session(installation.url);
  await stranger.signIn(other.email, other.password);
  await stranger.json('POST', '/api/contacts', { name: { given: marker, family: 'Contact' }, emails: [`${marker.toLowerCase()}@example.test`], notes: marker });
  await stranger.json('POST', '/api/calendar/events', { title: marker, description: marker, start_time: '2030-05-01T09:00:00.000Z', end_time: '2030-05-01T10:00:00.000Z' }, { expected: [200, 201] });
  await stranger.json('POST', '/api/calendar/events', { title: `${marker} task`, is_todo_only: true }, { expected: [200, 201] });
  const strangerAudio = wav(0.5, 997);
  await uploadRecording(stranger, marker, `${marker}.wav`, strangerAudio);

  // What the person has, through the API, and what the default scope leaves out (inspect: the release's own rule).
  const server = inspect(installation, ownerId, secrets);
  const sections = (await owner.json<{ sections: { id: string }[]; allowed: boolean }>('GET', '/api/export'));
  assert.equal(sections.allowed, true, 'Exports are allowed by default');
  const contacts = (await owner.json<{ contacts: Row[] }>('GET', '/api/contacts')).contacts.length;
  const recordings = (await owner.json<{ recordings: Row[] }>('GET', '/api/recordings')).recordings.length;
  const calendars = (await owner.json<{ calendars: Row[] }>('GET', '/api/calendar/calendars')).calendars.filter(calendar => !calendar.deleted_at);
  const events = (await owner.json<{ events: Row[] }>('GET', '/api/calendar/events?include_todos=true&include_done=true&range_start=2000-01-01T00:00:00Z&range_end=2100-01-01T00:00:00Z')).events;
  const withEvents = new Set(events.map(event => String(event.calendar_id ?? '')));
  const calendarFiles = (providerCopies: boolean) => calendars.filter(calendar => withEvents.has(String(calendar.id)) && (providerCopies || calendar.account_provider === 'local')).length
    + (withEvents.has('') ? 1 : 0);
  const mail = server.tables['mail.emails'];
  const providerCopies = new Set(seeded.providerMail.map(message => sha256(Buffer.from(message.raw, 'base64'))));
  assert.equal(server.leftOut.length, providerCopies.size, `The Sync account's provider copies are the messages the default leaves out: ${JSON.stringify(server.leftOut)}`);
  const downloadAccounts = ['fresh-mail-0@example.test', 'fresh-mail-2@example.test'];
  const passwords = [...secrets.mail, secrets.calendar, admin.password, other.password];

  /** Makes an export and opens it; the HTTP rules are checked on the first. */
  async function exportAndOpen(name: string, body: Row, checkRules: boolean) {
    const job = (await owner.json<{ job: Row }>('POST', '/api/export/jobs', body, { expected: 202 })).job;
    await waitForJob(owner, `/api/export/jobs/${job.id}`, 'ready');
    if (checkRules) {
      const early = await owner.send('POST', '/api/files/tickets', { kind: 'export-archive', id: job.id }, { expected: 409 });
      assert.equal(((await early.json()) as Row).code, 'EXPORT_PASSWORD_UNSEEN', 'No ticket before the password is shown');
      await stranger.send('GET', `/api/export/jobs/${job.id}`, undefined, { expected: 404 });
      await stranger.send('POST', `/api/export/jobs/${job.id}/password`, undefined, { expected: 404 });
    }
    const { password } = await owner.json<{ password: string }>('POST', `/api/export/jobs/${job.id}/password`);
    if (checkRules) {
      await owner.send('POST', `/api/export/jobs/${job.id}/password`, undefined, { expected: 410 });
      await stranger.send('POST', '/api/files/tickets', { kind: 'export-archive', id: job.id }, { expected: 404 });
    }
    const ticket = await owner.json<{ url: string; size: number }>('POST', '/api/files/tickets', { kind: 'export-archive', id: job.id });
    const bytes = await new Session(installation.url).bytes(ticket.url);
    assert.equal(bytes.length, ticket.size, `${name}: the whole archive downloads`);
    if (checkRules) {
      const ranged = await new Session(installation.url).bytes(ticket.url, { expected: 206, headers: { Range: 'bytes=100-199' } });
      assert.ok(ranged.equals(bytes.subarray(100, 200)), 'A download resumes with a range');
      // The ticket kind's name before 0.42, still accepted for one release.
      const old = await owner.json<{ url: string }>('POST', '/api/files/tickets', { kind: 'backup-archive', id: job.id });
      assert.ok((await new Session(installation.url).bytes(old.url)).equals(bytes), 'The old backup-archive ticket downloads the same file');
    }
    for (const secret of [...passwords, password]) assert.equal(bytes.includes(Buffer.from(secret)), false, `${name}: no password in plain text in the archive`);
    const archive = path.join(work, `${name}.zip`), inner = path.join(work, name);
    fs.writeFileSync(archive, bytes);
    assert.notEqual(extract(archive, path.join(work, `${name}-wrong`), 'not-the-password'), 0, `${name}: 7-Zip refuses another password`);
    const names = openExport(archive, password, inner);
    const read = (file: string) => fs.readFileSync(path.join(inner, file));
    const eml = names.filter(file => file.endsWith('.eml'));
    const vcf = names.filter(file => file.endsWith('.vcf'));
    const counts = {
      eml: eml.length, vcf: vcf.length, vcards: vcf.reduce((sum, file) => sum + (read(file).toString().match(/^BEGIN:VCARD\r?$/gm)?.length ?? 0), 0),
      ics: names.filter(file => file.endsWith('.ics')).length, audio: names.filter(file => /^(Recordings|Music)\//.test(file) && AUDIO.test(file)).length,
      providerCopies: eml.filter(file => providerCopies.has(sha256(read(file)))).length,
      download: downloadAccounts.map(account => eml.filter(file => read(file).includes(Buffer.from(`\r\nTo: ${account}\r\n`))).length),
    };
    for (const file of names) {
      const content = read(file);
      assert.ok(!file.includes(marker) && !content.includes(Buffer.from(marker)) && sha256(content) !== sha256(strangerAudio), `${name}: ${file} holds nothing of the second person`);
      for (const secret of passwords) assert.equal(content.includes(Buffer.from(secret)), false, `${name}: ${file} holds no stored password`);
    }
    assert.ok(names.includes('README.txt'), `${name}: the export has its README`);
    return { job: String(job.id), size: bytes.length, counts };
  }

  const everything = sections.sections.map(section => section.id);
  const plain = await exportAndOpen('default', { sections: everything }, true);
  const ticked = await exportAndOpen('provider-copies', { sections: everything, provider_copies: true }, false);
  // fresh-install-seed.cts gives each mail account two messages, each with its original.
  const download = downloadAccounts.map(() => 2);
  assert.deepEqual(plain.counts, { eml: mail - providerCopies.size, vcf: 1, vcards: contacts, ics: calendarFiles(false), audio: recordings, providerCopies: 0, download },
    'The default export: every message but the provider copies, every contact, the local calendars, every recording');
  assert.deepEqual(ticked.counts, { eml: mail, vcf: 1, vcards: contacts, ics: calendarFiles(true), audio: recordings, providerCopies: providerCopies.size, download },
    'With provider copies: every message and every calendar');
  evidence.exports = { default: plain, provider_copies: ticked, seven_zip: sevenZip() };
  failed = false;
  console.log(`Export check passed: both exports open in 7-Zip with their passwords and hold the person's data (${plain.counts.eml} and ${ticked.counts.eml} messages).`);
} finally {
  await providers?.close().catch(error => console.error(error));
  if (failed) for (const installation of installations) console.error(`--- ${installation.name} log ---\n${installation.logs()}`);
  for (const installation of installations) await installation.destroy().catch(error => console.error(error));
  fs.rmSync(work, { recursive: true, force: true });
  evidence.result = failed ? 'failed' : 'passed';
  evidence.finished_at = new Date().toISOString();
  if (process.env.UNIHUB_EXPORT_CHECK_EVIDENCE) fs.writeFileSync(process.env.UNIHUB_EXPORT_CHECK_EVIDENCE, JSON.stringify(evidence, null, 2) + '\n');
}
