// A direct call's frames, off the page's main thread (CallFrames in
// call-media.ts attaches it to the connection): every encoded Opus frame is
// encrypted with the call's direct key before WebRTC's own encryption, and
// every frame that arrives is opened, so a direct call does not rest on the
// browser's DTLS alone. A frame: [counter 4, in clear and as additional
// data][AES-128-GCM of (1 when this end opens the other's frames, else 0)
// and the Opus frame]. A frame that does not open is dropped.
import { nonce, replayCheck } from './call-media.worker';

export type CallFramesCommand =
  | { t: 'keys'; send: CryptoKey; sendSalt: Uint8Array<ArrayBuffer>; receive: CryptoKey; receiveSalt: Uint8Array<ArrayBuffer> }
  /** Chromium's older API: one end's encoded frames as streams. */
  | { t: 'streams'; side: 'send' | 'receive'; readable: ReadableStream; writable: WritableStream };
/** The other end's frames open here (at most twice a second): `back` when the newest says this end's open there; `opened` counts them. */
export type CallFramesEvent = { t: 'heard'; back: boolean; opened: number };

type Frame = { data: ArrayBuffer };
type Side = 'send' | 'receive';

const COUNTER = 4;
/** This end opened a frame of the other this recently: its own frames say so. */
const OPENS_MS = 1000;

let keys: Extract<CallFramesCommand, { t: 'keys' }> | null = null;
let sent = 0, opened = 0, openedAt = 0, told = 0;
const fresh = replayCheck();

async function seal(data: ArrayBuffer) {
  if (!keys) return null;
  const counter = sent++;
  const frame = new Uint8Array(COUNTER + 1 + data.byteLength + 16);
  new DataView(frame.buffer).setUint32(0, counter);
  const plain = new Uint8Array(1 + data.byteLength);
  plain[0] = Date.now() - openedAt < OPENS_MS ? 1 : 0;
  plain.set(new Uint8Array(data), 1);
  frame.set(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce(keys.sendSalt, counter), additionalData: frame.subarray(0, COUNTER) }, keys.send, plain)), COUNTER);
  return frame.buffer;
}

async function open(data: ArrayBuffer) {
  if (!keys || data.byteLength < COUNTER + 1 + 16) return null;
  const frame = new Uint8Array(data), counter = new DataView(data).getUint32(0);
  let plain: Uint8Array;
  try {
    plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce(keys.receiveSalt, counter), additionalData: frame.subarray(0, COUNTER) }, keys.receive, frame.subarray(COUNTER)));
  } catch {
    return null;
  }
  if (!fresh(counter)) return null;
  opened++;
  openedAt = Date.now();
  if (openedAt - told > 500) {
    told = openedAt;
    postMessage({ t: 'heard', back: plain[0] === 1, opened } satisfies CallFramesEvent);
  }
  return plain.slice(1).buffer;
}

function pipe(side: Side, readable: ReadableStream<Frame>, writable: WritableStream<Frame>) {
  const step = side === 'send' ? seal : open;
  // One frame at a time, so they leave in order.
  void readable.pipeThrough(new TransformStream<Frame, Frame>({
    async transform(frame, out) {
      const data = await step(frame.data);
      if (!data) return;
      frame.data = data;
      out.enqueue(frame);
    },
  })).pipeTo(writable).catch(() => undefined);
}

if ('WorkerGlobalScope' in globalThis) {
  // RTCRtpScriptTransform's event; not in the DOM types this file is checked with.
  (globalThis as unknown as { onrtctransform: (event: { transformer: { options: { side: Side }; readable: ReadableStream<Frame>; writable: WritableStream<Frame> } }) => void })
    .onrtctransform = ({ transformer }) => pipe(transformer.options.side, transformer.readable, transformer.writable);
  onmessage = ({ data }: MessageEvent<CallFramesCommand>) => {
    if (data.t === 'keys') keys ??= data;
    else pipe(data.side, data.readable, data.writable);
  };
}
