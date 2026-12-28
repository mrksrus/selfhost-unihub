// Words the app lock screens share: what an area is called, how the relock
// times read, and how a requirement is told in one sentence.
import type { AppLockArea, AppLockRequirement, RelockAfter } from '@/hooks/use-app-lock';
import type { ModuleId, ModulePreference } from '@/lib/modules';
import { t, tn } from '@/i18n';
import { androidApp, iosApp } from '@/lib/platform';

/** The module labels of the catalog (api/src/services/module-catalog.ts), until the modules have loaded. */
export const AREA_LABELS: Readonly<Record<Exclude<AppLockArea, 'app'>, string>> = {
  mail: t('Mail'), contacts: t('Contacts'), calendar: t('Calendar and ToDo'), recordings: t('Recordings and Music'), chat: t('Chat'),
};

/** The modules a lock can cover, in the catalog's order. */
export const LOCKABLE_MODULES: readonly ModuleId[] = ['mail', 'contacts', 'calendar', 'recordings', 'chat'];

const PHONE_WORDS = {
  ways: t('Fingerprint, face or the phone\'s PIN'),
  use: t('Use your fingerprint, face or the phone\'s PIN.'),
  unlocksWith: t('You unlock with your fingerprint, face or the phone\'s PIN.'),
  notEnrolled: t('No fingerprint or face is set up on this phone: its PIN is used.'),
  enrolled: t('Set up on this phone.'),
  screenLock: t('The phone\'s screen lock is used.'),
  setScreenLock: t('Set a screen lock in Android settings, or use a UniHub PIN instead.'),
  setScreenLockFirst: t('Set a screen lock in Android settings, or use a UniHub PIN.'),
  lockout: t('The phone has locked fingerprint and face unlock after too many tries. Try again later, or use the phone\'s PIN.'),
  unavailable: t('The phone\'s unlock is not available right now. Try again.'),
  pinSet: t('Set for this browser.'),
  pinNotSet: t('Not set yet. The PIN stays in this browser.'),
  pinKept: t('You unlock with a UniHub PIN kept in this browser.'),
  pinStays: t('6 to 12 digits. It stays in this browser; UniHub asks for it when it locks.'),
  pinGone: t('The PIN kept in this browser is gone. Sign out, then sign in again to set a new one.'),
  screenshots: t('Blocked in the UniHub app.'),
};
// In the Android app the PIN belongs to the app, not to a browser.
const ANDROID_WORDS: typeof PHONE_WORDS = {
  ...PHONE_WORDS,
  pinSet: t('Set for this phone.'),
  pinNotSet: t('Not set yet. The PIN stays on this phone.'),
  pinKept: t('You unlock with a UniHub PIN kept on this phone.'),
  pinStays: t('6 to 12 digits. It stays on this phone; UniHub asks for it when it locks.'),
  pinGone: t('The PIN kept on this phone is gone. Sign out, then sign in again to set a new one.'),
};
const IPHONE_WORDS: typeof PHONE_WORDS = {
  ways: t('Face ID, Touch ID or the iPhone\'s passcode'),
  use: t('Use Face ID, Touch ID or the iPhone\'s passcode.'),
  unlocksWith: t('You unlock with Face ID, Touch ID or the iPhone\'s passcode.'),
  notEnrolled: t('Face ID or Touch ID is not set up on this iPhone: its passcode is used.'),
  enrolled: t('Set up on this iPhone.'),
  screenLock: t('The iPhone\'s passcode is used.'),
  setScreenLock: t('Set a passcode in the iPhone\'s Settings, or use a UniHub PIN instead.'),
  setScreenLockFirst: t('Set a passcode in the iPhone\'s Settings, or use a UniHub PIN.'),
  lockout: t('The iPhone has locked Face ID and Touch ID after too many tries. Try again later, or use the iPhone\'s passcode.'),
  unavailable: t('The iPhone\'s unlock is not available right now. Try again.'),
  pinSet: t('Set for this iPhone.'),
  pinNotSet: t('Not set yet. The PIN stays on this iPhone.'),
  pinKept: t('You unlock with a UniHub PIN kept on this iPhone.'),
  pinStays: t('6 to 12 digits. It stays on this iPhone; UniHub asks for it when it locks.'),
  pinGone: t('The PIN kept on this iPhone is gone. Sign out, then sign in again to set a new one.'),
  screenshots: t('A screenshot of UniHub shows a black page.'),
};

