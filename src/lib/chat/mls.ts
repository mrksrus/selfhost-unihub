// Chat's MLS module (crypto/chat-mls, built into ./mls-module/ by npm run
// build:crypto). This is the only file that imports it.

/** One state entry a device changed; no value means it was deleted. */
export interface MlsEntry {
  readonly key: Uint8Array;
  readonly value?: Uint8Array;
}

/** The classic suite, which every group made before has, and the hybrid post-quantum one. */
export const MLS_SUITES = { classic: 0x0001, hybrid: 0x0052 } as const;
export type MlsSuite = typeof MLS_SUITES[keyof typeof MLS_SUITES];

/** A device's MLS state inside the module (crypto/chat-mls/src/lib.rs). */
export interface MlsDevice {
  put(key: Uint8Array, value: Uint8Array): void;
  changes(): MlsEntry[];
  key_package(lastResort: boolean, suite: MlsSuite): Uint8Array;
  create_group(groupId: Uint8Array, keyPackages: Uint8Array, suite: MlsSuite): Uint8Array;
  join(welcome: Uint8Array): Uint8Array;
  encrypt(groupId: Uint8Array, text: Uint8Array): Uint8Array;
  decrypt(groupId: Uint8Array, message: Uint8Array): Uint8Array;
  /** The credential names of the group's members, this device's included. */
  members(groupId: Uint8Array): string[];
  delete_group(groupId: Uint8Array): void;
  free(): void;
}

/** Bytes the module hands out in an object; `free()` releases the object. */
interface MlsValue { free(): void }

export interface MlsModule {
  Device: { new (): MlsDevice; create(name: Uint8Array): MlsDevice };
  /** A new X-Wing key pair: a 32-byte secret and its 1,216-byte public key. */
  kem_key(): MlsValue & { readonly secret: Uint8Array; readonly public: Uint8Array };
  /** A new 32-byte shared secret for the holder of `publicKey`, and its 1,120-byte ciphertext. */
  kem_seal_to(publicKey: Uint8Array): MlsValue & { readonly ciphertext: Uint8Array; readonly shared: Uint8Array };
  /** The 32-byte shared secrets of concatenated ciphertexts, concatenated; a wrong key gives other bytes, not an error. */
  kem_open(secret: Uint8Array, ciphertexts: Uint8Array): Uint8Array;
}

/** An X-Wing call, which needs no device. */
export type KemCall =
  /** → { secret, public } */
  | { do: 'key' }
  /** → { ciphertext, shared } */
  | { do: 'seal-to'; publicKey: Uint8Array }
  /** → the shared secrets, concatenated */
  | { do: 'open'; secret: Uint8Array; ciphertexts: Uint8Array };

/** Runs an X-Wing call; its answer is plain bytes, so that it can be posted, and the module's own objects are freed. */
export function runKem(mls: MlsModule, call: KemCall) {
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

interface Generated extends MlsModule {
  default(input: { module_or_path: string | BufferSource }): Promise<unknown>;
  __wbg_reset_state(): void;
}

// Globs, so that typechecks and tests run where the module was not built (no Rust); the image always builds it.
const glue = import.meta.glob<Generated>('./mls-module/chat_mls.js');
const binary = import.meta.glob<string>('./mls-module/chat_mls_bg.wasm', { query: '?url', import: 'default' });

export class MlsUnavailableError extends Error {
  constructor() {
    // i18n-skip: runs in Chat's worker too; the page words it where it is shown
    super('Chat needs WebAssembly, which this browser has switched off.');
  }
}

/**
 * Why a call failed: `refused` for a message, Welcome or key package from
 * elsewhere that is malformed or fails its checks; `unknown-group`;
 * `no-identity` for a device without its keys; `stopped` when the module
 * trapped and started again; `failed` for anything else.
 */
export type MlsErrorKind = 'refused' | 'unknown-group' | 'no-identity' | 'stopped' | 'failed';

export class MlsError extends Error {
  constructor(readonly kind: MlsErrorKind, message: string) {
    super(message);
    this.name = 'MlsError';
  }
}

const KINDS: readonly string[] = ['refused', 'unknown-group', 'no-identity', 'failed'];

let loading: Promise<Generated> | null = null;

/** Fetches and starts the module once. Tests pass its bytes; the page fetches it. */
export function loadMls(bytes?: BufferSource): Promise<MlsModule> {
  loading ??= (async () => {
    if (typeof WebAssembly !== 'object') throw new MlsUnavailableError();
    const [loadGlue] = Object.values(glue);
    const [loadUrl] = Object.values(binary);
    // i18n-skip: a build error
    if (!loadGlue || !loadUrl) throw new Error('Chat\'s MLS module was not built (npm run build:crypto).');
    const mls = await loadGlue();
    await mls.default({ module_or_path: bytes ?? await loadUrl() });
    return mls;
  })();
  // A failed fetch may work next time; a browser without WebAssembly stays without it.
  loading.catch(error => { if (!(error instanceof MlsUnavailableError)) loading = null; });
  return loading;
}

/**
 * Runs one call on the module. A trap (a panic inside it, for example on a
 * bad message) leaves its memory unusable: the module starts again empty and
 * MlsError `stopped` is thrown, so the caller loads its devices again from
 * what it stored and loses only that one call. The module's own errors
 * ("<kind>: <detail>" strings) are thrown as MlsError too.
 */
export async function withMls<T>(call: (mls: MlsModule) => T): Promise<T> {
  const mls = await loadMls() as Generated;
  try {
    return call(mls);
  } catch (error) {
    if (error instanceof WebAssembly.RuntimeError) {
      mls.__wbg_reset_state();
      throw new MlsError('stopped', error.message);
    }
    if (typeof error !== 'string') throw error;
    const [, kind, detail] = /^([a-z-]+): ([\s\S]*)$/.exec(error) ?? [];
    throw KINDS.includes(kind) ? new MlsError(kind as MlsErrorKind, detail) : new MlsError('failed', error);
  }
}

/** An X-Wing call on the page's own instance of the module, for a tab without the device's worker. */
export const pageKem = (call: KemCall) => withMls(mls => runKem(mls, call));
