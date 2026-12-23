import type { DataClass } from './data-class';
import { s } from '../i18n';

// The manifest of the Chat module (F11): what the module catalog, the page
// list, the data inventory and the notification kinds read about it. Data
// only, so every registry can import it without a cycle; the routes are
// routes/chat-devices.ts and routes/chat.ts with module 'chat' on their specs.
//
// Chat is not in "Export my data": the server cannot write a copy that opens
// outside UniHub (it cannot read the messages). Chat has its own recovery:
// the archive and the passphrase. The instance backup's dump carries every
// table as stored, ciphertext as ciphertext.

interface ChatTable {
  owner: 'user' | 'organisation';
  shareable: boolean;
  dataClass: DataClass;
  columns: string;
  /** Columns a later step added, with that step. */
  added?: Readonly<Record<string, number>>;
  /** The step that made the table, when it is not the module's first. */
  introducedIn?: number;
}

const CHAT_MANIFEST = Object.freeze({
  module: Object.freeze({ id: 'chat', label: s('Chat'), backgroundSupported: false }),
  pages: Object.freeze([Object.freeze({ id: 'chat', label: s('Chat'), module: 'chat' })]),
  // Its notification kinds; services/notifications.ts renders them and refuses to start without each.
  notificationKinds: Object.freeze(['chat', 'chat_device', 'call', 'call_missed', 'call_started']),
  // Upgrade step 31 (chat-migration.ts).
  introducedIn: 31,
  tables: Object.freeze<Record<string, ChatTable>>({
    chat_accounts: { owner: 'user', shareable: false, dataClass: 'ciphertext',
      columns: 'user_id history_public key_backup backup_salt backup_rounds backup_format created_at updated_at history_old_public history_old_sealed upgraded_at',
      added: { history_old_public: 39, history_old_sealed: 39, upgraded_at: 39 } },
    chat_devices: { owner: 'user', shareable: false, dataClass: 'installation',
      columns: 'id user_id device_id preview_p256dh preview_auth created_at approved_at pair_public pair_sealed pair_requested_at',
      added: { approved_at: 33, pair_public: 33, pair_sealed: 33, pair_requested_at: 33 } },
    chat_key_packages: { owner: 'user', shareable: false, dataClass: 'installation',
      columns: 'id chat_device_id key_package last_resort created_at suite', added: { suite: 39 } },
    chat_conversations: { owner: 'organisation', shareable: true, dataClass: 'org',
      columns: 'id kind direct_key current_group_id last_seq created_by created_at updated_at name retention_days retention_from',
      added: { name: 32, retention_days: 32, retention_from: 32 } },
    chat_members: { owner: 'user', shareable: false, dataClass: 'org',
      columns: 'conversation_id user_id read_seq delivered_seq joined_seq updated_at notify', added: { notify: 32 } },
    chat_groups: { owner: 'organisation', shareable: false, dataClass: 'installation',
      columns: 'id conversation_id welcome created_at suite', added: { suite: 39 } },
    chat_group_devices: { owner: 'organisation', shareable: false, dataClass: 'installation',
      columns: 'group_id chat_device_id joined_at' },
    chat_messages: { owner: 'organisation', shareable: false, dataClass: 'ciphertext',
      columns: 'id conversation_id seq group_id sender_user_id sender_chat_device_id kind replaces format ciphertext created_at' },
    chat_archive: { owner: 'user', shareable: false, dataClass: 'ciphertext',
      columns: 'user_id message_id sealed created_at format', added: { format: 39 } },
    chat_attachments: { owner: 'organisation', shareable: false, dataClass: 'ciphertext',
      columns: 'id conversation_id message_id uploader_user_id size_bytes storage_path created_at', introducedIn: 32 },
    chat_calls: { owner: 'organisation', shareable: false, dataClass: 'org',
      columns: 'id conversation_id caller_user_id callee_user_id caller_chat_device_id answered_chat_device_id state outcome created_at answered_at ended_at alive_at message_id',
      introducedIn: 34 },
    chat_call_signals: { owner: 'organisation', shareable: false, dataClass: 'installation',
      columns: 'id call_id from_chat_device_id payload created_at', introducedIn: 34 },
    chat_call_members: { owner: 'user', shareable: false, dataClass: 'org',
      columns: 'call_id user_id chat_device_id state sender joined_at left_at alive_at', introducedIn: 35 },
  }),
});

export { CHAT_MANIFEST };
