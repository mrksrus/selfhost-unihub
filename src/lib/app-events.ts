import type { ChatNotify } from '../../api/src/contracts/chat';
import type { AppLockRequiredDetails } from '../../api/src/contracts/devices';
import type { TwoFactorRequiredDetails } from '@/lib/api-error';

// In-page events between parts of the app that do not share React state
// (the API client, the service worker bridge, the update flow). Every event
// name is listed here once, with the data it carries.
//
// Names stored in the browser (localStorage keys, IndexedDB names, lock names)
// are not events and stay where they are defined; renaming those would lose
// saved data.

export interface AppEvents {
  /** Open the global search and command palette. */
  'unihub:open-search': undefined;
  /** A tapped notification or widget of the app leads to another page: search and the shortcuts list close. */
  'unihub:app-open': undefined;
  /** A new app version is installed and waits for this tab to refresh. */
  'unihub:update-available': undefined;
  /** This tab asks the waiting app version to take over. */
  'unihub:apply-update': undefined;
  /** Applying the app update failed. */
  'unihub:update-failed': undefined;
  /** The API answered 401: the server session ended. */
  'unihub:session-expired': undefined;
  /** Check the server session again (e.g. "Retry connection" while offline). */
  'unihub:retry-session': undefined;
  /** Offline reading mode was switched on or off in this tab. */
  'unihub:offline-mode': undefined;
  /** The server answers again after a request got no answer, or the live stream (re)connected. */
  'unihub:server-back': undefined;
  /** The saved offline copy on this device changed. */
  'unihub:offline-data': undefined;
  /** The service worker forwarded notification data (e.g. a pushed mail summary). */
  'unihub:notification-data': unknown;
  /** A recording was queued for upload in this tab. */
  'unihub:recording-queued': undefined;
  /** Stop the recording upload runner in this tab. */
  'unihub:recording-stop': undefined;
  /** The API refused a request with 403 APP_LOCK_REQUIRED (lib/api.ts): show the app lock set-up prompt. */
  'unihub:app-lock-required': AppLockRequiredDetails;
  /** The live stream said a chat changed (its id), or reconnected after events may have been lost (null). */
  'unihub:chat-changed': string | null;
  /** The live stream said a chat device of this person asked for an approval, was answered or joined. */
  'unihub:chat-device': undefined;
  /** The live stream said a call of this person started, was answered or ended, or the other end posted a signal (the call's id). */
  'unihub:chat-call': string;
  /** The chat engine opened a new message from someone else that the person has not read; `chat` is a group chat's name. */
  'unihub:chat-message': { conversation_id: string; sender: string; chat: string | null; mentioned: boolean; notify: ChatNotify; created_at: string };
  /** The live stream said a chat partner came online or left. */
  'unihub:chat-presence': { user_id: string; online: boolean };
  /** The Android app came back to the front (MainActivity.onResume): what Android's settings allow may have changed meanwhile. */
  'unihub:app-resumed': undefined;
  /** The API refused a request with 403 TWO_FACTOR_REQUIRED (lib/api.ts): show the two-factor set-up prompt. */
  'unihub:two-factor-required': TwoFactorRequiredDetails;
}

export type AppEventName = keyof AppEvents;

export function emitAppEvent<K extends AppEventName>(name: K, ...detail: AppEvents[K] extends undefined ? [] : [AppEvents[K]]) {
  window.dispatchEvent(detail.length ? new CustomEvent(name, { detail: detail[0] }) : new Event(name));
}

/** Listens for an app event. Returns the unsubscribe function. */
export function onAppEvent<K extends AppEventName>(name: K, listener: (detail: AppEvents[K]) => void) {
  const handler = (event: Event) => listener((event as CustomEvent<AppEvents[K]>).detail);
  window.addEventListener(name, handler);
  return () => window.removeEventListener(name, handler);
}
