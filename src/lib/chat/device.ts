// This browser's chat device: its MLS identity, which lives in a worker
// (device.worker.ts) with the module and is loaded from and stored to the
// person's ChatStore there, and its enrolment with the server (key packages,
// a last resort, and in a browser the preview key).
import { api } from '@/lib/api';
import { hasCode, unwrap } from '@/lib/api-error';
import { unreachable } from '@/lib/chat-api';
import { androidApp } from '@/lib/platform';
import type { ChatDeviceEnrolRequest, ChatDeviceResponse, ChatKeyPackagesRequest } from '../../../api/src/contracts/chat';
import { toBase64Url } from './bytes';
import type { DeviceAnswer, DeviceRequest, MlsCall } from './device.worker';
import { MlsError, MlsUnavailableError, type MlsErrorKind } from './mls';
import { createSealKey } from './seal';
import type { ChatDeviceRecord, ChatStore, ChatWrite } from './store';

/** Unclaimed key packages the server keeps for a device. */
export const KEY_PACKAGES = 100;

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
  worker.onerror = event => { event.preventDefault(); end(new Error('Chat\'s encryption stopped. Reload the page.')); };
  return {
    send: request => ended ? Promise.reject(ended) : new Promise((resolve, reject) => { waiting.set(++next, { resolve, reject }); worker.postMessage({ id: next, request }); }),
    close: () => { worker.terminate(); end(new Error('Chat\'s device was closed.')); },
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
    const run = async () => {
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
    };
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

  /** Brings the server's unclaimed key packages back to KEY_PACKAGES. */
  async topUp(unclaimed: number) {
    if (unclaimed >= KEY_PACKAGES) return;
    // Stored before the server has them: a package it hands out always has its private part here.
    const { packages } = await this.step<{ packages: Uint8Array[] }>({ do: 'key-packages', count: KEY_PACKAGES - unclaimed });
    unwrap(await api.post<ChatDeviceResponse>('/chat/devices/current/key-packages', { key_packages: packages.map(toBase64Url) } satisfies ChatKeyPackagesRequest));
  }
}

/**
 * Makes and enrols a new chat device for this browser: a new MLS identity,
 * KEY_PACKAGES key packages and a last resort, and outside the Android app a
 * preview key (the app's previews use its push keys). Nothing is asked.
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
  const preview = androidApp() ? null : await createSealKey(false);
  const { packages, lastResort } = await device.step<{ packages: Uint8Array[]; lastResort: Uint8Array }>({ do: 'key-packages', count: KEY_PACKAGES, lastResort: true },
    () => [preview ? { put: 'keys', value: preview, key: 'preview' } : { delete: 'keys', key: 'preview' }]);
  const request: ChatDeviceEnrolRequest = {
    preview: preview && { p256dh: toBase64Url(preview.publicKey), auth: toBase64Url(preview.auth) },
    key_packages: packages.map(toBase64Url),
    last_resort: toBase64Url(lastResort),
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
        await stored.topUp(current.key_packages);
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
