import React, { useCallback, useEffect, useRef, useState } from 'react';
import { clearOfflineData, isOfflineMode, loadOfflineSession, offlineOwner, setOfflineAccount, setOfflineMode } from '@/lib/offline';
import { api, type ApiResponse } from '@/lib/api';
import { SIGN_OUT_KEY, finishSignOut, noteSignOut, signOutDone, signOutPending } from '@/lib/sign-out';
import { resetBackgroundNotificationState, revokeDevicePushSubscription } from '@/utils/service-worker';
import { AuthContext, type User } from '@/contexts/auth-context';
import { onAppEvent } from '@/lib/app-events';
import { clearAppLockData, noteSignIn } from '@/lib/app-lock/session';
import { wipeChatStores } from '@/lib/chat/store';
import { deviceBinding, reportLockState } from '@/lib/devices-api';
import { deviceLock } from '@/lib/platform';
import { ApiError } from '@/lib/api-error';
import type { InviteAcceptRequest } from '../../api/src/contracts/organisation';
import type { StartResponse } from '../../api/src/contracts/start';
import { t, isLanguage, language, languageAnswered, setLanguage } from '@/i18n';

const AUTH_CHANGE_KEY = 'unihub:auth-change';
// A busy server (a saturated database) can take far longer than this; the
// page then says so and keeps retrying instead of hanging on the loading screen.
const SESSION_CHECK_TIMEOUT_MS = 20_000;

type SessionAnswer = Partial<StartResponse> & { user?: User; csrfToken?: string };

declare global { interface Window { __unihubStart?: Promise<Response | null> } }

/** The start answer public/start-init.js asked for: once, and only when it settled the session (200 or 401). */
function earlyStart(signal: AbortSignal): Promise<Response | null> {
  const early = window.__unihubStart;
  window.__unihubStart = undefined;
  if (!early) return Promise.resolve(null);
  return Promise.race([early.then(answer => answer?.status === 200 || answer?.status === 401 ? answer : null),
    new Promise<null>(resolve => signal.addEventListener('abort', () => resolve(null), { once: true }))]);
}

function broadcastAuthChange() {
  try { localStorage.setItem(AUTH_CHANGE_KEY, `${Date.now()}:${Math.random()}`); } catch { /* Storage may be disabled. */ }
}

