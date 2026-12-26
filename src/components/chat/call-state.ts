// What the call screens share: who can be called from where and why not, the
// words for a call's states and endings, and the sound, title and timers of
// the call on show.
import { useContext, useEffect, useReducer, useState } from 'react';
import { AuthContext } from '@/contexts/auth-context';
import { useAppLock } from '@/hooks/use-app-lock';
import { useChatCalls } from '@/hooks/use-chat-calls';
import { useChatEngine } from '@/hooks/use-chat-engine';
import { usePolicy } from '@/hooks/use-policies';
import { useUserSettings } from '@/hooks/use-settings';
import { NO_MICROPHONE, type CallCause, type CallView, type ChatCalls } from '@/lib/chat/call';
import type { ChatGroupSummary } from '@/lib/chat/types';
import { playCallSound } from '@/lib/chat/call-sound';
import { androidApp, appNotify, appPlacesGroupCalls, callSupport, iosApp, placeCallInApp } from '@/lib/platform';
import { chatHref, clock } from '@/components/chat/chat-state';
import { t } from '@/i18n';

/** Who can be called: a colleague by their account, with what a chat knows of them. */
export interface CallPerson { user_id?: string | null; name: string; can_write?: boolean; reason?: string | null }
/** A group chat whose call can be started or joined, with its call going on. */
export interface CallChat { conversation_id: string; name: string; call: ChatGroupSummary['call'] }

// People the server refused a call to under the administrator's rule, with its
// sentence: the page learns that rule only by asking, and keeps it until it is loaded again.
// Kept per signed-in person: the next account in this tab has rules of its own.
const forbidden = new Map<string, string>();
const refusal = (ownId: string | undefined, userId: string) => `${ownId}:${userId}`;

// The ringing call already shown as a notification in the iPhone app. Kept here, not in the call layer: that mounts again when the whole-app lock opens or closes.
let notified: string | null = null;

/**
 * Calling a colleague, or starting or joining a group chat's call, from here:
 * `start`, and `reason` while a call cannot be placed (the button stays,
 * greyed, and says it); `here` while this page holds the chat's call. Null
 * where no call is offered: nobody to call, oneself, or Chat is off.
 */
export function useCallTo(target: CallPerson | CallChat | undefined): { reason: string | undefined; start: () => void; here: boolean } | null {
  const ownId = useContext(AuthContext)?.user?.id;
  const engine = useChatEngine();
  const held = useChatCalls();
  const rule = usePolicy('chat.calls').lock;
  const lock = useAppLock();
  const chat = target && 'conversation_id' in target ? target : null;
  const person = chat ? undefined : target as CallPerson | undefined;
  const userId = person?.user_id;
  if (!engine || !target || (!chat && (!userId || userId === ownId))) return null;
  const call = held?.call;
  const support = callSupport();
  const here = !!chat && !!call?.here && call.state !== 'ended' && call.conversation_id === chat.conversation_id;
  const reason = rule
    ?? (here ? t('You are in this call.') : undefined)
    ?? (chat?.call?.full ? t('The call is full.') : undefined)
    ?? (person?.can_write === false ? person.reason ?? t('{name} cannot be called now.', { name: person.name }) : undefined)
    ?? (userId ? forbidden.get(refusal(ownId, userId)) : undefined)
    ?? (lock.locked('chat') ? t('Unlock Chat to call.')
      : support === 'app' ? (chat && !appPlacesGroupCalls() ? t('Update the UniHub app to start group calls.') : undefined)
      : support !== 'page' ? t('This browser cannot make calls.')
      : call?.ended === 'other-tab' ? t('You are on a call in another tab.')
      : call && call.state !== 'ended' ? t('You are on a call.') : undefined);
  // By the person, also from their chat: a refusal is then known to be about them.
  // The app's call screen starts it and shows a refusal; this page holds no call.
  const to = chat ? { conversation_id: chat.conversation_id } : { user_id: userId! };
  if (support === 'app') return { reason, here, start: () => placeCallInApp(to, target.name) };
  return { reason, here, start: () => { void held?.calls.start(to, target.name).catch(() => undefined); } };
}

const CLOSES_AFTER_MS = 3000;
const ALLOW_MICROPHONE = androidApp() ? t('Allow it under Android settings › Apps › UniHub › Permissions.')
  : iosApp() ? t('Allow it in the iPhone\'s Settings, under Apps, UniHub, Microphone.')
  : t('Allow it with the icon beside the address, or in your browser\'s settings for this site.');

/** Why a call could not go through UniHub either; without the name (Chat is locked here) it names no one. */
const CAUSES: Record<CallCause, (name: string | null) => string> = {
  proxy: () => t('The call could not go through UniHub: the reverse proxy in front of it does not pass WebSockets. An administrator can switch on WebSocket support there.'),
  busy: () => t('UniHub is carrying too many calls right now. Try again in a few minutes.'),
  'this-browser': () => t('This browser cannot carry calls between networks. Call from the UniHub app or another browser.'),
  'other-browser': name => name ? t('{name} is on a browser that cannot carry calls between networks.', { name }) : t('The other person is on a browser that cannot carry calls between networks.'),
};

/** Endings with nothing to read: the screen closes itself. */
const closesItself = (call: CallView) => call.ended === 'hung-up' || call.ended === 'left' || call.ended === 'answered-elsewhere' || (call.ended === 'cancelled' && !call.incoming);

/** How long the call has run, as 3:07. */
export const callTime = (call: CallView) => clock(call.answered_at ? Math.max(0, (Date.now() - Date.parse(call.answered_at)) / 1000) : 0);

