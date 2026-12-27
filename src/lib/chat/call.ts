// Voice calls on this device: one logic for the browser, the installed web
// app and the Android app's call screen (/call). The server rings and carries
// the signals as rows (contracts/chat.ts); the sound goes from device to
// device over the browser's own RTCPeerConnection, each frame encrypted by the
// page under keys the two ends agree by X-Wing (call-frames.worker.ts), and
// through UniHub (call-media.ts) while the direct frames do not open on both
// ends. The caller makes every offer, a restart included, so there is no
// negotiation to settle. A group chat's call always goes through UniHub: each
// device hands its own sending key to every other device in the call, sealed
// to that device's X-Wing key, and no connection between devices is made. One tab of the device holds a call (a Web Lock): only that tab
// touches the microphone and the connection; the others show that it is held
// elsewhere. Nothing of a signal is kept beyond the call.
import { ApiError, hasCode, policyRefusal } from '@/lib/api-error';
import { onAppEvent } from '@/lib/app-events';
import { chatApi, unreachable } from '@/lib/chat-api';
import { fromBase64Url, toBase64Url } from '@/lib/chat/bytes';
import { CallFrames, CallMedia, calleeKeys, callerKeys, callKey, groupSendKey, openSendKey, sealSendKey } from '@/lib/chat/call-media';
import type { CallMediaKeys } from '@/lib/chat/call-media.worker';
import { XWING_PUBLIC, type XWingKey } from '@/lib/chat/seal';
import { directFrames } from '@/lib/platform';
import type { ChatCall, ChatCallAnswerResponse, ChatCallMember, ChatCallOutcome, ChatCallSignal, ChatCallStartRequest, ChatCallStartResponse } from '../../../api/src/contracts/chat';
import { t } from '@/i18n';

/** Why a call ended at the microphone when the device has none; the screen tells it from a refused permission. */
export const NO_MICROPHONE = t('This device has no microphone.');

const ALIVE_MS = 30_000;
/** A connection not up this long after it was first tried or broke ends the call as failed. */
const RECONNECT_MS = 30_000;
const BATCH_MS = 250;
/** The server's ring time and a margin for its sweep, from when this page first saw the call (the device's clock may be off): a call still ringing then stops here without waiting for a hint. */
const RING_MS = 45_000 + 5_000;
const LOCK = 'unihub-call:';
/** A path carries the call while the other end's frames opened this recently (the direct one: and said this end's open there). */
const HEARD_MS = 2000;
/** A `key` or `kem` that did not go is sent once more after this long. */
const RESEND_MS = 3000;

/**
 * - `calling`: this person called and it rings on the other side (play the ring-back);
 * - `ringing`: someone calls this person (play the ring; answer or decline);
 * - `connecting`: answered, the connection is being made;
 * - `active`: the sound flows;
 * - `reconnecting`: the connection broke and is being made again; after 30 seconds the call fails;
 * - `ended`: see `ended`.
 */
export type CallState = 'calling' | 'ringing' | 'connecting' | 'active' | 'reconnecting' | 'ended';

/**
 * Why the call ended as this tab saw it: `hung-up` (after it was answered, by
 * either), `declined`, `busy` (the other person is on another call),
 * `no-answer` (nobody answered in time), `cancelled` (the caller hung up while
 * it rang), `failed` (it could not connect, or the connection did not come
 * back), `answered-elsewhere` (another device of this person took it),
 * `other-tab` (another tab of this browser holds a call), `microphone` (refused
 * or missing; the call was not started or not answered), `refused` (the server
 * refused the start: calls off, the person cannot be called, already on a call);
 * in a group call `full` (8 people are in it) and `left` (this device left it,
 * or was taken out, and it goes on for the others).
 */
export type CallEnding = 'hung-up' | 'declined' | 'busy' | 'no-answer' | 'cancelled' | 'failed' | 'answered-elsewhere' | 'other-tab' | 'microphone' | 'refused' | 'full' | 'left';

/** A person of a group call as the server has them, and as this device hears them: speaking now, and whether they said they are muted. */
export type CallMember = Pick<ChatCallMember, 'user_id' | 'name' | 'state'> & { speaking: boolean; muted: boolean };

export interface CallView {
  /** null while the start is on its way, and for a start the server refused. */
  id: string | null;
  conversation_id: string | null;
  /** The other person, by the directory's name; for a group call the chat, by its name. */
  peer: { user_id: string | null; name: string };
  /** The other person called; in a group call, someone else started it. */
  incoming: boolean;
  /** A group call's people, this person among them; null for a call between two people. */
  members: CallMember[] | null;
  state: CallState;
  ended: CallEnding | null;
  /** The server's or the device's words for `busy`, `refused`, `failed` (when known) and `microphone`. */
  reason: string | null;
  /** When it was answered (the call's time counts from here). */
  answered_at: string | null;
  muted: boolean;
  /** This tab holds the call: its microphone and connection. */
  here: boolean;
  /** The sound the screens play now. */
  sound: 'ring' | 'ringback' | null;
  /** The browser refused to play the other person's sound until a tap: the screens offer one that calls `play()`. */
  silenced: boolean;
  /** The start was refused under the administrator's rule on calls (`reason` says for whom): the screens keep "Call" greyed for that person. */
  forbidden: boolean;
  /** The sound goes through UniHub's server now, not directly between the devices. */
  through_server: boolean;
  /** Why a failed call could not go through UniHub either, where it is known. */
  cause?: CallCause | null;
}

