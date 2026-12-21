import type { ResultSetHeader } from 'mysql2/promise';
// Piped into the source installation by scripts/instance-backup-drill.mts and
// run there as its API user, with its database, keys and /app/uploads. Adds the
// synthetic data the public API cannot create without a live provider: synced
// mail with stored files, provider credentials, folder history, a CalDAV
// account, completed transcripts, data saved by older releases, and the
// contact details a vCard import or a merge leaves (a kept property, a
// merged-away UID, a "Not the same person" pair). The mail and the event a
// provider holds are printed too (providerMail, providerEvent): the gate puts
// them at its test providers, which serve them again after a restore.
const crypto = (require('node:crypto') as typeof import('node:crypto'));
const fs = (require('node:fs') as typeof import('node:fs'));
const path = (require('node:path') as typeof import('node:path'));
const apiRoot = process.env.UNIHUB_API_ROOT!;
const mysql = require(require.resolve('mysql2/promise', { paths: [apiRoot] })) as typeof import('mysql2/promise');
const { encrypt } = require(path.join(apiRoot, 'src/security/encryption')) as typeof import('../../src/security/encryption');

const userId = process.env.SEED_USER_ID!;
const recordingId = process.env.SEED_RECORDING_ID!;
const peer = { host: process.env.SEED_PEER_HOST!, imapPort: Number(process.env.SEED_IMAP_PORT), davPort: Number(process.env.SEED_DAV_PORT) };
const secrets = JSON.parse(process.env.SEED_SECRETS!) as { mail: string[]; calendar: string };
const uuid = () => crypto.randomUUID();
// The image's storage, or a local installation's own (scripts/fresh-installations.mts).
const UPLOADS = process.env.UNIHUB_UPLOADS_ROOT || '/app/uploads';
const sha256 = (bytes: Buffer) => crypto.createHash('sha256').update(bytes).digest('hex');