/** Who is calling: the person, or in a group call the first person in it (its starter while it rings); nobody while Chat is locked here. */
export const callerOf = (call: CallView, name: string | null) => (name && call.members?.find(member => member.state === 'joined')?.name) || name;

/** A group chat's call, also while its start is on its way: that view has no people yet and names the chat, not a person. */
export const isGroupCall = (call: CallView) => !!call.members || (!call.id && !call.peer.user_id);

/** Alone in a group call: nobody was rung, or the others have left. */
export const waitsForOthers = (call: CallView) => call.state === 'active' && !!call.members && call.members.filter(member => member.state === 'joined').length < 2;

/** What the call is doing, in a word; an ended call says how it ended. */
export function callWords(call: CallView, name: string | null, connected: boolean) {
  // Without the name (Chat is locked here) only calls that came in are shown.
  const who = name ?? t('The caller');
  const group = isGroupCall(call);
  if (waitsForOthers(call)) return t('Waiting for others…');
  if (call.state !== 'ended') return { calling: t('Calling…'), ringing: t('Voice call'), connecting: t('Connecting…'), active: t('Connected'), reconnecting: t('Reconnecting…') }[call.state];
  switch (call.ended) {
    case 'declined': return group ? t('Nobody joined the call.') : t('{who} declined the call.', { who });
    case 'busy': return call.reason ?? t('{who} is on another call.', { who });
    case 'no-answer': return group ? t('Nobody joined the call.') : t('{who} did not answer.', { who });
    case 'cancelled': return !call.incoming ? t('Call cancelled.') : group ? t('The call ended before you answered.') : t('{who} hung up before you answered.', { who });
    // Never answered: the other side could not take it (its microphone, its app), not the relay.
    case 'failed': return call.cause ? CAUSES[call.cause](name) : call.reason ?? (connected ? t('The connection was lost and did not come back.')
      : !group && !call.incoming && !call.answered_at ? t('The call did not connect on {who}\'s device.', { who })
      : t('Could not connect. Check the connection and try again.'));
    case 'answered-elsewhere': return group ? t('You are in this call on another device.') : t('Answered on another device.');
    case 'other-tab': return t('You are on a call in another tab.');
    case 'microphone': return call.reason === NO_MICROPHONE ? call.reason : `${call.reason ?? t('The microphone could not be used.')} ${ALLOW_MICROPHONE}`;
    case 'refused': return call.reason ?? t('The call could not be started.');
    case 'full': return t('The call is full. You can join when someone leaves.');
    case 'left': return t('You left the call.');
    default: return t('Call ended.');
  }
}

/**
 * What every place that shows the call shares: its sound, the tab's title and
 * a system notification while it rings, the endings that close themselves, and
 * the name to show: none while Chat is locked on this device.
 */
export function useCallScreen(held: { calls: ChatCalls; call: CallView | null } | null) {
  const call = held?.call ?? null;
  const calls = held?.calls;
  const lock = useAppLock();
  const ownId = useContext(AuthContext)?.user?.id;
  const quiet = useUserSettings().values.chat_notification_detail === 'none';
  const name = call && !lock.locked('chat') ? call.peer.name : null;
  const caller = call && callerOf(call, name);
  const title = caller ? t('{caller} is calling', { caller }) : t('Incoming call');
  // The notification follows the person's detail alone, not the app lock: the name even while Chat is locked.
  const ringer = call && callerOf(call, call.peer.name);
  const ringing = call?.state === 'ringing';
  const sound = call?.sound;
  // Whether this call's sound ever flowed: a failure before that is one of connecting, not of a lost connection.
  const [connectedId, setConnectedId] = useState<string | null>(null);
  const [, tick] = useReducer((count: number) => count + 1, 0);
  const active = call?.state === 'active';

  useEffect(() => (sound ? playCallSound(sound) : undefined), [sound]);
  useEffect(() => {
    if (!ringing) return;
    const before = document.title;
    document.title = title;
    let notice: Notification | undefined;
    // For a page that is not in front, where the person allowed notifications. Browsers that take none from a page (Android's) refuse here.
    try {
      if (document.visibilityState !== 'visible' && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        notice = new Notification(quiet || !ringer ? t('Incoming call') : t('{ringer} is calling', { ringer }), { tag: 'unihub-call', requireInteraction: true });
        notice.onclick = () => { window.focus(); };
      }
    } catch { /* The dialog and the title remain. */ }
    return () => { document.title = before; notice?.close(); };
  }, [ringing, title, quiet, ringer]);
  // In the iPhone app, which has no browser notifications: once per ringing call, a local one that opens its chat.
  const ringingId = ringing ? call?.id ?? null : null;
  const ringingChat = call?.conversation_id ?? null;
  useEffect(() => {
    if (!ringingId || notified === ringingId) return;
    notified = ringingId;
    appNotify({ title: quiet || !ringer ? t('Incoming call') : t('{ringer} is calling', { ringer }), body: '', url: ringingChat ? chatHref(ringingChat) : '/chat', thread: `call:${ringingId}` });
  }, [ringingId, ringingChat, quiet, ringer]);
  useEffect(() => {
    if (!call) return;
    if (call.state === 'active') setConnectedId(call.id);
    if (call.forbidden && call.peer.user_id && call.reason) forbidden.set(refusal(ownId, call.peer.user_id), call.reason);
    if (!closesItself(call)) return;
    const timer = setTimeout(() => calls?.dismiss(), CLOSES_AFTER_MS);
    return () => clearTimeout(timer);
  }, [call, calls, ownId]);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [active]);

  return { call, name, title, connected: !!call?.id && connectedId === call.id };
}
