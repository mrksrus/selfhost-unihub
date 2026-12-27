import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ServerOff } from 'lucide-react';
import OfflineBanner from '@/components/offline/OfflineBanner';
import { Outlet, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/useAuth';
import { useAppLock } from '@/hooks/use-app-lock';
import { LockScreen } from '@/components/app-lock/LockScreen';
import { AppLockRequiredPrompt } from '@/components/app-lock/AppLockRequiredPrompt';
import { useBackgroundNotificationChecks } from '@/hooks/use-background-notification-checks';
import { useAppChatNotices } from '@/hooks/use-app-chat-notices';
import { useCalendarNotifications } from '@/hooks/use-calendar-notifications';
import { useMailNotifications } from '@/hooks/use-mail-notifications';
import { useRecordingUploadRunner } from '@/hooks/use-recording-uploads';
import AppSidebar from './AppSidebar';
import { SidebarContext } from './page-panel';
import { usePersistedFlag } from '@/hooks/use-persisted-flag';
import BottomNav from './BottomNav';
import { PageErrorBoundary } from './PageErrorBoundary';
import GlobalCommandPalette from '@/components/GlobalCommandPalette';
import { MailPeek } from '@/components/mail/MailPeek';
import { emitAppEvent } from '@/lib/app-events';
import { dockMailPeek } from '@/lib/mail-peek';
import { PreferenceAccent } from '@/components/theme/PreferenceAccent';
import { PolicyNoticeDialog } from '@/components/policies/PolicyNoticeDialog';
import { ChatApprovalDialog } from '@/components/chat/ChatApprovalDialog';
import { ChatCallLayer } from '@/components/chat/ChatCallLayer';
import { beforeChat } from '@/lib/navigation';
import { onAppOpen } from '@/lib/platform';
import { TwoFactorReminder, useTwoFactorPrompt } from '@/components/organisation/TwoFactorRequired';
import { Button } from '@/components/ui/button';
import { EmptyState, StartingScreen } from '@/components/ui/page-states';
import { useKeptView } from '@/lib/kept-view';
import { fetchInstanceBackup, firstRunQueryKey } from '@/lib/instance-backup-api';
import { t } from '@/i18n';

const FirstRun = lazy(() => import('@/pages/FirstRun'));

const SERVER_RETRY_MS = 10_000;

/** Shown instead of the sign-in page while the server gives no answer; retries on its own. */
function ServerUnavailable({ onRetry, retrying }: { onRetry: () => Promise<void>; retrying: boolean }) {
  // Wait for the pending check to settle before scheduling the next: a new
  // check aborts the previous one, so a slow server would never get to answer.
  useEffect(() => {
    if (retrying) return;
    const timer = window.setTimeout(() => { void onRetry(); }, SERVER_RETRY_MS);
    return () => window.clearTimeout(timer);
  }, [onRetry, retrying]);
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <EmptyState icon={ServerOff} title={t('UniHub\'s server is not answering')}
        description={t('It may be restarting or busy. This page keeps trying; your session is kept.')}
        action={<Button variant="outline" disabled={retrying} onClick={() => { void onRetry(); }}>{retrying ? t('Trying…') : t('Try again')}</Button>} />
    </div>
  );
}

/**
 * Two-factor authentication required and the person's grace over: the server
 * answers nothing but its set-up, so the prompt stands in place of the shell,
 * after the data rules notice, as the required app lock does.
 */
function TwoFactorGate({ children }: { children: ReactNode }) {
  const prompt = useTwoFactorPrompt();
  if (!prompt) return children;
  return (
    <div className="h-dvh overflow-hidden bg-background">
      <PreferenceAccent />
      {prompt}
      <PolicyNoticeDialog />
    </div>
  );
}

