// @vitest-environment node
import 'fake-indexeddb/auto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { ChatDeviceEnrolRequest } from '../../api/src/contracts/chat';
import { api } from '@/lib/api';
import { concat, fromBase64Url, toBase64Url } from '@/lib/chat/bytes';
import { ChatDevice, enrol, startDevice } from '@/lib/chat/device';
import { createHistoryKey, unwrapHistoryKey, wrapHistoryKey, WrongPassphraseError } from '@/lib/chat/key-backup';
import { deviceHandler } from '@/lib/chat/device.worker';
import { loadMls, MlsError, pageKem } from '@/lib/chat/mls';
import { isFormat1, newXWingKey, openAll, openOne, openP256, sealTo, type SealKey } from '@/lib/chat/seal';
import { createP256Key, sealP256, wrapP256 } from './chat-classic';
import { ChatStore, wipeChatStore, type ChatWrite } from '@/lib/chat/store';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const encode = (text: string) => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const P256 = { name: 'ECDH', namedCurve: 'P-256' } as const;

describe('format 1 (RFC 8291), which is only opened now', () => {
  // The example of RFC 8291 section 5.
  const receiverPublic = fromBase64Url('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4');
  const rfcMessage = fromBase64Url('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');

  it('opens the RFC\'s example; a changed message or one for another key is refused by AES-GCM, not mistaken for an error', async () => {
    const key = {
      privateKey: await crypto.subtle.importKey('jwk', {
        kty: 'EC', crv: 'P-256', d: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
        x: toBase64Url(receiverPublic.slice(1, 33)), y: toBase64Url(receiverPublic.slice(33)),
      }, P256, false, ['deriveBits']),
      publicKey: receiverPublic,
      auth: fromBase64Url('BTBZMqHH6r4Tts7J_aSIgg'),
    };
    expect(isFormat1(rfcMessage)).toBe(true);
    expect(decode((await openP256(key, rfcMessage))!)).toBe('When I grow up, I want to be a watermelon');
    const changed = rfcMessage.slice();
    changed[changed.length - 1] ^= 1;
    expect(await openP256(key, changed)).toBeNull();
    expect(await openP256(await createP256Key(key.auth), rfcMessage)).toBeNull();
    await expect(openP256(key, rfcMessage.slice(0, 40))).rejects.toThrow('Not a sealed message');
  });
});

describe('the device store', () => {
  it('stores a step whole or not at all, and a wipe leaves nothing', async () => {
    const store = await ChatStore.open('store-alex');
    const entry = { key: encode('state-1'), value: encode('first') };
    const message = { id: 'm-1', conversation_id: 'c-1', seq: 1 };
    await store.write([entry], transaction => { transaction.objectStore('messages').put(message); });

    await expect(store.write([{ key: entry.key, value: encode('second') }], transaction => {
      transaction.objectStore('messages').put({ ...message, id: 'm-2', seq: 2 });
      throw new Error('the step failed');
    })).rejects.toThrow('the step failed');
    // Refused by the browser after the step's own code ran: a second message with the same id.
    await expect(store.write([{ key: entry.key }], transaction => { transaction.objectStore('messages').add(message); })).rejects.toThrow();
    expect(await store.state()).toEqual([entry]);
    expect(await store.all('messages')).toEqual([message]);

    store.close();
    await wipeChatStore('store-alex');
    const again = await ChatStore.open('store-alex');
    expect(await again.state()).toEqual([]);
    expect(await again.all('messages')).toEqual([]);
    again.close();
  });
});

// The module is built only where its Rust tool chain is (CI and the image); CI must have it.
const built = path.resolve(__dirname, '../lib/chat/mls-module/chat_mls_bg.wasm');

