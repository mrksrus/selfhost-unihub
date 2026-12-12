// @vitest-environment node
import { BLAIR, PASSPHRASES, PASSWORD, chatDeliveryHooks, context, message, open, pair, send, server, settled, tab, texts, until, type Tab } from './chat-delivery';
import { describe, expect, it } from 'vitest';
import { fromBase64Url, toBase64Url } from '@/lib/chat/bytes';
import { keyBytes } from '@/lib/chat/key-backup';
import { pageKem } from '@/lib/chat/mls';
import { openOne, sealTo, type XWingKey } from '@/lib/chat/seal';
import { ChatStore } from '@/lib/chat/store';
import { createP256Key, sealP256, wrapP256 } from './chat-classic';

// The history key's move from P-256 to X-Wing in the engine, against the
// in-memory delivery service: what only the device knows. The flows are the
// end-to-end tests'; here a stale account during the upgrade, a tab that is
// not the leader, a restore over copies of both formats, and which copies are
// marked as not opened by the old key.

chatDeliveryHooks();

const PASSPHRASE = PASSPHRASES[BLAIR];
const keyOf = (on: Tab) => context.run(on.browser, async () => (await ChatStore.open(BLAIR)).historyKey()) as Promise<XWingKey>;
const copyOf = (id: string) => server.archive.get(`${BLAIR}:${id}`)!;
const account = () => server.accounts.get(BLAIR)!;

/** Alex writes to Blair, whose first browser archives the copies under her X-Wing key; answers the messages' ids by text. */
async function written(textsToSend: string[]) {
  const { alex, blair, conversation } = await pair();
  for (const text of textsToSend) await send(alex, conversation, text);
  await blair.as(engine => engine.sync());
  const ids = Object.fromEntries(textsToSend.map(text => [text, message(alex, conversation, text)!.id]));
  return { alex, blair, conversation, ids, key: await keyOf(blair) };
}

/** The copy's plaintext sealed in format 1 to a P-256 key, as a device sealed it before the upgrade. */
async function toFormat1(id: string, key: XWingKey, to: Awaited<ReturnType<typeof createP256Key>>) {
  const plain = await openOne(pageKem, key, 'archive', fromBase64Url(copyOf(id).sealed));
  Object.assign(copyOf(id), { sealed: toBase64Url(await sealP256(to, plain)), format: 1 });
}

