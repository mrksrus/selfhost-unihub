// A call's sound through UniHub, for a group call and for while the two
// devices of a call between two people cannot connect directly (call.ts
// decides when): the microphone goes through a capture worklet to a Worker
// (call-media.worker.ts) that encodes, encrypts and sends it over the call's
// WebSocket; the others' sound comes back through a playback worklet. The keys
// go between the devices through the call's signals, which the server only
// passes on: agreed by X-Wing between two people, each device's own sending
// key sealed to every other device's X-Wing key in a group, so the server
// cannot open the frames. The same agreement gives a call between two people
// the keys of its direct frames (CallFrames, call-frames.worker.ts). The
// X-Wing secret is bytes in the page's memory until the keys are agreed (in a
// group call, for the join), then zeroed, as each shared secret is once its key
// is made; the chat module's own copies are freed, not zeroed. The AES keys are
// not extractable.
import { concat } from '@/lib/chat/bytes';
import { CALL_DECODER, callEncoder, type CallMediaCommand, type CallMediaEvent, type CallMediaKeys, type CallSendKey } from '@/lib/chat/call-media.worker';
import type { CallFramesCommand, CallFramesEvent } from '@/lib/chat/call-frames.worker';
import { pageKem } from '@/lib/chat/mls';
import { serverSound } from '@/lib/platform';
import { hkdf, newXWingKey, XWING_PUBLIC, type XWingKey } from '@/lib/chat/seal';

const CIPHERTEXT = 1120;
const text = (value: string) => new TextEncoder().encode(value);
/** HKDF's info: the purpose and a SHA-256 of the halves and ciphertext it binds (whole, they pass the 1,024 bytes WebCrypto may take). */
const info = async (purpose: string, ...bound: Uint8Array[]) => concat(text(purpose), new Uint8Array(await crypto.subtle.digest('SHA-256', concat(...bound))));
const aes = (raw: Uint8Array, use: KeyUsage) => crypto.subtle.importKey('raw', raw.slice(0, 16), 'AES-GCM', false, [use]);

/** This end's X-Wing key for one call or one join of a group call. */
export const callKey = () => newXWingKey(pageKem);

/** One path's keys from 40 bytes: caller to callee key 0-15 and salt 32-35, callee to caller key 16-31 and salt 36-39. */
async function directions(bytes: Uint8Array, caller: boolean): Promise<CallMediaKeys> {
  const [send, receive] = caller ? [0, 1] : [1, 0];
  return { send: await aes(bytes.subarray(send * 16), 'encrypt'), sendSalt: bytes.slice(32 + send * 4, 36 + send * 4),
    receive: await aes(bytes.subarray(receive * 16), 'decrypt'), receiveSalt: bytes.slice(32 + receive * 4, 36 + receive * 4) };
}

/** Both paths' keys of a call between two people, bound to the call, both public halves and the ciphertext. */
async function callMediaKeys(callId: string, shared: Uint8Array<ArrayBuffer>, callerHalf: Uint8Array, calleeHalf: Uint8Array, ciphertext: Uint8Array, caller: boolean) {
  // i18n-skip: a key label and programming errors, never shown
  const bytes = await hkdf(text(callId), shared, await info('unihub call 2', callerHalf, calleeHalf, ciphertext), 80);
  return { server: await directions(bytes.subarray(0, 40), caller), direct: await directions(bytes.subarray(40), caller) };
}

/** The caller's keys: a secret for the callee's half, and the ciphertext the callee opens it from (the `kem` signal). */
export async function callerKeys(callId: string, own: XWingKey, calleeHalf: Uint8Array) {
  const { ciphertext, shared } = await pageKem({ do: 'seal-to', publicKey: calleeHalf }) as { ciphertext: Uint8Array<ArrayBuffer>; shared: Uint8Array<ArrayBuffer> };
  try {
    return { ciphertext, ...await callMediaKeys(callId, shared, own.publicKey, calleeHalf, ciphertext, true) };
  } finally {
    shared.fill(0);
  }
}

/** The callee's keys from the caller's ciphertext; another ciphertext gives keys that open nothing. */
export async function calleeKeys(callId: string, own: XWingKey, callerHalf: Uint8Array, ciphertext: Uint8Array) {
  // i18n-skip: a key label and programming errors, never shown
  if (ciphertext.length !== CIPHERTEXT || callerHalf.length !== XWING_PUBLIC) throw new Error('Not an X-Wing ciphertext');
  const shared = await pageKem({ do: 'open', secret: own.secret, ciphertexts: ciphertext }) as Uint8Array<ArrayBuffer>;
  try {
    return await callMediaKeys(callId, shared, callerHalf, own.publicKey, ciphertext, false);
  } finally {
    shared.fill(0);
  }
}

/** This device's sending key for one join of a group call: 16 bytes of AES-128-GCM key and 4 of nonce prefix, and the key as the Worker takes it. */
export async function groupSendKey(sender: number) {
  const raw = crypto.getRandomValues(new Uint8Array(20));
  return { raw, send: { sender, key: await aes(raw, 'encrypt'), salt: raw.slice(16) } satisfies CallSendKey };
}

