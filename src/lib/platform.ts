// The device boundary. Everything that works differently in the browser and in
// the Android app (android/) or the iPhone app (ios/) goes through this module
// or the wrappers it names below, so features never check which platform they
// run on. Each function has a web implementation and, where it differs, an
// Android or iPhone one (or an explicit "not available").
//
// Already wrapped elsewhere, one place each:
// - browser notifications, push subscription and service worker messages:
//   utils/service-worker.ts (the Android app's own notifications are
//   `appNotifications` below; Web Push does not work in its WebView)
// - app updates: lib/pwa-update.ts and the update item in hooks/use-attention.ts
// - install offer: lib/install-prompt.ts and components/pwa/InstallPrompt.tsx
// - offline copy on this device: lib/offline.ts
// - in-page events between components: lib/app-events.ts

import type { AppLockArea, LockMethod } from '../../api/src/contracts/devices';
import { createWebDeviceLock, subscribeVisibility } from '@/lib/app-lock/web';
import { t } from '@/i18n';

// ── The Android app ───────────────────────────────────────────────
// The app shows these same pages in a WebView. It adds "UniHubAndroid/<version>
// (<code>)" to the user agent and gives the server's own top-level page a
// `UniHubAndroid` object to post JSON messages to (android/.../WebBridge.kt).

export const ANDROID_PACKAGE = 'io.github.mrksrus.unihub';

// Replies from the app arrive as "message" events on the same object.
interface AndroidBridge {
  postMessage(message: string): void;
  addEventListener?(type: 'message', listener: (event: { data: string }) => void): void;
  removeEventListener?(type: 'message', listener: (event: { data: string }) => void): void;
}
declare global { interface Window { UniHubAndroid?: AndroidBridge; UniHubIOS?: AndroidBridge; UniHubBack?: () => boolean; UniHubOpen?: (path: string) => boolean } }

export interface AndroidApp { versionName: string; versionCode: number }

/** The Android app this page runs in, or null in a browser. */
export function androidApp(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent): AndroidApp | null {
  const match = /UniHubAndroid\/([\w.-]+) \((\d+)\)/.exec(userAgent);
  return match ? { versionName: match[1], versionCode: Number(match[2]) } : null;
}

/**
 * The messages the app's bridge understands (MainActivity.BRIDGE_LEVEL, sent
 * as "UniHubBridge/<level>" in the user agent): 1 for apps up to 0.24, which do
 * not say, 2 from 0.25 (file actions), then 3 (the app lock), 4 (Open with
 * and Share of a file the page made), 5 (calls), 6 (group calls placed from
 * the app) and 7 (what other apps shared, `shared`). 0 outside the app.
 */
export function appBridgeLevel(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent) {
  if (!androidApp(userAgent)) return 0;
  const match = /UniHubBridge\/(\d+)/.exec(userAgent);
  return match ? Number(match[1]) : 1;
}

/**
 * An Android browser, where the app can be installed (not the app itself).
 * The app needs Android 10 (android/app/build.gradle.kts, minSdk 29). Newer
 * Chrome reports every version as "Android 10", so only older versions that
 * say so are left out; the install steps name the requirement.
 */
export function canInstallAndroidApp(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent) {
  const version = /Android (\d+)/i.exec(userAgent);
  if (version && Number(version[1]) < 10) return false;
  return /Android/i.test(userAgent) && !androidApp(userAgent);
}

// ── The iPhone app ────────────────────────────────────────────────
// The app adds "UniHubIOS/<version> (<build>) UniHubBridge/<level>" to the user
// agent and gives the server's own main frame a `UniHubIOS` object of the same
// shape (ios/App/Web/Bridge.swift), only on a server that says `ios` in GET
// /api/version. Its messages are Android's; every function here decides for
// the iPhone by name, so no Android-only path (the APK, version codes, calls
// held by the app) runs there.

export interface IosApp { version: string; build: number }

/** The iPhone app this page runs in, or null elsewhere. */
export function iosApp(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent): IosApp | null {
  const match = /UniHubIOS\/([\w.-]+) \((\d+)\)/.exec(userAgent);
  return match ? { version: match[1], build: Number(match[2]) } : null;
}

/** The messages the iPhone app understands (Bridge.level): 1 is every one below. 0 outside the app. */
export function iosBridgeLevel(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent) {
  if (!iosApp(userAgent)) return 0;
  const match = /UniHubBridge\/(\d+)/.exec(userAgent);
  return match ? Number(match[1]) : 0;
}

// Absent while the app shows the page as a browser (a server it took for one before 0.44).
const iosBridge = () => (iosBridgeLevel() >= 1 ? window.UniHubIOS : undefined);

/** The iPhone app showing this page as a browser would: nothing here can reach the app. */
export const iosAppAsBrowser = () => !!iosApp() && !iosBridge();

/** A browser on an iPhone, where the iPhone app and the Home Screen web app can be installed (not the app itself). */
export function canInstallIosApp(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent) {
  return /iPhone/.test(userAgent) && !iosApp(userAgent);
}

/** Opens the iPhone app from the browser and connects it to this server (unihub://connect, ios/App/Connect/ServerAddress.swift); the app asks before it switches. */
export const openInIosAppHref = (origin = window.location.origin) => `unihub://connect?server=${encodeURIComponent(origin)}`;

/** The bridge of the app this page runs in, for the messages both apps take. */
const appBridge = () => (androidApp() ? window.UniHubAndroid : iosBridge());

function postToApp(message: Record<string, unknown>) {
  const bridge = appBridge();
  if (!bridge) return false;
  bridge.postMessage(JSON.stringify(message));
  return true;
}

// ── System Back in the Android app ──────────────────────────────────
// The app asks `window.UniHubBack` first and goes back in its own history only
// when it answers false (MainActivity.onBackPressed); a browser never calls it.
const backSteps: (() => boolean)[] = [];

