// @vitest-environment node
import { ALEX, BLAIR, PASSPHRASES, browser, context, open, pair, server, settled, until, chatDeliveryHooks, type Browser } from './chat-delivery';
import { AsyncLocalStorage } from 'node:async_hooks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chatApi } from '@/lib/chat-api';
import { startChatCalls } from '@/lib/chat/call';
import { calleeKeys, callerKeys, callKey, groupSendKey, openSendKey, sealSendKey, type CallMediaEvents } from '@/lib/chat/call-media';
import { openFrame, replayCheck, sealFrame, start as startWorker, type CallMediaEvent, type CallSendKey } from '@/lib/chat/call-media.worker';
import { fromBase64Url, toBase64Url } from '@/lib/chat/bytes';
import { pageKem } from '@/lib/chat/mls';
import { openOne, type XWingKey } from '@/lib/chat/seal';
import { ChatStore } from '@/lib/chat/store';
import type { ChatThreadCall } from '@/lib/chat/types';

// Calls against the in-memory delivery service's call routes, with a fake
// RTCPeerConnection that connects once both descriptions and a candidate of
// the other side are in, while the network is up, and a fake path through
// the server whose frames, refusals and slow starts the tests make. Real sound
// is the e2e's.

const media = vi.hoisted(() => {
  const state = { unable: new Set<string>(), all: [] as FakeMedia[], gate: null as Promise<void> | null, who: () => '',
    /** The next callee's keys wait for `kem`; `late` is their arithmetic once it opened. */
    kem: null as Promise<void> | null, late: null as Promise<unknown> | null,
    /** Every X-Wing key a call made. */
    keys: [] as { secret: Uint8Array }[] };
  class FakeMedia {
    user = state.who();
    started: { url: string; send: CallSendKey; events: CallMediaEvents } | null = null;
    server: boolean | null = null;
    closed = false;
    /** The senders the Worker would hear, by number, and whether it tells the others it is muted. */
    heard = new Map<number, { key: CryptoKey; salt: Uint8Array }>();
    muted: boolean | null = null;
    static async open() {
      const user = state.who();
      await state.gate;
      if (state.unable.has(user)) return null;
      const made = new FakeMedia();
      made.user = user;
      state.all.push(made);
      return made;
    }
    start(url: string, send: CallSendKey, events: CallMediaEvents) { this.started = { url, send, events }; }
    route(server: boolean) { this.server = server; }
    hear(sender: number, key: CryptoKey, salt: Uint8Array) { this.heard.set(sender, { key, salt }); }
    forget(sender: number) { this.heard.delete(sender); }
    mute(muted: boolean) { this.muted = muted; }
    async play() {}
    close() { this.closed = true; }
  }
  /** The direct frames' Worker: the other end's frames open, every half second, while its connection is up and it has its keys. */
  class FakeFrames {
    static config = {};
    keyed = false;
    connection: { connectionState: string } | null = null;
    private readonly timer: ReturnType<typeof setInterval>;
    constructor(heard: (back: boolean) => void) {
      this.timer = setInterval(() => { if (this.keyed && this.connection?.connectionState === 'connected') heard(true); }, 500);
    }
    attach(end: { connection: { connectionState: string } }) { this.connection = end.connection; }
    keys() { this.keyed = true; }
    close() { clearInterval(this.timer); }
  }
  return { state, FakeMedia, FakeFrames };
});
vi.mock('@/lib/chat/call-media', async original => {
  const real = await original<typeof import('@/lib/chat/call-media')>();
  return { ...real, CallMedia: media.FakeMedia, CallFrames: media.FakeFrames, callKey: async () => {
    const key = await real.callKey();
    media.state.keys.push(key);
    return key;
  }, calleeKeys: async (...args: Parameters<typeof real.calleeKeys>) => {
    const gate = media.state.kem;
    if (!gate) return real.calleeKeys(...args);
    media.state.kem = null;
    await gate;
    const late = media.state.late = real.calleeKeys(...args);
    return late;
  } };
});

chatDeliveryHooks();

const CASEY = 'casey';
const network = { up: true };
const mic = { allow: true, asked: 0, tracks: [] as { enabled: boolean; stopped: boolean }[], holding: false, held: [] as (() => void)[] };
/** The browser plays the other person's sound only after a tap when `allow` is false. */
const speaker = { allow: true, played: [] as unknown[] };
const VIDEO = { video: true };

class FakeConnection {
  static all: FakeConnection[] = [];
  connectionState: RTCPeerConnectionState = 'new';
  signalingState: RTCSignalingState = 'stable';
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  onicecandidate: ((event: { candidate: unknown }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  ontrack: ((event: { track: { kind: string }; streams: unknown[] }) => void) | null = null;
  restarts = 0;
  private heard = 0;
  constructor(public config: RTCConfiguration) { FakeConnection.all.push(this); }
  addTrack() { return { connection: this }; }
  getTransceivers() { return [{ receiver: { connection: this } }]; }
  setConfiguration(config: RTCConfiguration) { this.config = config; }
  restartIce() { this.restarts++; }
  async createOffer() { return { type: 'offer' as const, sdp: `offer ${this.restarts}` }; }
  async createAnswer() { return { type: 'answer' as const, sdp: `answer to ${this.remoteDescription?.sdp}` }; }
  async setLocalDescription(description: RTCSessionDescriptionInit) {
    this.localDescription = description;
    this.signalingState = description.type === 'offer' ? 'have-local-offer' : 'stable';
    // Candidates trickle out after the description, then the end of gathering.
    queueMicrotask(() => {
      for (const n of [1, 2]) this.onicecandidate?.({ candidate: { toJSON: () => ({ candidate: `candidate ${n} for ${description.sdp}`, sdpMid: '0' }) } });
      this.onicecandidate?.({ candidate: null });
    });
    this.check();
  }
  async setRemoteDescription(description: RTCSessionDescriptionInit) {
    this.remoteDescription = description;
    this.heard = 0;
    this.ontrack?.({ track: { kind: 'video' }, streams: [VIDEO] });
    this.ontrack?.({ track: { kind: 'audio' }, streams: [{ audio: true }] });
    this.signalingState = description.type === 'answer' ? 'stable' : 'have-remote-offer';
  }
  async addIceCandidate() {
    if (!this.remoteDescription) throw new DOMException('no remote description', 'InvalidStateError');
    this.heard++;
    this.check();
  }
  check() {
    if (network.up && this.signalingState === 'stable' && this.localDescription && this.remoteDescription && this.heard && !['connected', 'closed'].includes(this.connectionState)) this.become('connected');
  }
  become(state: RTCPeerConnectionState) { this.connectionState = state; this.onconnectionstatechange?.(); }
  close() { this.connectionState = 'closed'; }
}
vi.stubGlobal('RTCPeerConnection', FakeConnection);
// The page encrypts the direct frames itself (FakeFrames).
vi.stubGlobal('RTCRtpScriptTransform', class {});
vi.stubGlobal('location', new URL('https://unihub.example/call'));
vi.stubGlobal('Audio', class {
  srcObject: unknown = null;
  async play() {
    if (!speaker.allow) throw new DOMException('no tap yet', 'NotAllowedError');
    speaker.played.push(this.srcObject);
  }
});
Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => {
  mic.asked++;
  // The browser asks the person; the prompt stays open while `holding`.
  if (mic.holding) await new Promise<void>(resolve => mic.held.push(resolve));
  if (!mic.allow) throw new DOMException('denied', 'NotAllowedError');
  const track = { enabled: true, stopped: false, stop() { this.stopped = true; } };
  mic.tracks.push(track);
  return { getTracks: () => [track], getAudioTracks: () => [track] };
} } });

