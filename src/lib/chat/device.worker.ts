// This browser's chat device off the page (device.ts starts it): the MLS
// module and the device's state, read from the person's ChatStore and stored
// back only together with the writes of the step that changed it. A step is
// a `call` and then its `commit`, or an `abort` when the page could not make
// its writes; one fails whole and the device is loaded again from the store.
import { MLS_SUITES, MlsError, MlsUnavailableError, withMls, type MlsDevice, type MlsErrorKind, type MlsModule, type MlsSuite } from './mls';
import { ChatStore, applyWrites, type ChatWrite } from './store';

/** One call on the module, as data. Without a suite, the classic one. */
export type MlsCall =
  /** → { packages, lastResort } */
  | { do: 'key-packages'; count: number; lastResort?: boolean; suite?: MlsSuite }
  /** → { welcome, members } */
  | { do: 'create-group'; group: string; keyPackages: Uint8Array; suite?: MlsSuite }
  /** → { group, members }: the group joined, and the members of `group` (the joined one when absent). */
  | { do: 'join'; welcome: Uint8Array; group?: string }
  | { do: 'encrypt'; group: string; text: Uint8Array }
  | { do: 'decrypt'; group: string; message: Uint8Array }
  /** Groups this device may not hold: one it does not hold is skipped. */
  | { do: 'drop'; groups: string[] }
  /** The test hook's: crashes the module for real (a new device without randomness panics). */
  | { do: 'trap' };

/** An X-Wing call, which needs no device (mls.ts). */
export type KemCall =
  /** → { secret, public } */
  | { do: 'key' }
  /** → { ciphertext, shared } */
  | { do: 'seal-to'; publicKey: Uint8Array }
  /** → the shared secrets, concatenated */
  | { do: 'open'; secret: Uint8Array; ciphertexts: Uint8Array };

export type DeviceRequest =
  /** Opens the store `db` and loads its device, or makes a new one named `create` there (stored at the next commit). */
  | { t: 'open'; db: string; create?: string }
  | { t: 'call'; call: MlsCall }
  | { t: 'kem'; call: KemCall }
  | { t: 'commit'; writes: ChatWrite[] }
  | { t: 'abort' }
  | { t: 'free' };

export type DeviceAnswer = { ok: unknown } | { error: { message: string; kind?: MlsErrorKind | 'unavailable' } };

const encode = (text: string) => new TextEncoder().encode(text);

function run(mls: MlsDevice, call: MlsCall, Device: new () => MlsDevice) {
  switch (call.do) {
    case 'key-packages': {
      const suite = call.suite ?? MLS_SUITES.classic;
      return { packages: Array.from({ length: call.count }, () => mls.key_package(false, suite)), lastResort: call.lastResort ? mls.key_package(true, suite) : null };
    }
    case 'create-group': {
      const welcome = mls.create_group(encode(call.group), call.keyPackages, call.suite ?? MLS_SUITES.classic);
      return { welcome, members: mls.members(encode(call.group)) };
    }
    case 'join': {
      const group = mls.join(call.welcome);
      return { group: new TextDecoder().decode(group), members: mls.members(call.group ? encode(call.group) : group) };
    }
    case 'encrypt': return mls.encrypt(encode(call.group), call.text);
    case 'decrypt': return mls.decrypt(encode(call.group), call.message);
    case 'drop':
      for (const group of call.groups) {
        try { mls.delete_group(encode(group)); } catch (error) { if (error instanceof WebAssembly.RuntimeError) throw error; }
      }
      return undefined;
    case 'trap': {
      const random = crypto.getRandomValues;
      crypto.getRandomValues = () => { throw new Error('no randomness'); };
      try { new Device(); } finally { crypto.getRandomValues = random; }
      return undefined;
    }
  }
}

// Plain objects, so that they can be posted; the module's own are freed.
function kem(mls: MlsModule, call: KemCall) {
  switch (call.do) {
    case 'key': {
      const key = mls.kem_key();
      try { return { secret: key.secret, public: key.public }; } finally { key.free(); }
    }
    case 'seal-to': {
      const seal = mls.kem_seal_to(call.publicKey);
      try { return { ciphertext: seal.ciphertext, shared: seal.shared }; } finally { seal.free(); }
    }
    case 'open': return mls.kem_open(call.secret, call.ciphertexts);
  }
}

/** One device's handler; the worker has one, and the tests (Vitest has no worker) call it directly. */
export function deviceHandler() {
  let store: ChatStore | null = null;
  let device: MlsDevice | null = null;

  const free = () => { try { device?.free(); } catch { /* freed before, or of a module instance that stopped */ } device = null; };
  const load = async () => {
    const entries = await store!.state();
    device = await withMls(mls => {
      const loaded = new mls.Device();
      for (const { key, value } of entries) loaded.put(key, value!);
      return loaded;
    });
  };

  async function handle(request: DeviceRequest): Promise<unknown> {
    if (request.t === 'free') { free(); store?.close(); return; }
    if (request.t === 'kem') {
      const call = request.call;
      // A trap starts the module again, and the open device's memory is gone with it.
      return withMls(mls => kem(mls, call)).catch(async error => { if (store && error instanceof MlsError && error.kind === 'stopped') await load(); throw error; });
    }
    if (request.t === 'open') {
      store ??= await ChatStore.open('', request.db);
      const name = request.create;
      if (name === undefined) await load();
      else device = await withMls(mls => mls.Device.create(encode(name)));
      return;
    }
    // Memory never holds a state that was not stored: a failed or abandoned step loads the device again.
    const reset = async (error?: unknown) => {
      // After a trap the module started again, and the old device's memory is gone with it.
      if (!(error instanceof MlsError && error.kind === 'stopped')) free();
      await load();
    };
    if (request.t === 'abort') return reset();
    try {
      if (request.t === 'call') { const call = request.call; return await withMls(mls => run(device!, call, mls.Device)); }
      const writes = request.writes;
      return await store!.write(await withMls(() => device!.changes()), transaction => applyWrites(transaction, writes));
    } catch (error) {
      await reset(error);
      throw error;
    }
  }

  /** What crosses back to the page: the result, or the error with what the page tells apart. */
  return async (request: DeviceRequest): Promise<DeviceAnswer> => {
    try {
      return { ok: await handle(request) };
    } catch (error) {
      const kind = error instanceof MlsError ? error.kind : error instanceof MlsUnavailableError ? 'unavailable' : undefined;
      return { error: { message: error instanceof Error ? error.message : String(error), kind } };
    }
  };
}

declare const WorkerGlobalScope: (new () => unknown) | undefined;
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  const answer = deviceHandler();
  self.onmessage = async ({ data }: MessageEvent<{ id: number; request: DeviceRequest }>) => postMessage({ id: data.id, ...await answer(data.request) });
}