/** `proxy`: the reverse proxy refused the call's WebSocket; `busy`: UniHub carries too many calls; or which browser cannot carry the path. */
export type CallCause = 'proxy' | 'busy' | 'this-browser' | 'other-browser';

export interface ChatCalls {
  subscribe(listener: () => void): () => void;
  /** The call to show; it keeps its identity until something in it changes. An ended call stays until `dismiss()` or the next call. */
  snapshot(): CallView | null;
  /** Fetches the current call; also done on a hint, a reconnect, when the page shows and every 30 seconds during a call. */
  sync(): Promise<void>;
  /** Calls a person or the other person of a direct chat, or starts or joins a group chat's call (`name` is shown until the server answers). */
  start(target: ChatCallStartRequest, name: string): Promise<void>;
  /** Answers the ringing call; `id` names the call to answer when the page was opened for it (/call?id=). */
  answer(id?: string): Promise<void>;
  decline(): Promise<void>;
  hangUp(): Promise<void>;
  mute(muted: boolean): void;
  /** Plays the other person's sound after the browser refused it (`silenced`); call it from a tap. */
  play(): void;
  dismiss(): void;
}

/**
 * `key`: this end's X-Wing half (empty without one), whether it can carry the path through UniHub and whether it encrypts
 * direct frames; `kem`: the caller's ciphertext for the callee's half, from which both have the call's keys.
 */
type Signal = { t: 'offer' | 'answer'; sdp: string } | { t: 'candidates'; c: RTCIceCandidateInit[] } | { t: 'restart' }
  | { t: 'key'; k: string; media: boolean; frames: boolean } | { t: 'kem'; c: string }
  /** In a group call: a device's public half for this join, and its sending key sealed for each device in the call (by chat device). */
  | { t: 'hello'; k: string } | { t: 'keys'; for: Record<string, string> };

type SendKey = Awaited<ReturnType<typeof openSendKey>>;
/** Another device of a group call: its newest hello's half, whether this device's sending key went to it, and its own sending key. */
interface Peer { half: Uint8Array<ArrayBuffer>; given: boolean; key: SendKey | null }
/**
 * This device in a group call: its X-Wing key and sending key for this join,
 * its chat device, the call as the server last answered it, whether its hello
 * went out, its socket (open now, ever opened), the other devices, the
 * senders the Worker hears, and who speaks and is muted by sender.
 */
interface Group {
  key: XWingKey; raw: Uint8Array<ArrayBuffer>; device: string; call: ChatCall; hello: boolean; open: boolean; opened: boolean;
  peers: Map<string, Peer>; heard: Map<number, SendKey>; levels: { speaking: number[]; muted: number[] };
}

const ENDINGS: Record<ChatCallOutcome, CallEnding> = { answered: 'hung-up', missed: 'no-answer', cancelled: 'cancelled', declined: 'declined', busy: 'busy', failed: 'failed' };
const said = (error: unknown) => policyRefusal(error)?.reason ?? (error instanceof Error ? error.message : null);
const causeOf = (code: string | null): CallCause | null => code === 'CHAT_CALL_MEDIA_UPGRADE' ? 'proxy' : code === 'CHAT_CALL_MEDIA_BUSY' ? 'busy' : null;

/** Whether the call rings for this person now: the callee of a direct call that rings, someone rung for a group call. */
export const ringsFor = (call: ChatCall, me: string) => call.kind === 'group' ? call.members.some(member => member.user_id === me && member.state === 'ringing')
  : call.state === 'ringing' && call.callee_user_id === me;

class Calls implements ChatCalls {
  private readonly listeners = new Set<() => void>();
  private readonly stops: (() => void)[] = [];
  private view: CallView | null = null;
  /** Calls the person put away here (declined, dismissed): not shown again. */
  private readonly dismissed = new Set<string>();
  private pc: RTCPeerConnection | null = null;
  private stream: MediaStream | null = null;
  private audio: HTMLAudioElement | null = null;
  private unlock: (() => void) | null = null;
  /**
   * This end's key and whether it can carry the path through UniHub, the other end's half, the caller's ciphertext (at the
   * callee), this end's media, the direct frames' Worker, when the other end's frames last came through UniHub and
   * directly, why the socket was refused.
   */
  private own: { key: XWingKey | null; able: boolean } | null = null;
  private peer: { key: Uint8Array<ArrayBuffer> | null; media: boolean } | null = null;
  private kem: Uint8Array<ArrayBuffer> | null = null;
  private media: CallMedia | null = null;
  private frames: CallFrames | null = null;
  private group: Group | null = null;
  private started = false;
  private heardAt = 0;
  private directAt = 0;
  private refusal: CallCause | null = null;
  private watch: ReturnType<typeof setInterval> | undefined;
  /** The other end's signals read so far; candidates to post, and received ones waiting for the remote description. */
  private after = 0;
  private outgoing: RTCIceCandidateInit[] = [];
  private incoming: RTCIceCandidateInit[] = [];
  private batch: ReturnType<typeof setTimeout> | undefined;
  private alive: ReturnType<typeof setInterval> | undefined;
  private deadline: ReturnType<typeof setTimeout> | undefined;
  private ring: { id: string; timer: ReturnType<typeof setTimeout> } | null = null;
  private syncing: Promise<void> | null = null;
  private syncAgain = false;
  private closed = false;
  /** Raised by every end: an action that waited compares the number it began with to know the call is still its own. */
  private attempt = 0;

  constructor(private readonly me: string) {}