async function main() {
  if (!/^[0-9a-f-]{36}$/.test(userId) || !/^[0-9a-f-]{36}$/.test(recordingId)) throw new Error('SEED_USER_ID and SEED_RECORDING_ID are required');
  const db = await mysql.createConnection({ host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT), database: process.env.MYSQL_DATABASE,
    user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, timezone: '+00:00' });
  const insert = (table: string, row: Record<string, unknown>) => db.execute<ResultSetHeader>(
    `INSERT INTO ${table} (${Object.keys(row).map(name => '`' + name + '`').join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`,
    Object.values(row) as (string | number | null)[]);
  const store = (kind: string, name: string, bytes: Buffer) => {
    const file = path.join(UPLOADS, kind, userId, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
    return file;
  };
  try {
    // Choices and an order saved by older releases still name removed modules.
    await insert('user_settings', { user_id: userId, setting_key: 'calendar_preferences', setting_value: JSON.stringify({ firstDay: 1, custom: 'Grüße\nTwo lines' }) });
    await insert('user_settings', { user_id: userId, setting_key: 'module_preferences', setting_value: JSON.stringify({ notes: { visible: false, enabled: false, background: false }, games: { visible: false }, recordings: { visible: false } }) });
    await insert('user_settings', { user_id: userId, setting_key: 'module_order', setting_value: JSON.stringify(['notes', 'recordings', 'mail', 'calendar', 'contacts']) });
    // Contacts created through the API by the gate: Zoë, Ana and Mia.
    const [people] = await db.execute<import('mysql2/promise').RowDataPacket[]>('SELECT id, first_name FROM contacts WHERE user_id = ?', [userId]);
    const person = (name: string) => people.find(row => row.first_name === name)!.id as string;
    const [zoe, ana] = [person('Zoë'), person('Ana')];
    await insert('contact_properties', { id: uuid(), contact_id: person('Mia'), user_id: userId, position: 0, vcard_group: 'item1', name: 'X-ABLABEL',
      params: JSON.stringify({ type: ['pref'] }), value: 'Lake house ✓', source_version: '3.0' });
    await insert('contact_uid_aliases', { user_id: userId, uid_hash: crypto.createHash('sha256').update('urn:uuid:fresh-merged-away').digest('hex'), uid: 'urn:uuid:fresh-merged-away', contact_id: zoe });
    await insert('contact_duplicate_dismissals', { contact_a: zoe < ana ? zoe : ana, contact_b: zoe < ana ? ana : zoe, user_id: userId });
    // Legacy row from the removed Games module: kept in place, never exported.
    await insert('tetris_scores', { user_id: userId, score: 13500, lines: 42, level: 5, achieved_at: '2030-01-01 11:00:00' });

    const folders = { research: uuid(), copies: uuid() };
    await insert('mail_folders', { id: folders.research, user_id: userId, slug: 'research', display_name: 'Research & Notes', position: 7, is_system: 0 });
    await insert('mail_folders', { id: folders.copies, user_id: userId, slug: 'copies', display_name: 'Archived Copies', position: 8, is_system: 0 });
    const accounts: string[] = [], emails: string[] = [];
    // The Sync account's messages as its provider holds them.
    const providerMail: { user: string; mailbox: string; raw: string }[] = [];
    const syncMailboxes = new Map<string, string>();
    // Account 0 downloads and deletes at the provider, 1 is in Sync mode, 2 downloads and leaves the provider its copies.
    for (const [index, password] of secrets.mail.entries()) {
      const accountId = uuid(), address = `fresh-mail-${index}@example.test`, sync = index === 1;
      accounts.push(accountId);
      // The source mailbox is not reachable while the source runs: the peer starts only after it is gone.
      await insert('mail_accounts', { id: accountId, user_id: userId, email_address: address, display_name: `Fresh ${index}`, provider: 'custom', username: address,
        imap_host: peer.host, imap_port: peer.imapPort, smtp_host: peer.host, smtp_port: peer.imapPort, encrypted_password: encrypt(password),
        is_active: 1, sync_mode: sync ? 'sync' : 'download', sync_status: 'idle', delete_emails_on_server: index === 0 ? 1 : 0 });
      await insert('mail_sender_rules', { id: uuid(), user_id: userId, mail_account_id: accountId, match_type: 'email', match_value: `sender-${index}@example.test`, target_folder: 'research' });
      for (const [copy, remote] of ['Research', 'Copies'].entries()) {
        const emailId = uuid(), attachmentId = uuid(), slug = copy ? 'copies' : 'research';
        emails.push(emailId);
        await insert('mail_folder_remote_boxes', { folder_id: folders[slug], mail_account_id: accountId, remote_name: remote });
        // The Message-ID repeats within one account; folder, UID, body and files tell the copies apart.
        const raw = Buffer.from(`From: Sender <sender-${index}@example.test>\r\nTo: ${address}\r\nMessage-ID: <fresh-${index}@example.test>\r\nSubject: Fresh mail ${index}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nGrüße from message ${index}, copy ${copy}.\r\n`);
        const attachment = Buffer.from([0, 255, 17, 128, index, copy, 10, 13, 0]);
        const rawPath = store('mail-raw', `${emailId}.eml`, raw);
        if (sync) providerMail.push({ user: address, mailbox: remote, raw: raw.toString('base64') });
        await insert('emails', { id: emailId, user_id: userId, mail_account_id: accountId, message_id: `<fresh-${index}@example.test>`, subject: `Fresh mail ${index}`,
          from_address: `sender-${index}@example.test`, from_name: 'Sender', to_addresses: JSON.stringify([address]), body_text: `Body Grüße ${index}:${copy}`,
          body_html: `<p>Grüße ${index}:${copy}</p><img src="/api/mail/attachments/${attachmentId}">`, folder: slug, source_folder: remote,
          imap_uid: 22 + index + copy * 10, imap_uidvalidity: 123, remote_folder: copy && !index ? 'Moved/Current' : remote, remote_uid: 100 + index + copy,
          remote_uidvalidity: 456, remote_missing: index ? 0 : copy, raw_storage_path: rawPath, raw_sha256: sha256(raw), received_at: `2030-01-0${2 + index} 12:3${copy}:56`,
          is_starred: 1, has_attachments: 1, import_complete: 1 });
        if (sync) {
          // The Sync account's message as the mail engine records it at the
          // provider: a live occurrence makes it the provider's copy (mirror).
          const mailboxId = syncMailboxes.get(remote) ?? uuid();
          if (!syncMailboxes.has(remote)) {
            syncMailboxes.set(remote, mailboxId);
            await insert('mail_remote_mailboxes', { id: mailboxId, user_id: userId, mail_account_id: accountId, remote_name: remote, delimiter: '/', uidvalidity: 456, state: 'active' });
          }
          await insert('mail_remote_occurrences', { id: uuid(), user_id: userId, mail_account_id: accountId, mailbox_id: mailboxId, uidvalidity: 456, uid: 100 + index + copy,
            email_id: emailId, observed_flags: JSON.stringify(['\\Flagged']), presence: 'present', observed_at: '2030-01-03 12:00:00' });
        }
        await insert('email_attachments', { id: attachmentId, user_id: userId, email_id: emailId, filename: `data-${index}.bin`, content_type: 'application/octet-stream',
          size_bytes: attachment.length, storage_path: store('attachments', `${attachmentId}.bin`, attachment), content_id: `content-${index}-${copy}` });
        if (index === 0 && copy === 0) {
          // Same name and size, different bytes: restore must not merge them.
          const secondId = uuid(), second = Buffer.from(attachment);
          second[second.length - 1] ^= 127;
          await insert('email_attachments', { id: secondId, user_id: userId, email_id: emailId, filename: 'data-0.bin', content_type: 'application/octet-stream',
            size_bytes: second.length, storage_path: store('attachments', `${secondId}.bin`, second), content_id: 'second-content-0' });
          await db.execute('UPDATE emails SET body_html = CONCAT(body_html, ?) WHERE id = ?', [`<img src="/api/mail/attachments/${secondId}">`, emailId]);
        }
        await insert('mail_email_scores', { id: uuid(), user_id: userId, email_id: emailId, score_version: 'v1', total_score: 12.5, reasons: JSON.stringify(['synthetic reason']), metadata: JSON.stringify({ test: true }) });
      }
    }
    // A draft of the Sync account that only UniHub holds.
    const draftId = uuid(), draft = Buffer.from(`From: fresh-mail-1@example.test\r\nTo: friend@example.test\r\nMessage-ID: <fresh-draft@example.test>\r\nSubject: Fresh draft\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nUnsent Grüße.\r\n`);
    emails.push(draftId);
    await insert('emails', { id: draftId, user_id: userId, mail_account_id: accounts[1], message_id: '<fresh-draft@example.test>', subject: 'Fresh draft',
      from_address: 'fresh-mail-1@example.test', to_addresses: JSON.stringify(['friend@example.test']), body_text: 'Unsent Grüße.', folder: 'drafts', is_draft: 1, is_read: 1,
      raw_storage_path: store('mail-raw', `${draftId}.eml`, draft), raw_sha256: sha256(draft), received_at: '2030-01-05 09:00:00', import_complete: 1 });
    await db.execute('UPDATE mail_folders SET mail_account_id = ?, special_use = ? WHERE id = ?', [accounts[1], 'archive', folders.research]);
    await db.execute('UPDATE emails SET filing_account_id = ? WHERE id = ?', [accounts[1], emails[0]]);
    await db.execute('UPDATE emails SET is_legacy = TRUE WHERE id = ?', [emails[1]]);
    await insert('user_settings', { user_id: userId, setting_key: 'default_mail_account_id', setting_value: accounts[1] });
    // 0.24 settings of an account and a calendar, a signature and a template.
    // The folder reference must follow the restored folder.
    await insert('mail_account_settings', { mail_account_id: accounts[1], user_id: userId, setting_key: 'notify_folders', setting_value: JSON.stringify(['role:junk', `folder:${folders.research}`]) });
    await insert('mail_account_settings', { mail_account_id: accounts[1], user_id: userId, setting_key: 'notify_detail', setting_value: 'sender' });
    await db.execute('UPDATE mail_accounts SET signature_html = ?, signature_text = ? WHERE id = ?', ['<p>Fresh <b>Grüße</b></p>', 'Fresh Grüße', accounts[1]]);
    await insert('mail_templates', { id: uuid(), user_id: userId, name: 'Weekly Grüße', subject: 'Weekly report', body_html: '<p>Numbers attached.</p>', body_text: 'Numbers attached.' });
    for (const accountId of accounts) {
      const [mappings] = await db.execute('SELECT * FROM mail_folder_remote_boxes WHERE mail_account_id = ?', [accountId]);
      await insert('mail_folder_reconciliations', { mail_account_id: accountId, user_id: userId, inventory: JSON.stringify(['Research', 'Copies']),
        previous_mappings: JSON.stringify(mappings), completed_at: '2030-01-01 11:00:00' });
    }
    await insert('mail_folder_recovery_items', { email_id: emails[0], user_id: userId, source_account_id: accounts[0], original_folder: 'old-research',
      original_filing_account_id: accounts[0], target_folder: 'research', target_account_id: accounts[1], action: 'manual', created_at: '2030-01-01 11:00:00' });
    const [[rule]] = await db.execute<import('mysql2/promise').RowDataPacket[]>('SELECT id FROM mail_sender_rules WHERE mail_account_id = ?', [accounts[0]]);
    await insert('mail_folder_rule_overrides', { rule_id: rule.id, mail_account_id: accounts[1], target_folder: 'research' });
    // An accepted provider change that never ran. A restore must keep it for
    // inspection but never send it to the provider again.
    await insert('mail_writebacks', { id: uuid(), user_id: userId, mail_account_id: accounts[0], email_id: emails[0], action: 'read',
      target_value: '1', base_value: '0', remote_folder: 'Research', remote_uid: 22, remote_uidvalidity: 123 });

    // A CalDAV account laid out as Radicale serves it (principal /calendar-user/).
    // Its event is a synced task with UniHub's own state (done, a subtask):
    // the backup leaves the event out and keeps that state as an overlay.
    const calendarAccountId = uuid(), calendarId = uuid(), eventId = uuid();
    const dav = `https://${peer.host}:${peer.davPort}/calendar-user/`;
    // Inside the CalDAV sync window (a year back, two years ahead): a user
    // backup leaves the event out, and it comes back from the provider.
    const eventStart = new Date(Date.now() + 30 * 86400000); eventStart.setUTCHours(10, 0, 0, 0);
    const eventAt = (minutes: number) => new Date(eventStart.getTime() + minutes * 60000);
    const sqlTime = (date: Date) => date.toISOString().slice(0, 19).replace('T', ' ');
    const providerEvent = { user: 'calendar-user', calendar: 'research', displayName: 'Research Calendar', uid: 'fresh-remote-event@example.test',
      title: 'Remote weekly event', description: 'Preserve Grüße\nSecond line', location: 'Vienna', start: eventStart.toISOString(), end: eventAt(60).toISOString(),
      attendees: [{ email: 'attendee@example.test', name: 'Attendee', status: 'ACCEPTED' as const }] };
    await insert('calendar_accounts', { id: calendarAccountId, user_id: userId, provider: 'caldav', display_name: 'Fresh calendar', account_email: 'calendar@example.test',
      username: 'calendar-user', discovery_url: dav, base_url: dav, encrypted_password: encrypt(secrets.calendar), is_active: 1 });
    await insert('calendar_calendars', { id: calendarId, user_id: userId, account_id: calendarAccountId, name: providerEvent.displayName, external_id: `${dav}${providerEvent.calendar}/`,
      color: '#2244ff', is_visible: 1, uid: uuid() });
    await insert('calendar_events', { id: eventId, user_id: userId, calendar_id: calendarId, uid: providerEvent.uid, title: providerEvent.title, description: providerEvent.description,
      start_time: sqlTime(eventStart), end_time: sqlTime(eventAt(60)), reminders: JSON.stringify([10, 60]), reminder_minutes: 10, location: providerEvent.location,
      todo_status: 'done', done_at: sqlTime(eventAt(65)) });
    await insert('calendar_event_subtasks', { id: uuid(), event_id: eventId, user_id: userId, title: 'Check the notes', is_done: 1, position: 0 });
    await insert('calendar_settings', { calendar_id: calendarId, user_id: userId, setting_key: 'notify_enabled', setting_value: 'false' });
    await insert('calendar_event_attendees', { id: uuid(), user_id: userId, event_id: eventId, email: 'attendee@example.test', display_name: 'Attendee', response_status: 'accepted' });
    await insert('calendar_event_external_refs', { id: uuid(), user_id: userId, event_id: eventId, calendar_id: calendarId, account_id: calendarAccountId,
      provider: 'caldav', external_event_id: `/calendar-user/${providerEvent.calendar}/${encodeURIComponent(providerEvent.uid)}.ics`, external_etag: 'etag-one' });

    const tagId = uuid(), secondRecording = uuid();
    await insert('recording_tags', { id: tagId, user_id: userId, name: 'Research', color: '#2244ff' });
    const audio = Buffer.alloc(76);
    audio.write('RIFF'); audio.writeUInt32LE(68, 4); audio.write('WAVEfmt ', 8); audio.writeUInt32LE(16, 16); audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22);
    audio.writeUInt32LE(8000, 24); audio.writeUInt32LE(16000, 28); audio.writeUInt16LE(2, 32); audio.writeUInt16LE(16, 34); audio.write('data', 36); audio.writeUInt32LE(32, 40);
    for (let index = 0; index < 16; index++) audio.writeInt16LE(Math.round(Math.sin(index) * 1000), 44 + index * 2);
    await insert('recordings', { id: secondRecording, user_id: userId, uid: uuid(), title: 'Recorded on a phone', description: 'Keep original audio bytes', original_filename: 'tone.wav',
      content_type: 'audio/wav', size_bytes: audio.length, duration_seconds: 0.002, storage_path: store('recordings', `${secondRecording}.wav`, audio), source: 'recorded',
      category: 'none', recorded_at: '2030-01-01 10:00:00', metadata: JSON.stringify({ sampleRate: 8000 }) });
    for (const [index, id] of [recordingId, secondRecording].entries()) {
      await insert('recording_tag_links', { user_id: userId, recording_id: id, tag_id: tagId });
      await insert('recording_transcription_jobs', { id: uuid(), user_id: userId, recording_id: id, status: 'completed', provider: 'synthetic', model: 'test',
        language: 'de', transcript_text: `Saved Grüße transcript ${index}`, created_at: '2030-01-01 11:00:00', updated_at: '2030-01-01 11:01:00' });
    }
    // A recording in the bin: its file under the bin's name, the time it has left (data schema 7).
    const binned = uuid(), binPath = store('recordings', path.join('bin', `${binned}.wav`), audio);
    const binnedRow = { id: binned, user_id: userId, uid: binned, title: 'Deleted memo', description: null, original_filename: 'memo.wav', content_type: 'audio/wav', size_bytes: audio.length,
      duration_seconds: 0.002, storage_path: path.join(UPLOADS, 'recordings', userId, `${binned}.wav`), source: 'recorded', category: 'none', recorded_at: '2030-01-01T10:00:00.000Z', metadata: null };
    await db.execute(`INSERT INTO bin_items (id, user_id, module, item_type, item_id, title, reason, payload, payload_version, file_refs, deleted_at, purge_after)
      VALUES (?, ?, 'recordings', 'recording', ?, 'Deleted memo', 'deleted', ?, 1, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL 20 DAY)`,
    [uuid(), userId, binned, JSON.stringify({ provider: 'local', origin: null, bin_path: binPath, tags: [], recording: binnedRow }), JSON.stringify([binPath])]);
    // A failed transcription is not recovery data.
    await insert('recording_transcription_jobs', { id: uuid(), user_id: userId, recording_id: secondRecording, status: 'failed', provider: 'synthetic', model: 'test', error: 'synthetic failure' });
    console.log(JSON.stringify({ emails, accounts, calendarAccountId, providerMail, providerEvent }));
  } finally { await db.end(); }
}
main().catch((error: Error) => { console.error(error.stack || error.message); process.exit(1); });
