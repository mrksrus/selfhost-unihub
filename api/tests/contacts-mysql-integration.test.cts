import type { FixtureValue } from './helpers/test-types.cts';
import type { RowDataPacket } from 'mysql2/promise';
// Requires an initially empty, disposable MariaDB database ending in _test.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase, startTestApi } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;

// The contacts API of 0.26 (F12, D17) through the real request handler and
// MariaDB, as the web page, the Android app and a second person reach it.
test('contacts API: vCard model, input contract, flat bodies refused, versions, owner scope, search and gates', {
  skip: !process.env.MYSQL_TEST_HOST, timeout: 300000,
}, async t => {
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  t.after(captureLog(() => {}));
  const pool = await withTestDatabase(t);
  const api = await startTestApi(t);
  const password = 'synthetic-contacts-password';
  const passwordHash = await (require('bcryptjs') as typeof import('bcryptjs')).hash(password, 4);
  const users: Record<string, string> = {};
  for (const name of ['owner', 'stranger', 'pager']) {
    users[name] = crypto.randomUUID();
    await pool.execute('INSERT INTO users (id, email, password_hash, full_name) VALUES (?, ?, ?, ?)', [users[name], `${name}@example.test`, passwordHash, name]);
  }
  async function signIn(name: string) {
    const client = api.client();
    const reply = await client.request('POST', '/api/auth/signin', { email: `${name}@example.test`, password });
    assert.equal(reply.status, 200, String(reply.body.error));
    return client;
  }
  type Client = Awaited<ReturnType<typeof signIn>>;
  async function call(client: Client, method: string, path: string, body?: unknown, status = 200, headers: Record<string, string> = {}): Promise<FixtureValue> {
    const reply = await client.request(method, path, body, headers);
    assert.equal(reply.status, status, `${method} ${path}: ${JSON.stringify(reply.body).slice(0, 400)}`);
    return reply.body;
  }
  const owner = await signIn('owner');
  const stranger = await signIn('stranger');
  const list = async (client: Client, query = '') => (await call(client, 'GET', `/api/contacts${query}`)).contacts as FixtureValue[];
  const pairs = (values: FixtureValue[]) => values.map(value => [value.value, value.label]);

  const annBody = { name: { given: 'Ann', family: 'Example' }, emails: ['ann@example.test', 'ann.work@example.test'], phones: ['+49 171 1234567'],
    organization: { name: 'Example GmbH' }, job_title: 'Engineer' };
  const ann = (await call(owner, 'POST', '/api/contacts', annBody)).contact;
  assert.equal(ann.uid, `urn:uuid:${ann.id}`);
  assert.equal(ann.version, 1);
  assert.equal(ann.display_name, 'Ann Example');
  assert.deepEqual(pairs(ann.emails), [['ann@example.test', ''], ['ann.work@example.test', '']]);
  assert.equal(ann.email, undefined, 'no flat fields in the answer');

  // ── The flat fields of the apps before 0.26 are refused and change nothing ──
  const flat = /older flat fields are no longer accepted/;
  assert.match((await call(owner, 'POST', '/api/contacts', { first_name: 'Old', email: 'old@example.test' }, 400)).error, flat);
  assert.match((await call(owner, 'PUT', `/api/contacts/${ann.id}`, { first_name: 'Ann', phone: '+49 171 1234567' }, 400)).error, flat);
  assert.match((await call(owner, 'PUT', `/api/contacts/${ann.id}`, { notes: 'only a note' }, 400)).error, flat);
  assert.deepEqual((await call(owner, 'GET', `/api/contacts/${ann.id}`)).contact.emails, ann.emails);

  // ── The page creates a full contact ──
  const bea = (await call(owner, 'POST', '/api/contacts', {
    name: { given: 'Bea', family: 'Beispiel', middle: 'Maria', prefix: 'Dr.' },
    organization: { name: 'Example AG', department: 'Research' }, job_title: 'Chemist',
    birthday: '--02-29', anniversary: '2010-06-15', notes: '  Private note\n\n',
    emails: [{ value: 'bea@example.test', label: 'home', preferred: true }, { value: 'bea@work.example.test', label: 'work' }, { value: 'b3@example.test', label: 'other' },
      { value: 'b4@example.test', label: 'custom', custom_label: 'Club' }, 'b5@example.test', '', null],
    phones: [{ value: '+43 1 111', label: 'mobile' }, { value: '+43 1 222', label: 'work' }, { value: '+43 1 333', label: 'home_fax' }, { value: '+43 1 444', label: 'pager' }],
    addresses: [{ label: 'home', street: 'Hauptstraße 1', locality: 'Wien', postal_code: '1010', country: 'Austria' }],
    urls: [{ value: 'https://example.test', label: 'homepage' }], impp: [{ value: 'xmpp:bea@example.test', label: 'work' }],
    related: [{ value: 'Carl', label: 'spouse' }], nicknames: [{ value: 'Bee' }], categories: ['Climbing', 'Family'],
    something_unknown: 'ignored',
  })).contact;
  assert.deepEqual(pairs(bea.emails), [['bea@example.test', 'home'], ['bea@work.example.test', 'work'], ['b3@example.test', 'other'], ['b4@example.test', 'custom'], ['b5@example.test', '']]);
  assert.equal(bea.emails[3].custom_label, 'Club');
  assert.equal(bea.emails[0].preferred, true);
  assert.deepEqual(bea.birthday, { year: null, month: 2, day: 29 });
  assert.deepEqual(bea.anniversary, { year: 2010, month: 6, day: 15 });
  assert.equal(bea.notes, '  Private note\n\n', 'notes keep their whitespace');
  assert.equal(bea.addresses[0].value, 'Hauptstraße 1\n1010 Wien\nAustria');
  assert.deepEqual(bea.categories, ['Climbing', 'Family']);
  assert.deepEqual([bea.name.middle, bea.name.prefix, bea.organization.department, bea.display_name], ['Maria', 'Dr.', 'Research', 'Bea Maria Beispiel']);
  const beaDetail = (await call(owner, 'GET', `/api/contacts/${bea.id}`)).contact;
  assert.deepEqual(beaDetail.properties, []);
  assert.equal(beaDetail.kept_properties, 0);

  // ── Versions: a full update needs the version it was made on ──
  const renamed = (await call(owner, 'PUT', `/api/contacts/${ann.id}`, { ...annBody, name: { given: 'Anna', family: 'Example' }, version: 1 })).contact;
  assert.deepEqual([renamed.display_name, renamed.version], ['Anna Example', 2]);
  const fullUpdate = { name: { given: 'Bea', family: 'Beispiel' }, emails: [{ value: 'bea@example.test', label: 'home' }] };
  assert.equal((await call(owner, 'PUT', `/api/contacts/${bea.id}`, fullUpdate, 400)).code, 'VERSION_REQUIRED');
  await call(owner, 'PUT', `/api/contacts/${bea.id}/favorite`, { is_favorite: 1 });
  const stale = await call(owner, 'PUT', `/api/contacts/${bea.id}`, { ...fullUpdate, version: 1 }, 409);
  assert.equal(stale.code, 'VERSION_CONFLICT');
  assert.equal(stale.contact.version, 2, 'answers the contact as it is now');
  assert.equal((await call(owner, 'PUT', `/api/contacts/${bea.id}`, fullUpdate, 400, { 'If-Match': 'yesterday' })).code, 'INVALID_CONTACT');
  const replaced = (await call(owner, 'PUT', `/api/contacts/${bea.id}`, fullUpdate, 200, { 'If-Match': '"2"' })).contact;
  assert.equal(replaced.version, 3);
  assert.deepEqual([pairs(replaced.emails), replaced.phones, replaced.addresses, replaced.categories, replaced.organization, replaced.birthday, replaced.notes],
    [[['bea@example.test', 'home']], [], [], [], { name: null, department: null }, null, null], 'a full body replaces the content');
  assert.equal(replaced.is_favorite, true, 'an absent favourite stays');

  // ── The input contract (D17) ──
  const refused: [FixtureValue, RegExp][] = [
    [{ name: { given: true } }, /^First name must be text$/],
    [{ name: { given: { text: 'x' } } }, /^First name must be text$/],
    [{ first_name: ['x'] }, flat],
    [{ name: { given: 'x\ud800' } }, /^First name contains invalid characters$/],
    [{ name: { given: 'x'.repeat(256) } }, /^First name is too long \(at most 255 characters\)$/],
    [{ name: { given: 'A' }, notes: 'é'.repeat(32768) }, /^Notes is too long \(at most 65535 bytes\)$/],
    [{ name: { given: 'A' }, is_favorite: 'yes' }, /^Favorite must be true or false$/],
    [{ emails: [{ value: 'a@example.test', preferred: 1 }] }, /^Email preferred must be true or false$/],
    [{ emails: [{ value: 'a@example.test', label: 'bogus' }] }, /^Email label "bogus" is not one of its labels$/],
    [{ emails: [{ value: 'a@example.test', label: 'custom' }] }, /^Email needs a custom label$/],
    [{ name: { given: 'A' }, birthday: '2023-02-29' }, /^Birthday is not a real date$/],
    [{ name: { given: 'A' }, anniversary: 'circa 1980' }, /^Anniversary must be a date/],
    [{ name: { given: 'A' }, email: 'a@example.test' }, flat],
    [{ emails: Array.from({ length: 101 }, (_, index) => `e${index}@example.test`) }, /^At most 100 values per field \(Email\)$/],
    [{ phones: [{ value: '1'.repeat(65) }] }, /^Phone is too long \(at most 64 characters\)$/],
    [{ name: { given: 'A' }, emails: 'a@example.test' }, /^Email values must be a list$/],
    [{ name: {}, notes: 'only a note' }, /^A contact needs a name/],
  ];
  for (const [body, message] of refused) assert.match((await call(owner, 'POST', '/api/contacts', body, 400)).error, message, JSON.stringify(body).slice(0, 80));
  const accepted = (await call(owner, 'POST', '/api/contacts', { name: { given: 0 }, birthday: '2024-02-29', notes: '   ', phones: [5550100] })).contact;
  assert.deepEqual([accepted.name.given, accepted.birthday, accepted.notes, accepted.phones[0].value], ['0', { year: 2024, month: 2, day: 29 }, null, '5550100']);

  // ── Owner scope: another person can neither read nor change it ──
  const ownerBefore = (await call(owner, 'GET', `/api/contacts/${ann.id}`)).contact;
  await call(stranger, 'GET', `/api/contacts/${ann.id}`, undefined, 404);
  await call(stranger, 'PUT', `/api/contacts/${ann.id}`, { name: { given: 'Taken' }, version: ownerBefore.version }, 404);
  await call(stranger, 'DELETE', `/api/contacts/${ann.id}`);
  await call(stranger, 'PUT', `/api/contacts/${ann.id}/favorite`, { is_favorite: true });
  assert.equal((await call(stranger, 'POST', '/api/contacts/bulk-delete', { ids: [ann.id, bea.id] })).deleted, 0);
  assert.equal((await call(stranger, 'POST', '/api/contacts/bulk-update', { ids: [ann.id], contact: { company: 'Taken' } })).updated, 0);
  assert.deepEqual(await list(stranger), []);
  assert.deepEqual(await list(stranger, '?q=Ann'), []);
  assert.equal((await call(stranger, 'GET', '/api/search?q=Anna')).results.length, 0);
  assert.deepEqual((await call(owner, 'GET', `/api/contacts/${ann.id}`)).contact, ownerBefore);

  // ── Search: names, accents, digits, categories, literal wildcards ──
  await call(owner, 'POST', '/api/contacts', { name: { given: 'Jürgen', family: 'Müller' }, emails: ['juergen@example.test'] });
  await call(owner, 'POST', '/api/contacts', { name: { given: '100% Example' } });
  await call(owner, 'POST', '/api/contacts', { name: { given: 'Nina' }, nicknames: ['Ninja'], categories: ['Neighbours'], organization: { department: 'Logistics' }, version: undefined });
  const found = async (q: string) => (await list(owner, `?q=${encodeURIComponent(q)}`)).map(contact => contact.display_name).sort();
  assert.deepEqual(await found('0171 123'), ['Anna Example'], 'trunk zero and spaces ignored');
  assert.deepEqual(await found('+49 171'), ['Anna Example']);
  assert.deepEqual(await found('jurgen muller'), ['Jürgen Müller'], 'accents and the whole name');
  assert.deepEqual(await found('Climbing'), []);
  assert.deepEqual(await found('Neighbours'), ['Nina']);
  assert.deepEqual(await found('Ninja'), ['Nina']);
  assert.deepEqual(await found('Logistics'), ['Nina']);
  assert.deepEqual(await found('100%'), ['100% Example']);
  assert.deepEqual(await found('%'), ['100% Example'], 'a literal % matches itself');
  assert.deepEqual(await found('_'), []);
  assert.deepEqual(await found('ann.work@'), ['Anna Example']);
  const global = (await call(owner, 'GET', '/api/search?q=jurgen')).results.filter((result: FixtureValue) => result.type === 'contact');
  assert.deepEqual(global.map((result: FixtureValue) => [result.title, result.subtitle]), [['Jürgen Müller', 'juergen@example.test']]);
  const emailOnly = (await call(owner, 'POST', '/api/contacts', { emails: ['only@example.test'] })).contact;
  assert.ok((await list(owner, '?group=number_or_email_only')).some(contact => contact.id === emailOnly.id));
  assert.ok((await list(owner, '?group=name_only')).every(contact => !contact.emails.length && !contact.phones.length && contact.display_name));
  assert.ok((await list(owner, '?group=name_only')).some(contact => contact.display_name === '100% Example'));

  // ── Bulk actions and the 0.25 favourite route ──
  assert.equal((await call(owner, 'POST', '/api/contacts/bulk-update', { ids: [ann.id, bea.id], contact: { department: 'Sales', company: null } })).updated, 2);
  const bulked = (await call(owner, 'GET', `/api/contacts/${ann.id}`)).contact;
  assert.deepEqual(bulked.organization, { name: null, department: 'Sales' });
  assert.match((await call(owner, 'POST', '/api/contacts/bulk-update', { ids: [ann.id], contact: { notes: 'x' } }, 400)).error, /cannot be changed/);

  // ── Gates: the module switch and a running restore of the section ──
  await call(owner, 'PUT', '/api/modules', { modules: { contacts: { enabled: false } } });
  assert.equal((await call(owner, 'GET', '/api/contacts', undefined, 403)).code, 'MODULE_DISABLED');
  assert.equal((await call(owner, 'POST', '/api/contacts', { name: { given: 'Off' } }, 403)).code, 'MODULE_DISABLED');
  await call(owner, 'PUT', '/api/modules', { modules: { contacts: { enabled: true } } });
  const restoreId = crypto.randomUUID();
  await pool.execute("INSERT INTO backup_restore_jobs (id, user_id, status, requested_sections) VALUES (?, ?, 'running', '[\"contacts\"]')", [restoreId, users.owner]);
  assert.equal((await call(owner, 'POST', '/api/contacts', { name: { given: 'Restoring' } }, 409)).code, 'RESTORE_IN_PROGRESS');
  assert.equal((await call(owner, 'PUT', `/api/contacts/${ann.id}`, { name: { given: 'Restoring' }, version: 2 }, 409)).code, 'RESTORE_IN_PROGRESS');
  assert.equal((await call(owner, 'DELETE', `/api/contacts/${ann.id}`, undefined, 409)).code, 'RESTORE_IN_PROGRESS');
  assert.ok((await list(owner)).length > 0, 'reading stays possible');
  await pool.execute('DELETE FROM backup_restore_jobs WHERE id = ?', [restoreId]);

  // ── Merges of the last 30 days for the phone (include=merged) ──
  await pool.execute(`INSERT INTO contact_merges (id, user_id, survivor_id, merged_ids, survivor_before, survivor_version_after, created_at, purge_after, undone_at) VALUES
    (?, ?, ?, '["gone-1","gone-2"]', '{}', 1, UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL 30 DAY, NULL),
    (?, ?, ?, '["undone"]', '{}', 1, UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL 30 DAY, UTC_TIMESTAMP()),
    (?, ?, ?, '["old"]', '{}', 1, UTC_TIMESTAMP() - INTERVAL 31 DAY, UTC_TIMESTAMP(), NULL),
    (?, ?, ?, '["theirs"]', '{}', 1, UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL 30 DAY, NULL)`,
  [crypto.randomUUID(), users.owner, ann.id, crypto.randomUUID(), users.owner, ann.id, crypto.randomUUID(), users.owner, ann.id, crypto.randomUUID(), users.stranger, 'x']);
  const withMerged = await call(owner, 'GET', '/api/contacts?include=merged');
  assert.deepEqual(withMerged.merged.map((item: FixtureValue) => [item.id, item.into]), [['gone-1', ann.id], ['gone-2', ann.id]]);
  assert.equal((await call(owner, 'GET', '/api/contacts')).merged, undefined);

  // ── The 0.25 automatic merge and JSON import are gone (they lost data) ──
  for (const [method, path] of [['POST', '/api/contacts/merge-duplicates'], ['POST', '/api/contacts/merge-duplicates/preview'], ['POST', '/api/contacts/import']]) {
    assert.equal((await owner.request(method, path, { vcf_data: 'BEGIN:VCARD\r\nEND:VCARD' })).status, 404, `${method} ${path}`);
  }
  // Their replacements (preview import, vCard 4.0/3.0 and CSV export) are tested in contacts-transfer-mysql-integration.test.cts.
  // Duplicates and merges: contacts-merge-mysql-integration.test.cts.

  // ── Paging past 2,000 contacts with equal names: nothing lost or repeated ──
  const pager = await signIn('pager');
  const pagedIds = Array.from({ length: 2105 }, () => crypto.randomUUID());
  for (let start = 0; start < pagedIds.length; start += 500) {
    await pool.query('INSERT INTO contacts (id, user_id, uid, uid_hash, first_name) VALUES ?', [pagedIds.slice(start, start + 500).map(id => [id, users.pager, `urn:uuid:${id}`,
      crypto.createHash('sha256').update(`urn:uuid:${id}`).digest('hex'), 'Same'])]);
  }
  const first = await call(pager, 'GET', '/api/contacts?limit=2000');
  const second = await call(pager, 'GET', '/api/contacts?limit=2000&offset=2000');
  assert.deepEqual([first.contacts.length, first.has_more, second.contacts.length, second.has_more, second.offset], [2000, true, 105, false, 2000]);
  assert.deepEqual([...first.contacts, ...second.contacts].map((contact: FixtureValue) => contact.id), [...pagedIds].sort(), 'ordered by id among equal names');
  const bounded = await call(pager, 'GET', '/api/contacts?limit=-5&offset=abc');
  assert.deepEqual([bounded.contacts.length, bounded.offset], [2000, 0]);

  // Deleting cascades to the values; nothing of the person's contacts remains.
  const [[before]] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM contact_values WHERE contact_id = ?', [ann.id]);
  assert.ok(Number(before.n) > 0);
  await call(owner, 'DELETE', `/api/contacts/${ann.id}`);
  await call(owner, 'GET', `/api/contacts/${ann.id}`, undefined, 404);
  const [[after]] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM contact_values WHERE contact_id = ?', [ann.id]);
  assert.equal(Number(after.n), 0);
});
