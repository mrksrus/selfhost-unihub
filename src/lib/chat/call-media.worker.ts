// A call's sound through UniHub, off the page's main thread (call-media.ts
// starts it): the microphone's 20 ms pieces are encoded to Opus, encrypted
// and sent over the call's WebSocket; what arrives is checked, opened,
// decoded per sender and handed to the playback worklet, which mixes them. The
// server only passes the frames on (api/src/contracts/chat.ts, ChatCallMediaFrame).

/** One direction's AES-GCM key and the 4 bytes that begin its nonces, the frame number the other 8. */
export interface CallMediaKeys { send: CryptoKey; sendSalt: Uint8Array<ArrayBuffer>; receive: CryptoKey; receiveSalt: Uint8Array<ArrayBuffer> }
/** What this end sends with: its number in the frames (0 between two people) and its key. */
export interface CallSendKey { sender: number; key: CryptoKey; salt: Uint8Array<ArrayBuffer> }

/** Constant size and rate, so the server cannot tell speech from silence or mute; TCP loses nothing, so no FEC. */
export const callEncoder = (sampleRate: number): AudioEncoderConfig => ({ codec: 'opus', sampleRate, numberOfChannels: 1, bitrate: 24_000, bitrateMode: 'constant',
  opus: { frameDuration: 20_000, usedtx: false, useinbandfec: false } });
export const CALL_DECODER: AudioDecoderConfig = { codec: 'opus', sampleRate: 48_000, numberOfChannels: 1 };

export type CallMediaCommand =
  | { t: 'start'; url: string; rate: number; send: CallSendKey; capture: MessagePort; play: MessagePort }
  | { t: 'send'; on: boolean }
  /** A sender's key, new or replacing the one it had; `gone`: that sender left. */
  | { t: 'hear'; sender: number; key: CryptoKey; salt: Uint8Array<ArrayBuffer> }
  | { t: 'gone'; sender: number }
  /** In a group call: others are told inside the encryption whether this end is muted. */
  | { t: 'mute'; muted: boolean };
/**
 * `heard`: frames arrived (at most twice a second); `open` and `closed`: the socket; `refused`: it did not open and a plain GET said why;
 * `levels`: the senders whose sound is above a whisper now, and those who say they are muted (on a change, checked four times a second).
 */
export type CallMediaEvent = { t: 'heard' } | { t: 'open' } | { t: 'closed' } | { t: 'refused'; code: string | null; error: string | null }
  | { t: 'levels'; speaking: number[]; muted: number[] };

const HEADER = 7;
const AUDIO = 1;
/** [kind 2][1 muted, 0 not]: every two seconds from the join, never at a change, so its timing tells the server nothing. */
const STATUS = 2;
/** The decoded sound's root mean square above which a sender counts as speaking. */
const SPEAKING = 0.01;
/** How far behind the highest frame number one may still arrive. */
const WINDOW = 50;
/** More than this waiting in the socket (about 1.5 s of sound) and new frames are dropped rather than sent late. */
const BUFFERED = 8192;
const BACKOFF = [500, 1000, 2000, 4000, 5000];

export const nonce = (salt: Uint8Array, sequence: number) => {
  const iv = new Uint8Array(12);
  iv.set(salt);
  new DataView(iv.buffer).setUint32(8, sequence);
  return iv;
};

/** A frame: the header in clear and as additional data, then [kind][Opus packet] encrypted. */
export async function sealFrame(key: CryptoKey, salt: Uint8Array, sequence: number, packet: Uint8Array, sender = 0, kind = AUDIO) {
  const frame = new Uint8Array(HEADER + 1 + packet.length + 16);
  frame[0] = 1;
  frame[1] = sender;
  new DataView(frame.buffer).setUint32(3, sequence);
  const plain = new Uint8Array(1 + packet.length);
  plain[0] = kind;
  plain.set(packet, 1);
  const header = frame.subarray(0, HEADER);
  frame.set(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce(salt, sequence), additionalData: header }, key, plain)), HEADER);
  return frame;
}