describe('the history key\'s upgrade in the engine', { timeout: 120_000 }, () => {
  it('a restore reads copies of both formats; only a copy the old key\'s AES-GCM refuses is marked, one that fails otherwise stays for later', async () => {
    const { conversation, ids, key } = await written(['one', 'two', 'three', 'four']);
    // Upgraded, the copies not all sealed again yet: 'one' under the old key, 'two' under a key nobody holds, 'four' damaged.
    const old = await createP256Key();
    Object.assign(account(), { history_old_public: toBase64Url(old.publicKey), history_old_sealed: toBase64Url(await sealTo(pageKem, key.publicKey, 'old key', await keyBytes(old))) });
    await toFormat1(ids.one, key, old);
    await toFormat1(ids.two, key, await createP256Key());
    Object.assign(copyOf(ids.four), { sealed: toBase64Url(new Uint8Array(60).fill(65)), format: 1 });

    const blair2 = open(BLAIR, 'b2');
    await settled(blair2);
    await blair2.as(engine => engine.enterPassphrase(PASSPHRASE));
    await blair2.as(engine => engine.sync());
    expect(texts(blair2, conversation)).toEqual(['one', '(unreadable)', 'three', '(unreadable)']);
    expect([ids.one, ids.two, ids.three, ids.four].map(id => copyOf(id).format)).toEqual([2, 9, 2, 1]);
    // A copy of the old format is left, so the old key stays.
    expect(account().history_old_public).toBe(toBase64Url(old.publicKey));
    const blair3 = open(BLAIR, 'b3');
    await settled(blair3);
    await blair3.as(engine => engine.enterPassphrase(PASSPHRASE));
    await blair3.as(engine => engine.sync());
    expect(texts(blair3, conversation)).toEqual(['one', '(unreadable)', 'three', '(unreadable)']);
  });

  it('upgraded from a tab that is not the leader, with its answer lost; the leader seals again; a device with a stale account takes the new key', async () => {
    const { alex, blair: first, conversation, ids, key } = await written(['one', 'two']);
    // Before the upgrade: a P-256 history key, held by Blair's first browser, and the copies sealed to it.
    const old = await createP256Key();
    server.accounts.set(BLAIR, { history_public: toBase64Url(old.publicKey), key_backup: await wrapP256(old, PASSPHRASE), history_old_public: null, history_old_sealed: null, updated_at: '' });
    for (const id of Object.values(ids)) await toFormat1(id, key, old);
    await context.run(first.browser, async () => (await ChatStore.open(BLAIR)).keepHistoryKey(old));
    first.engine.stop();
    const blair = tab(first.browser);
    await settled(blair);
    await blair.as(engine => engine.sync());
    expect(blair.engine.snapshot()).toMatchObject({ readiness: { state: 'enter-passphrase', upgrade: true }, holds_history_key: true });
    // Nothing is sent before: a message needs its archive copy under the new key.
    blair.as(engine => engine.send(conversation, 'written before the upgrade'));
    await until(blair, () => !!message(blair, conversation, 'written before the upgrade'));
    expect(server.messages.some(item => item.sender_user_id === BLAIR)).toBe(false);

    // A second browser: a message waits in its second tab, which then upgrades, and the answer is lost.
    const leader = open(BLAIR, 'b2');
    await settled(leader);
    const second = tab(leader.browser);
    await settled(second);
    second.as(engine => engine.send(conversation, 'written in the second tab'));
    await until(second, () => !!message(second, conversation, 'written in the second tab'));
    // The tab that runs the device wakes by itself: it sends what waited and seals the copies again, a page per
    // sync pass; then the old key goes. Alex writes while the first page is read: the leader shows it before the
    // second page. The second page's store is refused once (a copy that looks like format 1): the next pass seals it again.
    let sent = false;
    let seen: (string | null)[] | null = null;
    let line: boolean | null = null;
    server.state.archivePage = 1;
    server.state.onOldPage = async cursor => {
      if (!sent) {
        sent = true;
        await send(alex, conversation, 'written meanwhile');
      } else if (cursor !== null && !seen) {
        seen = texts(leader, conversation);
        line = leader.engine.snapshot().resealing;
        server.state.reloadArchive = true;
      }
    };
    server.state.loseUpgradeAnswer = true;
    await second.as(engine => engine.enterPassphrase(PASSPHRASE));
    expect(account()).toMatchObject({ key_backup: { format: 2 }, history_old_public: toBase64Url(old.publicKey) });
    expect(texts(second, conversation).slice(0, 2)).toEqual(['one', 'two']);
    await until(second, () => message(second, conversation, 'written in the second tab')?.delivery === 'sent');
    await until(leader, engine => line !== null && !engine.snapshot().resealing);
    expect(seen).toEqual(['one', 'two', 'written in the second tab', 'written meanwhile']);
    // The list's quiet line stands while pages are left, and goes with the last.
    expect(line).toBe(true);
    expect(Object.values(ids).map(id => copyOf(id).format)).toEqual([2, 2]);
    expect(account()).toMatchObject({ history_old_public: null, history_old_sealed: null });

    // Blair's first browser still has the account from before: its own upgrade finds the new key and takes it with the passphrase.
    await blair.as(engine => engine.changePassphrase(PASSWORD, PASSPHRASE));
    expect(toBase64Url((await keyOf(blair)).publicKey)).toBe(account().history_public);
    await until(blair, () => message(blair, conversation, 'written before the upgrade')?.delivery === 'sent');
    await alex.as(engine => engine.sync());
    expect(texts(alex, conversation)).toEqual(['one', 'two', 'written in the second tab', 'written meanwhile', 'written before the upgrade']);
  });
});