type Calls = ReturnType<typeof startChatCalls>;
interface Phone { browser: Browser; calls: Calls; view: () => ReturnType<Calls['snapshot']>; as<T>(act: (calls: Calls) => T): T }
const phones: Phone[] = [];

/** A tab of a browser with its calls; a new browser is a new joined chat device of its person. */
function phone(on: Browser | [string, string]): Phone {
  const at = Array.isArray(on) ? browser(...on) : on;
  const id = crypto.randomUUID();
  if (Array.isArray(on)) server.devices.set(id, { id, user_id: at.userId, device: `${at.userId}:${at.device}`, packages: [], last_resort: [], preview: null, joined: true, challenges: new Set(), pair: null });
  const calls = context.run(at, () => startChatCalls(at.userId));
  const made: Phone = { browser: at, calls, view: () => calls.snapshot(), as: act => context.run(at, () => act(calls)) };
  phones.push(made);
  return made;
}

const settle = (ms = 1000) => vi.advanceTimersByTimeAsync(ms);
/** Both ends are on a call that carries sound: the keys' arithmetic runs outside the fake timers, then the direct frames open. */
const active = (...on: Phone[]) => vi.waitFor(async () => {
  await settle(250);
  expect(on.map(item => item.view()?.state)).toEqual(on.map(() => 'active'));
}, { timeout: 5000 });
const live = () => mic.tracks.filter(track => !track.stopped).length;

/** The next `method url` request goes through `wrap`, which sends it to the server with `send`. */
function once(method: string, url: string, wrap: (send: () => Promise<unknown>) => Promise<unknown>) {
  const real = server.handle;
  server.handle = (m, u, body) => {
    if (m !== method || u !== url) return real(m, u, body);
    server.handle = real;
    return wrap(() => real(m, u, body)) as ReturnType<typeof real>;
  };
}
/** A slow network: the request reaches the server only when the returned function is called. */
function hold(method: string, url: string) {
  let open!: () => void;
  const gate = new Promise<void>(resolve => { open = resolve; });
  once(method, url, async send => { await gate; return send(); });
  return open;
}
/** The server does the request, and its answer is lost on the way back. */
const lose = (method: string, url: string) => once(method, url, async send => { await send(); return { error: 'Failed to fetch' }; });
const call = () => [...server.calls.values()].at(-1)!;
const connections = () => FakeConnection.all.filter(pc => pc.connectionState !== 'closed');

/** Alex calls Blair, who has two browsers; Blair's first answers. */
async function answered() {
  const alex = phone([ALEX, 'a1']);
  const blair = phone([BLAIR, 'b1']);
  const blair2 = phone([BLAIR, 'b2']);
  await alex.as(calls => calls.start({ user_id: BLAIR }, 'Blair Example'));
  await settle();
  await blair.as(calls => calls.answer());
  await active(alex, blair);
  expect(alex.view()).toMatchObject({ state: 'active', here: true });
  expect(blair.view()).toMatchObject({ state: 'active', here: true });
  return { alex, blair, blair2 };
}

