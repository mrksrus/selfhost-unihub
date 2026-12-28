import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/useAuth';
import { useModules } from '@/hooks/use-modules';
import { useAppUpdate } from '@/hooks/use-app-update';
import { useAppLock } from '@/hooks/use-app-lock';
import { fetchMailAccounts } from '@/hooks/use-mail-queries';
import { fetchMailWritebacks, groupWritebacks } from '@/hooks/use-mail-writebacks';
import { fetchMailSyncStatus, MAIL_SYNC_JOBS_KEY } from '@/hooks/use-mail-sync-jobs';
import { mailQueryKeys, needsSignIn, needsSyncPolicyDecision } from '@/lib/mail-api';
import { microsoftRegistrationQueryOptions, registrationWarning } from '@/lib/microsoft-api';
import { googleRegistrationQueryOptions, googleRegistrationWarning } from '@/lib/google-api';
import { SIGN_IN_PROVIDERS, signInProvider } from '@/lib/sign-in-api';
import { signInsSeen, startSecurityQueryOptions } from '@/lib/security-api';
import { settingsHref } from '@/components/settings/settings-sections';
import { calendarApi, calendarQueryKeys } from '@/lib/calendar-api';
import { isOfflineMode } from '@/lib/offline';
import { useAndroidAppUpdate } from '@/lib/install-prompt';
import { downloadFromServer } from '@/lib/platform';
import { useAfterStart } from '@/lib/start-phase';
import { backupsOffReason, instanceBackupQueryOptions } from '@/lib/instance-backup-api';
import { can } from '@/lib/permissions';
import { formatDayTime } from '@/components/admin/person-words';
import { t, tn } from '@/i18n';

// Everything that waits for the user's decision, collected in one place (the
// bell on the rail, the dot on More on phones) instead of a banner per page.
// Each source links to where the decision is made. A new source (a phone
// waiting to pair, a failed message) adds an entry here.

export interface AttentionItem {
  id: string;
  title: string;
  detail?: string;
  /** Where the user resolves it. */
  href?: string;
  /** Runs instead of following `href`. */
  onAction?: () => void;
  actionLabel: string;
  busy?: boolean;
  error?: string;
  onDismiss?: () => void;
}

// Other views refresh these queries through live events; the tray only observes.
const OBSERVE = { staleTime: 30_000, refetchInterval: 5 * 60_000, refetchIntervalInBackground: false, retry: false } as const;