/** What a sending key is sealed under: HKDF over a new X-Wing secret, bound to the call, both devices' halves of this join and the ciphertext. */
const sealingKey = async (callId: string, shared: Uint8Array<ArrayBuffer>, from: Uint8Array, to: Uint8Array, ciphertext: Uint8Array, use: KeyUsage) =>
  // i18n-skip: a key label and programming errors, never shown
  aes(await hkdf(text(callId), shared, await info('unihub group call 2', from, to, ciphertext), 16), use);

/** A sending key sealed by the device whose half is `from` for the one whose half is `to`: [X-Wing ciphertext 1,120][nonce 12][ciphertext and tag]. */
export async function sealSendKey(callId: string, raw: Uint8Array<ArrayBuffer>, from: Uint8Array, to: Uint8Array) {
  const { ciphertext, shared } = await pageKem({ do: 'seal-to', publicKey: to }) as { ciphertext: Uint8Array<ArrayBuffer>; shared: Uint8Array<ArrayBuffer> };
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await sealingKey(callId, shared, from, to, ciphertext, 'encrypt');
  shared.fill(0);
  return concat(ciphertext, iv, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, raw)));
}

/** The sending key the device whose half is `from` sealed for this one (`own`); throws for anything else. */
export async function openSendKey(callId: string, own: XWingKey, from: Uint8Array, sealed: Uint8Array<ArrayBuffer>) {
  // i18n-skip: a key label and programming errors, never shown
  if (sealed.length < CIPHERTEXT + 12 + 16) throw new Error('Not a sending key');
  const ciphertext = sealed.subarray(0, CIPHERTEXT);
  const shared = await pageKem({ do: 'open', secret: own.secret, ciphertexts: ciphertext }) as Uint8Array<ArrayBuffer>;
  const key = await sealingKey(callId, shared, from, own.publicKey, ciphertext, 'decrypt');
  shared.fill(0);
  const raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.subarray(CIPHERTEXT, CIPHERTEXT + 12) }, key, sealed.subarray(CIPHERTEXT + 12)));
  // i18n-skip: a key label and programming errors, never shown
  if (raw.length !== 20) throw new Error('Not a sending key');
  return { key: await aes(raw, 'decrypt'), salt: raw.slice(16) };
}

/** Chromium before RTCRtpScriptTransform: the encoded frames of a sender or receiver as streams. */
type EncodedStreams = { createEncodedStreams(): { readable: ReadableStream; writable: WritableStream } };

/**
 * A direct call's frames, encrypted and opened by a Worker with the call's
 * direct keys. `heard` (at most twice a second): the other end's frames open
 * here, and `back` when they say this end's open there.
 */
export class CallFrames {
  /** What the direct connection is made with: Chromium's older API is asked for when it is made. */
  static readonly config: RTCConfiguration = typeof RTCRtpScriptTransform === 'function' ? {} : { encodedInsertableStreams: true } as RTCConfiguration;
  private readonly worker = new Worker(new URL('./call-frames.worker.ts', import.meta.url), { type: 'module', name: 'call-frames' });

  constructor(heard: (back: boolean) => void) {
    this.worker.onmessage = ({ data }: MessageEvent<CallFramesEvent>) => heard(data.back);
  }

  /** Encrypts what `end` sends, or opens what it receives; before the keys nothing goes out and nothing plays. */
  attach(end: RTCRtpSender | RTCRtpReceiver, side: 'send' | 'receive') {
    if (typeof RTCRtpScriptTransform === 'function') end.transform = new RTCRtpScriptTransform(this.worker, { side });
    else {
      const { readable, writable } = (end as unknown as EncodedStreams).createEncodedStreams();
      this.worker.postMessage({ t: 'streams', side, readable, writable } satisfies CallFramesCommand, [readable, writable]);
    }
  }

  keys(keys: CallMediaKeys) {
    this.worker.postMessage({ t: 'keys', ...keys } satisfies CallFramesCommand);
  }

  close() {
    this.worker.terminate();
  }
}

export interface CallMediaEvents {
  /** Frames of the other end arrive. */
  heard(): void;
  /** The socket opened: an earlier refusal no longer says why the path is down. */
  opened(): void;
  /** The socket that was open closed; it is being opened again. */
  closed(): void;
  /** Senders whose sound is above a whisper now, and those who say they are muted. */
  levels(speaking: number[], muted: number[]): void;
  /** The socket did not open: the server's code and words (a plain GET of it answered them). */
  refused(code: string | null, error: string | null): void;
  /** The other end's sound is ready to play. */
  track(): void;
}

export class CallMedia {
  private worker: Worker | null = null;
  private loop: RTCPeerConnection[] = [];
  private readonly audio = new Audio();

  private constructor(private readonly contexts: AudioContext[], private readonly capture: AudioWorkletNode, private readonly playback: AudioWorkletNode,
    private readonly output: MediaStream) {}

