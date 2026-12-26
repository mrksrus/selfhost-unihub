// This browser's chat device: its MLS identity, which lives in a worker
// (device.worker.ts) with the module and is loaded from and stored to the
// person's ChatStore there, and its enrolment with the server (key packages
// and last resorts of both MLS suites).
import { api } from '@/lib/api';
import { hasCode, unwrap } from '@/lib/api-error';
import { unreachable } from '@/lib/chat-api';
import type { ChatDeviceEnrolRequest, ChatDeviceResponse, ChatKeyPackagesRequest } from '../../../api/src/contracts/chat';
import { toBase64Url } from './bytes';
import type { DeviceAnswer, DeviceRequest, MlsCall } from './device.worker';
import { MLS_SUITES, MlsError, MlsUnavailableError, type KemCall, type MlsErrorKind, type MlsSuite } from './mls';
import type { ChatDeviceRecord, ChatStore, ChatWrite } from './store';
import { t } from '@/i18n';

/** Unclaimed key packages the server keeps for a device, per suite: a hybrid one is 25 times larger. */
export const KEY_PACKAGES = { [MLS_SUITES.classic]: 100, [MLS_SUITES.hybrid]: 25 } as const;

interface Port { send(request: DeviceRequest): Promise<unknown>; close(): void }

function revive({ message, kind }: { message: string; kind?: MlsErrorKind | 'unavailable' }) {
  return kind === 'unavailable' ? new MlsUnavailableError() : kind ? new MlsError(kind, message) : new Error(message);
}

/** The device's worker; where there is none (Vitest), its handler on the page. */
async function connect(): Promise<Port> {
  if (typeof Worker === 'undefined') {
    const handle = (await import('./device.worker')).deviceHandler();
    return { send: request => handle(request).then(answer => 'ok' in answer ? answer.ok : Promise.reject(revive(answer.error))), close: () => void handle({ t: 'free' }) };
  }
  const worker = new Worker(new URL('./device.worker.ts', import.meta.url), { type: 'module' });
  const waiting = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  let next = 0;
  let ended: Error | null = null;
  const end = (error: Error) => { ended ??= error; waiting.forEach(item => item.reject(ended!)); waiting.clear(); };
  worker.onmessage = ({ data }: MessageEvent<DeviceAnswer & { id: number }>) => {
    const item = waiting.get(data.id);
    waiting.delete(data.id);
    if ('ok' in data) item?.resolve(data.ok); else item?.reject(revive(data.error));
  };
  worker.onerror = event => { event.preventDefault(); end(new Error(t('Chat\'s encryption stopped. Reload the page.'))); };
  return {
    send: request => ended ? Promise.reject(ended) : new Promise((resolve, reject) => { waiting.set(++next, { resolve, reject }); worker.postMessage({ id: next, request }); }),
    close: () => { worker.terminate(); end(new Error(t('Chat\'s device was closed.'))); },
  };
}

/** Opens or makes the device of `store` in a worker of its own. */
async function start(store: ChatStore, create?: string) {
  const port = await connect();
  try {
    await port.send({ t: 'open', db: store.name, create });
    return port;
  } catch (error) {
    port.close();
    throw error;
  }
}

export class ChatDevice {
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(private readonly port: Port, private record: ChatDeviceRecord) {}

  /** The device stored in `store`, or null before one was made there. */
  static async open(store: ChatStore): Promise<ChatDevice | null> {
    const record = await store.get<ChatDeviceRecord>('keys', 'device');
    return record ? new ChatDevice(await start(store), record) : null;
  }

  /** A new MLS identity in `store`, replacing the state of any earlier one; the server does not know it yet. */
  static async create(store: ChatStore, name: string): Promise<ChatDevice> {
    const record: ChatDeviceRecord = { name, chat_device_id: null };
    const device = new ChatDevice(await start(store, name), record);
    // The groups went with the state, so no conversation may still count on one.
    await device.step(null, () => [{ clear: 'state' }, { put: 'keys', value: record, key: 'device' }, { ungroup: true }]);
    return device;
  }

  get id() { return this.record.chat_device_id; }
  /** Stops the device's worker, with the module's memory of it. */
  free() { this.port.close(); }
  get name() { return this.record.name; }

  /**
   * Runs one call on the module and stores what it changed together with the
   * writes made from its result, in one transaction. Steps run one at a time.
   * When the call, the writes or the store fail, the device is loaded again
   * from the store, so memory never holds a state that was not stored, and the
   * error is thrown.
   */
  step<T>(call: MlsCall | null, writes?: (result: T) => ChatWrite[]): Promise<T> {
    return this.queued(async () => {
      const result = (call ? await this.port.send({ t: 'call', call }) : undefined) as T;
      let made: ChatWrite[];
      try {
        made = writes?.(result) ?? [];
      } catch (error) {
        await this.port.send({ t: 'abort' });
        throw error;
      }
      await this.port.send({ t: 'commit', writes: made });
      return result;
    });
  }

  /** An X-Wing call in the device's worker, between steps: one that traps reloads the device there, never inside a step. */
  kem(call: KemCall): Promise<unknown> {
    return this.queued(() => this.port.send({ t: 'kem', call }));
  }