describe('a call', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    // A timer runs in the browser that set it, as each tab's own would.
    for (const name of ['setTimeout', 'setInterval'] as const) {
      const fake = globalThis[name] as (callback: () => void, ms?: number) => unknown;
      (globalThis as Record<string, unknown>)[name] = (callback: () => void, ms?: number) => { const run = AsyncLocalStorage.snapshot(); return fake(() => run(callback), ms); };
    }
    server.names.set(CASEY, 'Casey Example');
    server.state.hint = users => phones.filter(item => users.includes(item.browser.userId)).forEach(item => item.as(calls => void calls.sync()));
    Object.assign(network, { up: true });
    Object.assign(mic, { allow: true, asked: 0, tracks: [], holding: false, held: [] });
    Object.assign(speaker, { allow: true, played: [] });
    FakeConnection.all = [];
    Object.assign(media.state, { unable: new Set(), all: [], gate: null, kem: null, late: null, who: () => context.getStore()?.userId ?? '' });
  });
  afterEach(() => {
    phones.splice(0).forEach(item => item.as(calls => calls.close()));
    vi.useRealTimers();
  });

  it('rings every device of the callee, connects the one that answers, mutes, and leaves nothing behind when hung up', async () => {
    const alex = phone([ALEX, 'a1']);
    const blair = phone([BLAIR, 'b1']);
    const blair2 = phone([BLAIR, 'b2']);
    await alex.as(calls => calls.start({ user_id: BLAIR }, 'Blair Example'));
    await settle();
    expect(alex.view()).toMatchObject({ state: 'calling', sound: 'ringback', here: true, incoming: false, peer: { user_id: BLAIR, name: 'Blair Example' } });
    for (const on of [blair, blair2]) expect(on.view()).toMatchObject({ state: 'ringing', sound: 'ring', here: false, incoming: true, peer: { user_id: ALEX, name: 'Alex Example' } });
    // Ringing asks for no microphone and makes no connection.
    expect(mic.asked).toBe(1);

    // The browser refused to play Alex's sound without a tap.
    speaker.allow = false;
    await blair.as(calls => calls.answer());
    await active(alex, blair);
    expect(alex.view()).toMatchObject({ state: 'active', sound: null, silenced: true });
    speaker.allow = true;
    alex.as(calls => calls.play());
    await settle();
    expect(alex.view()?.silenced).toBe(false);
    // Only the other person's sound plays.
    expect(speaker.played.length).toBeGreaterThan(0);
    expect(speaker.played).not.toContain(VIDEO);
    expect(blair.view()).toMatchObject({ state: 'active', here: true });
    expect(alex.view()!.answered_at).not.toBeNull();
    expect(blair2.view()).toMatchObject({ state: 'ended', ended: 'answered-elsewhere', here: false });
    // Candidates went in batches, not one signal each.
    expect(call().signals.filter(item => !/"t":"(key|kem)"/.test(item.payload)).length).toBeLessThanOrEqual(4);

    alex.as(calls => calls.mute(true));
    expect(alex.view()?.muted).toBe(true);
    expect(mic.tracks[0].enabled).toBe(false);
    // Both ends keep the call alive.
    await settle(31_000);
    expect(call().state).toBe('active');

    await alex.as(calls => calls.hangUp());
    await settle();
    expect(alex.view()).toMatchObject({ state: 'ended', ended: 'hung-up' });
    expect(blair.view()).toMatchObject({ state: 'ended', ended: 'hung-up' });
    // The ending about another device goes with the call.
    expect(blair2.view()).toBeNull();
    expect(mic.tracks.every(track => track.stopped)).toBe(true);
    expect(connections()).toEqual([]);
    expect(server.messages.at(-1)).toMatchObject({ kind: 'call', group_id: null, ciphertext: null, call: { outcome: 'answered' } });
    alex.as(calls => calls.dismiss());
    expect(alex.view()).toBeNull();
  });

  it('ends as declined, as busy, and as no answer when the ring time is over, with or without the server\'s end', async () => {
    const alex = phone([ALEX, 'a1']);
    const blair = phone([BLAIR, 'b1']);
    const casey = phone([CASEY, 'c1']);
    await alex.as(calls => calls.start({ user_id: BLAIR }, 'Blair Example'));
    await settle();
    await blair.as(calls => calls.decline());
    await settle();
    expect(alex.view()).toMatchObject({ state: 'ended', ended: 'declined' });
    expect(blair.view()).toBeNull();
    alex.as(calls => calls.dismiss());

    // Blair is on a call with Casey: Alex hears busy, Blair gets a missed call.
    await casey.as(calls => calls.start({ user_id: BLAIR }, 'Blair Example'));
    await settle();
    await blair.as(calls => calls.answer());
    await settle();
    await alex.as(calls => calls.start({ user_id: BLAIR }, 'Blair Example'));
    expect(alex.view()).toMatchObject({ state: 'ended', ended: 'busy', reason: 'Blair Example is on another call.' });
    expect(server.messages.at(-1)?.call?.outcome).toBe('busy');
    expect(connections()).toHaveLength(2);
    await casey.as(calls => calls.hangUp());
    await settle();
    alex.as(calls => calls.dismiss());

    // The server's sweep ends it.
    await alex.as(calls => calls.start({ user_id: BLAIR }, 'Blair Example'));
    await settle();
    server.ringOver(call().id);
    await settle();
    expect(alex.view()).toMatchObject({ state: 'ended', ended: 'no-answer' });
    expect(blair.view()).toBeNull();
    alex.as(calls => calls.dismiss());

    // No end arrives: both sides stop ringing by themselves, and the caller ends it.
    await alex.as(calls => calls.start({ user_id: BLAIR }, 'Blair Example'));
    await settle();
    server.state.hint = () => {};
    // A device whose clock runs ahead of the server's still rings for the whole ring time.
    call().created_at = new Date(Date.now() - 600_000).toISOString();
    const late = phone(blair.browser);
    await settle(44_000);
    expect(blair.view()?.state).toBe('ringing');
    expect(late.view()?.state).toBe('ringing');
    await settle(10_000);
    expect(blair.view()).toBeNull();
    expect(alex.view()).toMatchObject({ state: 'ended', ended: 'no-answer' });
    expect(call().state).toBe('ended');
    expect(connections()).toEqual([]);
  });

  it('when both hang up at once or call each other at once, there is one call', async () => {
    const { alex, blair } = await answered();
    await Promise.all([alex.as(calls => calls.hangUp()), blair.as(calls => calls.hangUp())]);
    await settle();
    expect([alex.view()?.ended, blair.view()?.ended]).toEqual(['hung-up', 'hung-up']);
    expect(server.messages.filter(item => item.kind === 'call')).toHaveLength(1);
    alex.as(calls => calls.dismiss());
    blair.as(calls => calls.dismiss());

    await Promise.all([alex.as(calls => calls.start({ user_id: BLAIR }, 'Blair Example')), blair.as(calls => calls.start({ user_id: ALEX }, 'Alex Example'))]);
    await active(alex, blair);
    expect(server.calls.size).toBe(2);
    expect([alex.view()?.incoming, blair.view()?.incoming].sort()).toEqual([false, true]);
    await Promise.all([alex.as(calls => calls.hangUp()), blair.as(calls => calls.hangUp())]);
    await settle();
    alex.as(calls => calls.dismiss());
    blair.as(calls => calls.dismiss());

    // Blair's call screen already shows Alex's call ringing when Blair calls Alex: it answers that call.
    await alex.as(calls => calls.start({ user_id: BLAIR }, 'Blair Example'));
    await settle();
    expect(blair.view()?.state).toBe('ringing');
    await blair.as(calls => calls.start({ user_id: ALEX }, 'Alex Example'));
    await active(alex, blair);
    expect(server.calls.size).toBe(3);
  });

  it('restarts a broken connection, from either side, and fails the call after 30 seconds without one', async () => {
    const { alex, blair } = await answered();
    const [mine, theirs] = connections();

    // Both sides see it break; the caller restarts with fresh connection servers.
    const fail = (state: RTCPeerConnectionState) => { alex.as(() => mine.become(state)); blair.as(() => theirs.become(state)); };
    fail('failed');
    expect(alex.view()?.state).toBe('reconnecting');
    await settle();
    expect(mine.restarts).toBe(1);
    expect([alex.view()?.state, blair.view()?.state]).toEqual(['active', 'active']);

    // Only the callee sees it: it asks the caller for the restart.
    blair.as(() => theirs.become('disconnected'));
    await settle();
    expect(mine.restarts).toBe(2);
    expect(blair.view()?.state).toBe('active');

    // The network stays down.
    network.up = false;
    fail('failed');
    await settle(29_000);
    expect(alex.view()?.state).toBe('reconnecting');
    await settle(1_500);
    expect(alex.view()).toMatchObject({ state: 'ended', ended: 'failed' });
    expect(blair.view()).toMatchObject({ state: 'ended', ended: 'failed' });
    expect(call().outcome).toBe('failed');
    expect(mic.tracks.every(track => track.stopped)).toBe(true);
    expect(connections()).toEqual([]);
  });

  it('a signal lost while a sync reads the other side\'s keeps the sync from waiting on itself', async () => {
    const alex = phone([ALEX, 'a1']);
    const blair = phone([BLAIR, 'b1']);
    await alex.as(calls => calls.start({ user_id: BLAIR }, 'Blair Example'));
    await settle();
    // Blair's answer to the offer, sent while her sync reads it, does not reach the server.
    const real = server.handle;
    server.handle = (method, url, body) => {
      if (method !== 'POST' || !url.endsWith('/signals') || !String(body?.payload).includes('"t":"answer"')) return real(method, url, body);
      server.handle = real;
      return Promise.resolve({ error: 'Failed to fetch' }) as ReturnType<typeof real>;
    };
    const done = vi.fn();
    void blair.as(calls => calls.answer()).then(() => blair.as(calls => calls.sync())).then(done);
    await settle();
    expect(done).toHaveBeenCalled();
  });

  it('a kem that did not reach the server is sent once more, and the call gets its keys', async () => {
    const alex = phone([ALEX, 'a1']);
    const blair = phone([BLAIR, 'b1']);
    const real = server.handle;
    server.handle = (method, url, body) => {
      if (method !== 'POST' || !url.endsWith('/signals') || !String(body?.payload).includes('"t":"kem"')) return real(method, url, body);
      server.handle = real;
      return Promise.resolve({ error: 'Failed to fetch' }) as ReturnType<typeof real>;
    };
    await alex.as(calls => calls.start({ user_id: BLAIR }, 'Blair Example'));
    await settle();
    await blair.as(calls => calls.answer());
    await active(alex, blair);
    expect(call().signals.filter(item => item.payload.includes('"t":"kem"'))).toHaveLength(1);
  });

  it('a call with a page from before X-Wing ends at once and says that page needs a reload', async () => {
    const alex = phone([ALEX, 'a1']);
    const blair = phone([BLAIR, 'b1']);
    // Blair's page sends its key as before: a P-256 public half of 65 bytes.
    const real = server.handle;
    server.handle = (method, url, body) => real(method, url, method === 'POST' && url.endsWith('/signals') && context.getStore()?.userId === BLAIR && String(body?.payload).includes('"t":"key"')
      ? { ...body, payload: JSON.stringify({ t: 'key', k: toBase64Url(new Uint8Array(65).fill(4)), media: true }) } : body);
    await alex.as(calls => calls.start({ user_id: BLAIR }, 'Blair Example'));
    await settle();
    const answered = Date.now();
    await blair.as(calls => calls.answer());
    await vi.waitFor(() => expect(alex.view()).toMatchObject({ state: 'ended', ended: 'failed', reason: 'Blair Example needs to reload UniHub before you can call.' }), { timeout: 5000 });
    expect(Date.now() - answered).toBeLessThan(5000);
    expect(call()).toMatchObject({ state: 'ended', outcome: 'failed' });
  });

  it('a sync asked for at any moment of the one running is not lost', async () => {
    const blair = phone([BLAIR, 'b1']);
    await settle();
    const read = chatApi.currentCall;
    // Microtasks one at a time: one of these moments falls between the end of the running sync's loop and its settling.
    const later = (ticks: number, then: () => void): void => ticks ? queueMicrotask(() => later(ticks - 1, then)) : then();
    for (let ticks = 1; ticks <= 60; ticks++) {
      let reads = 0;
      const spy = vi.spyOn(chatApi, 'currentCall').mockImplementation(() => {
        if (++reads === 1) later(ticks, () => void blair.as(calls => calls.sync()));
        return read();
      });
      await blair.as(calls => calls.sync());
      await settle();
      spy.mockRestore();
      expect(reads, `asked ${ticks} microtasks after the read began`).toBe(2);
    }
  });

  it('a hang-up while the microphone or the server is still answering leaves no microphone on and no call that cannot be stopped', async () => {
    const alex = phone([ALEX, 'a1']);
    const blair = phone([BLAIR, 'b1']);
    const start = () => alex.as(calls => calls.start({ user_id: BLAIR }, 'Blair Example'));
    const ends = async (on: Phone) => {
      await on.as(calls => calls.hangUp());
      await settle();
      expect(call().state).toBe('ended');
      expect(live()).toBe(0);
      alex.as(calls => calls.dismiss());
      blair.as(calls => calls.dismiss());
    };

    // Call, hang up while the browser asks for the microphone, call again, then Allow both.
    mic.holding = true;
    const first = start();
    await settle();
    await alex.as(calls => calls.hangUp());
    await settle();
    const second = start();
    await settle();
    mic.holding = false;
    mic.held.splice(0).forEach(allow => allow());
    await Promise.all([first, second]);
    await settle();
    expect(server.calls.size).toBe(1);
    expect(alex.view()).toMatchObject({ state: 'calling', id: call().id });
    expect(blair.view()).toMatchObject({ state: 'ringing', id: call().id });
    expect(live()).toBe(1);
    await ends(alex);

    // The same with the start on a slow network.
    const open = hold('POST', '/chat/calls');
    const slow = start();
    await settle();
    await alex.as(calls => calls.hangUp());
    await settle();
    await start();
    await settle();
    open();
    await slow;
    await settle();
    expect(server.calls.size).toBe(2);
    expect(alex.view()).toMatchObject({ state: 'calling', id: call().id });
    expect(live()).toBe(1);
    await ends(alex);

    // Blair answers, hangs up while the browser asks, answers Alex's next call, then Allows both.
    await start();
    await settle();
    mic.holding = true;
    const answer = blair.as(calls => calls.answer());
    await settle();
    mic.holding = false;
    await blair.as(calls => calls.hangUp());
    await settle();
    expect(call().outcome).toBe('declined');
    alex.as(calls => calls.dismiss());
    blair.as(calls => calls.dismiss());
    await start();
    await settle();
    mic.holding = true;
    const again = blair.as(calls => calls.answer());
    await settle();
    mic.holding = false;
    mic.held.splice(0).forEach(allow => allow());
    await Promise.all([answer, again]);
    await active(alex, blair);
    expect(blair.view()?.id).toBe(call().id);
    expect(live()).toBe(2);
    await ends(blair);
  });

  it('a call of this device that no tab holds, its answer lost, ends as failed', async () => {
    const alex = phone([ALEX, 'a1']);
    const blair = phone([BLAIR, 'b1']);
    lose('POST', '/chat/calls');
    await alex.as(calls => calls.start({ user_id: BLAIR }, 'Blair Example'));
    await settle();
    expect(call()).toMatchObject({ state: 'ended', outcome: 'failed' });
    expect(alex.view()).toMatchObject({ state: 'ended', ended: 'failed' });
    expect(blair.view()).toBeNull();
    alex.as(calls => calls.dismiss());

    await alex.as(calls => calls.start({ user_id: BLAIR }, 'Blair Example'));
    await settle();
    lose('POST', `/chat/calls/${call().id}/answer`);
    await blair.as(calls => calls.answer());
    await settle();
    expect(call()).toMatchObject({ state: 'ended', outcome: 'failed' });
    expect(blair.view()).toMatchObject({ state: 'ended', ended: 'failed' });
    expect(alex.view()).toMatchObject({ state: 'ended', ended: 'failed' });
    expect(live()).toBe(0);
    alex.as(calls => calls.dismiss());

    // Found by a later sync (the network was down until then): no tab of the device holds it.
    const left = { ...call(), id: crypto.randomUUID(), state: 'ringing' as const, outcome: null, answered: null, answered_at: null, signals: [] };
    server.calls.set(left.id, left);
    await alex.as(calls => calls.sync());
    await settle();
    expect(call()).toMatchObject({ id: left.id, state: 'ended', outcome: 'failed' });
    expect(alex.view()).toMatchObject({ id: left.id, state: 'ended', ended: 'failed' });
  });

  it('a refused microphone neither starts nor answers a call', async () => {
    const alex = phone([ALEX, 'a1']);
    const blair = phone([BLAIR, 'b1']);
    mic.allow = false;
    await alex.as(calls => calls.start({ user_id: BLAIR }, 'Blair Example'));
    expect(alex.view()).toMatchObject({ state: 'ended', ended: 'microphone' });
    expect(server.calls.size).toBe(0);

    mic.allow = true;
    alex.as(calls => calls.dismiss());
    await alex.as(calls => calls.start({ user_id: BLAIR }, 'Blair Example'));
    await settle();
    mic.allow = false;
    await blair.as(calls => calls.answer());
    await settle();
    expect(blair.view()).toMatchObject({ state: 'ended', ended: 'microphone' });
    expect(call().state).toBe('ringing');
    expect(alex.view()?.state).toBe('calling');
  });

  it('a second tab does not take a call the first holds; closing the first releases it', async () => {
    const alex = phone([ALEX, 'a1']);
    const blair = phone([BLAIR, 'b1']);
    const blairTab = phone(blair.browser);
    await alex.as(calls => calls.start({ user_id: BLAIR }, 'Blair Example'));
    await settle();
    expect(blairTab.view()?.state).toBe('ringing');
    await blair.as(calls => calls.answer());
    await settle();
    expect(blairTab.view()).toMatchObject({ state: 'ended', ended: 'other-tab', here: false });

    // The other tab cannot place one either: no microphone, no connection.
    const [asked, made] = [mic.asked, FakeConnection.all.length];
    blairTab.as(calls => calls.dismiss());
    await blairTab.as(calls => calls.start({ user_id: CASEY }, 'Casey Example'));
    expect(blairTab.view()).toMatchObject({ state: 'ended', ended: 'other-tab' });
    expect([mic.asked, FakeConnection.all.length]).toEqual([asked, made]);
    blairTab.as(calls => calls.dismiss());

    // The holding tab closes: the call ends, and the other tab can call.
    blair.as(calls => calls.close());
    await settle();
    expect(call()).toMatchObject({ state: 'ended', outcome: 'answered' });
    expect(alex.view()).toMatchObject({ state: 'ended', ended: 'hung-up' });
    await blairTab.as(calls => calls.start({ user_id: ALEX }, 'Alex Example'));
    await settle();
    expect(blairTab.view()).toMatchObject({ state: 'calling', here: true });
  });
});