/** A screen's own way back (closing an open detail), tried newest first; it answers whether it closed something. */
export function onSystemBack(step: () => boolean) {
  backSteps.push(step);
  return () => { const at = backSteps.lastIndexOf(step); if (at >= 0) backSteps.splice(at, 1); };
}

/** One layer per press: the top dialog, sheet or menu, as Escape closes it; then a screen's open detail. */
export function systemBack() {
  if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"][data-state="open"]')) {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    return true;
  }
  return [...backSteps].reverse().some(step => step());
}
if (typeof window !== 'undefined') window.UniHubBack = systemBack;

const LEAVE_PAGE = t('Leave this page? What is not saved yet may be lost.');

/**
 * A tapped notification or widget of the app opens its page of this server
 * here, through the router, while a signed-in page is shown: a running call
 * and unsaved text stay. The app loads the address itself when nothing
 * answers true (a cold start, the sign-in page); a person who chooses to stay
 * on a guarded page is answered true as well. `go` is the router's.
 */
export function onAppOpen(go: (path: string) => void) {
  const open = (path: unknown) => {
    if (typeof path !== 'string') return false;
    const url = new URL(path, window.location.origin);
    if (url.origin !== window.location.origin) return false;
    // A page that guards unsaved work (a recording, a backup key) is asked about here: the iPhone app's own page load asks nothing, and a reload would end a running call.
    if (!window.dispatchEvent(new Event('beforeunload', { cancelable: true })) && !window.confirm(LEAVE_PAGE)) return true;
    go(url.pathname + url.search + url.hash);
    return true;
  };
  window.UniHubOpen = open;
  return () => { if (window.UniHubOpen === open) delete window.UniHubOpen; };
}

/** One tick of the phone's touch feedback, in the Android app; apps that do not know the message ignore it, and a browser has none. */
export const hapticTick = () => { postToApp({ type: 'haptic' }); };

/**
 * Opens the Android app from the browser and connects it to this server
 * (unihub://connect, android/.../MainActivity.kt). Without the app installed,
 * the browser downloads it instead.
 */
export function openInAndroidAppHref(apkUrl: string, origin = window.location.origin) {
  const fallback = new URL(apkUrl, origin).href;
  return `intent://connect?server=${encodeURIComponent(origin)}#Intent;scheme=unihub;package=${ANDROID_PACKAGE};S.browser_fallback_url=${encodeURIComponent(fallback)};end`;
}

/**
 * In the Android app: opens an address outside the app (the phone's browser,
 * or the app that takes the link). False in a browser, where a link or a
 * navigation does it.
 */
export function openExternal(url: string) {
  return postToApp({ type: 'openExternal', url });
}

/** Whether a link out of UniHub opens in the phone's browser (`openExternal`), as in both apps. */
export const opensLinksOutside = () => !!appBridge();

/** In the Android app: forget this server and show the connect screen. */
export function changeAppServer() {
  postToApp({ type: 'changeServer' });
}

/** In the Android app: colours the status and navigation bars like the page. */
export function showThemeInApp(dark: boolean, background: string) {
  postToApp({ type: 'theme', dark, background });
}

/**
 * Saves data created in the page (an attachment, an export) as a file on this
 * device. Rejects when the file could not be handed over.
 */