// Global navigation only: the sidebar on wide windows, the bottom bar on phones.
// Each page renders its own header through PageShell and hands its panel to the sidebar.
const AppLayout = () => {
  const { user, loading, serverUnavailable, retrySession, start, isOffline } = useAuth();
  const lock = useAppLock();
  // A new installation's owner chooses Start or Restore before anything else (FirstRun.tsx). The start
  // answer says so; after a sign-in on the page, which brings none, the backup status is asked once.
  const owner = user?.role === 'owner' && !isOffline;
  const firstRunKnown = start && start.user.id === user?.id ? start.first_run === true : undefined;
  const firstRun = useQuery({ queryKey: firstRunQueryKey, queryFn: async ({ signal }) => (await fetchInstanceBackup(signal)).first_run,
    enabled: owner && firstRunKnown === undefined, initialData: owner ? firstRunKnown : undefined, staleTime: Infinity, retry: false });
  // These stay mounted while the app is locked: an upload must not stop, and
  // notifications keep being checked.
  useBackgroundNotificationChecks();
  useCalendarNotifications();
  useMailNotifications();
  useRecordingUploadRunner();
  useAppChatNotices();
  // A tapped notification or widget of the app goes to its page here, once someone is signed in; the shell's own layers make way for it.
  const navigate = useNavigate();
  const signedIn = !!user;
  useEffect(() => (signedIn ? onAppOpen(path => { dockMailPeek(); emitAppEvent('unihub:app-open'); navigate(path); }) : undefined), [signedIn, navigate]);
  const keptViewReady = useKeptView();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [folded, setFolded] = usePersistedFlag('unihub:sidebar:folded');
  const sidebar = useMemo(() => ({ slot, folded }), [slot, folded]);
  const { pathname, search, key } = useLocation();
  useEffect(() => { if (!pathname.startsWith('/chat')) beforeChat.path = pathname + search; }, [pathname, search]);

  // Help is read without signing in, and without the server: alone, without the shell.
  // So is the notice that a share came while nobody was signed in (workers/sw-custom.ts).
  const alone = !user && (/^\/help(\/|$)/.test(pathname) || (pathname === '/share' && new URLSearchParams(search).has('signed-out')));

  if (!user && serverUnavailable && !alone) {
    return <ServerUnavailable onRetry={retrySession} retrying={loading} />;
  }

  if (loading) return <StartingScreen />;

  const page = <PageErrorBoundary at={key}><Outlet /></PageErrorBoundary>;
  if (alone) return <div className="h-dvh overflow-hidden bg-background pt-[env(safe-area-inset-top,0px)]">{page}</div>;

  if (!user) {
    // An email link's composer and a waiting share (src/pages/SharePage.tsx) open once signed in.
    const next = pathname === '/share' ? '/share' : new URLSearchParams(search).get('action') === 'compose' ? pathname + search : null;
    return <Navigate to="/auth" replace state={next ? { next } : undefined} />;
  }

  // Until this device's lock state is known, no private view and no lock screen either.
  if (lock.status === 'checking') return <StartingScreen />;

  // The whole-app lock: nothing of the shell is in the DOM behind the lock
  // screen. The data rules notice opens over the set-up prompt first.
  if (lock.locked('app')) {
    return (
      <div className="h-dvh overflow-hidden bg-background">
        <PreferenceAccent />
        {lock.status === 'setup' ? <><AppLockRequiredPrompt area="app" variant="page" /><PolicyNoticeDialog /></> : <LockScreen area="app" variant="page" />}
        {/* A call rings and can be answered over the lock screen; it shows only the call. */}
        <ChatCallLayer />
      </div>
    );
  }

  if (firstRun.isLoading) return <StartingScreen />;
  if (owner && firstRun.data === true) return <Suspense fallback={<StartingScreen />}><FirstRun /></Suspense>;

  // The last lists are opened only now, after the lock; the start screen waits a moment for them.
  if (!keptViewReady) return <StartingScreen />;

  return (
    <TwoFactorGate>
    <SidebarContext.Provider value={sidebar}>
    {/* relative: screen-reader-only labels (position: absolute) in a page's scrolling panel stay clipped here instead of lengthening the document. */}
    <div className="relative flex h-dvh overflow-hidden bg-background">
      <PreferenceAccent />
      <div className="hidden md:block">
        <AppSidebar folded={folded} onFold={setFolded} slotRef={setSlot} />
      </div>
      {/* Phones: clears the status bar once, above the offline banner and every page header. */}
      <main className="flex min-h-0 min-w-0 flex-1 flex-col pt-[env(safe-area-inset-top,0px)] md:pt-0">
        <OfflineBanner />
        <TwoFactorReminder />
        <div className="min-h-0 flex-1">{page}</div>
      </main>
      <GlobalCommandPalette />
      <MailPeek />
      {/* The data rules' notice opens over whichever page the app starts on. */}
      <PolicyNoticeDialog />
      {/* Another device of the person asks to join their chats, whichever page is open. */}
      <ChatApprovalDialog />
      {/* A call rings over whichever page is open. */}
      <ChatCallLayer />
      <BottomNav />
    </div>
    </SidebarContext.Provider>
    </TwoFactorGate>
  );
};

export default AppLayout;