describe('a call through the server', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    for (const name of ['setTimeout', 'setInterval'] as const) {
      const fake = globalThis[name] as (callback: () => void, ms?: number) => unknown;
      (globalThis as Record<string, unknown>)[name] = (callback: () => void, ms?: number) => { const run = AsyncLocalStorage.snapshot(); return fake(() => run(callback), ms); };
    }
    server.state.hint = users => phones.filter(item => users.includes(item.browser.userId)).forEach(item => item.as(calls => void calls.sync()));
    // No direct connection comes up.
    Object.assign(network, { up: false });
    Object.assign(mic, { allow: true, asked: 0, tracks: [], holding: false, held: [] });
    FakeConnection.all = [];
    Object.assign(media.state, { unable: new Set(), all: [], gate: null, kem: null, late: null, who: () => context.getStore()?.userId ?? '' });
  });
  afterEach(() => {
    phones.splice(0).forEach(item => item.as(calls => calls.close()));
    vi.useRealTimers();
  });
  const of = (user: string) => media.state.all.find(item => item.user === user && !item.closed);
  const heard = (on: Phone) => on.as(() => of(on.browser.userId)!.started!.events.heard());
  /** The keys' arithmetic runs outside the fake timers. */
  const until = (check: () => void) => vi.waitFor(check, { timeout: 5000 });
  async function dialled() {
    const alex = phone([ALEX, 'a1']);
    const blair = phone([BLAIR, 'b1']);
    await alex.as(calls => calls.start({ user_id: BLAIR }, 'Blair Example'));
    await settle();
    await blair.as(calls => calls.answer());
    await settle();
    return { alex, blair };
  }

  it('carries the call while the direct connection is down, hands it to the direct one when that comes, and takes it back when it drops', async () => {
    const { alex, blair } = await dialled();
    // Both ends opened their path to the call's socket; nothing arrived yet.
    await until(() => expect(of(BLAIR)?.started && of(ALEX)?.started).toBeTruthy());
    expect([of(ALEX)?.started?.url, of(BLAIR)?.started?.url].map(url => url && new URL(url).pathname)).toEqual([`/api/chat/calls/${call().id}/media`, `/api/chat/calls/${call().id}/media`]);
    expect([alex.view()?.state, blair.view()?.state]).toEqual(['connecting', 'connecting']);
    heard(alex);
    heard(blair);
    expect(alex.view()).toMatchObject({ state: 'active', through_server: true });
    expect([of(ALEX)!.server, of(BLAIR)!.server]).toEqual([true, true]);

    // The direct connection comes, and once its frames open on both ends the server path stops sending and its sound is muted.
    const [mine] = connections();
    alex.as(() => mine.become('connected'));
    expect(alex.view()).toMatchObject({ state: 'active', through_server: true });
    await settle(500);
    expect(alex.view()).toMatchObject({ state: 'active', through_server: false });
    expect(of(ALEX)!.server).toBe(false);
    // It drops: the server path takes over at once while its frames come.
    heard(alex);
    alex.as(() => mine.become('failed'));
    expect(alex.view()).toMatchObject({ state: 'active', through_server: true });
    expect(of(ALEX)!.server).toBe(true);

    // The frames stop too: reconnecting after two seconds, failed after thirty, with the reverse proxy named.
    await settle(3000);
    expect(alex.view()).toMatchObject({ state: 'reconnecting', through_server: false });
    alex.as(() => of(ALEX)!.started!.events.refused('CHAT_CALL_MEDIA_UPGRADE', 'Upgrade required'));
    await settle(30_000);
    expect(alex.view()).toMatchObject({ state: 'ended', ended: 'failed', cause: 'proxy' });
    expect(media.state.all.every(item => item.closed)).toBe(true);
    expect(connections()).toEqual([]);
  });

  it('does not blame the reverse proxy for a later failure once its socket opened', async () => {
    const { alex } = await dialled();
    await until(() => expect(of(ALEX)?.started).toBeTruthy());
    alex.as(() => of(ALEX)!.started!.events.refused('CHAT_CALL_MEDIA_UPGRADE', 'Upgrade required'));
    alex.as(() => of(ALEX)!.started!.events.opened());
    await settle(31_000);
    expect(alex.view()).toMatchObject({ state: 'ended', ended: 'failed', cause: null });
  });

  it('never starts where the other browser cannot carry it, and says which browser cannot', async () => {
    media.state.unable.add(BLAIR);
    const { alex, blair } = await dialled();
    await until(() => expect(media.state.all.map(item => [item.user, !!item.started, item.closed])).toEqual([[ALEX, false, true]]));
    await settle(31_000);
    expect(alex.view()).toMatchObject({ state: 'ended', ended: 'failed', cause: 'other-browser' });
    expect(blair.view()).toMatchObject({ state: 'ended', ended: 'failed', cause: 'this-browser' });
  });

  it('a path that is ready only after the call ended is closed and never started', async () => {
    let open!: () => void;
    media.state.gate = new Promise<void>(resolve => { open = resolve; });
    const { alex, blair } = await dialled();
    await alex.as(calls => calls.hangUp());
    await settle();
    const signals = server.messages.length;
    open();
    await settle();
    await until(() => expect(media.state.all.map(item => [item.started, item.closed])).toEqual([[null, true], [null, true]]));
    expect(server.messages.length).toBe(signals);
    expect(blair.view()).toMatchObject({ state: 'ended', ended: 'hung-up' });
  });

  it('the caller\'s ciphertext of an earlier call, opened only once the next call has its keys, changes nothing', async () => {
    let open!: () => void;
    media.state.kem = new Promise<void>(resolve => { open = resolve; });
    const { alex, blair } = await dialled();
    await until(() => expect(of(ALEX)?.started).toBeTruthy());
    // Blair is still opening Alex's ciphertext when Alex hangs up and calls again, and Blair answers that call.
    await alex.as(calls => calls.hangUp());
    await settle();
    await alex.as(calls => calls.start({ user_id: BLAIR }, 'Blair Example'));
    await settle();
    await blair.as(calls => calls.answer());
    await settle();
    await until(() => expect(of(BLAIR)?.started && of(ALEX)?.started).toBeTruthy());
    const second = call().id;
    open();
    await until(() => expect(media.state.late).not.toBeNull());
    await media.state.late;
    await settle();
    // Blair's path is still the second call's, under its keys.
    expect(new URL(of(BLAIR)!.started!.url).pathname).toBe(`/api/chat/calls/${second}/media`);
    const { key, salt } = of(ALEX)!.started!.send, heard = of(BLAIR)!.heard.get(0)!;
    expect(await openFrame(heard.key, heard.salt, await sealFrame(key, salt, 1, new Uint8Array([9])))).toMatchObject({ packet: new Uint8Array([9]) });
  });
});

