START TRANSACTION;
CREATE TEMPORARY TABLE speed_people AS
  SELECT seq AS person, UUID() AS id, CONCAT('speed-', seq, '@example.org') AS email FROM seq_1_to_50;

INSERT INTO users (id, email, password_hash, full_name, email_verified, created_at)
  SELECT p.id, p.email, u.password_hash, CONCAT('Team member ', p.person), TRUE, NOW() - INTERVAL 60 DAY
  FROM speed_people p JOIN users u ON u.email = 'alex@example.com';

INSERT INTO mail_accounts (user_id, email_address, provider, sync_mode, is_active, last_synced_at, created_at)
  SELECT id, CONCAT('mail-', person, '-', seq, '@example.org'), 'custom', 'sync', FALSE, NOW(), NOW() - INTERVAL 56 DAY
  FROM speed_people CROSS JOIN seq_1_to_2;

CREATE TEMPORARY TABLE speed_accounts AS
  SELECT a.id, a.user_id, a.email_address, IF(p.person <= 5, 1500, 150) AS messages
  FROM mail_accounts a JOIN speed_people p ON p.id = a.user_id;

INSERT INTO emails (user_id, mail_account_id, message_id, subject, from_address, to_addresses, body_text, folder,
                    source_folder, imap_uid, imap_uidvalidity, is_read, thread_key, received_at, created_at)
  SELECT user_id, id, CONCAT('<', seq, '-', email_address, '>'), CONCAT(IF(seq % 7, 'Meeting ', 'Invoice '), seq),
         CONCAT('sender-', seq % 50, '@example.com'), JSON_ARRAY(email_address), REPEAT('Synthetic project notes. ', 25),
         IF(seq % 4, 'inbox', 'archive'), IF(seq % 4, 'INBOX', 'Archive'), seq, 1, seq < messages - 20, SHA2(CONCAT(id, '-', seq DIV 4), 256),
         NOW() - INTERVAL (messages - seq) * 50 MINUTE, NOW() - INTERVAL (messages - seq) * 50 MINUTE
  FROM speed_accounts JOIN seq_1_to_1500 ON seq <= messages;

INSERT INTO mail_sync_state (mail_account_id, source_folder, uidvalidity, last_uid, initialized, last_synced_at)
  SELECT id, IF(seq = 1, 'INBOX', 'Archive'), 1, messages, TRUE, NOW() FROM speed_accounts CROSS JOIN seq_1_to_2;

INSERT INTO mail_engine_jobs (id, user_id, mail_account_id, kind, state, created_at, due_at, completed_at)
  SELECT UUID(), user_id, id, ELT(1 + seq % 4, 'sync', 'recent', 'flags', 'presence'), 'idle',
         NOW() - INTERVAL seq HOUR, NOW() - INTERVAL seq HOUR, NOW() - INTERVAL seq HOUR + INTERVAL 5 SECOND
  FROM speed_accounts CROSS JOIN seq_1_to_672;

INSERT INTO calendar_accounts (user_id, provider, display_name) SELECT id, 'local', 'Personal' FROM speed_people;
INSERT INTO calendar_calendars (user_id, account_id, name, is_primary)
  SELECT p.id, a.id, 'Calendar', TRUE FROM speed_people p JOIN calendar_accounts a ON a.user_id = p.id;
INSERT INTO calendar_events (user_id, calendar_id, title, start_time, end_time, is_todo_only, todo_status)
  SELECT p.id, c.id, CONCAT(IF(seq % 5, 'Meeting ', 'Task '), seq), CURDATE() - INTERVAL 400 HOUR + INTERVAL seq HOUR,
         CURDATE() - INTERVAL 399 HOUR + INTERVAL seq HOUR, seq % 5 = 0, IF(seq < 400 AND seq % 5 = 0, 'done', NULL)
  FROM speed_people p JOIN calendar_calendars c ON c.user_id = p.id JOIN seq_1_to_800 ON seq <= IF(p.person <= 5, 800, 200);

INSERT INTO contacts (user_id, first_name, last_name, name_key, uid, uid_hash)
  SELECT id, 'Rowan', CONCAT('Example ', seq), CONCAT('rowan example ', seq), CONCAT('card-', seq), SHA2(CONCAT('card-', seq), 256)
  FROM speed_people JOIN seq_1_to_500 ON seq <= IF(person <= 5, 500, 100);
INSERT INTO contact_values (id, contact_id, user_id, kind, value, value_key)
  SELECT UUID(), c.id, p.id, 'email', CONCAT(c.uid, '@example.com'), CONCAT(c.uid, '@example.com')
  FROM speed_people p JOIN contacts c ON c.user_id = p.id;

CREATE TEMPORARY TABLE speed_chats AS
  SELECT UUID() AS id, p.id AS author, peer.id AS peer FROM speed_people p
  CROSS JOIN seq_1_to_3 JOIN speed_people peer ON peer.person = 1 + MOD(p.person + seq - 1, 50);
INSERT INTO chat_conversations (id, kind, direct_key, last_seq, created_by, created_at)
  SELECT id, 'direct', CONCAT(LEAST(author, peer), ':', GREATEST(author, peer)), 100, author, NOW() - INTERVAL 30 DAY FROM speed_chats;
INSERT INTO chat_members (conversation_id, user_id, read_seq, delivered_seq)
  SELECT id, IF(seq = 1, author, peer), 90, 100 FROM speed_chats CROSS JOIN seq_1_to_2;
INSERT INTO grants (id, resource_kind, resource_id, principal_kind, principal_id, permission, granted_by)
  SELECT UUID(), 'conversation', id, 'user', IF(seq = 1, author, peer), 'member', author FROM speed_chats CROSS JOIN seq_1_to_2;
INSERT INTO chat_messages (id, conversation_id, seq, sender_user_id, kind, ciphertext, created_at)
  SELECT UUID(), id, seq, IF(seq % 2, author, peer), 'message', REPEAT('YWJj', 80), NOW() - INTERVAL (100 - seq) * 6 HOUR
  FROM speed_chats CROSS JOIN seq_1_to_100;

COMMIT;
ANALYZE TABLE emails, mail_engine_jobs, calendar_events, contacts, contact_values, chat_messages, grants;