/** The kind and content of a frame (an Opus packet for audio), or null for one that is not a version 1 frame of a known kind under this key. */
export async function openFrame(key: CryptoKey, salt: Uint8Array, frame: Uint8Array<ArrayBuffer>) {
  if (frame.length < HEADER + 1 + 16 || frame[0] !== 1) return null;
  const sequence = new DataView(frame.buffer, frame.byteOffset).getUint32(3);
  try {
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce(salt, sequence), additionalData: frame.subarray(0, HEADER) }, key, frame.subarray(HEADER)));
    return plain[0] === AUDIO || plain[0] === STATUS ? { sequence, kind: plain[0], packet: plain.subarray(1) } : null;
  } catch {
    return null;
  }
}

/** True for a frame number not seen before and at most 50 behind the highest: TCP keeps order, so only a replaying server fails it. */
export function replayCheck() {
  let highest = -1;
  const seen = new Set<number>();
  return (sequence: number) => {
    if (highest - sequence > WINDOW || seen.has(sequence)) return false;
    seen.add(sequence);
    if (sequence > highest) {
      highest = sequence;
      for (const old of seen) if (highest - old > WINDOW) seen.delete(old);
    }
    return true;
  };
}

/** One sender's key, replay window, last frame number and decoder, the sound measured since the last check, and whether it says it is muted. */
interface Sender { key: CryptoKey; salt: Uint8Array; fresh: (sequence: number) => boolean; last: number; decoder: AudioDecoder; squares: number; samples: number; muted: boolean }