describe('a group call', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    for (const name of ['setTimeout', 'setInterval'] as const) {
      const fake = globalThis[name] as (callback: () => void, ms?: number) => unknown;
      (globalThis as Record<string, unknown>)[name] = (callback: () => void, ms?: number) => { const run = AsyncLocalStorage.snapshot(); return fake(() => run(callback), ms); };
    }
    server.names.set(CASEY, 'Casey Example');
    server.state.hint = users => phones.filter(item => users.includes(item.browser.userId)).forEach(item => item.as(calls => void calls.sync()));
    Object.assign(mic, { allow: true, asked: 0, tracks: [], holding: false, held: [] });
    FakeConnection.all = [];
    Object.assign(media.state, { unable: new Set(), all: [], gate: null, kem: null, late: null, keys: [], who: () => context.getStore()?.userId ?? '' });
  });
  afterEach(() => {
    phones.splice(0).forEach(item => item.as(calls => calls.close()));
    vi.useRealTimers();
  });
  const of = (on: Phone) => media.state.all.find(item => item.user === on.browser.userId && !item.closed);
  const until = (check: () => unknown) => vi.waitFor(check, { timeout: 5000 });
  const member = (user: string) => call().members!.get(user)?.state;
  function planning() {
    const id = crypto.randomUUID();
    server.conversations.set(id, { id, people: [ALEX, BLAIR, CASEY], current: null, last_seq: 0, marks: new Map(), joined: new Map(), retention: null, name: 'Planning', managers: [ALEX] });
    return id;
  }
  /** Every device in the call hears every other under the key that sender sends with; nothing else opens a frame. */
  async function hearEachOther(...on: Phone[]) {
    for (const listener of on) {
      for (const speaker of on.filter(item => item !== listener)) {
        const { sender, key, salt } = of(speaker)!.started!.send;
        const heard = of(listener)!.heard.get(sender);
        expect(heard, `${listener.browser.userId} hears ${speaker.browser.userId}`).toBeDefined();
        expect(await openFrame(heard!.key, heard!.salt, await sealFrame(key, salt, 3, new Uint8Array([9]), sender)), `${listener.browser.userId} opens ${speaker.browser.userId}`).toMatchObject({ packet: new Uint8Array([9]) });
      }
    }
  }

  it('rings the others, and everyone in it hears everyone under their own key; one who leaves is forgotten, and comes back under a new key', async () => {
    const chat = planning();
    const [alex, blair, casey] = [phone([ALEX, 'a1']), phone([BLAIR, 'b1']), phone([CASEY, 'c1'])];
    await alex.as(calls => calls.start({ conversation_id: chat }, 'Planning'));
    await settle();
    expect(alex.view()).toMatchObject({ state: 'calling', sound: 'ringback', here: true, peer: { name: 'Planning' } });
    for (const on of [blair, casey]) expect(on.view()).toMatchObject({ state: 'ringing', sound: 'ring', incoming: true, peer: { name: 'Planning' } });
    await blair.as(calls => calls.answer());
    await settle();
    // Answered by one: the others go on ringing; the starter's call is the socket's now.
    expect(casey.view()).toMatchObject({ state: 'ringing' });
    expect(alex.view()?.state).toBe('connecting');
    await casey.as(calls => calls.answer());
    await settle();
    await until(() => hearEachOther(alex, blair, casey));
    expect(alex.view()?.members?.map(item => [item.user_id, item.state])).toEqual([[ALEX, 'joined'], [BLAIR, 'joined'], [CASEY, 'joined']]);
    // Never a connection to another device; the senders are the server's numbers.
    expect(FakeConnection.all).toEqual([]);
    expect([alex, blair, casey].map(on => of(on)!.started!.send.sender)).toEqual([0, 1, 2]);

    // The socket says how the call is.
    for (const on of [alex, blair, casey]) on.as(() => of(on)!.started!.events.opened());
    expect(alex.view()?.state).toBe('active');
    alex.as(() => of(alex)!.started!.events.closed());
    expect(alex.view()?.state).toBe('reconnecting');
    alex.as(() => of(alex)!.started!.events.opened());
    expect(alex.view()?.state).toBe('active');
    // Who speaks and who said they are muted, by sender.
    alex.as(() => of(alex)!.started!.events.levels([1], [2]));
    expect(alex.view()?.members?.map(item => [item.speaking, item.muted])).toEqual([[false, false], [true, false], [false, true]]);
    alex.as(calls => calls.mute(true));
    expect(of(alex)!.muted).toBe(true);

    // Blair leaves; the call goes on, and the others forget Blair's sound.
    const first = of(blair)!.started!.send;
    await blair.as(calls => calls.hangUp());
    await settle();
    expect(blair.view()).toMatchObject({ state: 'ended', ended: 'left' });
    expect(call().state).toBe('active');
    await until(() => expect([of(alex)!.heard.has(1), of(casey)!.heard.has(1)]).toEqual([false, false]));
    // Back from the chat: a new key, under which the others hear Blair; frames under the old one open nowhere.
    await blair.as(calls => calls.start({ conversation_id: chat }, 'Planning'));
    await settle();
    await until(() => hearEachOther(alex, blair, casey));
    const heard = of(alex)!.heard.get(of(blair)!.started!.send.sender)!;
    expect(await openFrame(heard.key, heard.salt, await sealFrame(first.key, first.salt, 3, new Uint8Array([9]), first.sender))).toBeNull();

    // Alex's socket stays down: thirty seconds later Alex is out, the others still in.
    alex.as(() => of(alex)!.started!.events.closed());
    await settle(31_000);
    expect(alex.view()).toMatchObject({ state: 'ended', ended: 'failed' });
    expect([member(ALEX), call().state]).toEqual(['left', 'active']);
    for (const on of [blair, casey]) await on.as(calls => calls.hangUp());
    await settle();
    expect(call()).toMatchObject({ state: 'ended', outcome: 'answered' });
    expect(media.state.all.every(item => item.closed)).toBe(true);
    expect(live()).toBe(0);
    // Every join's X-Wing secret was cleared when it ended.
    expect(media.state.keys.length).toBe(4);
    expect(media.state.keys.every(key => key.secret.every(byte => byte === 0))).toBe(true);
  });

  it('a join the server answers after the person left leaves again at once; a full call says so', async () => {
    const chat = planning();
    const [alex, blair, casey] = [phone([ALEX, 'a1']), phone([BLAIR, 'b1']), phone([CASEY, 'c1'])];
    await alex.as(calls => calls.start({ conversation_id: chat }, 'Planning'));
    await settle();
    const release = hold('POST', `/chat/calls/${call().id}/answer`);
    const answering = blair.as(calls => calls.answer());
    await settle();
    await blair.as(calls => calls.hangUp());
    release();
    await answering;
    await settle();
    expect([member(BLAIR), blair.view()?.ended]).toEqual(['left', 'left']);
    expect(media.state.all.filter(item => item.user === BLAIR && !item.closed)).toEqual([]);

    // Eight in the call: the next one is told it is full, and holds nothing.
    for (let number = 1; number < 8; number++) call().members!.set(`someone-${number}`, { state: 'joined', device: `device-${number}`, sender: number });
    await casey.as(calls => calls.answer());
    await settle();
    expect(casey.view()).toMatchObject({ state: 'ended', ended: 'full' });
    expect(mic.tracks.filter(track => !track.stopped)).toHaveLength(1);
  });
});