export function useAttentionItems(): AttentionItem[] {
  const { user, isOffline } = useAuth();
  const { isEnabled } = useModules();
  const update = useAppUpdate();
  const appUpdate = useAndroidAppUpdate();
  const lock = useAppLock();
  // After the start: the open page asks first, and the tray reuses what it asked.
  const afterStart = useAfterStart();
  const online = !!user && !isOffline && !isOfflineMode() && afterStart;
  // A module locked on this device is not asked: its addresses and errors wait behind the lock.
  const mailOn = online && isEnabled('mail') && !lock.locked('mail');
  const calendarOn = online && isEnabled('calendar') && !lock.locked('calendar');

  const accounts = useQuery({ queryKey: mailQueryKeys.accounts, queryFn: fetchMailAccounts, enabled: mailOn, ...OBSERVE }).data ?? [];
  const writebacks = useQuery({ queryKey: mailQueryKeys.writebacks, queryFn: fetchMailWritebacks, enabled: mailOn, ...OBSERVE }).data ?? [];
  const jobs = useQuery({ queryKey: MAIL_SYNC_JOBS_KEY, queryFn: fetchMailSyncStatus, enabled: mailOn && accounts.length > 0, ...OBSERVE }).data ?? [];
  const calendarAccounts = useQuery({ queryKey: calendarQueryKeys.accounts, queryFn: ({ signal }) => calendarApi.fetchAccounts(signal), enabled: calendarOn, ...OBSERVE }).data ?? [];

  // Read from what Server settings loaded, never asked for here: the tray adds no request of its own.
  const registration = registrationWarning(useQuery({ ...microsoftRegistrationQueryOptions, enabled: false }).data?.registration);
  const googleRegistration = googleRegistrationWarning(useQuery({ ...googleRegistrationQueryOptions, enabled: false }).data?.registration);

  // Seeded by the start answer, so a start asks nothing; afterwards the same request refreshes it.
  const security = useQuery({ ...startSecurityQueryOptions, enabled: online, ...OBSERVE }).data;

  // Whoever may change the server's settings looks after its backups.
  const backups = useQuery({ ...instanceBackupQueryOptions, enabled: online && can(user, 'server.settings'), ...OBSERVE }).data;

  const items: AttentionItem[] = [];
  if (backups?.key_source === 'generated' && !backups.key_shown) items.push({
    id: 'backup-key',
    title: t('Save the backup key'),
    detail: t('Without it no backup of this server can be restored, by anyone.'),
    href: '/admin/backups',
    actionLabel: t('Open'),
  });
  // Before the first run is over there is no key yet, and nothing to warn about.
  if (backups && !backups.enabled && backups.key_source) items.push({
    id: 'backups-off',
    title: t('Backups are off'),
    detail: backupsOffReason(backups),
    href: '/admin/backups',
    actionLabel: t('Open'),
  });
  if (backups?.overdue) items.push({
    id: 'backup-overdue',
    title: t('No backup for more than two days'),
    detail: backups.last_success ? t('The last good backup is from {when}.', { when: formatDayTime(backups.last_success.finished_at ?? backups.last_success.started_at) }) : t('No backup has succeeded yet.'),
    href: '/admin/backups',
    actionLabel: t('Open'),
  });
  if (security?.findings) items.push({
    id: 'security-findings',
    title: tn('Security: {count} item to review', 'Security: {count} items to review', security.findings),
    detail: t('Sign-ins and changes that UniHub flagged.'),
    href: '/admin/security',
    actionLabel: t('Review'),
  });
  // Until the person has opened Recent sign-ins since (lib/security-api.ts markSignInsSeen).
  if (user && security?.new_sign_ins.latest && security.new_sign_ins.latest !== signInsSeen(user.id)) items.push({
    id: 'new-sign-in',
    title: t('New sign-in to your account'),
    detail: t('A device that had not signed in before. If it was not you, say so under Recent sign-ins.'),
    href: settingsHref('security'),
    actionLabel: t('Look'),
  });
  if (registration) items.push({ id: 'microsoft-registration', title: t('Microsoft 365 sign-in'), detail: registration, href: '/admin/microsoft', actionLabel: t('Open') });
  if (googleRegistration) items.push({ id: 'google-registration', title: t('Google sign-in'), detail: googleRegistration, href: '/admin/google', actionLabel: t('Open') });
  if (mailOn) {
    for (const account of accounts.filter(needsSignIn)) items.push({
      id: `mail-sign-in:${account.id}`,
      title: t('Sign in to {email_address} again', { email_address: account.email_address }),
      detail: t('This {name} mailbox waits for you to sign in. Your mail is kept.', { name: SIGN_IN_PROVIDERS[signInProvider(account.provider)!].name }),
      href: `/mail?account=${encodeURIComponent(account.id)}`,
      actionLabel: t('Sign in'),
    });
    const attention = groupWritebacks(writebacks).attention.length;
    if (attention) items.push({
      id: 'mail-changes',
      title: tn('{count} mail change needs your attention', '{count} mail changes need your attention', attention),
      detail: t('Your mail provider did not confirm them. Retry, accept the server state or discard.'),
      href: '/mail?review=attention',
      actionLabel: t('Review'),
    });
    const decisions = accounts.filter(needsSyncPolicyDecision);
    if (decisions.length) items.push({
      id: 'mail-decisions',
      title: tn('{count} mail account needs a decision', '{count} mail accounts need a decision', decisions.length),
      detail: decisions.map(account => account.email_address).join(', '),
      href: '/mail?review=decision',
      actionLabel: t('Decide'),
    });
    for (const job of jobs) {
      const account = accounts.find(entry => entry.id === job.account_id);
      if (job.state !== 'error' || !account?.is_active) continue;
      items.push({
        id: `mail-sync:${account.id}`,
        title: t('Mail sync failed for {email_address}', { email_address: account.email_address }),
        detail: job.error || t('Check the account settings and try again.'),
        href: '/mail?review=sync',
        actionLabel: t('Open sync details'),
      });
    }
  }
  if (calendarOn) {
    for (const account of calendarAccounts) {
      if (account.sync_status !== 'error' || !account.is_active) continue;
      items.push({
        id: `calendar-sync:${account.id}`,
        title: t('Calendar sync failed for {name}', { name: account.display_name || account.account_email || t('a calendar account') }),
        detail: account.sync_error || t('Check the account and try again.'),
        href: '/calendar',
        actionLabel: t('Open calendar'),
      });
    }
  }
  const updateItem = appUpdateItem(update);
  if (updateItem) items.push(updateItem);
  // In the Android app: the server carries a newer app than the one installed.
  if (appUpdate) items.push({
    id: 'android-app-update',
    title: t('Android app update'),
    detail: t('Version {versionName} is ready. Open the download to install it over this one.', { versionName: appUpdate.versionName }),
    onAction: () => downloadFromServer(appUpdate.url, 'unihub.apk'),
    actionLabel: t('Download'),
  });
  return items;
}

/** The waiting app version, if any, as an attention entry. */
export function appUpdateItem(update: ReturnType<typeof useAppUpdate>): AttentionItem | null {
  if (!update.available) return null;
  return {
    id: 'app-update',
    title: t('UniHub update ready'),
    detail: t('Save your edits and let uploads finish, then refresh this tab. Other open tabs keep working until you refresh them.'),
    onAction: update.apply,
    actionLabel: update.updating ? t('Updating…') : t('Refresh now'),
    busy: update.updating,
    error: update.failed ? t('The update could not be applied yet: another UniHub tab, the Android app or a running request still uses the old version. Close them and try again.') : undefined,
    onDismiss: update.dismiss,
  };
}