  private queued<T>(run: () => Promise<T>): Promise<T> {
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }

  /** Stores the id the server gave this device at its enrolment. */
  async enrolled(chat_device_id: string) {
    const record = { ...this.record, chat_device_id };
    await this.step(null, () => [{ put: 'keys', value: record, key: 'device' }]);
    this.record = record;
  }

  /** `count` new key packages of a suite, and a last resort when asked; stored before the server has them, so a package it hands out always has its private part here. */
  packages(suite: MlsSuite, count: number, lastResort = false, writes?: () => ChatWrite[]) {
    return this.step<{ packages: Uint8Array[]; lastResort: Uint8Array | null }>({ do: 'key-packages', count, lastResort, suite }, writes);
  }

  /**
   * Brings the server's unclaimed key packages back to KEY_PACKAGES. Classical
   * ones only while the server holds some: once the window for devices that
   * have no hybrid ones is over, it removes them all. A device without hybrid
   * ones (its first start with them, or all claimed) also gets a new hybrid
   * last resort, so it never drops out of a chat.
   */
  async topUp({ key_packages_by_suite: held }: ChatDeviceResponse) {
    const { classic, hybrid } = MLS_SUITES;
    const classical = held[classic] > 0 && held[classic] < KEY_PACKAGES[classic] ? await this.packages(classic, KEY_PACKAGES[classic] - held[classic]) : null;
    const made = held[hybrid] < KEY_PACKAGES[hybrid] ? await this.packages(hybrid, KEY_PACKAGES[hybrid] - held[hybrid], held[hybrid] === 0) : null;
    if (!classical && !made) return;
    unwrap(await api.post<ChatDeviceResponse>('/chat/devices/current/key-packages', {
      key_packages: [...classical?.packages ?? [], ...made?.packages ?? []].map(toBase64Url), ...made?.lastResort ? { last_resort: [toBase64Url(made.lastResort)] } : {},
    } satisfies ChatKeyPackagesRequest));
  }
}

/**
 * Makes and enrols a new chat device for this browser: a new MLS identity,
 * KEY_PACKAGES key packages and a last resort of each suite (about 350 kB,
 * one body). Nothing is asked.
 */
export async function enrol(store: ChatStore, userId: string): Promise<ChatDevice> {
  const device = await ChatDevice.create(store, `${userId}/${crypto.randomUUID()}`);
  try {
    return await enrolCreated(store, device);
  } catch (error) {
    device.free();
    throw error;
  }
}

async function enrolCreated(store: ChatStore, device: ChatDevice) {
  const { classic, hybrid } = MLS_SUITES;
  // A store from before kept a key for notification previews, which no longer carry text.
  const classical = await device.packages(classic, KEY_PACKAGES[classic], true, () => [{ delete: 'keys', key: 'preview' }]);
  const made = await device.packages(hybrid, KEY_PACKAGES[hybrid], true);
  const request: ChatDeviceEnrolRequest = {
    preview: null,
    key_packages: [...classical.packages, ...made.packages].map(toBase64Url),
    last_resort: [classical.lastResort!, made.lastResort!].map(toBase64Url),
  };
  const answer = unwrap(await api.post<ChatDeviceResponse>('/chat/devices', request))!;
  await noteDevice(store, answer);
  await device.enrolled(answer.chat_device_id);
  return device;
}

/**
 * Keeps what the server says of this device: whether it waits to join Chat
 * (`keys`/`waiting`; absent for a joined device and for one enrolled before
 * devices waited, which all joined), and the history key an approval handed
 * over, which the server gives out once (`keys`/`sealed`, until it is opened).
 */
export function noteDevice(store: ChatStore, answer: ChatDeviceResponse) {
  return store.write([], transaction => {
    const keys = transaction.objectStore('keys');
    if (answer.state === 'waiting') keys.put(true, 'waiting');
    else keys.delete('waiting');
    if (answer.sealed_key) keys.put(answer.sealed_key, 'sealed');
  });
}

/**
 * This browser's chat device at the start of the page: the stored one, topped
 * up, while the server still knows it; otherwise a new one is enrolled (never
 * enrolled, a step that did not finish, signed out or removed since).
 * Messages already in the store stay, except a removed device's.
 */
export async function startDevice(store: ChatStore, userId: string): Promise<ChatDevice> {
  const stored = await ChatDevice.open(store);
  let removed = false;
  if (stored?.id) {
    try {
      const current = unwrap(await api.get<ChatDeviceResponse>('/chat/devices/current'))!;
      if (current.chat_device_id === stored.id) {
        await noteDevice(store, current);
        await stored.topUp(current);
        return stored;
      }
      removed = true;
    } catch (error) {
      // Offline: the stored device goes on, and the server checks it at the next start.
      if (unreachable(error)) return stored;
      // A stored identity the module cannot read is a lost one.
      const lost = error instanceof MlsError && error.kind === 'no-identity';
      if (!lost && !hasCode(error, 'CHAT_DEVICE_NOT_ENROLLED')) { stored.free(); throw error; }
      removed = !lost;
    }
  }
  stored?.free();
  // Removed while away: nothing it kept, the history key least, may let the new device in without the passphrase or an approval.
  if (removed) await store.clear();
  return enrol(store, userId);
}
