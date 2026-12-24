// A new chat device joins without the server learning the passphrase or the
// key: it proves that it holds the history key by opening a value the server
// sealed to it, or it asks a joined device of the same person, which hands
// the key over sealed to an X-Wing one-time key of the asking device. Both
// devices show a code made from that one-time key, and the person compares them.
import type { ChatAccount, ChatApproval } from '../../../api/src/contracts/chat';
import { chatApi } from '@/lib/chat-api';
import { fromBase64Url, toBase64Url } from './bytes';
import { keyBytes, keyFromBytes, type HistoryKey } from './key-backup';
import { isXWing, newXWingKey, openOne, openP256, sealTo, XWING_PUBLIC, type Kem, type XWingKey } from './seal';
import type { ChatStore } from './store';
import { t } from '@/i18n';

/** The nine digits both devices show for a one-time key: from SHA-256 over all of it. */
export async function pairingCode(publicKey: Uint8Array<ArrayBuffer>) {
  return String(new DataView(await crypto.subtle.digest('SHA-256', publicKey)).getBigUint64(0) % 1_000_000_000n).padStart(9, '0');
}

/** The server's challenge, opened with the history key: what proves that this device holds it. */
export async function openChallenge(kem: Kem, key: HistoryKey) {
  const sealed = fromBase64Url((await chatApi.challenge()).sealed);
  const value = isXWing(key) ? await openOne(kem, key, 'proof', sealed) : await openP256(key, sealed);
  if (!value) throw new Error(t('This device does not hold your chat history key.'));
  return toBase64Url(value);
}

/** Proves that this device holds the history key; answers the device as the server has it now. */
export async function prove(kem: Kem, key: HistoryKey) {
  return chatApi.prove(await openChallenge(kem, key));
}

/** How long a request for an approval stays open, as the server counts it. */
export const APPROVAL_MS = 10 * 60_000;
/** The one-time key of a request, with when this device made it by its own clock. A page from before kept a P-256 one, which counts as none. */
export type PairingKey = XWingKey & { asked_at: number };

/** Asks the person's joined devices for an approval with a new one-time key, kept in the store until the answer. */
export async function askApproval(kem: Kem, store: ChatStore) {
  const key = await newXWingKey(kem);
  const answer = await chatApi.askApproval(toBase64Url(key.publicKey));
  // A device approved a moment ago keeps the key its history was sealed to.
  if (answer.state === 'waiting') await store.write([], transaction => { transaction.objectStore('keys').put({ ...key, asked_at: Date.now() } satisfies PairingKey, 'pairing'); });
  return answer;
}

/** The history key an approval handed over; throws for one sealed to another one-time key or of another history key. */
export async function openApproval(kem: Kem, store: ChatStore, account: ChatAccount, sealed: string) {
  const pairing = await store.get<PairingKey>('keys', 'pairing');
  if (!pairing || !isXWing(pairing)) throw new Error(t('This device asked for no approval.'));
  return keyFromBytes(kem, account.key_backup.format, account.history_public, await openOne(kem, pairing, 'pairing', fromBase64Url(sealed)));
}

/** Whether this device can hand the history key to a request: only sealed to an X-Wing one-time key. */
export const approvable = (approval: ChatApproval) => fromBase64Url(approval.public_key).length === XWING_PUBLIC;

/** Hands the history key to a waiting device of the same person, sealed to the one-time key its code was made from. */
export async function approve(kem: Kem, key: HistoryKey, approval: ChatApproval) {
  const sealed = await sealTo(kem, fromBase64Url(approval.public_key), 'pairing', await keyBytes(key));
  await chatApi.approve(approval.chat_device_id, approval.public_key, toBase64Url(sealed));
}