describe('a group call\'s keys and frames', () => {
  it('a sending key sealed for one device opens only there, under that call and those two halves', async () => {
    const [alex, blair, casey] = await Promise.all([callKey(), callKey(), callKey()]);
    const { raw } = await groupSendKey(0);
    const sealed = await sealSendKey('call-1', raw, alex.publicKey, blair.publicKey);
    const opened = await openSendKey('call-1', blair, alex.publicKey, sealed);
    expect(opened.salt).toEqual(raw.slice(16));
    for (const attempt of [
      () => openSendKey('call-1', casey, alex.publicKey, sealed),
      () => openSendKey('call-2', blair, alex.publicKey, sealed),
      // Said to come from another device.
      () => openSendKey('call-1', blair, casey.publicKey, sealed),
      // Sent back to the one who sealed it.
      () => openSendKey('call-1', alex, alex.publicKey, sealed),
    ]) await expect(attempt()).rejects.toThrow();
  });

  it('frames go to their sender\'s key and replay window; an unknown sender, an old key and a sender gone are dropped; levels and mutes are reported', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const played: { sender: number; samples: Float32Array | null }[] = [];
    const events: CallMediaEvent[] = [];
    let socket!: { readyState: number; bufferedAmount: number; sent: Uint8Array[]; onopen?: () => void; onmessage?: (event: { data: ArrayBuffer }) => void; send(frame: Uint8Array): void; close(): void };
    // The Worker's surroundings: a socket that is open, codecs where each packet decodes to 20 ms at the level its one byte names.
    const fakes: Record<string, unknown> = {
      WebSocket: Object.assign(function FakeSocket() {
        socket = { readyState: 1, bufferedAmount: 0, sent: [], send(frame) { this.sent.push(frame); }, close() { this.readyState = 3; } };
        return socket;
      }, { OPEN: 1 }),
      AudioEncoder: class { state = 'configured'; configure() {} encode() {} },
      AudioDecoder: class {
        state = 'unconfigured';
        constructor(private init: { output: (data: unknown) => void }) {}
        configure() { this.state = 'configured'; }
        close() { this.state = 'closed'; }
        decode({ data }: { data: Uint8Array }) { this.init.output({ numberOfFrames: 960, copyTo: (into: Float32Array) => into.fill(data[0] / 100), close() {} }); }
      },
      EncodedAudioChunk: class { data: Uint8Array; constructor(init: { data: Uint8Array }) { this.data = init.data; } },
      postMessage: (event: CallMediaEvent) => { events.push(event); },
      addEventListener: () => undefined,
    };
    const saved = Object.fromEntries(Object.keys(fakes).map(name => [name, (globalThis as Record<string, unknown>)[name]]));
    Object.assign(globalThis, fakes);
    try {
      const [own, one, two] = await Promise.all([groupSendKey(0), groupSendKey(1), groupSendKey(2)]);
      const worker = startWorker({ t: 'start', url: 'https://unihub.example/api/chat/calls/call-1/media', rate: 48_000, send: own.send,
        capture: {} as MessagePort, play: { postMessage: (data: { sender: number; samples: Float32Array | null }) => { played.push(data); } } as unknown as MessagePort });
      socket.onopen!();
      const decrypt = async (raw: Uint8Array<ArrayBuffer>) => ({ key: await crypto.subtle.importKey('raw', raw.slice(0, 16), 'AES-GCM', false, ['decrypt']), salt: raw.slice(16) });
      const heard = await decrypt(one.raw);
      worker.hear(1, heard.key, heard.salt);
      const deliver = async (from: typeof one, sequence: number, level: number, kind = 1) => {
        socket.onmessage!({ data: (await sealFrame(from.send.key, from.send.salt, sequence, new Uint8Array([level]), from.send.sender, kind)).buffer });
        await vi.advanceTimersByTimeAsync(0);
      };
      const of = (sender: number) => played.filter(item => item.sender === sender && item.samples).map(item => item.samples![0]);
      await deliver(one, 0, 50);
      await deliver(one, 0, 50);
      await deliver(two, 0, 50);
      await deliver(one, 2, 25);
      // Sender 2 has no key here; frame 0 came once; frame 1 never came and plays as silence.
      await vi.waitFor(() => expect(of(1)).toEqual([0.5, 0, 0.25]));
      expect(of(2)).toEqual([]);
      // Sender 1 says it is muted; sound above a whisper marks it speaking.
      await deliver(one, 3, 1, 2);
      await vi.advanceTimersByTimeAsync(250);
      const levels = () => events.filter((event): event is Extract<CallMediaEvent, { t: 'levels' }> => event.t === 'levels');
      await vi.waitFor(() => {
        expect(levels().some(event => event.speaking.includes(1))).toBe(true);
        expect(levels().some(event => event.muted.includes(1))).toBe(true);
      });

      // Sender 1 joined again with a new key: frames under the old one go; then it leaves.
      const again = await groupSendKey(1);
      const next = await decrypt(again.raw);
      worker.hear(1, next.key, next.salt);
      await deliver(one, 4, 30);
      await deliver(again, 0, 75);
      await vi.waitFor(() => expect(of(1)).toEqual([0.5, 0, 0.25, 0.75]));
      worker.forget(1);
      await deliver(again, 1, 75);
      expect(played.at(-1)).toEqual({ sender: 1, samples: null });

      // This end's own mute goes out inside the encryption, under its own sender number, on the tick and not at the change.
      worker.mute(true);
      await vi.advanceTimersByTimeAsync(0);
      // One real encryption, so a frame sealed at the change would be out by now.
      await sealFrame(own.send.key, own.send.salt, 0, new Uint8Array([0]));
      expect(socket.sent.length).toBe(0);
      await vi.advanceTimersByTimeAsync(2000);
      await vi.waitFor(() => expect(socket.sent.length).toBeGreaterThan(0));
      const mine = await decrypt(own.raw);
      expect(await openFrame(mine.key, mine.salt, socket.sent.at(-1) as Uint8Array<ArrayBuffer>)).toMatchObject({ kind: 2, packet: new Uint8Array([1]) });
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
      Object.assign(globalThis, saved);
    }
  });
});