/** How this device's own unlock and its PIN are called: the iPhone app names Face ID and the passcode, the Android app the phone. */
export const lockWords = () => (iosApp() ? IPHONE_WORDS : androidApp() ? ANDROID_WORDS : PHONE_WORDS);

/** For an Android app from before Chat, which locks the other areas only. */
export const UPDATE_APP_TO_LOCK_CHAT = t('Update the UniHub app to lock Chat.');

/** "Mail", "Calendar and ToDo", or "UniHub" for the whole app. */
export function areaLabel(area: AppLockArea, modules: readonly ModulePreference[] = []) {
  if (area === 'app') return 'UniHub';
  return modules.find(module => module.id === area)?.label || AREA_LABELS[area];
}

/** "Mail and Contacts"; with more, "Mail, Contacts, and Calendar and ToDo" keeps a two-part name whole. */
export function listNames(names: readonly string[]) {
  if (names.length <= 1) return names.join('');
  if (names.length === 2) return t('{first} and {second}', { first: names[0], second: names[1] });
  return t('{names}, and {last}', { names: names.slice(0, -1).join(', '), last: names[names.length - 1] });
}

/** "the whole app", "Mail and Contacts". */
export function describeScope(scope: readonly AppLockArea[], modules: readonly ModulePreference[] = []) {
  if (scope.includes('app')) return t('the whole app');
  return listNames(LOCKABLE_MODULES.filter(id => scope.includes(id)).map(id => areaLabel(id, modules)));
}

export const RELOCK_LABELS: Readonly<Record<RelockAfter, string>> = {
  '0': t('Every time UniHub opens'),
  '60': t('After 1 minute in the background'),
  '300': t('After 5 minutes in the background'),
  '900': t('After 15 minutes in the background'),
};

/** From the longest to the shortest time: the registry's strictness, so a floor allows everything at or after it. */
export const RELOCK_ORDER: readonly RelockAfter[] = ['900', '300', '60', '0'];

/** Whether `value` is at least as strict as `floor` (shorter in the background, or the same). */
export function relockAllowed(value: RelockAfter, floor: RelockAfter | null | undefined) {
  return !floor || RELOCK_ORDER.indexOf(value) >= RELOCK_ORDER.indexOf(floor);
}

/** The stricter of two relock times. */
export function shorterRelock(a: RelockAfter, b: RelockAfter | null | undefined): RelockAfter {
  if (!b) return a;
  return RELOCK_ORDER.indexOf(a) >= RELOCK_ORDER.indexOf(b) ? a : b;
}

/** "UniHub locks after 5 minutes in the background at most" / "UniHub locks every time it opens". */
export function describeMaxBackground(max: RelockAfter) {
  if (max === '0') return t('UniHub locks every time it opens');
  const minutes = Number(max) / 60;
  return tn('UniHub locks after {count} minute in the background at most', 'UniHub locks after {count} minutes in the background at most', minutes);
}

/** What the administrator requires, in one sentence: "Mail and Contacts; UniHub locks after 5 minutes in the background at most." */
export function describeRequirement(requirement: Pick<AppLockRequirement, 'required' | 'max_background'>, modules: readonly ModulePreference[] = []) {
  const parts: string[] = [];
  if (requirement.required.length) parts.push(requirement.required.includes('app') ? t('The whole app') : describeScope(requirement.required, modules));
  if (requirement.max_background) parts.push(describeMaxBackground(requirement.max_background));
  return parts.length ? `${parts.join('; ')}.` : '';
}

/** The scope a device saves to meet a requirement: what it has plus what is required; `app` stands alone. */
export function scopeMeeting(current: readonly AppLockArea[], required: readonly AppLockArea[]): AppLockArea[] {
  if (current.includes('app') || required.includes('app')) return ['app'];
  return LOCKABLE_MODULES.filter(area => current.includes(area) || required.includes(area));
}
