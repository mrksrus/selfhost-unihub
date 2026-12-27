import type { FixtureValue, With, RouteTable } from './helpers/test-types.cts';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { randomUUID } = (require('node:crypto') as typeof import('node:crypto'));
const mysql = require('mysql2/promise') as typeof import('mysql2/promise');

test('real MySQL folder views preserve Gmail memberships, distinct items, intent overlays and owner boundaries', { skip: !process.env.MYSQL_TEST_HOST }, async t => {
  assert.match(process.env.MYSQL_TEST_DATABASE || '', /_test$/);
  const pool = mysql.createPool({ host: process.env.MYSQL_TEST_HOST, port: Number(process.env.MYSQL_TEST_PORT || 3306),
    database: process.env.MYSQL_TEST_DATABASE, user: process.env.MYSQL_TEST_USER, password: process.env.MYSQL_TEST_PASSWORD, timezone: '+00:00' });
  let owned = false;
  process.env.BOOTSTRAP_ADMIN_EMAIL = 'folder-gate-admin@example.test';
  process.env.BOOTSTRAP_ADMIN_PASSWORD = 'synthetic-folder-gate-password';
  const state = require('../dist/src/state') as typeof import('../src/state'), old = state.getDb();
  t.after(async () => {
    if (owned) {
      const cx = await pool.getConnection();
      try {
        await cx.query('SET FOREIGN_KEY_CHECKS=0');
        const [tables] = await cx.query<RowDataPacket[]>('SHOW TABLES');
        for (const row of tables) { const name = Object.values(row)[0]; assert.match((name as string), /^[a-z_]+$/); await cx.query('DROP TABLE `' + name + '`'); }
      } finally { cx.release(); }
    }
    state.setDb(old); await pool.end();
  });
  const [tables] = await pool.query<RowDataPacket[]>('SHOW TABLES');
  assert.equal(tables.length, 0, 'Requires an empty disposable test schema'); owned = true;
  state.setDb(pool); await (require('../dist/src/services/database') as typeof import('../src/services/database')).ensureSchema();
  const owner = randomUUID(), stranger = randomUUID(), account = randomUUID(), item = randomUUID(), copy = randomUUID();
  await pool.execute<ResultSetHeader>("INSERT INTO users (id,email,password_hash) VALUES (?,'labels@example.test','test'),(?,'stranger@example.test','test')", [owner,stranger]);
  await pool.execute<ResultSetHeader>("INSERT INTO mail_accounts (id,user_id,email_address,provider,sync_mode,is_active) VALUES (?,?,'mail@example.test','custom','sync',FALSE)", [account,owner]);
  for (const id of [item,copy]) await pool.execute<ResultSetHeader>(`INSERT INTO emails
    (id,user_id,mail_account_id,from_address,to_addresses,folder,message_id,is_read,is_starred)
    VALUES (?,?,?,'fixture@example.test','[]','inbox','duplicate-message-id@example.test',FALSE,FALSE)`, [id,owner,account]);
  const repository = require('../dist/src/services/mail-engine/repository') as typeof import('../src/services/mail-engine/repository');
  const boxes = new Map();
  for (const [slug,name] of [['inbox','INBOX'],['all-mail','[Gmail]/All Mail'],['label','Projects/Grüße']] as const) {
    const folder = randomUUID();
    await pool.execute<ResultSetHeader>('INSERT INTO mail_folders (id,user_id,slug,display_name,is_system,mail_account_id) VALUES (?,?,?,?,?,?)',
      [folder,owner,slug,name,slug === 'inbox' ? 1 : 0,slug === 'inbox' ? null : account]);
    await pool.execute<ResultSetHeader>('INSERT INTO mail_folder_remote_boxes (folder_id,mail_account_id,remote_name) VALUES (?,?,?)', [folder,account,name]);
    const box = await repository.withTransaction((cx) => repository.ensureMailbox({userId:owner,accountId:account,folderName:name,epoch:17},cx),pool);
    boxes.set(slug,box);
    await repository.withTransaction((cx) => repository.upsertOccurrence({userId:owner,accountId:account,mailboxId:box.id,
      epoch:17,uid:11,emailId:item,gmailMsgId:'9007199254740993123'},cx),pool);
  }
  await repository.withTransaction((cx) => repository.upsertOccurrence({userId:owner,accountId:account,mailboxId:boxes.get('inbox').id,
    epoch:17,uid:12,emailId:copy},cx),pool);
  const routes = require('../dist/src/routes/mail') as RouteTable<typeof import('../src/routes/mail')>;
  const list = async (folder: string, user = owner) => {
    const result = await routes['GET /api/mail/emails']({url:`/api/mail/emails?folder=${encodeURIComponent(folder)}`,headers:{host:'localhost'}} as FixtureValue,user);
    assert.equal(result.error,undefined); return result;
  };
  const counts = async (user?: FixtureValue) => {
    const result = await routes['GET /api/mail/unread-counts']({url:'/api/mail/unread-counts?include_by_account=true',headers:{host:'localhost'}} as FixtureValue,user || owner);
    assert.equal((result as With<typeof result, 'error'>).error,undefined); return result;
  };
  await t.test('one logical Gmail item appears in each label, but all-items remains unique and generic copy remains separate', async () => {
    assert.equal((await list('all')).pagination.total,2);
    assert.equal((await list('inbox')).pagination.total,2);
    for (const folder of ['all-mail','label']) { const rows = await list(folder); assert.equal(rows.pagination.total,1); assert.equal((rows.emails[0] as FixtureValue).id,item); assert.equal(rows.emails[0].folder,folder); }
    const badges = await counts();
    assert.deepEqual((badges as With<typeof badges, 'unreadByFolder'>).unreadByFolder, {'all-mail':1,inbox:2,label:1});
    assert.equal((badges as FixtureValue).unreadByFolderAccount.label[account],1);
    const folders = await routes['GET /api/mail/folders']({url:'/api/mail/folders'} as FixtureValue,owner);
    assert.equal(folders.error,undefined);
    assert.equal(folders.folders.find((row) => row.slug === 'label')!.unread_count,1);
    assert.equal((await list('label',stranger)).pagination.total,0);
    assert.deepEqual(((await counts(stranger)) as FixtureValue).unreadByFolder,{});
  });
  await t.test('the three count routes asked at once give the single queries\' numbers, and each person their own', async () => {
    const accountsRoutes = require('../dist/src/routes/mail-accounts') as RouteTable<typeof import('../src/routes/mail-accounts')>;
    const view = require('../dist/src/services/mail-folder-view') as typeof import('../src/services/mail-folder-view');
    const theirs = randomUUID(), theirMail = randomUUID();
    await pool.execute<ResultSetHeader>("INSERT INTO mail_accounts (id,user_id,email_address,provider,sync_mode,is_active) VALUES (?,?,'their@example.test','custom','sync',FALSE)", [theirs,stranger]);
    await pool.execute<ResultSetHeader>(`INSERT INTO emails (id,user_id,mail_account_id,from_address,to_addresses,folder,message_id,is_read,is_starred)
      VALUES (?,?,?,'fixture@example.test','[]','inbox','their-message@example.test',FALSE,FALSE)`, [theirMail,stranger,theirs]);
    const request = (url: string) => ({url,headers:{host:'localhost'}} as FixtureValue);
    const ask = (user: string) => Promise.all([
      accountsRoutes['GET /api/mail/accounts'](request('/api/mail/accounts'),user) as Promise<FixtureValue>,
      routes['GET /api/mail/folders'](request('/api/mail/folders'),user) as Promise<FixtureValue>,
      routes['GET /api/mail/unread-counts'](request('/api/mail/unread-counts?include_by_account=true'),user) as Promise<FixtureValue>]);
    const single = async (user: string) => ({
      folders: (await pool.execute<RowDataPacket[]>(view.membershipCountQuery(null,false),view.folderViewParams(user)))[0],
      accounts: (await pool.execute<RowDataPacket[]>(view.accountUnreadQuery(false),view.folderViewParams(user)))[0] });
    const [own, other] = await Promise.all([ask(owner), ask(stranger)]);
    for (const [user, [accounts, folders, unread]] of [[owner, own], [stranger, other]] as const) {
      const expected = await single(user);
      assert.deepEqual(Object.fromEntries(Object.entries(unread.unreadByFolder)),
        Object.fromEntries(expected.folders.filter(row => Number(row.unread_count) > 0).map(row => [row.folder, Number(row.unread_count)])));
      for (const row of expected.accounts) assert.equal(accounts.accounts.find((entry: FixtureValue) => entry.id === row.mail_account_id).unread_count, Number(row.unread_count));
      for (const row of expected.folders) {
        const folder = folders.folders.find((entry: FixtureValue) => entry.slug === row.folder);
        if (folder) assert.deepEqual([folder.total_count, folder.unread_count], [Number(row.total_count), Number(row.unread_count)]);
      }
    }
    assert.equal(own[0].accounts.find((entry: FixtureValue) => entry.id === account).unread_count, 2, 'a message under several labels counts once');
    assert.deepEqual(own[2].unreadByFolder, {'all-mail':1,inbox:2,label:1});
    assert.deepEqual([other[0].accounts.map((entry: FixtureValue) => [entry.id, entry.unread_count]), other[2].unreadByFolder], [[[theirs, 1]], {inbox:1}]);
    // A settled pass is not reused: the next ask counts again.
    await pool.execute<ResultSetHeader>('UPDATE emails SET is_read=TRUE WHERE id=?',[theirMail]);
    assert.deepEqual((await ask(stranger))[2].unreadByFolder, {});
    await pool.execute<ResultSetHeader>('DELETE FROM emails WHERE id=?',[theirMail]);
    await pool.execute<ResultSetHeader>('DELETE FROM mail_accounts WHERE id=?',[theirs]);
  });
  await t.test('standalone pooled occurrence writes roll back a Gmail identity when a tuple conflict rejects the write', async () => {
    await assert.rejects(repository.upsertOccurrence({userId:owner,accountId:account,mailboxId:boxes.get('inbox').id,
      epoch:17,uid:11,emailId:copy,gmailMsgId:'42'},pool), {code:'MAIL_TUPLE_CONFLICT'});
    const [[mappings]] = await pool.execute<RowDataPacket[]>('SELECT COUNT(*) AS n FROM mail_gmail_messages WHERE mail_account_id=? AND gmail_msgid=?',[account,'42']);
    assert.equal(mappings.n,0, 'A rejected occurrence cannot leave a partial provider identity binding');
  });
  await t.test('latest accepted MOVE overrides every stale membership, then read overlay updates all badges', async () => {
    await pool.execute<ResultSetHeader>(`INSERT INTO mail_writebacks (id,user_id,mail_account_id,email_id,action,target_value,base_value,target_folder,
      remote_folder,remote_uid,remote_uidvalidity,status,state,is_current,intent_revision)
      VALUES (?,?,?,?,'move','label','INBOX','label','INBOX',11,17,'pending','queued',TRUE,1)`, [randomUUID(),owner,account,item]);
    assert.equal((await list('inbox')).pagination.total,1);
    assert.equal((await list('all-mail')).pagination.total,0);
    assert.equal((await list('label')).pagination.total,1);
    assert.deepEqual(((await counts()) as FixtureValue).unreadByFolder,{inbox:1,label:1});
    await pool.execute<ResultSetHeader>(`INSERT INTO mail_writebacks (id,user_id,mail_account_id,email_id,action,target_value,base_value,
      remote_folder,remote_uid,remote_uidvalidity,status,state,is_current,intent_revision)
      VALUES (?,?,?,?,'read','1','0','INBOX',11,17,'pending','queued',TRUE,2)`, [randomUUID(),owner,account,item]);
    assert.deepEqual(((await counts()) as FixtureValue).unreadByFolder,{inbox:1});
    assert.equal((await list('label')).emails[0].is_read,true);
    await pool.execute<ResultSetHeader>("UPDATE mail_writebacks SET status='done',state='confirmed',is_current=FALSE WHERE user_id=?",[owner]);
  });
  await t.test('lost remote membership stays retained in All mail without reappearing in a stale provider folder', async () => {
    await pool.execute<ResultSetHeader>("UPDATE mail_remote_occurrences SET presence='absent' WHERE email_id=? AND mailbox_id=?",[item,boxes.get('inbox').id]);
    assert.equal((await list('inbox')).pagination.total,1);
    assert.equal((await list('label')).pagination.total,1, 'Another live label still owns membership');
    await pool.execute<ResultSetHeader>("UPDATE mail_remote_occurrences SET presence='absent' WHERE email_id=?",[item]);
    await pool.execute<ResultSetHeader>('UPDATE emails SET remote_missing=TRUE WHERE id=?',[item]);
    assert.equal((await list('inbox')).pagination.total,1);
    assert.equal((await list('label')).pagination.total,0);
    assert.equal((await list('all-mail')).pagination.total,0);
    assert.equal((await list('all')).pagination.total,2, 'Provider absence never deletes the local archive');
    assert.equal((await list('all')).emails.find((row: FixtureValue) => row.id===item)!.remote_missing,true);
    assert.deepEqual(((await counts()) as FixtureValue).unreadByFolder,{inbox:1});
    await pool.execute<ResultSetHeader>("UPDATE mail_remote_occurrences SET presence='present' WHERE email_id=?",[item]);
    await pool.execute<ResultSetHeader>('UPDATE emails SET remote_missing=FALSE WHERE id=?',[item]);
  });
  await t.test('a message moved away on the server is acted on where it is now, not at its old address', async () => {
    const { queueChanges } = require('../dist/src/services/mail-writebacks') as typeof import('../src/services/mail-writebacks');
    await pool.execute<ResultSetHeader>("UPDATE emails SET remote_folder='INBOX',remote_uid=11,remote_uidvalidity=17 WHERE id=?",[item]);
    await pool.execute<ResultSetHeader>("UPDATE mail_remote_mailboxes SET special_use='all' WHERE id=?",[boxes.get('all-mail').id]);
    // Archived on the phone: the INBOX copy is gone, the labelled copies remain.
    await pool.execute<ResultSetHeader>("UPDATE mail_remote_occurrences SET presence='absent' WHERE email_id=? AND mailbox_id=?",[item,boxes.get('inbox').id]);
    // A copy last seen days ago (its folder not re-checked since) loses to the one seen now.
    const old = await repository.withTransaction((cx) => repository.ensureMailbox({userId:owner,accountId:account,folderName:'Old',epoch:17},cx),pool);
    await repository.withTransaction((cx) => repository.upsertOccurrence({userId:owner,accountId:account,mailboxId:old.id,epoch:17,uid:5,emailId:item},cx),pool);
    await pool.execute<ResultSetHeader>('UPDATE mail_remote_occurrences SET observed_at=UTC_TIMESTAMP() - INTERVAL 2 DAY WHERE mailbox_id=?',[old.id]);
    const row = { id: item, user_id: owner, mail_account_id: account, filing_account_id: null, sync_mode: 'sync', is_active: 1,
      remote_folder: 'INBOX', remote_uid: 11, remote_uidvalidity: 17, is_starred: 0 };
    await repository.withTransaction((cx) => queueChanges(cx, owner, [row as FixtureValue], { star: true }), pool);
    const [[op]] = await pool.execute<RowDataPacket[]>("SELECT remote_folder,remote_uid,source_occurrence_id FROM mail_writebacks WHERE email_id=? AND action='star' AND is_current=TRUE",[item]);
    assert.equal(op.remote_folder,'Projects/Grüße', 'The copy seen most recently, and a real folder before All Mail');
    assert(op.source_occurrence_id, 'The change names a copy the server has');
    const [[stored]] = await pool.execute<RowDataPacket[]>('SELECT remote_folder,folder FROM emails WHERE id=?',[item]);
    assert.deepEqual({ ...stored }, { remote_folder: 'Projects/Grüße', folder: 'label' });
    assert.equal(await repository.repointToLiveOccurrence({userId:owner,accountId:account,emailId:item,from:{folder:'INBOX',uid:11,uidvalidity:17}},pool),null,
      'Only an item still holding the dead address moves');
    // A change already stuck at the dead address: Retry moves it to the live copy.
    const { retryWriteback } = require('../dist/src/services/mail-writebacks') as typeof import('../src/services/mail-writebacks');
    // Only the queued change is checked here, not the provider worker it would start.
    t.mock.method(require('../dist/src/services/mail') as typeof import('../src/services/mail'), 'runMailOperationsNow', async () => true);
    const stick = async () => {
      await pool.execute<ResultSetHeader>("UPDATE emails SET remote_folder='INBOX',remote_uid=11,remote_uidvalidity=17,folder='inbox' WHERE id=?",[item]);
      await pool.execute<ResultSetHeader>(`UPDATE mail_writebacks SET state='needs_attention',status='conflict',remote_folder='INBOX',remote_uid=11,
        source_occurrence_id=NULL WHERE email_id=? AND is_current=TRUE`,[item]);
      const [[stuck]] = await pool.execute<RowDataPacket[]>("SELECT id FROM mail_writebacks WHERE email_id=? AND is_current=TRUE",[item]);
      return stuck.id as string;
    };
    const retried = await stick();
    await retryWriteback(owner, retried);
    const [[requeued]] = await pool.execute<RowDataPacket[]>('SELECT state,remote_folder,source_occurrence_id FROM mail_writebacks WHERE id=?',[retried]);
    assert.equal(requeued.state,'queued'); assert.equal(requeued.remote_folder,'Projects/Grüße'); assert(requeued.source_occurrence_id);
    // On an account switched to Download, Retry leaves the local filing alone.
    const local = await stick();
    await pool.execute<ResultSetHeader>("UPDATE mail_accounts SET sync_mode='download' WHERE id=?",[account]);
    await retryWriteback(owner, local);
    const [[kept]] = await pool.execute<RowDataPacket[]>('SELECT remote_folder,folder FROM emails WHERE id=?',[item]);
    assert.deepEqual({ ...kept }, { remote_folder: 'INBOX', folder: 'inbox' });
    await pool.execute<ResultSetHeader>("UPDATE mail_accounts SET sync_mode='sync' WHERE id=?",[account]);
    await pool.execute<ResultSetHeader>('DELETE FROM mail_remote_occurrences WHERE mailbox_id=?',[old.id]);
    await pool.execute<ResultSetHeader>('DELETE FROM mail_remote_mailboxes WHERE id=?',[old.id]);
    await pool.execute<ResultSetHeader>("DELETE FROM mail_writebacks WHERE email_id=?",[item]);
    await pool.execute<ResultSetHeader>("DELETE FROM mail_engine_jobs WHERE user_id=?",[owner]);
    await pool.execute<ResultSetHeader>("UPDATE mail_remote_occurrences SET presence='present' WHERE email_id=?",[item]);
    await pool.execute<ResultSetHeader>("UPDATE emails SET remote_folder=NULL,remote_uid=NULL,remote_uidvalidity=NULL,folder='inbox' WHERE id=?",[item]);
  });
  await t.test('a confirmed Gmail move to Trash leaves All Mail and labels at once', async () => {
    const reconcile = require('../dist/src/services/mail-engine/reconciliation') as typeof import('../src/services/mail-engine/reconciliation');
    await pool.execute<ResultSetHeader>("UPDATE mail_remote_mailboxes SET special_use='all' WHERE id=?",[boxes.get('all-mail').id]);
    await pool.execute<ResultSetHeader>("UPDATE emails SET remote_folder='INBOX',remote_uid=11,remote_uidvalidity=17 WHERE id=?",[item]);
    const trashFolder = randomUUID();
    await pool.execute<ResultSetHeader>("INSERT INTO mail_folders (id,user_id,slug,display_name,is_system,mail_account_id) VALUES (?,?,'gmail-trash','Trash',0,?)",[trashFolder,owner,account]);
    await pool.execute<ResultSetHeader>("INSERT INTO mail_folder_remote_boxes (folder_id,mail_account_id,remote_name) VALUES (?,?,'[Gmail]/Trash')",[trashFolder,account]);
    const trash = await repository.withTransaction((cx) => repository.ensureMailbox({userId:owner,accountId:account,folderName:'[Gmail]/Trash',epoch:17},cx),pool);
    const [[source]] = await pool.execute<RowDataPacket[]>('SELECT id FROM mail_remote_occurrences WHERE email_id=? AND mailbox_id=?',[item,boxes.get('inbox').id]);
    const move = randomUUID();
    await pool.execute<ResultSetHeader>(`INSERT INTO mail_writebacks (id,user_id,mail_account_id,email_id,action,target_value,base_value,target_folder,
      remote_folder,remote_uid,remote_uidvalidity,status,state,is_current,intent_revision,dispatched,source_occurrence_id)
      VALUES (?,?,?,?,'move','[Gmail]/Trash','INBOX','gmail-trash','INBOX',11,17,'pending','verifying',TRUE,1,TRUE,?)`,[move,owner,account,item,source.id]);
    await repository.withTransaction((cx) => repository.upsertOccurrence({userId:owner,accountId:account,mailboxId:trash.id,epoch:17,uid:90,emailId:item},cx),pool);
    const result = await reconcile.settleMoveEvidence({operationId:move,userId:owner,accountId:account,
      mapping:{uidvalidity:17,sourceUids:[11],destinationUids:[90]},
      destination:{mailboxId:trash.id,folder:'[Gmail]/Trash',uidvalidity:17,uid:90},source:{absent:true},evidence:{verified:true}} as FixtureValue);
    assert.equal(result.settled,true);
    for (const folder of ['inbox','all-mail','label']) assert.equal((await list(folder)).emails.some((row: FixtureValue) => row.id === item),false,folder);
    assert.equal((await list('gmail-trash')).pagination.total,1);
    await pool.execute<ResultSetHeader>('DELETE FROM mail_writebacks WHERE email_id=?',[item]);
    await pool.execute<ResultSetHeader>('DELETE FROM mail_remote_occurrences WHERE mailbox_id=?',[trash.id]);
    await pool.execute<ResultSetHeader>('DELETE FROM mail_remote_mailboxes WHERE id=?',[trash.id]);
    await pool.execute<ResultSetHeader>("UPDATE mail_remote_occurrences SET presence='present' WHERE email_id=?",[item]);
    await pool.execute<ResultSetHeader>("UPDATE emails SET remote_folder=NULL,remote_uid=NULL,remote_uidvalidity=NULL,folder='inbox' WHERE id=?",[item]);
  });
  await t.test('a folder the server stops listing leaves folder views and badges, and returns when listed again', async () => {
    const accountsRoutes = require('../dist/src/routes/mail-accounts') as RouteTable<typeof import('../src/routes/mail-accounts')>;
    const badge = async () => ((await accountsRoutes['GET /api/mail/accounts']({url:'/api/mail/accounts',headers:{host:'localhost'}} as FixtureValue,owner)) as FixtureValue)
      .accounts.find((row: FixtureValue) => row.id === account).unread_count;
    assert.equal((await list('label')).pagination.total,1);
    assert.equal(await badge(),2, 'A message with several labels counts once');
    assert.equal(await repository.retireUnlistedMailboxes({userId:owner,accountId:account,listed:['INBOX','[Gmail]/All Mail']},pool),1);
    assert.equal((await list('label')).pagination.total,0);
    assert.equal((await list('inbox')).pagination.total,2, 'Listed folders are untouched');
    assert.equal(((await counts()) as FixtureValue).unreadByFolder.label,undefined);
    const { queueChanges } = require('../dist/src/services/mail-writebacks') as typeof import('../src/services/mail-writebacks');
    const row = { id: item, user_id: owner, mail_account_id: account, filing_account_id: account, sync_mode: 'sync', is_active: 1,
      remote_folder: 'INBOX', remote_uid: 11, remote_uidvalidity: 17, is_read: 0 };
    await assert.rejects(repository.withTransaction((cx) => queueChanges(cx, owner, [row as FixtureValue], { move: 'label' }), pool),
      /no longer exists on the mail server/);
    await pool.execute<ResultSetHeader>("UPDATE mail_remote_mailboxes SET state='active' WHERE id IN (?,?)",[boxes.get('inbox').id,boxes.get('all-mail').id]);
    assert.equal(await repository.retireUnlistedMailboxes({userId:owner,accountId:account,listed:['INBOX','[Gmail]/All Mail']},pool),0, 'Already retired');
    await repository.withTransaction((cx) => repository.ensureMailbox({userId:owner,accountId:account,folderName:'Projects/Grüße',epoch:17},cx),pool);
    assert.equal((await list('label')).pagination.total,1, 'Listed again: membership is back');
    await assert.rejects(repository.retireUnlistedMailboxes({userId:owner,accountId:account,listed:[]},pool), /complete folder listing/);
  });
  await t.test('explicit local Legacy filing is not overwritten by provider labels', async () => {
    await pool.execute<ResultSetHeader>("UPDATE emails SET is_legacy=TRUE,folder='retained' WHERE id=?",[item]);
    assert.equal((await list('label')).pagination.total,0);
    assert.equal(((await list('retained')).emails[0] as FixtureValue).id,item);
    const badges = await counts();
    assert.deepEqual((badges as With<typeof badges, 'unreadByFolder'>).unreadByFolder,{inbox:1,retained:1});
    assert.equal((badges as FixtureValue).unreadByFolderAccount.retained.legacy,1);
  });
  await t.test('local Legacy recovery survives a lost HTTP response with the same durable receipt and rejects key reuse', async () => {
    const receiving = randomUUID();
    await pool.execute<ResultSetHeader>("INSERT INTO mail_accounts (id,user_id,email_address,provider,is_active) VALUES (?,?,'receiving@example.test','custom',FALSE)", [receiving,owner]);
    const request = { url:'/api/mail/emails/bulk-move', headers:{host:'localhost','idempotency-key':'legacy-recovery-fixture'} };
    const body = {email_ids:[item],folder:'inbox',account_id:receiving};
    // Two concurrent identical requests: one files, the other waits and replays (no deadlock).
    const [result, raced] = await Promise.all([1, 2].map(() => routes['POST /api/mail/emails/bulk-move'](request as FixtureValue,owner,body)));
    assert.equal((result as With<typeof result, 'error'>).error,undefined); assert.equal((result as FixtureValue).local_only,true); assert.equal((result as With<typeof result, 'sync_pending'>).sync_pending,false);
    assert.deepEqual(raced,result);
    assert.equal((await pool.execute<RowDataPacket[]>('SELECT COUNT(*) AS n FROM mail_folder_recovery_items WHERE email_id=?',[item]))[0][0].n,1);
    const again = await routes['POST /api/mail/emails/bulk-move'](request as FixtureValue,owner,body);
    assert.deepEqual(again,result, 'A retried accepted local filing must not be rejected as no longer Legacy');
    const [[message]] = await pool.execute<RowDataPacket[]>('SELECT mail_account_id,filing_account_id,folder,is_legacy FROM emails WHERE id=?',[item]);
    assert.deepEqual(message,{mail_account_id:account,filing_account_id:receiving,folder:'inbox',is_legacy:0});
    const receipt = await (require('../dist/src/services/mail-writebacks') as typeof import('../src/services/mail-writebacks')).getOperationReceipt(owner,'legacy-recovery-fixture');
    assert.equal(receipt.found,true); assert.deepEqual(receipt.response,result); assert.deepEqual(receipt.operations,[]);
    assert.equal((await (require('../dist/src/services/mail-writebacks') as typeof import('../src/services/mail-writebacks')).getOperationReceipt(stranger,'legacy-recovery-fixture')).found,false);
    const conflict = await routes['POST /api/mail/emails/bulk-move'](request as FixtureValue,owner,{...body,folder:'label'});
    assert.equal((conflict as With<typeof conflict, 'status'>).status,409); assert.equal((conflict as With<typeof conflict, 'error'>).error,'Idempotency-Key already used for a different request');
    const [[unchanged]] = await pool.execute<RowDataPacket[]>('SELECT folder FROM emails WHERE id=?',[item]);
    assert.equal(unchanged.folder,'inbox');
  });
  await t.test('the rule list holds paused rules and those for one account, and a second rule for the same sender and account is refused', async () => {
    const rules = async (user = owner) => (await routes['GET /api/mail/sender-rules']({url:'/api/mail/sender-rules',headers:{host:'localhost'}} as FixtureValue,user)).rules as FixtureValue[];
    const add = (body: FixtureValue, user = owner) => routes['POST /api/mail/sender-rules']({} as FixtureValue,user,{match_type:'email',match_value:'news@example.org',target_folder:'inbox',...body}) as FixtureValue;
    const change = (id: string, body: FixtureValue) => routes['PUT /api/mail/sender-rules/:id']({params:{id}} as FixtureValue,owner,body) as FixtureValue;
    const refused = {error:'There is already a rule for this sender.',status:409};
    const everywhere = (await add({is_active:false})).rule, inOne = (await add({mail_account_id:account})).rule;
    assert.deepEqual((await rules()).map(rule => [rule.id,!!rule.is_active,rule.account_email]).sort(),
      [[everywhere.id,false,null],[inOne.id,true,'mail@example.test']].sort());
    assert.deepEqual(await add({match_value:' News@Example.org '}),refused);
    assert.deepEqual(await add({mail_account_id:account}),refused);
    assert.deepEqual(await change(inOne.id,{mail_account_id:null}),refused);
    assert.equal((await add({match_type:'domain',match_value:'example.org'})).error,undefined,'its domain is another rule');
    assert.equal((await add({},stranger)).error,undefined,'another person has their own');
    assert.equal((await rules(stranger)).length,1);
    // Two that were the same before this was refused can still be paused.
    await pool.execute<ResultSetHeader>("INSERT INTO mail_sender_rules (id,user_id,match_type,match_value,target_folder) VALUES (?,?,'email','news@example.org','inbox')",[randomUUID(),owner]);
    assert.equal((await change(everywhere.id,{is_active:true})).error,undefined);
  });
});