describe('a call\'s frames through the server', () => {
  it('open only under the key of their direction and call, unchanged, and once', async () => {
    const [alex, blair] = await Promise.all([callKey(), callKey()]);
    const { ciphertext, server: sending, direct } = await callerKeys('call-1', alex, blair.publicKey);
    const { server: receiving, direct: directly } = await calleeKeys('call-1', blair, alex.publicKey, ciphertext);
    const packet = new Uint8Array([5, 6, 7, 8]);
    const frame = await sealFrame(sending.send, sending.sendSalt, 7, packet);
    expect(await openFrame(receiving.receive, receiving.receiveSalt, frame)).toEqual({ sequence: 7, kind: 1, packet });
    // A changed header (the sender's byte) or ciphertext is refused.
    for (const at of [1, frame.length - 1]) {
      const changed = frame.slice();
      changed[at] ^= 1;
      expect(await openFrame(receiving.receive, receiving.receiveSalt, changed)).toBeNull();
    }
    // The other direction has its own key, the direct path its own, and another call or another ciphertext other keys.
    expect(await openFrame(sending.receive, sending.receiveSalt, frame)).toBeNull();
    expect(await openFrame(directly.receive, directly.receiveSalt, frame)).toBeNull();
    expect(await openFrame(directly.receive, directly.receiveSalt, await sealFrame(direct.send, direct.sendSalt, 7, packet))).toEqual({ sequence: 7, kind: 1, packet });
    const another = (await callerKeys('call-1', alex, blair.publicKey)).ciphertext;
    for (const other of [await calleeKeys('call-2', blair, alex.publicKey, ciphertext), await calleeKeys('call-1', blair, alex.publicKey, another)]) {
      expect(await openFrame(other.server.receive, other.server.receiveSalt, frame)).toBeNull();
    }

    const fresh = replayCheck();
    expect([100, 100, 60, 50, 49].map(fresh)).toEqual([true, false, true, true, false]);
  });
});