  /** The server path for this microphone; null where this browser cannot carry it (no WebCodecs Opus, no worklets). */
  static async open(stream: MediaStream): Promise<CallMedia | null> {
    if (!serverSound()) return null;
    const contexts: AudioContext[] = [];
    try {
      // Made after the microphone: on Android a context made before it is reported to play as media.
      const capture = new AudioContext();
      contexts.push(capture);
      const [encoder, decoder] = await Promise.all([AudioEncoder.isConfigSupported(callEncoder(capture.sampleRate)), AudioDecoder.isConfigSupported(CALL_DECODER)]);
      // i18n-skip: a key label and programming errors, never shown
      if (!encoder.supported || !decoder.supported) throw new Error('No Opus in this browser');
      // The decoder gives 48,000 samples a second.
      const playback = capture.sampleRate === 48_000 ? capture : new AudioContext({ sampleRate: 48_000 });
      if (playback !== capture) contexts.push(playback);
      await Promise.all(contexts.map(context => context.audioWorklet.addModule('/call-media-worklet.js')));
      const input = new AudioWorkletNode(capture, 'call-capture', { numberOfOutputs: 0 });
      capture.createMediaStreamSource(stream).connect(input);
      const output = new AudioWorkletNode(playback, 'call-playback', { numberOfInputs: 0, outputChannelCount: [1] });
      const destination = playback.createMediaStreamDestination();
      output.connect(destination);
      return new CallMedia(contexts, input, output, destination.stream);
    } catch {
      contexts.forEach(context => void context.close());
      return null;
    }
  }

  /** Opens the socket at `url` (the call's media route) and starts sending and playing; `hear` adds the others' keys. */
  start(url: string, send: CallSendKey, events: CallMediaEvents) {
    const worker = this.worker = new Worker(new URL('./call-media.worker.ts', import.meta.url), { type: 'module', name: 'call-media' });
    const capture = new MessageChannel(), play = new MessageChannel();
    this.capture.port.postMessage(capture.port1, [capture.port1]);
    this.playback.port.postMessage(play.port1, [play.port1]);
    worker.onmessage = ({ data }: MessageEvent<CallMediaEvent>) => {
      if (data.t === 'heard') events.heard();
      else if (data.t === 'open') events.opened();
      else if (data.t === 'closed') events.closed();
      else if (data.t === 'levels') events.levels(data.speaking, data.muted);
      else events.refused(data.code, data.error);
    };
    worker.postMessage({ t: 'start', url, rate: this.contexts[0].sampleRate, send, capture: capture.port2, play: play.port2 } satisfies CallMediaCommand, [capture.port2, play.port2]);

    // The sound plays from a connection of the page to itself: browsers take such sound out of the
    // microphone as an echo, and the Android app plays it as it plays a direct call's.
    const [from, to] = this.loop = [new RTCPeerConnection(), new RTCPeerConnection()];
    from.onicecandidate = ({ candidate }) => { if (candidate) void to.addIceCandidate(candidate).catch(() => undefined); };
    to.onicecandidate = ({ candidate }) => { if (candidate) void from.addIceCandidate(candidate).catch(() => undefined); };
    to.ontrack = ({ track }) => {
      this.audio.srcObject = new MediaStream([track]);
      events.track();
    };
    // A change of network takes the addresses it ran on.
    from.oniceconnectionstatechange = () => {
      if (from.iceConnectionState !== 'failed') return;
      from.restartIce();
      void this.negotiate();
    };
    from.addTrack(this.output.getAudioTracks()[0], this.output);
    void this.negotiate();
  }

  private async negotiate() {
    const [from, to] = this.loop;
    try {
      await from.setLocalDescription();
      await to.setRemoteDescription(from.localDescription!);
      await to.setLocalDescription();
      await from.setRemoteDescription(to.localDescription!);
    } catch {
      // Closed with the call.
    }
  }

  /** `true`: send through the server and play its sound; `false` while the direct connection carries the call. */
  route(server: boolean) {
    this.worker?.postMessage({ t: 'send', on: server } satisfies CallMediaCommand);
    this.audio.muted = !server;
  }

  /** A sender's key (number 0 between two people), new or replacing its earlier one. */
  hear(sender: number, key: CryptoKey, salt: Uint8Array<ArrayBuffer>) {
    this.worker?.postMessage({ t: 'hear', sender, key, salt } satisfies CallMediaCommand);
  }

  /** A sender left: its decoder and sound go. */
  forget(sender: number) {
    this.worker?.postMessage({ t: 'gone', sender } satisfies CallMediaCommand);
  }

  /** In a group call: tells the others, inside the encryption, whether this end is muted. */
  mute(muted: boolean) {
    this.worker?.postMessage({ t: 'mute', muted } satisfies CallMediaCommand);
  }

  /** Plays after the browser refused it (call it from a tap too). */
  play() {
    this.contexts.forEach(context => void context.resume());
    return this.audio.srcObject ? this.audio.play() : Promise.resolve();
  }

  close() {
    this.worker?.terminate();
    this.loop.forEach(connection => connection.close());
    this.contexts.forEach(context => void context.close());
    this.audio.srcObject = null;
  }
}