describe.skipIf(!existsSync(built) && !process.env.CI)('devices through Chat\'s MLS module', { timeout: 60_000 }, () => {
  beforeAll(() => loadMls(readFileSync(built)));
  const group = 'group-1';
  const encrypt = (device: ChatDevice, text: string) => device.step<Uint8Array>({ do: 'encrypt', group, text: encode(text) });
  const decrypt = (device: ChatDevice, message: Uint8Array, writes?: () => ChatWrite[]) => device.step<Uint8Array>({ do: 'decrypt', group, message }, writes).then(decode);
  const join = (device: ChatDevice, welcome: Uint8Array) => device.step<{ group: string; members: string[] }>({ do: 'join', welcome });
  const enrolments = new Map<string, ChatDeviceEnrolRequest>();

  /** Enrols `name` (a person and a device number, "blair-2") in a store of its own; the server is mocked. */
  async function enrolAs(name: string) {
    vi.mocked(api.post).mockImplementationOnce(async (_path, body) => {
      enrolments.set(name, body as ChatDeviceEnrolRequest);
      return { data: { chat_device_id: name, key_packages: 100 } } as never;
    });
    const store = await ChatStore.open(name);
    return { store, device: await enrol(store, name.split('-')[0]) };
  }

  /** Alex's device makes a group with `others`, each from the first key package it enrolled with. */
  async function groupOf(alex: ChatDevice, others: { device: ChatDevice }[]) {
    const packages = others.map(other => fromBase64Url(enrolments.get(other.device.id!)!.key_packages[0]));
    const { welcome } = await alex.step<{ welcome: Uint8Array }>({ do: 'create-group', group, keyPackages: concat(...packages) });
    const joined = [];
    for (const other of others) joined.push(await join(other.device, welcome));
    expect(joined.map(item => item.group)).toEqual(others.map(() => group));
    return { welcome, members: joined.at(-1)!.members };
  }

  it('format 2 opens with its X-Wing key and purpose only; another key or a change is refused, not thrown', async () => {
    const key = await newXWingKey(pageKem);
    const copy = await sealTo(pageKem, key.publicKey, 'archive', encode('an archived message'));
    const changed = copy.slice();
    changed[changed.length - 1] ^= 1;
    const other = await sealTo(pageKem, (await newXWingKey(pageKem)).publicKey, 'archive', encode('for another key'));
    const proof = await sealTo(pageKem, key.publicKey, 'proof', encode('another purpose'));
    expect(copy[0]).toBe(2);
    expect((await openAll(pageKem, key, 'archive', [copy, changed, other, proof, copy.slice(0, 100)])).map(item => item && decode(item)))
      .toEqual(['an archived message', null, null, null, null]);
  });

  it('opens the history key with the right passphrase only, in any Unicode form, from a backup of either format', async () => {
    const passphrase = 'café au lait at nine';
    const key = await createHistoryKey(pageKem);
    const account = { history_public: toBase64Url(key.publicKey), key_backup: await wrapHistoryKey(key, passphrase), history_old_public: null, history_old_sealed: null, updated_at: '' };
    const copy = await sealTo(pageKem, key.publicKey, 'archive', encode('an archived message'));
    await expect(unwrapHistoryKey(pageKem, account, 'cafe au lait at nine')).rejects.toBeInstanceOf(WrongPassphraseError);
    expect(decode(await openOne(pageKem, await unwrapHistoryKey(pageKem, account, passphrase.normalize('NFD')) as typeof key, 'archive', copy))).toBe('an archived message');
    await expect(wrapHistoryKey(key, 'eleven char')).rejects.toThrow('at least 12');
    // The backup of another key under the same account is no key of it.
    const stranger = { ...account, key_backup: await wrapHistoryKey(await createHistoryKey(pageKem), passphrase) };
    await expect(unwrapHistoryKey(pageKem, stranger, passphrase)).rejects.toThrow('does not belong');

    // Format 1, from before: a P-256 key, which opens the old copies.
    const old = await createP256Key();
    const before = { ...account, history_public: toBase64Url(old.publicKey), key_backup: await wrapP256(old, passphrase) };
    await expect(unwrapHistoryKey(pageKem, before, 'not the passphrase')).rejects.toBeInstanceOf(WrongPassphraseError);
    const opened = await unwrapHistoryKey(pageKem, before, passphrase) as SealKey;
    expect(decode((await openP256(opened, await sealP256(old, encode('an old copy'))))!)).toBe('an old copy');
  });

  it('three devices of two people write to each other, and a device outside the group reads nothing', async () => {
    const [alex, blair, blair2, casey] = [await enrolAs('alex-1'), await enrolAs('blair-1'), await enrolAs('blair-2'), await enrolAs('casey-1')];
    // A key package and a last resort of each suite, in one body; no key for notification previews.
    const enrolled = enrolments.get('alex-1')!;
    expect(enrolled.key_packages.map(item => fromBase64Url(item)[3])).toEqual([...Array(100).fill(1), ...Array(25).fill(0x52)]);
    expect([enrolled.last_resort].flat().map(item => fromBase64Url(item)[3])).toEqual([1, 0x52]);
    expect(enrolled.preview).toBeNull();
    expect(JSON.stringify(enrolled).length).toBeLessThan(512 * 1024);

    const { welcome, members } = await groupOf(alex.device, [blair, blair2]);
    expect(members.sort()).toEqual([alex.device.name, blair.device.name, blair2.device.name].sort());
    const hello = await encrypt(alex.device, 'hello');
    for (const { device } of [blair, blair2]) expect(await decrypt(device, hello)).toBe('hello');
    const reply = await encrypt(blair2.device, 'hi alex');
    for (const { device } of [alex, blair]) expect(await decrypt(device, reply)).toBe('hi alex');

    await expect(join(casey.device, welcome)).rejects.toMatchObject({ kind: 'refused' });
    await expect(decrypt(casey.device, hello)).rejects.toMatchObject({ kind: 'unknown-group' });
  });

  it('a device goes on after its store is opened again and after the module started again', async () => {
    const [alex, blair] = [await enrolAs('alex-2'), await enrolAs('blair-3')];
    await groupOf(alex.device, [blair]);

    blair.store.close();
    const store = await ChatStore.open('blair-3');
    // A device from before: three classical packages claimed, no hybrid ones yet.
    vi.mocked(api.get).mockResolvedValueOnce({ data: { chat_device_id: 'blair-3', key_packages: 97, key_packages_by_suite: { 1: 97, 82: 0 } } } as never);
    vi.mocked(api.post).mockClear().mockResolvedValueOnce({ data: { chat_device_id: 'blair-3', key_packages: 100 } } as never);
    let reopened = await startDevice(store, 'blair');
    expect(reopened.name).toBe(blair.device.name);
    const { key_packages: topped, last_resort: hybridResort } = vi.mocked(api.post).mock.calls[0][1] as { key_packages: string[]; last_resort: string[] };
    expect(topped.map(item => fromBase64Url(item)[3])).toEqual([1, 1, 1, ...Array(25).fill(0x52)]);
    expect(hybridResort.map(item => fromBase64Url(item)[3])).toEqual([0x52]);
    expect(await decrypt(reopened, await encrypt(alex.device, 'after the reload'))).toBe('after the reload');

    // As after a trap: every device in the module is gone and comes back from its store.
    (await import('@/lib/chat/mls-module/chat_mls.js' as string)).__wbg_reset_state();
    const alexAgain = (await ChatDevice.open(alex.store))!;
    reopened = (await ChatDevice.open(store))!;
    expect(await decrypt(alexAgain, await encrypt(reopened, 'after the restart'))).toBe('after the restart');

    // A trap in an X-Wing call (no randomness) starts the module again too; the worker's open device comes back from its store.
    const worker = deviceHandler();
    await worker({ t: 'open', db: store.name });
    const random = crypto.getRandomValues;
    crypto.getRandomValues = () => { crypto.getRandomValues = random; throw new Error('no randomness'); };
    expect(await worker({ t: 'kem', call: { do: 'key' } })).toMatchObject({ error: { kind: 'stopped' } });
    const sent = await worker({ t: 'call', call: { do: 'encrypt', group, text: encode('after a trap') } }) as { ok: Uint8Array };
    expect(await decrypt((await ChatDevice.open(alex.store))!, sent.ok)).toBe('after a trap');
  });

  it('a failed step and a tampered message leave the stored state as it was and cost only themselves', async () => {
    const [alex, blair] = [await enrolAs('alex-3'), await enrolAs('blair-4')];
    await groupOf(alex.device, [blair]);
    // As text: the state holds megabytes of key packages, too many bytes to compare one by one.
    const stored = async () => (await blair.store.state()).map(({ key, value }) => `${toBase64Url(key)}:${toBase64Url(value!)}`);
    const before = await stored();

    await expect(blair.device.step({ do: 'key-packages', count: 1 }, () => { throw new Error('the disk is full'); })).rejects.toThrow('the disk is full');
    expect(await stored()).toEqual(before);

    const genuine = await encrypt(alex.device, 'genuine');
    const tampered = genuine.slice();
    tampered[tampered.length - 1] ^= 1;
    const keep = (): ChatWrite[] => [{ put: 'messages', value: { id: 'm-1', conversation_id: 'c-1', seq: 1 } }];
    await expect(decrypt(blair.device, tampered, keep)).rejects.toMatchObject({ kind: 'refused' });
    expect(await stored()).toEqual(before);
    expect(await blair.store.all('messages')).toEqual([]);
    expect(await decrypt(blair.device, genuine, keep)).toBe('genuine');
    expect(await decrypt(blair.device, await encrypt(alex.device, 'next'))).toBe('next');
  });

  it('a page that ends between the module\'s step and its write loses nothing: the message opens again from the store', async () => {
    const [alex, blair] = [await enrolAs('alex-4'), await enrolAs('blair-7')];
    await groupOf(alex.device, [blair]);
    const message = await encrypt(alex.device, 'kept');
    const record = { id: 'm-1', conversation_id: 'c-1', seq: 1, text: 'kept', deleted: false };

    // The worker decrypted and the page ended before the commit: nothing of it was stored.
    const crashed = deviceHandler();
    await crashed({ t: 'open', db: blair.store.name });
    expect(await crashed({ t: 'call', call: { do: 'decrypt', group, message } })).toMatchObject({ ok: encode('kept') });
    blair.device.free();
    const reopened = (await ChatDevice.open(blair.store))!;
    expect(await decrypt(reopened, message, () => [{ record }])).toBe('kept');
    expect(await blair.store.all('messages')).toEqual([record]);
    // Stored with its record, the step's state has used the message's key: it opens once.
    await expect(decrypt((await ChatDevice.open(blair.store))!, message)).rejects.toBeInstanceOf(MlsError);
  });

  it('a device the server no longer knows is enrolled again', async () => {
    const blair = await enrolAs('blair-5');
    vi.mocked(api.get).mockResolvedValueOnce({ error: 'Not enrolled', status: 404, code: 'CHAT_DEVICE_NOT_ENROLLED' } as never);
    vi.mocked(api.post).mockResolvedValueOnce({ data: { chat_device_id: 'blair-6', key_packages: 100 } } as never);
    const again = await startDevice(blair.store, 'blair');
    expect(again.id).toBe('blair-6');
    expect(again.name).not.toBe(blair.device.name);
  });
});