describe('a call entry in the chat', { timeout: 60_000 }, () => {
  it('is stored, counts as unread only when missed, is archived and comes back on a new device', async () => {
    const { alex, blair, conversation } = await pair();
    const made = (outcome: 'missed' | 'answered') => {
      const ringing = { id: crypto.randomUUID(), conversation, caller: ALEX, callee: BLAIR, callerDevice: '', answered: null, state: 'ringing' as const, outcome: null,
        created_at: new Date().toISOString(), answered_at: outcome === 'answered' ? new Date().toISOString() : null, signals: [] };
      server.calls.set(ringing.id, ringing);
      server.finish(ringing, outcome);
    };
    made('missed');
    made('answered');
    for (const on of [alex, blair]) await on.as(engine => engine.sync());
    const calls = (on: typeof alex) => (on.engine.thread(conversation) ?? []).filter((item): item is ChatThreadCall => item.kind === 'call')
      .map(item => [item.call.outcome, item.from_me]);
    expect(calls(blair)).toEqual([['missed', false], ['answered', false]]);
    expect(calls(alex)).toEqual([['missed', true], ['answered', true]]);
    // Only the callee's missed call is unread; the chat list's last line is the newest call, for each from their side.
    expect(blair.engine.snapshot().conversations[0]).toMatchObject({ unread: 1, last_message: { text: null, from_me: false, call: { outcome: 'answered' } } });
    expect(alex.engine.snapshot().conversations[0]).toMatchObject({ unread: 0, last_message: { from_me: true, call: { outcome: 'answered' } } });
    // A call entry is neither edited nor deleted.
    const entry = server.messages.find(item => item.kind === 'call')!.id;
    expect(() => alex.engine.edit(entry, 'changed')).toThrow();
    await expect(alex.as(engine => engine.delete(entry))).rejects.toThrow();

    // Each archived them like a message it read.
    const entries = server.messages.filter(item => item.kind === 'call').map(item => item.id);
    const copies = [...server.archive.values()].filter(copy => copy.user === BLAIR && entries.includes(copy.message));
    expect(copies).toHaveLength(2);
    const key = await context.run(blair.browser, async () => (await ChatStore.open(BLAIR)).historyKey());
    expect(JSON.parse(new TextDecoder().decode(await openOne(pageKem, key as XWingKey, 'archive', fromBase64Url(copies[0].sealed)))).call.call_id).toBeTruthy();

    const blair2 = open(BLAIR, 'b2');
    await settled(blair2);
    await blair2.as(engine => engine.enterPassphrase(PASSPHRASES[BLAIR]));
    await until(blair2, () => calls(blair2).length === 2);
    expect(calls(blair2)).toEqual([['missed', false], ['answered', false]]);
  });
});