export function start({ url, rate, send, capture, play }: Extract<CallMediaCommand, { t: 'start' }>) {
  let socket: WebSocket | null = null, tries = 0, timer: ReturnType<typeof setTimeout> | undefined, probed = false;
  let sending = true, sequence = 0, timestamp = 0, heard = 0, muted: boolean | null = null, said = '';
  let out = Promise.resolve(), received = Promise.resolve();
  const senders = new Map<number, Sender>();

  const post = (packet: Uint8Array, kind?: number) => {
    const number = sequence++;
    // Sealing is asynchronous; the chain keeps the frames in order, as the receiver plays them as they come.
    out = out.then(async () => { const frame = await sealFrame(send.key, send.salt, number, packet, send.sender, kind); if (socket?.readyState === WebSocket.OPEN) socket.send(frame); }).catch(() => undefined);
  };
  const encoder = new AudioEncoder({
    output: chunk => {
      if (socket?.readyState !== WebSocket.OPEN || socket.bufferedAmount > BUFFERED) return;
      const packet = new Uint8Array(chunk.byteLength);
      chunk.copyTo(packet);
      post(packet);
    },
    error: () => undefined,
  });
  encoder.configure(callEncoder(rate));
  const status = () => { if (muted !== null && socket?.readyState === WebSocket.OPEN) post(new Uint8Array([muted ? 1 : 0]), STATUS); };
  setInterval(status, 2000);

  const forget = (sender: number) => {
    const state = senders.get(sender);
    if (!state) return;
    senders.delete(sender);
    if (state.decoder.state !== 'closed') state.decoder.close();
    play.postMessage({ sender, samples: null });
  };
  const hear = (sender: number, key: CryptoKey, salt: Uint8Array) => {
    forget(sender);
    const state: Sender = { key, salt, fresh: replayCheck(), last: -1, squares: 0, samples: 0, muted: false, decoder: new AudioDecoder({
      output: data => {
        const samples = new Float32Array(data.numberOfFrames);
        data.copyTo(samples, { planeIndex: 0, format: 'f32-planar' });
        data.close();
        for (const sample of samples) state.squares += sample * sample;
        state.samples += samples.length;
        play.postMessage({ sender, samples }, [samples.buffer]);
      },
      error: () => undefined,
    }) };
    state.decoder.configure(CALL_DECODER);
    senders.set(sender, state);
  };

  capture.onmessage = ({ data }: MessageEvent<Float32Array<ArrayBuffer>>) => {
    if (sending && encoder.state === 'configured') encoder.encode(new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: data.length, numberOfChannels: 1, timestamp, data }));
    timestamp += data.length * 1e6 / rate;
  };

  const receive = async (frame: Uint8Array<ArrayBuffer>) => {
    const sender = frame[1], from = senders.get(sender);
    const opened = from && await openFrame(from.key, from.salt, frame);
    // A frame of a sender not known here goes, as does one of a sender replaced or gone while it was opened (its decoder is closed).
    if (!from || !opened || !from.fresh(opened.sequence) || from.decoder.state !== 'configured') return;
    if (opened.kind === STATUS) {
      from.muted = opened.packet[0] === 1;
      from.last = Math.max(from.last, opened.sequence);
      return;
    }
    // Frames the server dropped are silence, so the buffer does not wait for them.
    for (let gap = Math.min(opened.sequence - from.last - 1, 10); from.last >= 0 && gap > 0; gap--) play.postMessage({ sender, samples: new Float32Array(960) });
    from.last = Math.max(from.last, opened.sequence);
    from.decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: opened.sequence * 20_000, data: opened.packet }));
    if (Date.now() - heard > 500) { heard = Date.now(); postMessage({ t: 'heard' } satisfies CallMediaEvent); }
  };

  setInterval(() => {
    const speaking: number[] = [], quiet: number[] = [];
    for (const [sender, state] of senders) {
      if (state.samples && Math.sqrt(state.squares / state.samples) > SPEAKING) speaking.push(sender);
      if (state.muted) quiet.push(sender);
      state.squares = state.samples = 0;
    }
    const now = JSON.stringify([speaking, quiet]);
    if (now !== said) { said = now; postMessage({ t: 'levels', speaking, muted: quiet } satisfies CallMediaEvent); }
  }, 250);

  // A refused socket tells nothing of why: the same address without the upgrade answers with the server's reason.
  const probe = async () => {
    const answer = await fetch(url, { credentials: 'same-origin' }).catch(() => null);
    if (!answer || answer.ok) return;
    const body = await answer.json().catch(() => null) as { code?: string; error?: string } | null;
    // A socket that opened meanwhile has answered the question.
    if (socket?.readyState === WebSocket.OPEN) return;
    probed = true;
    postMessage({ t: 'refused', code: body?.code ?? null, error: body?.error ?? null } satisfies CallMediaEvent);
  };

  const connect = () => {
    clearTimeout(timer);
    if (socket?.readyState === WebSocket.OPEN) postMessage({ t: 'closed' } satisfies CallMediaEvent);
    socket?.close();
    const ws = socket = new WebSocket(url.replace(/^http/, 'ws'));
    ws.binaryType = 'arraybuffer';
    let opened = false;
    ws.onopen = () => {
      opened = true;
      tries = 0;
      // A later failure, on another network perhaps, is asked about again.
      probed = false;
      postMessage({ t: 'open' } satisfies CallMediaEvent);
    };
    ws.onmessage = ({ data }) => { if (data instanceof ArrayBuffer) received = received.then(() => receive(new Uint8Array(data))).catch(() => undefined); };
    ws.onclose = () => {
      if (socket !== ws) return;
      socket = null;
      if (opened) postMessage({ t: 'closed' } satisfies CallMediaEvent);
      else if (!probed) void probe();
      timer = setTimeout(connect, BACKOFF[Math.min(tries++, BACKOFF.length - 1)]);
    };
  };
  // A new network: the old socket may be dead without knowing it.
  addEventListener('online', connect);
  connect();
  return { send: (on: boolean) => { sending = on; }, hear, forget, mute: (value: boolean) => { muted = value; } };
}

let media: ReturnType<typeof start> | null = null;
// Only in its own Worker: tests and the direct frames' Worker import the frame functions.
if ('WorkerGlobalScope' in globalThis && self.name === 'call-media') {
  onmessage = ({ data }: MessageEvent<CallMediaCommand>) => {
    if (data.t === 'start') media ??= start(data);
    else if (data.t === 'send') media?.send(data.on);
    else if (data.t === 'hear') media?.hear(data.sender, data.key, data.salt);
    else if (data.t === 'gone') media?.forget(data.sender);
    else media?.mute(data.muted);
  };
}