/** Where the count of recovery codes left waits between a sign-in with one and its notice (sessionStorage). */
// i18n-skip: a storage key
export const RECOVERY_NOTICE_KEY = 'unihub:recovery-codes-left';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<{ authenticated: true } | null>(null);
  const [loading, setLoading] = useState(true);
  const [serverUnavailable, setServerUnavailable] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [offlineSavedAt, setOfflineSavedAt] = useState<string | undefined>();
  const [start, setStart] = useState<StartResponse | null>(null);

  const authVersion = useRef(0);
  const refreshController = useRef<AbortController | null>(null);
  const signingOut = useRef<Promise<void> | null>(null);

  const clearLocalSession = useCallback(() => {
    setUser(null);
    setSession(null);
    setStart(null);
    api.setCsrfToken(null);
    setOfflineAccount(null);
    setOfflineMode(false);
    setIsOffline(false);
    setOfflineSavedAt(undefined);
  }, []);

  const refreshSession = useCallback(async () => {
    const version = ++authVersion.current;
    refreshController.current?.abort();
    const controller = new AbortController();
    refreshController.current = controller;
    const deadline = window.setTimeout(() => controller.abort(), SESSION_CHECK_TIMEOUT_MS);
    // A cookie may have changed in another tab. Drop the prior user's UI/cache
    // before reading the new identity, never after rendering the new account.
    clearLocalSession();
    setLoading(true);
    // Whether the identity was settled: a user, a sign-out, or a saved offline
    // session. A 502 from the proxy while the API restarts, a 5xx, a timeout
    // or a network failure settles nothing, and must not look like a sign-out.
    let answered = false;
    try {
      let response: ApiResponse<SessionAnswer> | null = null;
      // A sign-out the server has not confirmed goes first. Whether or not it gets through, nobody is
      // signed in here, unless the mark went meanwhile: then another tab may have signed in anew.
      if (signOutPending()) {
        window.__unihubStart = undefined;
        if (await finishSignOut(controller.signal) || signOutPending()) response = { status: 401 };
      }
      response ??= await api.get<SessionAnswer>('/start', { signal: controller.signal, ready: earlyStart(controller.signal) });
      // A server older than this page (rolled back) has no start answer.
      if (response.status === 404) response = await api.get<SessionAnswer>('/auth/me', { signal: controller.signal });
      if (version !== authVersion.current) return;
      if (response.data?.user) {
        answered = true;
        const owner = offlineOwner();
        if (owner && owner !== response.data.user.id) await clearOfflineData();
        // Another person's app lock records (the PIN, the timeline) go with
        // their session; this person's are keyed apart, so nothing waits for it.
        void clearAppLockData(response.data.user.id);
        void wipeChatStores(response.data.user.id, [owner ?? undefined]).catch(() => undefined);
        if (version !== authVersion.current) return;
        setOfflineAccount(response.data.user.id);
        api.setCsrfToken(response.data.csrfToken ?? null);
        setStart(response.data.modules ? response.data as StartResponse : null);
        // The person's own language and the installation's default (the page reloads once if they change it); an older server sends neither.
        if (response.data.settings?.language) languageAnswered('start', { own: response.data.settings.language.value, fallback: isLanguage(response.data.default_language) ? response.data.default_language : undefined });
        setUser(response.data.user);
        setSession({ authenticated: true });
        performance.mark?.('unihub:start-answered');
      } else if (response.status === 401 || response.status === 403 || (!response.error && !response.data?.user)) {
        answered = true;
        const owner = offlineOwner();
        try { await clearOfflineData(); } finally {
          void clearAppLockData();
          void resetBackgroundNotificationState();
          // A session that ended without a sign-out takes Chat's messages too; a 403 refuses the request, it ends no session.
          if (response.status !== 403) await wipeChatStores(undefined, [owner ?? undefined]).catch(() => undefined);
        }
        // Signed out, the last person's choice no longer applies: the device's language does. After the clean-up, so its reload cannot cut it short.
        languageAnswered('start', { own: null });
      } else if (response.error && response.status === undefined) {
        const saved = await loadOfflineSession();
        if (saved && version === authVersion.current) {
          answered = true;
          // Counts as the start's answer, so a later online answer never reloads a page in use.
          languageAnswered('start', {});
          setOfflineAccount(saved.user.id);
          setOfflineMode(true);
          setIsOffline(true);
          setOfflineSavedAt(saved.savedAt);
          setUser(saved.user);
          setSession({ authenticated: true });
        }
      }
    } catch {
      // An aborted/failed identity check leaves private data inaccessible.
    } finally {
      window.clearTimeout(deadline);
      if (version === authVersion.current) {
        setServerUnavailable(!answered);
        setLoading(false);
      }
    }
  }, [clearLocalSession]);

  useEffect(() => {
    void refreshSession();
    const onStorage = (event: StorageEvent) => {
      if (event.key === AUTH_CHANGE_KEY || (event.key === SIGN_OUT_KEY && event.newValue !== null)) void refreshSession();
    };
    window.addEventListener('storage', onStorage);
    const onOnline = () => {
      if (isOfflineMode()) void refreshSession();
      else if (signOutPending()) void finishSignOut();
    };
    const onSessionExpired = () => { void refreshSession(); };
    const onOfflineMode = async () => {
      const version = authVersion.current;
      setIsOffline(isOfflineMode());
      const saved = await loadOfflineSession();
      if (version === authVersion.current && isOfflineMode()) setOfflineSavedAt(saved?.savedAt);
    };
    window.addEventListener('online', onOnline);
    const unsubscribe = [
      onAppEvent('unihub:session-expired', onSessionExpired),
      onAppEvent('unihub:offline-mode', () => { void onOfflineMode(); }),
    ];
    const onOfflineDataChange = async () => {
      if (!isOfflineMode()) return;
      const version = authVersion.current;
      const saved = await loadOfflineSession();
      if (!saved && version === authVersion.current && isOfflineMode()) clearLocalSession();
    };
    unsubscribe.push(
      onAppEvent('unihub:offline-data', () => { void onOfflineDataChange(); }),
      onAppEvent('unihub:retry-session', onSessionExpired),
    );
    const cancelPendingRefresh = () => {
      ++authVersion.current;
      refreshController.current?.abort();
    };
    return () => {
      cancelPendingRefresh();
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('online', onOnline);
      unsubscribe.forEach(stop => stop());
    };
  }, [refreshSession, clearLocalSession]);

  const beginAuthentication = async () => {
    // An earlier sign-out ends its session first, so that it can never end the one that starts here.
    await signingOut.current?.catch(() => undefined);
    if (signOutPending()) await finishSignOut(AbortSignal.timeout(SESSION_CHECK_TIMEOUT_MS));
    refreshController.current?.abort();
    setLoading(false);
    return ++authVersion.current;
  };

  // `own`: the person's own language from the sign-in answer; a new account's is 'auto'.
  const acceptSession = async (nextUser: User, csrfToken: string | undefined, version: number, own?: unknown) => {
    signOutDone();
    const owner = offlineOwner();
    if (owner && owner !== nextUser.id) await clearOfflineData();
    void clearAppLockData(nextUser.id);
    // Every sign-in starts Chat from nothing; the history comes back from the server's archive.
    await wipeChatStores(undefined, [owner ?? undefined, nextUser.id]).catch(() => undefined);
    if (version !== authVersion.current) return;
    // A sign-in with the password opens the app lock and may set up a new PIN.
    noteSignIn(nextUser.id);
    // The server just answered; an earlier outage must not outlive this session.
    setServerUnavailable(false);
    setOfflineAccount(nextUser.id);
    setOfflineMode(false);
    setIsOffline(false);
    setOfflineSavedAt(undefined);
    api.setCsrfToken(csrfToken ?? null);
    broadcastAuthChange();
    // A page still in the previous person's language reloads once into this person's. Nobody is signed in on the page
    // that goes away: it would use up the notice about a recovery code.
    if (setLanguage({ own: isLanguage(own) ? own : null }) !== language) return;
    setUser(nextUser);
    setSession({ authenticated: true });
  };

  const signUp = async (email: string, password: string, fullName: string, rulesRevision: number | null = null) => {
    const version = await beginAuthentication();
    const response = await api.post<{ csrfToken?: string; user?: User; requiresApproval?: boolean; message?: string }>('/auth/signup', {
      email,
      password,
      full_name: fullName,
      device: deviceBinding(),
      // The rules the form listed: the account confirms that revision and no later one.
      ...(rulesRevision !== null ? { rules_revision: rulesRevision } : {}),
    });

    if (version !== authVersion.current) return { error: new Error(t('The session changed. Please sign in again.')) };
    if (response.error) {
      return { error: new ApiError(response) };
    }

    // If approval is required, account created but not active
    if (response.data?.requiresApproval) {
      return { error: null, requiresApproval: true };
    }

    if (response.data?.user) {
      await acceptSession(response.data.user, response.data.csrfToken, version);
      return { error: null };
    }

    return { error: new Error(t('Failed to sign up')) };
  };

  const acceptInvite = async (token: string, password: string, fullName: string | null = null, rulesRevision: number | null = null) => {
    const version = await beginAuthentication();
    const body: InviteAcceptRequest = {
      token,
      password,
      device: deviceBinding(),
      ...(fullName?.trim() ? { full_name: fullName.trim() } : {}),
      ...(rulesRevision ? { rules_revision: rulesRevision } : {}),
    };
    const response = await api.post<{ csrfToken?: string; user?: User }>('/auth/invite/accept', body);
    if (version !== authVersion.current) return { error: new Error(t('The session changed. Please sign in again.')) };
    // ApiError keeps the code, so the page can tell an expired link (INVITE_INVALID) from a weak password.
    if (response.error) return { error: new ApiError(response) };
    if (response.data?.user) {
      await acceptSession(response.data.user, response.data.csrfToken, version);
      return { error: null };
    }
    return { error: new Error(t('Failed to set up the account')) };
  };

  const signIn = async (email: string, password: string) => {
    const version = await beginAuthentication();
    const response = await api.post<{ csrfToken?: string; user?: User; requires2fa?: boolean; challengeToken?: string; language?: unknown }>('/auth/signin', {
      email,
      password,
      // This browser's device record (lib/devices-api.ts); pages before 0.29 sent none.
      device: deviceBinding(),
    });

    if (version !== authVersion.current) return { error: new Error(t('The session changed. Please sign in again.')) };
    if (response.error) {
      return { error: new ApiError(response) };
    }

    if (response.data?.requires2fa && response.data.challengeToken) {
      return { error: null, requires2fa: true, challengeToken: response.data.challengeToken };
    }

    if (response.data?.user) {
      await acceptSession(response.data.user, response.data.csrfToken, version, response.data.language);
      return { error: null };
    }

    return { error: new Error(t('Failed to sign in')) };
  };

  const verifyTwoFactorLogin = async (challengeToken: string, code: string) => {
    const version = await beginAuthentication();
    const response = await api.post<{
      csrfToken?: string;
      user?: User;
      usedRecoveryCode?: boolean;
      recoveryCodesRemaining?: number;
      language?: unknown;
    }>('/auth/2fa/login', {
      challenge_token: challengeToken,
      code,
      device: deviceBinding(),
    });

    if (version !== authVersion.current) return { error: new Error(t('The session changed. Please sign in again.')) };
    if (response.error) {
      return { error: new Error(response.error) };
    }

    if (response.data?.user) {
      // Accepting the session can reload the page into the person's language; the notice about the used code waits in this tab until it is shown.
      if (response.data.usedRecoveryCode) { try { sessionStorage.setItem(RECOVERY_NOTICE_KEY, String(response.data.recoveryCodesRemaining ?? 0)); } catch { /* storage off: the notice shows only without a reload */ } }
      await acceptSession(response.data.user, response.data.csrfToken, version, response.data.language);
      return {
        error: null,
        usedRecoveryCode: response.data.usedRecoveryCode,
        recoveryCodesRemaining: response.data.recoveryCodesRemaining,
      };
    }

    return { error: new Error(t('Failed to verify authentication code')) };
  };

  const leave = async () => {
    const version = ++authVersion.current;
    const leaving = user?.id;
    refreshController.current?.abort();
    // From here on this browser counts as signed out, also after a reload, whether or not the server hears it.
    noteSignOut();
    // Unmount all private query observers immediately. Keep CSRF only until the
    // authenticated unsubscribe and signout requests have finished.
    setUser(null);
    setSession(null);
    setLoading(false);
    setServerUnavailable(false);
    // What this browser keeps goes before the waits below: Chat's messages and history key, the offline copy.
    setOfflineAccount(null);
    const wipeChat = () => wipeChatStores(undefined, [leaving]).catch(() => undefined);
    const wiped = Promise.allSettled([clearOfflineData(), wipeChat()]);
    void resetBackgroundNotificationState();
    // The device stops counting as unlocked before its session ends, so no
    // notification shows content on it meanwhile.
    try { await deviceLock().lock(); } catch { /* A browser has no lock of its own to tell. */ }
    // The PIN and the lock timeline of this browser; unsent recordings stay.
    await clearAppLockData();
    try { await reportLockState('locked'); } catch { /* A device without a lock, or offline. */ }
    try { await revokeDevicePushSubscription(); } catch { /* Still complete local logout. */ }
    const signedOut = signOutPending() && await finishSignOut();
    const [offline] = await wiped;
    // Another check took over meanwhile, for example because someone signed in in another tab.
    if (version === authVersion.current) {
      // Chat may have been opening its store during the first wipe.
      await wipeChat();
      clearLocalSession();
      broadcastAuthChange();
      // The last person's choice must not speak for the next one on this device; the page reloads only after a sign-out the server confirmed.
      setLanguage({ own: null }, { reload: signedOut });
    }
    if (offline.status === 'rejected') throw offline.reason;
  };
  const signOut = () => (signingOut.current = leave());

  return (
    <AuthContext.Provider value={{ user, session, loading, serverUnavailable, retrySession: refreshSession, isOffline, offlineSavedAt, start, setUser, signUp, acceptInvite, signIn, verifyTwoFactorLogin, signOut }}>
      {children}
    </AuthContext.Provider>
  );
};
