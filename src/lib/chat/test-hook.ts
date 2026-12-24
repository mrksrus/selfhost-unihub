// A test hook on the app's own page (/#chat-test): Chat's devices with their
// IndexedDB stores and the MLS module in a real browser, without a server, and
// the passphrase of the page's own Chat. The end-to-end and emulator tests
// under tools/e2e drive it; for bare devices they carry the blobs between them
// as the server does.
import { concat, fromBase64Url, toBase64Url } from './bytes';
import { ChatDevice } from './device';
import { MLS_SUITES, MlsError, withMls, type MlsSuite } from './mls';
import { ChatStore } from './store';

const devices = new Map<string, ChatDevice>();
const encode = (text: string) => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const keyPackage = async (device: ChatDevice, suite: MlsSuite = MLS_SUITES.classic) => (await device.packages(suite, 1)).packages[0];
const joined = async (device: ChatDevice, welcome: Uint8Array) => (await device.step<{ group: string }>({ do: 'join', welcome })).group;
// i18n-skip: the e2e test hook
const device = (name: string) => devices.get(name) ?? Promise.reject(new Error(`no device ${name}: enrol first`));
// Not a person's store: signing in wipes those of everyone but the person signed in.
const store = (name: string) => ChatStore.open(name, `unihub-chat-test:${name}`);

const chatTest = {
  /** A new device named `name`; returns one key package. */
  async enrol(name: string) {
    devices.set(name, await ChatDevice.create(await store(name), name));
    return toBase64Url(await keyPackage(await device(name)));
  },
  /** Loads a device from its store, as after a reload; false when it has none. */
  async reopen(name: string) {
    const opened = await ChatDevice.open(await store(name));
    if (opened) devices.set(name, opened);
    return opened !== null;
  },
  createGroup: async (name: string, groupId: string, keyPackages: string[]) => toBase64Url((await (await device(name))
    .step<{ welcome: Uint8Array }>({ do: 'create-group', group: groupId, keyPackages: concat(...keyPackages.map(fromBase64Url)) })).welcome),
  join: async (name: string, welcome: string) => joined(await device(name), fromBase64Url(welcome)),
  encrypt: async (name: string, groupId: string, text: string) =>
    toBase64Url(await (await device(name)).step<Uint8Array>({ do: 'encrypt', group: groupId, text: encode(text) })),
  decrypt: async (name: string, groupId: string, message: string) =>
    decode(await (await device(name)).step<Uint8Array>({ do: 'decrypt', group: groupId, message: fromBase64Url(message) })),
  /**
   * Times making a group of `count` devices and joining it, each stored as the
   * engine stores it; the other devices only give their key packages.
   */
  async measureGroup(count: number, suite: MlsSuite = MLS_SUITES.classic) {
    const [maker, joiner] = await Promise.all(['measure-maker', 'measure-joiner'].map(async name => ChatDevice.create(await store(name), name)));
    const packages = [await keyPackage(joiner, suite), ...await withMls(mls => Array.from({ length: count - 2 }, (_, index) => {
      const other = mls.Device.create(encode(`measure-${index}`));
      try { return other.key_package(false, suite); } finally { other.free(); }
    }))];
    let started = performance.now();
    const { welcome } = await maker.step<{ welcome: Uint8Array }>({ do: 'create-group', group: 'measure-group', keyPackages: concat(...packages), suite });
    const create_ms = Math.round(performance.now() - started);
    started = performance.now();
    const group = await joined(joiner, welcome);
    const join_ms = Math.round(performance.now() - started);
    maker.free();
    joiner.free();
    return JSON.stringify({ joined: group, create_ms, join_ms, welcome_bytes: welcome.length });
  },
  /**
   * Crashes the module for real, with a panic: a new MLS device seeds its
   * randomness from its worker, and without it the module panics, which traps.
   * Answers the error kind the step reported ('stopped' when the module
   * started again).
   */
  trap: async (name: string) => (await device(name)).step({ do: 'trap' })
    // i18n-skip: the e2e test hook
    .then(() => 'no trap', (error: unknown) => error instanceof MlsError ? error.kind : String(error)),
  /**
   * Chooses the signed-in person's chat passphrase in the page's own engine,
   * or enters it where Chat asks for it: the passphrase screens' stand-in.
   * Answers the state Chat was in.
   */
  async passphrase(passphrase: string) {
    const { user } = await (await fetch('/api/auth/me')).json() as { user: { id: string; full_name: string | null; email: string } };
    const { acquireChatEngine } = await import('./engine');
    const { engine, release } = acquireChatEngine({ id: user.id, name: user.full_name || user.email });
    try {
      const state = await new Promise<string>(resolve => {
        const check = () => { const { state } = engine.snapshot().readiness; if (state !== 'starting') { stop(); resolve(state); } };
        const stop = engine.subscribe(check);
        check();
      });
      if (state === 'choose-passphrase') await engine.choosePassphrase(passphrase);
      if (state === 'enter-passphrase' || state === 'waiting') await engine.enterPassphrase(passphrase);
      return state;
    } finally {
      release();
    }
  },
};

Object.assign(window, { chatTest });