export async function saveFile(blob: Blob, filename: string) {
  const bridge = appBridge();
  if (bridge) {
    // A WebView cannot download blob: URLs; the app writes the file to Downloads (Android) or offers its file sheet (iPhone).
    await sendFileToApp(bridge, blob, filename);
    return;
  }
  const url = URL.createObjectURL(blob);
  try {
    startDownload(url, filename);
  } finally {
    // Revoke after the click has been handled; some browsers read the URL asynchronously.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

// Files go to the app in pieces, each confirmed before the next, so a large
// recording never becomes one huge string or piles up in the app's memory.
const FILE_CHUNK_BYTES = 1536 * 1024;
const APP_REPLY_TIMEOUT_MS = 60_000;

// A question to the app carries an id; the app answers with the same id, `ok`
// and, depending on the question, more fields.
interface AppReply { id?: string; ok?: boolean; error?: string; [key: string]: unknown }
const appReplies = new Map<string, (reply: AppReply | null) => void>();
let listening: AndroidBridge | null = null;

/**
 * Posts a message with an id and resolves with the app's reply once `ok` is
 * true. Rejects with the app's `error` text, or `failure`, when the app says
 * no or does not answer in time.
 */
function askApp(bridge: AndroidBridge, message: { type: string; id: string } & Record<string, unknown>, { timeoutMs = APP_REPLY_TIMEOUT_MS, failure }: { timeoutMs?: number; failure: string }) {
  if (listening !== bridge) {
    listening = bridge;
    bridge.addEventListener?.('message', event => {
      try {
        const reply = JSON.parse(event.data) as AppReply;
        if (reply && typeof reply === 'object' && reply.id) appReplies.get(reply.id)?.(reply);
      } catch { /* Not a reply. */ }
    });
  }
  return new Promise<AppReply>((resolve, reject) => {
    const timer = setTimeout(() => settle(null), timeoutMs);
    function settle(reply: AppReply | null) {
      clearTimeout(timer);
      appReplies.delete(message.id);
      if (reply?.ok === true) resolve(reply);
      else reject(new Error(typeof reply?.error === 'string' && reply.error ? reply.error : failure));
    }
    appReplies.set(message.id, settle);
    bridge.postMessage(JSON.stringify(message));
  });
}

/** The first bridge level whose app rings for calls and holds them in its own call screen. */
export const CALL_BRIDGE_LEVEL = 5;

// From bridge level 5 the app says in the user agent whether it takes calls
// (UniHubCalls) and which WebView is its call screen (UniHubCallScreen).
const ua = () => (typeof navigator === 'undefined' ? '' : navigator.userAgent);
const appCallScreenView = () => appBridgeLevel() >= CALL_BRIDGE_LEVEL && /\bUniHubCallScreen\b/.test(ua());
const appTakesCalls = () => appBridgeLevel() >= CALL_BRIDGE_LEVEL && /\bUniHubCalls\b/.test(ua()) && !!window.UniHubAndroid;

/** Whether the page can encrypt a direct call's frames itself (RTCRtpScriptTransform, or Chromium's older encoded streams). */
export const directFrames = () => typeof RTCRtpScriptTransform === 'function' || (typeof RTCRtpSender === 'function' && 'createEncodedStreams' in RTCRtpSender.prototype);
/** Whether the page can carry a call's sound through UniHub (WebCodecs and audio worklets). */
export const serverSound = () => typeof AudioEncoder === 'function' && typeof AudioDecoder === 'function' && typeof AudioWorkletNode === 'function';

/**
 * Who takes calls on this page: `page` runs them here with the browser's
 * WebRTC (a browser, the installed web app, an app without the call module
 * while it is open, and the app's own call screen); `app` leaves them to the
 * Android app's call module; null where this page cannot (no WebRTC, no
 * microphone outside a secure context, or neither path a call needs).
 */
export function callSupport(): 'page' | 'app' | null {
  if (!appCallScreenView() && appTakesCalls()) return 'app';
  return typeof RTCPeerConnection === 'function' && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia && (directFrames() || serverSound()) ? 'page' : null;
}

/** Whether this app places a group chat's call (bridge level 6); older ones ring for and answer them. */
export const appPlacesGroupCalls = () => appBridgeLevel() >= 6;

/** Whether this is an Android app that rings only while it is open ("Update the UniHub app to get calls while it is closed."). */
export const appNeedsUpdateForCalls = () => { const level = appBridgeLevel(); return level > 0 && level < CALL_BRIDGE_LEVEL; };

/** In an app that takes calls: a call this page heard of rings through the app (it ignores one it knows), or `end` stops its ring. */
export function handCallToApp(id: string, event: 'ring' | 'end', name: string) {
  if (appTakesCalls()) postToApp({ type: 'call', action: event, id, name });
}

/** In an app that takes calls: the app places the call to a person or a group chat (it asks for the microphone first) and opens its call screen. */
export function placeCallInApp(target: { user_id: string } | { conversation_id: string }, name: string) {
  if (androidApp()) postToApp({ type: 'call', action: 'place', ...('user_id' in target ? { userId: target.user_id } : { conversationId: target.conversation_id }), name });
}

/** Where a call's sound plays and is picked up in the Android app. */
export interface CallAudioRoute {
  id: string;
  kind: 'earpiece' | 'speaker' | 'bluetooth' | 'wired';
  /** As Android names it ("Speaker", a headset's name). */
  name: string;
  active: boolean;
}

/** What the app tells its call screen to do; the screen's call does it as if the person had pressed it there. */
export type AppCallCommand =
  | { command: 'answer' | 'decline' | 'hangUp'; id: string }
  | { command: 'start'; userId: string; name: string }
  | { command: 'start'; conversationId: string; name: string }
  | { command: 'mute'; muted: boolean };

/** The call as the call screen reports it to the app: its state ('none' once nothing is shown), the server's id and the microphone. */
export interface AppCallReport { state: string; id: string | null; muted: boolean }

const ROUTE_KINDS = new Set(['earpiece', 'speaker', 'bluetooth', 'wired']);
let audioRoutes: { routes: CallAudioRoute[]; choose(id: string): void } = { routes: [], choose: () => undefined };
const routeListeners = new Set<() => void>();

function readRoutes(value: unknown): CallAudioRoute[] {
  return Array.isArray(value) ? value.filter((route): route is CallAudioRoute => !!route && typeof route === 'object'
    && typeof route.id === 'string' && ROUTE_KINDS.has(route.kind) && typeof route.name === 'string' && typeof route.active === 'boolean') : [];
}

/**
 * Inside the app's call screen: the app's commands and the audio routes come
 * in, the call's state goes out. Null everywhere else. The first report also
 * tells the app that the page is ready for its commands.
 */
export function appCallScreen(): { report(report: AppCallReport): void; listen(listener: (command: AppCallCommand) => void): () => void; open(path: string): void } | null {
  const bridge = appCallScreenView() ? window.UniHubAndroid : undefined;
  if (!bridge) return null;
  return {
    report: report => bridge.postMessage(JSON.stringify({ type: 'call', ...report })),
    open: path => bridge.postMessage(JSON.stringify({ type: 'call', action: 'open', path })),
    listen(listener) {
      const onMessage = (event: { data: string }) => {
        let message: Record<string, unknown>;
        try { message = JSON.parse(event.data) as Record<string, unknown>; } catch { return; }
        if (message?.type !== 'call') return;
        if ('routes' in message) {
          audioRoutes = { routes: readRoutes(message.routes), choose: route => bridge.postMessage(JSON.stringify({ type: 'call', action: 'route', route })) };
          routeListeners.forEach(notify => notify());
        }
        const { command } = message;
        if ((command === 'answer' || command === 'decline' || command === 'hangUp') && typeof message.id === 'string') listener({ command, id: message.id });
        else if (command === 'start' && typeof message.userId === 'string' && typeof message.name === 'string') listener({ command, userId: message.userId, name: message.name });
        else if (command === 'start' && typeof message.conversationId === 'string' && typeof message.name === 'string') listener({ command, conversationId: message.conversationId, name: message.name });
        else if (command === 'mute' && typeof message.muted === 'boolean') listener({ command, muted: message.muted });
      };
      bridge.addEventListener?.('message', onMessage);
      return () => bridge.removeEventListener?.('message', onMessage);
    },
  };
}

/**
 * The audio routes of the call on the app's call screen, and the choice of
 * one. None in a browser and in apps without the call module: the call
 * screen then shows no control, and the sound follows the device's own choice.
 */
export const callAudioRoutes = () => audioRoutes;
export function subscribeCallAudioRoutes(listener: () => void) {
  routeListeners.add(listener);
  return () => { routeListeners.delete(listener); };
}

/** One thing a phone needs before the app can ring and hold calls; `fix` opens Android's question or setting for it. */
export interface CallSetupCheck {
  id: 'microphone' | 'full_screen' | 'notifications' | 'background';
  ok: boolean;
  fix(): void;
}

const SETUP_IDS = ['microphone', 'full_screen', 'notifications', 'background'] as const;

/** What the Android app reports for "Calls on this phone" (Settings › Chat); null in a browser and in apps without the call module, where the card is not shown. */
export async function callSetup(): Promise<CallSetupCheck[] | null> {
  const bridge = appTakesCalls() ? window.UniHubAndroid : undefined;
  if (!bridge) return null;
  const reply = await askApp(bridge, { type: 'callSetup', id: crypto.randomUUID() }, { timeoutMs: 10_000, failure: t('The app did not answer.') }).catch(() => null);
  const checks = reply?.checks as Record<string, unknown> | undefined;
  if (!checks || typeof checks !== 'object') return null;
  return SETUP_IDS.map(id => ({ id, ok: checks[id] === true, fix: () => postToApp({ type: 'callSetup', fix: id }) }));
}

/** The first bridge level whose file hand-over takes a target (`handOverFile`). */
export const FILE_HAND_OVER_BRIDGE_LEVEL = 4;

export type AppHandOver = 'open' | 'share';

/** Whether the app takes a file made in the page to Open with and Share; older Android apps only save it. */
export const appHandsOverFiles = () => (appBridgeLevel() >= FILE_HAND_OVER_BRIDGE_LEVEL && !!window.UniHubAndroid) || !!iosBridge();

/**
 * Hands data made in the page (a decrypted chat file) to Android's Open with
 * or Share sheet: the app keeps a copy in its cache for the app the person
 * picks. Only where `appHandsOverFiles()`; rejects when it could not.
 */
export async function handOverFile(blob: Blob, filename: string, target: AppHandOver) {
  if (!appHandsOverFiles()) throw new Error(t('Update the app to open or share files.'));
  await sendFileToApp(appBridge()!, blob, filename, target);
}

async function sendFileToApp(bridge: AndroidBridge, blob: Blob, filename: string, target: 'save' | AppHandOver = 'save') {
  const id = crypto.randomUUID();
  const failure = target === 'save' ? t('The app could not save the file') : t('The app could not hand over the file');
  try {
    // A start that times out may still open the file later; the abort closes it.
    await askApp(bridge, { type: 'saveFileStart', id, name: filename, mime: blob.type, target }, { failure });
    for (let offset = 0; offset < blob.size; offset += FILE_CHUNK_BYTES) {
      const data = await blobBase64(blob.slice(offset, offset + FILE_CHUNK_BYTES));
      await askApp(bridge, { type: 'saveFileChunk', id, data }, { failure });
    }
    await askApp(bridge, { type: 'saveFileEnd', id }, { failure });
  } catch (error) {
    bridge.postMessage(JSON.stringify({ type: 'saveFileAbort', id }));
    throw error;
  }
}

// ── Shared into UniHub from other apps ────────────────────────────
// Android's share sheet hands the app text and files, which it keeps (as the
// other app's content:// addresses) until the /share page has read them in
// pieces (MainActivity). An installed web app gets them as a POST that the
// service worker keeps briefly in Cache Storage (workers/sw-custom.ts).

export const SHARE_BRIDGE_LEVEL = 7;
/** Cache Storage of the service worker's share stash; the names are workers/sw-custom.ts's. */
export const SHARE_CACHE = 'unihub-share';
/** The most a share brings in: the largest import (contacts); each target then checks its own limit. */
export const SHARE_MAX_BYTES = 64 * 1024 * 1024;
const SHARE_KEPT_MS = 10 * 60_000;

/** `ask`: the browser did not say where it comes from, so the person confirms before it goes anywhere. */
export interface SharedItems { title: string; text: string; files: File[]; refused: string[]; ask?: boolean }
interface StashedShare { at?: unknown; owner?: unknown; ask?: unknown; title?: unknown; text?: unknown; url?: unknown; files?: unknown; refused?: unknown }

const shareText = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');
const shareNames = (value: unknown) => (Array.isArray(value) ? value.filter((name): name is string => typeof name === 'string').slice(0, 50) : []);

/**
 * What was shared to UniHub, once: the app's or the stash's items are gone
 * after this. A stash made while another account was signed in, or older than
 * ten minutes, is dropped. Null when nothing waits.
 */
export async function receiveShared(userId: string): Promise<SharedItems | null> {
  const bridge = appBridgeLevel() >= SHARE_BRIDGE_LEVEL ? window.UniHubAndroid : undefined;
  if (bridge) return receiveFromApp(bridge);
  if (typeof caches === 'undefined' || !await caches.has(SHARE_CACHE)) return null;
  try {
    const cache = await caches.open(SHARE_CACHE);
    const stash = await (await cache.match('/share/items'))?.json() as StashedShare | undefined;
    if (!stash || typeof stash.at !== 'number' || Date.now() - stash.at > SHARE_KEPT_MS || (stash.owner !== null && stash.owner !== userId)) return null;
    const listed = Array.isArray(stash.files) ? stash.files as { name?: unknown; type?: unknown }[] : [];
    const files = await Promise.all(listed.map(async (file, index) => {
      const blob = await (await cache.match(`/share/file/${index}`))?.blob();
      return blob ? new File([blob], shareText(file.name, 255) || 'file', { type: shareText(file.type, 127) }) : null;
    }));
    const text = shareText(stash.text, 100_000);
    const url = shareText(stash.url, 8_000);
    return { title: shareText(stash.title, 1_000), text: url && !text.includes(url) ? [text, url].filter(Boolean).join('\n') : text,
      files: files.filter((file): file is File => !!file), refused: shareNames(stash.refused), ask: stash.ask === true };
  } finally {
    await caches.delete(SHARE_CACHE);
  }
}

/** Forgets a stash that waits: the session it was meant for ended. The app drops its own once the page leaves /share. */
export async function discardShared() {
  if (typeof caches !== 'undefined') await caches.delete(SHARE_CACHE).catch(() => false);
}

/** The new email a share went into is sent or closed: the app adds no later share to it. */
export function sharedDone() {
  if (appBridgeLevel() >= SHARE_BRIDGE_LEVEL) window.UniHubAndroid?.postMessage(JSON.stringify({ type: 'shared', id: crypto.randomUUID(), action: 'done' }));
}

async function receiveFromApp(bridge: AndroidBridge): Promise<SharedItems | null> {
  const failure = t('The app could not hand over what was shared. Share it again.');
  const ask = (fields: Record<string, unknown>) => askApp(bridge, { type: 'shared', id: crypto.randomUUID(), ...fields }, { failure });
  const list = await ask({ action: 'list' });
  if (list.empty === true) return null;
  const listed = Array.isArray(list.files) ? list.files as { name?: unknown; type?: unknown; size?: unknown }[] : [];
  const refused = shareNames(list.refused);
  const files: File[] = [];
  let total = 0;
  for (const [index, entry] of listed.entries()) {
    const name = shareText(entry.name, 255) || 'file';
    // A size the other app states is refused before reading; the app stops at the same bound.
    if (typeof entry.size === 'number' && total + entry.size > SHARE_MAX_BYTES) { refused.push(name); continue; }
    const parts: BlobPart[] = [];
    let offset = 0;
    try {
      for (;;) {
        const chunk = await ask({ action: 'read', index, offset });
        const bytes = Uint8Array.from(atob(typeof chunk.data === 'string' ? chunk.data : ''), char => char.charCodeAt(0));
        parts.push(bytes);
        offset += bytes.length;
        if (total + offset > SHARE_MAX_BYTES) throw new Error('too large'); // i18n-skip: caught below, never shown
        if (chunk.done === true) break;
      }
    } catch {
      refused.push(name);
      continue;
    }
    total += offset;
    files.push(new File(parts, name, { type: shareText(entry.type, 127) }));
  }
  return { title: shareText(list.title, 1_000), text: shareText(list.text, 100_000), files, refused };
}

// ── Notifications in the app ──────────────────────────────────────
// Web Push does not reach a WebView, so from 0.22.1 the app holds its own
// connection to the server and shows notifications itself. The page only asks
// the app to turn that on or off and reads its state; the server side uses the
// same /api/notifications routes with the endpoint the app reports.

/** The first app (versionCode) that answers "notifications" messages. Older apps ignore them silently. */
export const APP_NOTIFICATIONS_MIN_VERSION_CODE = 22001;

export interface AppNotificationState {
  /** On for this server and the signed-in user on this phone. */
  enabled: boolean;
  /** "unihub-android:<device id>" while registered; the endpoint for /api/notifications/status and /test. */
  endpoint: string | null;
  /** Android's permission to show notifications. */
  permission: 'granted' | 'denied' | 'default';
  /** Whether Android lets the app keep its connection in the background (battery optimisation exemption). */
  background: 'allowed' | 'restricted';
  /** The app currently holds a connection to the server. */
  connected: boolean;
}

export interface AppNotifications {
  /** The current state, without any prompt. */
  status(): Promise<AppNotificationState>;
  /** Asks for the permission if needed, registers this phone and starts the connection; may take as long as the system dialogs. */
  enable(): Promise<AppNotificationState>;
  /** Unregisters, stops the connection and removes shown notifications. */
  disable(): Promise<AppNotificationState>;
  /** Asks Android to let the app run in the background; answers once the person has answered Android. */
  background(): Promise<AppNotificationState>;
}

// Turning on and the background question wait for Android's dialogs.
const DIALOG_REPLY_TIMEOUT_MS = 120_000;

/**
 * Native notifications of the Android app, or of the iPhone app (only while it
 * is open; it has no `background`), or null in a browser or in an Android app
 * older than 0.22.1.
 */
export function appNotifications(): AppNotifications | null {
  const app = androidApp();
  const bridge = app ? (app.versionCode >= APP_NOTIFICATIONS_MIN_VERSION_CODE ? window.UniHubAndroid : undefined) : iosBridge();
  if (!bridge) return null;
  const ask = async (action: 'status' | 'enable' | 'disable' | 'background', timeoutMs?: number) => {
    const reply = await askApp(bridge, { type: 'notifications', id: crypto.randomUUID(), action }, { timeoutMs, failure: t('The app did not answer. Try again.') });
    return readNotificationState(reply.state);
  };
  return {
    status: () => ask('status'),
    enable: () => ask('enable', DIALOG_REPLY_TIMEOUT_MS),
    disable: () => ask('disable'),
    background: () => ask('background', DIALOG_REPLY_TIMEOUT_MS),
  };
}

/**
 * In a 0.22.1+ app whose WebView is too old for the message bridge (WebView
 * before about 80, never updated): the page cannot reach the app, which asks
 * about notifications itself after sign-in instead.
 */
export function appWithoutBridge() {
  const app = androidApp();
  return !!app && app.versionCode >= APP_NOTIFICATIONS_MIN_VERSION_CODE && !window.UniHubAndroid;
}

/** In an Android app older than 0.22.1, which has no notifications of its own yet. */
export function appNeedsUpdateForNotifications() {
  const app = androidApp();
  return !!app && app.versionCode < APP_NOTIFICATIONS_MIN_VERSION_CODE;
}

/**
 * In the iPhone app: shows what the page has to say (a chat message, a ringing
 * call) as a local notification; its tap opens `url` through the lock. The app
 * shows it only while the page turned notifications on. Nothing elsewhere.
 */
export function appNotify(notice: { title: string; body: string; url: string; thread: string }) {
  iosBridge()?.postMessage(JSON.stringify({ type: 'notify', ...notice, url: new URL(notice.url, window.location.href).href }));
}

// ── Only in the iPhone app: the install, contacts on the phone ─────

export interface AppInstall {
  channel: 'sideload' | 'full' | 'store' | 'simulator';
  /** When the installed signature runs out (a free Apple ID: 7 days); null when it does not or the app cannot tell. */
  expires: string | null;
  /** The widget extension and its App Group are there. */
  widgets: boolean;
}

const CHANNELS = new Set(['sideload', 'full', 'store', 'simulator']);

/** What this iPhone install is (`install`), or null elsewhere and without an answer. */
export async function appInstall(): Promise<AppInstall | null> {
  const bridge = iosBridge();
  if (!bridge) return null;
  const reply = await askApp(bridge, { type: 'install', id: crypto.randomUUID(), action: 'info' }, { timeoutMs: 10_000, failure: t('The app did not answer.') }).catch(() => null);
  if (!reply || !CHANNELS.has(reply.channel as string)) return null;
  return { channel: reply.channel as AppInstall['channel'], expires: typeof reply.expires === 'string' ? reply.expires : null, widgets: reply.widgets === true };
}

export interface AppContactsState {
  /** Synced for this server and person on this iPhone. */
  enabled: boolean;
  access: 'full' | 'limited' | 'undecided' | 'denied';
  /** UniHub's cards on the phone. */
  count: number;
  lastSync: string | null;
  /** Why the last sync stopped, and the app's sentence for it; null when it did not. */
  problem: string | null;
  message: string | null;
}

export interface AppContacts {
  status(): Promise<AppContactsState>;
  /** Asks iOS for access if needed and syncs both ways; may take as long as iOS's question. */
  enable(): Promise<AppContactsState>;
  /** Stops syncing; the phone keeps its copies. */
  disable(): Promise<AppContactsState>;
  /** Stops syncing and deletes UniHub's cards from the phone only. */
  remove(): Promise<AppContactsState>;
}

const ACCESS = new Set(['full', 'limited', 'undecided', 'denied']);

/** Contacts on this iPhone (`contacts`), or null elsewhere: the Android app offers its own from its settings. */
export function appContacts(): AppContacts | null {
  const bridge = iosBridge();
  if (!bridge) return null;
  const ask = async (action: 'status' | 'enable' | 'disable' | 'remove') => {
    const reply = await askApp(bridge, { type: 'contacts', id: crypto.randomUUID(), action }, { timeoutMs: DIALOG_REPLY_TIMEOUT_MS, failure: t('The app did not answer. Try again.') });
    const state = reply.state as Partial<Record<keyof AppContactsState, unknown>> | undefined;
    if (!state || typeof state !== 'object' || typeof state.enabled !== 'boolean') throw new Error(t('The app sent an unexpected answer. Update the app and try again.'));
    return {
      enabled: state.enabled, access: ACCESS.has(state.access as string) ? state.access as AppContactsState['access'] : 'denied',
      count: typeof state.count === 'number' ? state.count : 0, lastSync: typeof state.lastSync === 'string' ? state.lastSync : null,
      problem: typeof state.problem === 'string' ? state.problem : null, message: typeof state.message === 'string' ? state.message : null,
    };
  };
  return { status: () => ask('status'), enable: () => ask('enable'), disable: () => ask('disable'), remove: () => ask('remove') };
}

function readNotificationState(value: unknown): AppNotificationState {
  const state = value as Partial<AppNotificationState> | null | undefined;
  if (!state || typeof state !== 'object' || typeof state.enabled !== 'boolean') throw new Error(t('The app sent an unexpected answer. Update the app and try again.'));
  return {
    enabled: state.enabled,
    endpoint: typeof state.endpoint === 'string' && state.endpoint ? state.endpoint : null,
    permission: state.permission === 'granted' || state.permission === 'denied' ? state.permission : 'default',
    background: state.background === 'restricted' ? 'restricted' : 'allowed',
    connected: state.connected === true,
  };
}

// ── App lock ──────────────────────────────────────────────────────
// What locks UniHub on this device (0.29): the Android app's own prompt
// (fingerprint, face or the phone's PIN, bridge level 3) or the UniHub PIN in
// the page (src/lib/app-lock/). The lock's logic is the same for both
// (contexts/AppLockProvider.tsx); only this boundary knows which one runs.

export type { LockMethod } from '../../api/src/contracts/devices';

/** The first bridge level with the `appLock` messages (android/.../AppLock.kt). */
export const APP_LOCK_BRIDGE_LEVEL = 3;

export interface DeviceLockMethod {
  method: LockMethod;
  biometric: 'available' | 'not_enrolled' | 'none';
  /** The phone has a screen lock (Android KeyguardManager.isDeviceSecure); false on the web. */
  deviceSecure: boolean;
}

export type DeviceLockAuthentication = 'ok' | 'cancelled' | 'lockout' | 'unavailable' | 'pin';

export interface DeviceLockConfig {
  /** The person the lock is for; the app keeps its configuration per server and person. */
  userId: string;
  /** What the lock covers ([] off, ['app'] the whole app). */
  scope: AppLockArea[];
  relockAfterMs: number;
  onDeviceLock: boolean;
  /** The administrator forbids screenshots: the app sets FLAG_SECURE. */
  blockScreenshots: boolean;
}

export interface DeviceLockState {
  /**
   * In the app: whether the lock is due now, by the app's own monotonic clock
   * (a fresh start, longer in the background than the setting, or the screen
   * locked with "Also when the device locks"), and no native unlock lifted the
   * cover since. Null on the web, where the page decides from its timeline.
   */
  due: boolean | null;
  /** How long the page or app was last in the background, or null if it has not been since it started. */
  hiddenForMs: number | null;
  /** The device's screen locked while UniHub was in the background (only where `capabilities.deviceLockSignal`). */
  deviceLockedSinceHidden: boolean;
  /** This is the first state since the app process (or, on the web, the page) started. */
  freshProcess: boolean;
  /** When the app's own cover last unlocked with the native prompt (Date.now() clock), or null. */
  authenticatedAt: number | null;
}

/**
 * What the device tells the page without being asked: UniHub went to the
 * background or came back, and, in the app, its own lock locked (a return
 * that was due) or its cover unlocked with the native prompt.
 */
export type DeviceLockEvent = 'hidden' | 'visible' | 'locked' | 'unlocked';

export interface DeviceLockCapabilities { secureWindow: boolean; hideRecents: boolean; deviceLockSignal: boolean; calls?: boolean }

export interface DeviceLock {
  /** Also refreshes `capabilities` from the app's answer. */
  method(): Promise<DeviceLockMethod>;
  /** The native prompt; resolves 'pin' where the page asks for its UniHub PIN instead (the web, apps without a screen lock). */
  authenticate(reason: string): Promise<DeviceLockAuthentication>;
  /**
   * The app caches the configuration and sets FLAG_SECURE and the hidden
   * recents picture; the web keeps it for its own timing. Sent at every start
   * after sign-in, also with the lock off: FLAG_SECURE follows
   * `blockScreenshots` on its own.
   */
  configure(config: DeviceLockConfig): Promise<void>;
  state(): Promise<DeviceLockState>;
  /**
   * The page shows the outcome of a check: its lock screen (`unlocked`
   * false) or an open view after an unlock (true). The app lifts its cover,
   * and with `unlocked` it stops counting as locked (a UniHub PIN unlock the
   * app could not see itself).
   */
  release(unlocked: boolean): Promise<void>;
  /** Locks now ("Lock now", a relock, sign-out): the app counts as locked until the next unlock. */
  lock(): Promise<void>;
  /** Calls `listener` for each DeviceLockEvent. Returns the unsubscribe function. */
  subscribe(listener: (event: DeviceLockEvent) => void): () => void;
  /** What the device can do; in the app, as it last answered (`hideRecents` needs Android 13). */
  capabilities: DeviceLockCapabilities;
}

let webLock: DeviceLock | null = null;
let nativeLock: { bridge: AndroidBridge; lock: DeviceLock } | null = null;

/** The app lock of this device: the Android app's from bridge level 3, the iPhone app's, otherwise the page's own. */
export function deviceLock(): DeviceLock {
  const bridge = appBridgeLevel() >= APP_LOCK_BRIDGE_LEVEL ? window.UniHubAndroid : iosBridge();
  if (bridge) {
    // iOS tells only a running app that the phone locked, and a hidden app is suspended within seconds.
    if (nativeLock?.bridge !== bridge) nativeLock = { bridge, lock: createNativeDeviceLock(bridge, bridge === window.UniHubIOS ? { secureWindow: true, hideRecents: true, deviceLockSignal: false } : undefined) };
    return nativeLock.lock;
  }
  webLock ??= createWebDeviceLock();
  return webLock;
}

/** In an Android app with the message bridge but older than the native app lock: the page offers its PIN and "Update the app". */
export function appLacksNativeLock() {
  const level = appBridgeLevel();
  return level > 0 && level < APP_LOCK_BRIDGE_LEVEL;
}

// The prompt waits for the person; the other questions answer at once.
const APP_LOCK_PROMPT_TIMEOUT_MS = 5 * 60_000;
const APP_LOCK_TIMEOUT_MS = 10_000;

function createNativeDeviceLock(bridge: AndroidBridge, known?: DeviceLockCapabilities): DeviceLock {
  const ask = (action: string, fields: Record<string, unknown> = {}, timeoutMs = APP_LOCK_TIMEOUT_MS) =>
    askApp(bridge, { type: 'appLock', id: crypto.randomUUID(), action, ...fields }, { timeoutMs, failure: t('The app did not answer. Try again.') });
  // Until the app answers: what every app with bridge level 3 can do; the
  // recents picture can be hidden from Android 13 only.
  const capabilities: DeviceLockCapabilities = known ?? { secureWindow: true, hideRecents: false, deviceLockSignal: true };
  const readCapabilities = (value: unknown) => {
    if (!value || typeof value !== 'object') return;
    const reported = value as Partial<Record<keyof DeviceLockCapabilities, unknown>>;
    for (const key of ['secureWindow', 'hideRecents', 'deviceLockSignal', 'calls'] as const) {
      if (typeof reported[key] === 'boolean') capabilities[key] = reported[key];
    }
  };
  return {
    async method() {
      const reply = await ask('method');
      readCapabilities(reply.capabilities);
      return {
        method: reply.method === 'biometric' || reply.method === 'device_credential' ? reply.method : 'pin',
        biometric: reply.biometric === 'available' || reply.biometric === 'not_enrolled' ? reply.biometric : 'none',
        deviceSecure: reply.deviceSecure === true,
      };
    },
    async authenticate(reason) {
      const reply = await ask('authenticate', { reason }, APP_LOCK_PROMPT_TIMEOUT_MS).catch(() => null);
      const result = reply?.result;
      return result === 'ok' || result === 'cancelled' || result === 'lockout' || result === 'pin' ? result : 'unavailable';
    },
    async configure(config) {
      const reply = await ask('configure', { ...config, on: config.scope.length > 0 });
      readCapabilities(reply.capabilities);
    },
    async state() {
      const reply = await ask('state');
      return {
        due: typeof reply.due === 'boolean' ? reply.due : true,
        hiddenForMs: typeof reply.hiddenForMs === 'number' ? reply.hiddenForMs : null,
        deviceLockedSinceHidden: reply.deviceLockedSinceHidden === true,
        freshProcess: reply.freshProcess === true,
        authenticatedAt: typeof reply.authenticatedAt === 'number' ? reply.authenticatedAt : null,
      };
    },
    async release(unlocked) { await ask('release', { unlocked }); },
    async lock() { await ask('lock'); },
    subscribe(listener) {
      const stopVisibility = subscribeVisibility(listener);
      let subscribed = true;
      // The app's own news: an appLock message without an id.
      const onMessage = (event: { data: string }) => {
        if (!subscribed) return;
        try {
          const message = JSON.parse(event.data) as { type?: unknown; id?: unknown; event?: unknown };
          if (message?.type === 'appLock' && message.id === undefined && (message.event === 'locked' || message.event === 'unlocked')) listener(message.event);
        } catch { /* Not a message for the lock. */ }
      };
      bridge.addEventListener?.('message', onMessage);
      return () => {
        subscribed = false;
        stopVisibility();
        bridge.removeEventListener?.('message', onMessage);
      };
    },
    capabilities,
  };
}

// ── Describing a device ──────────────────────────────────────────

const BROWSERS: [RegExp, string][] = [
  // i18n-skip: product names
  [/UniHubAndroid\/|UniHubIOS\//, t('UniHub app')], [/Edg\//, 'Edge'], [/OPR\//, 'Opera'], [/Firefox\//, 'Firefox'],
  [/Chrome\//, 'Chrome'], [/Safari\//, 'Safari'], // i18n-skip: product names
];
const SYSTEMS: [RegExp, string][] = [
  // i18n-skip: product names
  [/UniHubAndroid\/|Android/, 'Android'], [/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Windows/, 'Windows'], [/Mac OS X|Macintosh/, 'macOS'],
  [/CrOS/, 'ChromeOS'], [/Linux/, 'Linux'], // i18n-skip: product names
];

/** "Firefox on Linux" or "UniHub app on Android" from a user agent, enough to recognise a device. */
export function describeUserAgent(userAgent: string | null | undefined) {
  if (!userAgent) return t('Unknown device');
  const browser = BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1];
  const system = SYSTEMS.find(([pattern]) => pattern.test(userAgent))?.[1];
  if (browser && system) return t('{browser} on {system}', { browser, system });
  return browser || system || t('Unknown device');
}

// ── Files in the app: Open with, Save to Downloads, Share ────────
// The page gets a download ticket (lib/file-tickets-api.ts) and hands its URL
// to the app, which fetches the file without the session cookie and passes it
// to Android's own chooser or to Downloads (android/.../FileActions.kt).

export type AppFileAction = 'open' | 'save' | 'share';
export interface AppFile { url: string; name: string; type: string }
export interface AppFileActions {
  /** Resolves once Android has the file (the chooser is open, or it is saved); rejects with the app's reason. */
  run(action: AppFileAction, file: AppFile): Promise<void>;
}

// The app downloads the whole file before it answers.
const FILE_ACTION_TIMEOUT_MS = 10 * 60_000;

/** The app's file actions, or null in a browser and in Android apps before 0.25. */
export function appFileActions(): AppFileActions | null {
  const bridge = appBridgeLevel() >= 2 ? window.UniHubAndroid : iosBridge();
  if (!bridge) return null;
  return {
    run: async (action, file) => {
      await askApp(bridge, { type: 'fileAction', id: crypto.randomUUID(), action, url: new URL(file.url, window.location.href).href, name: file.name, mime: file.type },
        { timeoutMs: FILE_ACTION_TIMEOUT_MS, failure: t('The app could not get the file. Try again.') });
    },
  };
}

/**
 * Downloads a file through its ticket URL (lib/file-tickets-api.ts): backups
 * and other large files the server streams. The browser fetches it directly,
 * outside the service worker, so it never passes through page memory; in the
 * app the system download manager fetches it, and the ticket means the
 * session cookie never leaves the page (F9). Apps before 0.28 still attach
 * the cookie to the ticket URL; the server ignores it.
 */
export function downloadTicket({ url, filename }: { url: string; filename: string }) {
  downloadFromServer(url, filename);
}

/**
 * Downloads a public file the server serves without a session (the Android
 * app update). A file of the person's own goes through `downloadTicket`.
 */
export function downloadFromServer(url: string, filename: string) {
  const href = new URL(url, window.location.href).href;
  // In the app the system download manager fetches it.
  if (postToApp({ type: 'download', url: href, name: filename })) return;
  startDownload(href, filename);
}

function blobBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function startDownload(href: string, filename: string) {
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/** Copies text to the clipboard. Resolves false when the device refuses. */
export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Whether the device reports a network connection. Not proof that the server is reachable. */
export function isOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

/** Calls `listener` when the device's network connection changes. Returns the unsubscribe function. */
export function onConnectivityChange(listener: (online: boolean) => void) {
  const update = () => listener(isOnline());
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  return () => {
    window.removeEventListener('online', update);
    window.removeEventListener('offline', update);
  };
}