  /** Follows the server from here on; only for a device that joined Chat, as the server refuses any other. */
  open() {
    if (this.stops.length || this.closed) return;
    const later = () => void this.sync().catch(() => undefined);
    const onOnline = () => { later(); this.reconnect(); };
    const onVisible = () => { if (document.visibilityState === 'visible') later(); };
    const onHide = () => this.leave();
    this.stops.push(
      onAppEvent('unihub:chat-call', later),
      // The live stream came back: hints may have been lost.
      onAppEvent('unihub:chat-changed', id => { if (id === null) later(); }),
    );
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pagehide', onHide);
    this.stops.push(() => window.removeEventListener('online', onOnline), () => document.removeEventListener('visibilitychange', onVisible),
      () => window.removeEventListener('pagehide', onHide));
    later();
  }

  close() {
    this.leave();
    this.closed = true;
    if (this.ring) clearTimeout(this.ring.timer);
    this.stops.forEach(stop => stop());
    this.listeners.clear();
  }

  /** The page goes: a held call ends now rather than when the server misses its sign of life. */
  private leave() {
    const id = this.view?.id;
    if (!this.holds()) return;
    this.finish('hung-up');
    if (id) void chatApi.endCall(id, false, true).catch(() => undefined);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  snapshot = () => this.view;

  private set(view: CallView | null) {
    const next = view && { ...view, sound: view.state === 'ringing' ? 'ring' as const : view.state === 'calling' ? 'ringback' as const : null };
    if (this.closed || JSON.stringify(next) === JSON.stringify(this.view)) return;
    this.view = next;
    this.listeners.forEach(listener => listener());
  }

  private update(fields: Partial<CallView>) {
    if (this.view) this.set({ ...this.view, ...fields });
  }

  private holds() {
    return !!this.view?.here && this.view.state !== 'ended';
  }

  private stale(attempt: number) {
    return attempt !== this.attempt;
  }

  private viewOf(call: ChatCall, here: boolean): CallView {
    const group = call.kind === 'group';
    const incoming = group ? call.caller_user_id !== this.me : call.callee_user_id === this.me;
    return { id: call.id, conversation_id: call.conversation_id, incoming, ended: null, reason: null, answered_at: call.answered_at, muted: false, here, sound: null, silenced: false, forbidden: false, through_server: false,
      peer: group ? { user_id: null, name: call.name ?? t('Group call') } : incoming ? { user_id: call.caller_user_id, name: call.caller_name } : { user_id: call.callee_user_id, name: call.callee_name },
      members: group ? this.people(call) : null,
      // A group call held here rings while others are rung; one shown here and not held rings for this person.
      state: group ? (!here ? 'ringing' : call.state === 'ringing' ? 'calling' : 'connecting') : call.state === 'ringing' ? (incoming ? 'ringing' : 'calling') : 'connecting' };
  }

  private people(call: ChatCall): CallMember[] {
    const levels = this.group?.call.id === call.id ? this.group.levels : null;
    return call.members.map(({ user_id, name, state, sender }) => ({ user_id, name, state,
      speaking: sender !== null && !!levels?.speaking.includes(sender), muted: sender !== null && !!levels?.muted.includes(sender) }));
  }

  // --- Following the server ----------------------------------------------------------------

  sync(): Promise<void> {
    if (this.syncing) { this.syncAgain = true; return this.syncing; }
    this.syncing = (async () => {
      try {
        do {
          this.syncAgain = false;
          await this.syncOnce();
        } while (this.syncAgain && !this.closed);
      } finally {
        // At once, not a step later: a sync asked for in between would be lost.
        this.syncing = null;
      }
    })();
    return this.syncing;
  }

  private async syncOnce() {
    try {
      const call = await chatApi.currentCall();
      const view = this.view;
      if (!this.holds()) return this.show(call);
      // A start on its way names no call yet.
      if (!view?.id) return;
      // Gone from the current call: its sign of life answers how it ended.
      const attempt = this.attempt;
      const now = call?.id === view.id ? call : await chatApi.callAlive(view.id);
      if (!this.stale(attempt)) await this.follow(now);
    } catch (error) {
      // Offline, signed out, or a device that has not joined Chat: no call to show.
      if (!(error instanceof ApiError)) throw error;
      // Taken out of a group call (no longer in the chat, or without a sign of life): the server refuses this device in it now.
      if (this.group && this.holds() && (hasCode(error, 'CHAT_CALL_DEVICE') || hasCode(error, 'CHAT_CALL_NOT_FOUND'))) this.finish('left');
    }
  }

  /** The call this tab holds, as the server has it now. */
  private async follow(call: ChatCall) {
    // Whether it was answered tells a failure of the other side from one of the connection.
    if (call.state === 'ended') {
      this.update({ answered_at: call.answered_at });
      const ending = ENDINGS[call.outcome ?? 'failed'];
      return this.finish(ending, null, false, ending === 'failed' ? this.why() : null);
    }
    // A group call is followed once its keys are made (joinGroup).
    if (call.kind === 'group') return this.group ? this.followGroup(call) : undefined;
    if (call.state !== 'active') return;
    if (this.view!.state === 'calling') {
      this.update({ state: 'connecting', answered_at: call.answered_at });
      this.connectBy();
      void this.offerMedia(this.attempt);
    }
    if (this.pc) await this.readSignals();
  }

  /** A call this tab does not hold: one that rings here, or one held elsewhere. */
  private show(call: ChatCall | null) {
    const view = this.view;
    // An ending of this tab stays until dismissed; one about a call going on elsewhere goes with that call.
    if (view?.state === 'ended' && (call ? call.id === view.id : view.here)) return;
    if (!call || this.dismissed.has(call.id) || (call.caller_user_id === this.me && !call.this_device)) return this.set(null);
    // This device's call (all tabs of a browser are one device), and this tab does not hold it.
    if (call.this_device) {
      this.set({ ...this.viewOf(call, false), state: 'ended', ended: 'other-tab' });
      return this.endUnheld(call);
    }
    if (ringsFor(call, this.me)) {
      this.ringUntil(call);
      return this.set(this.viewOf(call, false));
    }
    this.set(view?.id === call.id ? { ...view, state: 'ended', ended: 'answered-elsewhere' } : null);
  }

  /** A call of this device that no tab holds (the answer to its start or answer was lost): it ends as failed. */
  private endUnheld(call: ChatCall) {
    // A tab holds the lock from before it starts or answers until its call ends here.
    void navigator.locks?.request(`${LOCK}${this.me}`, { ifAvailable: true }, async lock => {
      if (!lock) return;
      if (this.view?.id === call.id) this.set({ ...this.view, state: 'ended', ended: 'failed', here: true });
      await chatApi.endCall(call.id, true).catch(() => undefined);
    }).catch(() => undefined);
  }

  // --- Actions -----------------------------------------------------------------------------

  async start(target: ChatCallStartRequest, name: string) {
    const view = this.view;
    // Calling back the person whose call rings here answers it, as the server does when both call at once.
    if (view?.state === 'ringing' && view.id && ('user_id' in target ? view.peer.user_id === target.user_id : view.conversation_id === target.conversation_id)) return this.answer(view.id);
    if (view && view.state !== 'ended') throw new Error(t('You are on a call.'));
    const attempt = this.attempt;
    this.set({ id: null, conversation_id: 'conversation_id' in target ? target.conversation_id : null, peer: { user_id: 'user_id' in target ? target.user_id : null, name },
      incoming: false, members: null, state: 'calling', ended: null, reason: null, answered_at: null, muted: false, here: true, sound: null, silenced: false, forbidden: false, through_server: false });
    if (!await this.take(attempt)) return;
    let answer: ChatCallStartResponse;
    try {
      answer = await chatApi.startCall(target);
    } catch (error) {
      // Only the answer may have been lost: while this tab holds the lock, a call of this device is the one it made.
      const made = unreachable(error) && !this.stale(attempt) ? await chatApi.currentCall().catch(() => null) : null;
      if (made?.this_device && !this.stale(attempt)) void chatApi.endCall(made.id, true).catch(() => undefined);
      if (!this.stale(attempt)) this.finish(hasCode(error, 'CHAT_CALL_BUSY') ? 'busy' : unreachable(error) ? 'failed' : 'refused', said(error), !!policyRefusal(error));
      return;
    }
    // Hung up before the server answered: the call it made ends too; the other person's own call, found ringing, is theirs.
    if (this.stale(attempt)) { if (answer.started) void chatApi.endCall(answer.call.id).catch(() => undefined); return; }
    // Both called at once: the other person's call is the one, and this answers it.
    if (!answer.started) {
      this.set({ ...this.viewOf(answer.call, true), state: 'connecting' });
      return this.accept(answer.call.id, attempt);
    }
    this.set(this.viewOf(answer.call, true));
    this.ringUntil(answer.call);
    if (answer.call.kind === 'group') return this.joinGroup(answer.call, attempt);
    await this.connect(answer.call.id, true, attempt);
  }

  private ringUntil(call: ChatCall) {
    if (this.ring?.id === call.id) return;
    if (this.ring) clearTimeout(this.ring.timer);
    this.ring = { id: call.id, timer: setTimeout(() => void this.ringOver(call.id), RING_MS) };
  }

  /** The ring time is over and no end arrived: ask once more, then stop ringing here (the caller's side ends the call). */
  private async ringOver(id: string) {
    this.ring = null;
    await this.sync().catch(() => undefined);
    const view = this.view;
    if (view?.id !== id) return;
    if (view.state === 'ringing') {
      this.dismissed.add(id);
      this.set(null);
    } else if (view.state === 'calling' && view.here) {
      this.finish('no-answer');
      await chatApi.endCall(id).catch(() => undefined);
    }
  }

  async answer(id?: string) {
    if (id && this.view?.id !== id) await this.sync();
    const view = this.view;
    if (view?.state !== 'ringing' || !view.id || (id && view.id !== id)) return;
    const attempt = this.attempt;
    this.set({ ...view, state: 'connecting', here: true });
    if (await this.take(attempt)) await this.accept(view.id, attempt);
  }

  private async accept(id: string, attempt: number) {
    let answer: ChatCallAnswerResponse;
    try {
      answer = await chatApi.answerCall(id);
    } catch (error) {
      if (this.stale(attempt)) return;
      this.finish(hasCode(error, 'CHAT_CALL_ANSWERED') ? 'answered-elsewhere' : hasCode(error, 'CHAT_CALL_ENDED') ? 'cancelled' : hasCode(error, 'CHAT_CALL_FULL') ? 'full' : 'failed',
        hasCode(error, 'CHAT_CALL_ENDED') ? null : said(error));
      // The server may have taken the answer: no call stays with nobody behind it.
      if (unreachable(error)) void chatApi.endCall(id, true).catch(() => undefined);
      return;
    }
    // Hung up while the server answered: the call it took ends too.
    if (this.stale(attempt)) { void chatApi.endCall(id).catch(() => undefined); return; }
    this.update({ answered_at: answer.call.answered_at });
    if (answer.call.kind === 'group') return this.joinGroup(answer.call, attempt);
    await this.connect(id, false, attempt);
    void this.offerMedia(attempt);
    // The offer waits among the signals.
    await this.sync();
  }

  async decline() {
    const view = this.view;
    if (view?.state !== 'ringing' || !view.id) return;
    this.dismissed.add(view.id);
    this.set(null);
    await chatApi.endCall(view.id).catch(() => undefined);
  }

  async hangUp() {
    const view = this.view;
    if (!view || view.state === 'ended') return;
    if (!view.here) return this.decline();
    this.finish(view.state === 'calling' ? 'cancelled' : view.members ? 'left' : 'hung-up');
    if (!view.id) return;
    // Both may hang up at once, or it was answered just then: the server says how it ended. A group call goes on without this device.
    const call = await chatApi.endCall(view.id).catch(() => null);
    if (call?.outcome && !view.members && this.view?.id === view.id && this.view.state === 'ended') this.update({ ended: ENDINGS[call.outcome] });
  }

  mute(muted: boolean) {
    if (!this.holds()) return;
    this.stream?.getAudioTracks().forEach(track => { track.enabled = !muted; });
    if (this.group) this.media?.mute(muted);
    this.update({ muted });
  }

  play() {
    const audio = this.audio, media = this.media;
    const silenced = (silenced: boolean) => { if (audio === this.audio && media === this.media) this.update({ silenced }); };
    void Promise.all([audio?.play(), media?.play()]).then(() => silenced(false), () => silenced(true));
  }

  dismiss() {
    if (this.view?.state !== 'ended') return;
    if (this.view.id) this.dismissed.add(this.view.id);
    this.set(null);
  }

  // --- The tab, the microphone and the connection ------------------------------------------

  /** This tab's hold on calls and the microphone; false, with the call ended here, when either is refused. */
  private async take(attempt: number) {
    const locked = await this.lock(attempt);
    if (this.stale(attempt)) return false;
    if (!locked) {
      this.update({ here: false });
      this.finish('other-tab');
      return false;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      if (!this.stale(attempt)) this.finish('microphone', error instanceof Error && error.name === 'NotFoundError' ? NO_MICROPHONE : t('Allow the microphone for UniHub to make and take calls.'));
      return false;
    }
    // Hung up while the browser asked.
    if (this.stale(attempt)) {
      stream.getTracks().forEach(track => track.stop());
      return false;
    }
    this.stream = stream;
    return true;
  }

  private lock(attempt: number) {
    if (!navigator.locks) return Promise.resolve(true);
    return new Promise<boolean>(resolve => {
      void navigator.locks.request(`${LOCK}${this.me}`, { ifAvailable: true }, lock => {
        resolve(!!lock);
        // Hung up before the lock came: it goes at once.
        return lock && !this.stale(attempt) ? new Promise<void>(release => { this.unlock = release; }) : undefined;
      }).catch(() => resolve(false));
    });
  }

  private async connect(id: string, caller: boolean, attempt: number) {
    try {
      await this.connectNow(id, caller);
    } catch {
      // A connection closed by a hang-up rejects what it was doing.
      if (!this.stale(attempt)) await this.fail();
    }
  }

  private async connectNow(id: string, caller: boolean) {
    const frames = this.frames = directFrames() ? new CallFrames(back => {
      if (frames !== this.frames) return;
      if (back) this.directAt = Date.now();
      this.refresh();
    }) : null;
    // No servers: the devices' own addresses only; elsewhere the sound goes through UniHub.
    const pc = this.pc = new RTCPeerConnection({ iceServers: [], ...frames && CallFrames.config });
    // An end that cannot encrypt the frames itself offers no direct path: it sends nothing there and plays nothing from it.
    if (frames) {
      for (const track of this.stream!.getTracks()) frames.attach(pc.addTrack(track, this.stream!), 'send');
      // The other end's sound arrives on the same transceiver. Its transform goes on now: one set in ontrack, Chromium passes frames by.
      for (const { receiver } of pc.getTransceivers()) frames.attach(receiver, 'receive');
    }
    pc.ontrack = ({ track, streams: [remote] }) => {
      if (!frames || track.kind !== 'audio' || !remote || typeof Audio === 'undefined') return;
      this.audio ??= new Audio();
      this.audio.srcObject = remote;
      this.play();
    };
    pc.onicecandidate = ({ candidate }) => { if (candidate) this.queue(candidate.toJSON()); };
    pc.onconnectionstatechange = () => this.connection(pc);
    this.keepAlive(id);
    if (caller) await this.offer(pc);
    else this.connectBy();
  }

  private keepAlive(id: string) {
    this.alive = setInterval(() => void chatApi.callAlive(id).then(() => this.sync()).catch(() => undefined), ALIVE_MS);
  }

  private connectBy() {
    this.deadline ??= setTimeout(() => void this.fail(), RECONNECT_MS);
  }

  private connection(pc: RTCPeerConnection) {
    if (pc !== this.pc) return;
    if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') this.reconnect();
    this.refresh();
  }

  /**
   * Which path carries the sound: the direct connection while its frames open on both ends (each end's frames say
   * whether it opens the other's, so both ends decide alike); otherwise this end sends through the server and plays
   * what the server brings. The call is active while either carries it.
   */
  private refresh() {
    const pc = this.pc, view = this.view;
    if (!pc || !view || !this.holds() || view.state === 'calling') return;
    const direct = pc.connectionState === 'connected' && Date.now() - this.directAt < HEARD_MS;
    const server = !direct && Date.now() - this.heardAt < HEARD_MS;
    this.media?.route(!direct);
    if (this.audio) this.audio.muted = !direct;
    if (direct || server) {
      clearTimeout(this.deadline);
      this.deadline = undefined;
      this.update({ state: 'active', through_server: server });
    } else {
      if (view.state === 'active') this.update({ state: 'reconnecting', through_server: false });
      this.connectBy();
    }
  }

  // --- Through the server ------------------------------------------------------------------

  /** This end's half of the call's keys, whether this browser can carry the path through UniHub and whether it encrypts direct frames go to the other end. */
  private async offerMedia(attempt: number) {
    if (!this.stream) return;
    const [key, media] = await Promise.all([callKey().catch(() => null), CallMedia.open(this.stream)]);
    if (this.stale(attempt) || !key) media?.close();
    if (this.stale(attempt)) return;
    this.own = { key, able: !!(key && media) };
    this.media = key ? media : null;
    await this.signal({ t: 'key', k: key ? toBase64Url(key.publicKey) : '', media: this.own.able, frames: !!this.frames });
    await this.agree();
  }

  /**
   * Agrees the call's keys once both halves are known (the callee also waits for the caller's ciphertext), keys the
   * direct frames, and starts the path through UniHub where both ends can carry it; otherwise this end's media goes.
   */
  private async agree() {
    const { own, peer } = this, id = this.view?.id, attempt = this.attempt, caller = !this.view?.incoming;
    if (!own?.key || !peer || !id || this.started || !this.holds() || (peer.key && !caller && !this.kem)) return;
    this.started = true;
    const keys = !peer.key ? null : await (caller ? callerKeys(id, own.key, peer.key)
      : calleeKeys(id, own.key, peer.key, this.kem!).then(keys => ({ ...keys, ciphertext: null }))).catch(() => null);
    // Needed no more: the secret does not stay in the page's memory for the call.
    own.key.secret.fill(0);
    if (this.stale(attempt)) return;
    if (keys?.ciphertext) await this.signal({ t: 'kem', c: toBase64Url(keys.ciphertext) });
    if (this.stale(attempt)) return;
    const media = this.media;
    if (keys && media && peer.media) this.startMedia(media, id, keys.server);
    else {
      media?.close();
      this.media = null;
    }
    if (!keys) return;
    this.frames?.keys(keys.direct);
    // Frames that stop arriving are noticed without an event.
    this.watch = setInterval(() => this.refresh(), 1000);
    this.refresh();
  }

  private startMedia(media: CallMedia, id: string, keys: CallMediaKeys) {
    // The page's own origin: the socket goes through the request boundary as every request.
    media.start(new URL(`/api/chat/calls/${id}/media`, location.href).href, { sender: 0, key: keys.send, salt: keys.sendSalt }, {
      heard: () => { if (media !== this.media) return; this.heardAt = Date.now(); this.refresh(); },
      opened: () => { if (media === this.media) this.refusal = null; },
      closed: () => undefined,
      refused: code => { if (media === this.media) this.refusal = causeOf(code); },
      levels: () => undefined,
      track: () => { if (media === this.media) this.play(); },
    });
    media.hear(0, keys.receive, keys.receiveSalt);
  }

  /** Why neither path carried the call, where it is known. */
  private why(): CallCause | null {
    if (this.own && !this.own.able) return 'this-browser';
    if (this.peer && !this.peer.media) return 'other-browser';
    return this.refusal;
  }

  /** A broken connection or a change of network: the caller restarts it, the callee asks for that. */
  private reconnect() {
    if (!this.holds() || !this.pc || this.view!.state === 'calling') return;
    if (this.view!.incoming) void this.signal({ t: 'restart' });
    else void this.restart().catch(() => undefined);
  }

  private async restart() {
    const pc = this.pc!;
    // An offer is out: its answer comes first.
    if (pc.signalingState !== 'stable') return;
    pc.restartIce();
    await this.offer(pc);
  }

  private async offer(pc: RTCPeerConnection) {
    await pc.setLocalDescription(await pc.createOffer());
    if (pc === this.pc) await this.signal({ t: 'offer', sdp: pc.localDescription!.sdp });
  }

  /** Candidates go out in batches of a quarter second. */
  private queue(candidate: RTCIceCandidateInit) {
    this.outgoing.push(candidate);
    // shortcut: a batch is not split at the signal's 16,384 characters; a quarter second gathers a handful of candidates.
    this.batch ??= setTimeout(() => {
      this.batch = undefined;
      void this.signal({ t: 'candidates', c: this.outgoing.splice(0) });
    }, BATCH_MS);
  }

  private async signal(signal: Signal, again = signal.t === 'key' || signal.t === 'kem') {
    const id = this.view?.id, attempt = this.attempt;
    if (!id || !this.holds()) return;
    // A lost signal is made up for by a restart, or the call fails; an ended call shows on the next sync.
    // Not awaited: a signal sent from within a sync would wait on that sync.
    await chatApi.callSignal(id, JSON.stringify(signal)).catch(() => {
      void this.sync().catch(() => undefined);
      // The call's keys come only from these: sent again once (a repeat that arrives anyway is ignored, the first wins).
      if (again) setTimeout(() => { if (!this.stale(attempt)) void this.signal(signal, false); }, RESEND_MS);
    });
  }

  private async readSignals() {
    const id = this.view!.id!, attempt = this.attempt;
    for (let more = true; more && (this.pc || this.group);) {
      const page = await chatApi.callSignals(id, this.after);
      // Ended meanwhile, or joined again: the next join reads from the start.
      if (this.stale(attempt)) return;
      this.after = page.after;
      for (const signal of page.signals) {
        if (this.stale(attempt)) return;
        await this.receive(signal);
      }
      more = page.signals.length === 100;
    }
  }

  private async receive({ payload, from }: ChatCallSignal) {
    if (this.group) return this.receiveGroup(this.group, payload, from);
    const pc = this.pc;
    if (!pc) return;
    try {
      const signal = JSON.parse(payload) as Signal;
      if (signal.t === 'offer' && this.view!.incoming && typeof signal.sdp === 'string') {
        await pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp });
        await this.addCandidates(pc, this.incoming.splice(0));
        await pc.setLocalDescription(await pc.createAnswer());
        if (pc === this.pc) await this.signal({ t: 'answer', sdp: pc.localDescription!.sdp });
      } else if (signal.t === 'answer' && !this.view!.incoming && typeof signal.sdp === 'string' && pc.signalingState === 'have-local-offer') {
        await pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
        await this.addCandidates(pc, this.incoming.splice(0));
      } else if (signal.t === 'candidates' && Array.isArray(signal.c)) {
        if (pc.remoteDescription) await this.addCandidates(pc, signal.c);
        else this.incoming.push(...signal.c);
      } else if (signal.t === 'restart' && !this.view!.incoming) {
        await this.restart();
      } else if (signal.t === 'key' && !this.peer && typeof signal.k === 'string') {
        const key = signal.k ? fromBase64Url(signal.k) : null;
        // A page from before X-Wing: no call can be keyed with it, so it ends now rather than at the deadline.
        if (key && key.length !== XWING_PUBLIC) return void this.fail(t('{name} needs to reload UniHub before you can call.', { name: this.view!.peer.name }));
        this.peer = { key, media: signal.media === true };
        // Not awaited: the signals behind it (candidates) do not wait for the key's arithmetic.
        void this.agree();
      } else if (signal.t === 'kem' && this.view!.incoming && !this.kem && typeof signal.c === 'string') {
        this.kem = fromBase64Url(signal.c);
        void this.agree();
      }
    } catch {
      // A signal this connection cannot take costs only itself: a restart or the deadline follows.
    }
  }

  private async addCandidates(pc: RTCPeerConnection, candidates: RTCIceCandidateInit[]) {
    // One of an earlier restart, or malformed: skipped.
    for (const candidate of candidates) await pc.addIceCandidate(candidate).catch(() => undefined);
  }

  // --- A group call -----------------------------------------------------------------------

  /** This device in a group call: its keys for this join, the sound through UniHub and its hello; every sync then follows the people and the signals. */
  private async joinGroup(call: ChatCall, attempt: number) {
    const mine = call.members.find(member => member.user_id === this.me && member.state === 'joined');
    const [key, send, media] = await Promise.all([callKey().catch(() => null), groupSendKey(mine?.sender ?? 0), CallMedia.open(this.stream!)]);
    if (this.stale(attempt)) return media?.close();
    if (!key || !media || !mine?.chat_device_id) {
      media?.close();
      this.finish('failed', null, false, key && media ? null : 'this-browser');
      return void chatApi.endCall(call.id, true).catch(() => undefined);
    }
    const group: Group = this.group = { key, raw: send.raw, device: mine.chat_device_id, call, hello: false, open: false, opened: false,
      peers: new Map(), heard: new Map(), levels: { speaking: [], muted: [] } };
    this.media = media;
    const ours = (then: () => void) => () => { if (this.group === group) { then(); this.showGroup(); } };
    // The socket's state is the call's: connecting until it opens, active while open, reconnecting while not; 30 seconds without it fails the call.
    media.start(new URL(`/api/chat/calls/${call.id}/media`, location.href).href, send.send, {
      heard: () => undefined,
      opened: ours(() => { group.open = group.opened = true; this.refusal = null; clearTimeout(this.deadline); this.deadline = undefined; }),
      closed: ours(() => { group.open = false; this.connectBy(); }),
      refused: code => { if (this.group === group) this.refusal = causeOf(code); },
      levels: (speaking, muted) => { if (this.group === group) { group.levels = { speaking, muted }; this.showGroup(); } },
      track: () => { if (this.group === group) this.play(); },
    });
    media.mute(!!this.view?.muted);
    this.keepAlive(call.id);
    this.connectBy();
    this.showGroup();
    await this.sync();
  }

  /** The group call as the server answered it: this device still in it, the others' hellos and keys read, its own key handed to newcomers. */
  private async followGroup(call: ChatCall) {
    const group = this.group!;
    // Taken out, or in it now on another device.
    if (!call.this_device) return this.finish('left');
    group.call = call;
    this.showGroup();
    group.hello ||= await this.post({ t: 'hello', k: toBase64Url(group.key.publicKey) });
    await this.readSignals();
    if (this.group !== group) return;
    // Its keys go only after its hello, which the others need to open them.
    if (group.hello) await this.shareKeys(group);
    if (this.group !== group) return;
    this.hearAll(group);
  }

  private showGroup() {
    const group = this.group;
    if (!group || !this.holds()) return;
    const { call } = group;
    this.update({ state: call.state === 'ringing' ? 'calling' : group.open ? 'active' : group.opened ? 'reconnecting' : 'connecting', answered_at: call.answered_at, members: this.people(call) });
  }

  /** A device's hello (its half for this join; a newer one replaces the older) or the sending keys it sealed, one of them for this device. */
  private async receiveGroup(group: Group, payload: string, from: string | null) {
    try {
      const signal = JSON.parse(payload) as Signal;
      if (!from) return;
      if (signal.t === 'hello' && typeof signal.k === 'string') {
        group.peers.set(from, { half: fromBase64Url(signal.k), given: false, key: null });
      } else if (signal.t === 'keys' && typeof signal.for?.[group.device] === 'string') {
        const peer = group.peers.get(from);
        if (peer) peer.key = await openSendKey(group.call.id, group.key, peer.half, fromBase64Url(signal.for[group.device]));
      }
    } catch {
      // A signal this device cannot take (malformed, or sealed for an earlier join) costs only itself.
    }
  }

  /** This device's sending key, sealed for every device in the call whose newest hello it has not answered yet, as one signal. */
  private async shareKeys(group: Group) {
    const inCall = new Set(group.call.members.filter(member => member.state === 'joined').map(member => member.chat_device_id));
    const due = [...group.peers].filter(([device, peer]) => !peer.given && inCall.has(device));
    if (!due.length) return;
    const sealed: Record<string, string> = {};
    for (const [device, peer] of due) {
      const key = await sealSendKey(group.call.id, group.raw, group.key.publicKey, peer.half).catch(() => null);
      // A half that is not an X-Wing key (a page from before) gets nothing, and is not tried again.
      if (key) sealed[device] = toBase64Url(key);
      else peer.given = true;
    }
    // Not sent: the next sync tries again.
    if (Object.keys(sealed).length && await this.post({ t: 'keys', for: sealed })) due.forEach(([, peer]) => { peer.given = true; });
  }

  /** The Worker hears every other device in the call under its key; a sender that left goes, one that came back with a new key is replaced. */
  private hearAll(group: Group) {
    const wanted = new Map<number, SendKey>();
    for (const { state, sender, chat_device_id: device } of group.call.members) {
      const key = state === 'joined' && device && device !== group.device ? group.peers.get(device)?.key : null;
      if (key && sender !== null) wanted.set(sender, key);
    }
    for (const [sender, key] of wanted) if (group.heard.get(sender) !== key) this.media?.hear(sender, key.key, key.salt);
    for (const sender of group.heard.keys()) if (!wanted.has(sender)) this.media?.forget(sender);
    group.heard = wanted;
  }

  /** A group signal; false when it did not go (never a sync from here: this runs inside one). */
  private post(signal: Signal) {
    const id = this.view?.id;
    if (!id || !this.holds()) return Promise.resolve(false);
    return chatApi.callSignal(id, JSON.stringify(signal)).then(() => true, () => false);
  }

  private async fail(reason: string | null = null) {
    const id = this.view?.id;
    this.finish('failed', reason, false, reason ? null : this.why());
    if (id) await chatApi.endCall(id, true).catch(() => undefined);
  }

  /** Ends the call here; nothing of it is left: microphone, connections, the server path, timers, the tab's lock. */
  private finish(ending: CallEnding, reason: string | null = null, forbidden = false, cause: CallCause | null = null) {
    this.attempt++;
    clearTimeout(this.batch);
    clearInterval(this.alive);
    clearTimeout(this.deadline);
    clearInterval(this.watch);
    this.batch = this.alive = this.deadline = this.watch = undefined;
    if (this.ring) clearTimeout(this.ring.timer);
    this.ring = null;
    this.pc?.close();
    this.pc = null;
    this.media?.close();
    this.frames?.close();
    // A call that ended before its keys were agreed, and a group call's for the join.
    this.own?.key?.secret.fill(0);
    this.group?.key.secret.fill(0);
    this.group?.raw.fill(0);
    this.own = this.peer = this.kem = this.media = this.frames = this.refusal = this.group = null;
    this.started = false;
    this.heardAt = this.directAt = 0;
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = null;
    if (this.audio) this.audio.srcObject = null;
    this.audio = null;
    this.unlock?.();
    this.unlock = null;
    this.after = 0;
    this.outgoing = [];
    this.incoming = [];
    if (this.view) this.set({ ...this.view, state: 'ended', ended: ending, reason, silenced: false, forbidden, through_server: false, cause });
  }
}

// --- One per page, for the signed-in person -----------------------------------------------

let current: { calls: Calls; userId: string; users: number } | null = null;

/** Calls that follow the server at once; the app takes the shared one through acquireChatCalls. */
export function startChatCalls(userId: string) {
  const calls = new Calls(userId);
  calls.open();
  return calls;
}

/** The person's calls on this page, made on first use and following the server once opened; release when done (the last release stops them and ends a held call). */
export function acquireChatCalls(userId: string): { calls: ChatCalls; open: () => void; release: () => void } {
  if (current?.userId !== userId) {
    current?.calls.close();
    current = { calls: new Calls(userId), userId, users: 0 };
  }
  const held = current;
  held.users++;
  let released = false;
  return {
    calls: held.calls,
    open: () => held.calls.open(),
    release: () => {
      if (released) return;
      released = true;
      held.users--;
      // A page that remounts takes it again before this runs.
      setTimeout(() => {
        if (held.users || current !== held) return;
        held.calls.close();
        current = null;
      });
    },
  };
}
