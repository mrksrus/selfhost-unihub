import { useEffect, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useTheme } from 'next-themes';
import { useAuth } from '@/contexts/useAuth';
import { useModules } from '@/hooks/use-modules';
import { useAppLock, type LockMethod } from '@/hooks/use-app-lock';
import { fetchMailAccounts } from '@/hooks/use-mail-queries';
import { mailQueryKeys } from '@/lib/mail-api';
import { devicesQueryOptions } from '@/lib/devices-api';
import { binQueryOptions } from '@/lib/bin-api';
import { exportApi, exportQueryKeys } from '@/lib/export-api';
import { getOfflineSnapshotInfo } from '@/lib/offline';
import { onAppEvent } from '@/lib/app-events';
import { appNotifications, iosApp } from '@/lib/platform';
import { DEFAULT_THEME, themeById } from '@/lib/theme';
import { useLook } from '@/components/theme/use-look';
import type { SettingsSectionId } from '@/components/settings/settings-sections';
import { t, tn } from '@/i18n';

/** The Bin lists deleted items of these modules (Mail keeps its Trash folders). */
export const BIN_MODULES = ['calendar', 'contacts', 'recordings'] as const;

const METHODS: Record<LockMethod, string> = { biometric: t('Fingerprint or face'), device_credential: t('Phone PIN'), pin: 'PIN' };
const IPHONE_METHODS: Partial<Record<LockMethod, string>> = { biometric: t('Face ID or Touch ID'), device_credential: t('iPhone passcode') };


/** This device refuses notifications: the browser's permission, or Android's inside the app. */
export function useNotificationsBlocked() {
  const [blocked, setBlocked] = useState(() => 'Notification' in window && Notification.permission === 'denied');
  useEffect(() => {
    let current = true;
    appNotifications()?.status().then(state => { if (current) setBlocked(state.permission === 'denied'); }).catch(() => {});
    return () => { current = false; };
  }, []);
  return blocked;
}

/**
 * One short current value per settings entry, from what the browser holds or
 * the entry's section loads anyway. Asked for when Settings opens, never at
 * the app's start. A locked module gives nothing away, not even a count, and
 * nothing is shown while the lock is being checked.
 */
export function useSettingsValues(): Partial<Record<SettingsSectionId, string>> {
  const { user, isOffline } = useAuth();
  const { isEnabled } = useModules();
  const lock = useAppLock();
  const { resolvedTheme } = useTheme();
  const { looks } = useLook();
  const blocked = useNotificationsBlocked();
  const [offlineCopy, setOfflineCopy] = useState<boolean | null>(null);
  useEffect(() => {
    let current = true;
    const read = () => { void getOfflineSnapshotInfo().then(info => { if (current) setOfflineCopy(!!info); }); };
    read();
    const stop = onAppEvent('unihub:offline-data', read);
    return () => { current = false; stop(); };
  }, [user?.id]);

  const known = lock.status !== 'checking';
  const online = !!user && !isOffline && known;
  // Export reaches every module and the Bin three of them: their sections ask for the unlock, and so do their values.
  const anyLocked = lock.status === 'locked' || lock.status === 'setup';
  const mailShown = isEnabled('mail') && !lock.locked('mail');
  const binShown = !BIN_MODULES.some(module => lock.locked(module));
  const accounts = useQuery({ queryKey: mailQueryKeys.accounts, queryFn: fetchMailAccounts, enabled: online && mailShown }).data;
  const devices = useQuery({ ...devicesQueryOptions, enabled: online }).data;
  const bin = useInfiniteQuery({ ...binQueryOptions(), enabled: online && binShown }).data?.pages;
  const exports = useQuery({ queryKey: exportQueryKeys.jobs, queryFn: ({ signal }) => exportApi.jobs(signal), enabled: online && !anyLocked }).data;
  if (!known) return {};

  const mode = resolvedTheme === 'light' ? 'light' : 'dark';
  const look = themeById(mode, looks[mode]);
  const binItems = bin?.reduce((sum, page) => sum + page.items.length, 0) ?? 0;
  const readyExports = exports?.filter(job => job.status === 'ready').length ?? 0;
  return {
    security: devices?.length ? tn('{count} device', '{count} devices', devices.length) : undefined,
    notifications: blocked ? t('Blocked here') : undefined,
    appearance: look.id === DEFAULT_THEME ? (mode === 'dark' ? t('Dark') : t('Light')) : look.label,
    'app-lock': lock.status === 'off' ? t('Off') : lock.status === 'setup' ? undefined : (iosApp() && IPHONE_METHODS[lock.method.method]) || METHODS[lock.method.method],
    offline: offlineCopy === null ? undefined : offlineCopy ? t('On') : t('Off'),
    // What was loaded before a lock came back stays in the cache: the lock decides again here.
    mail: mailShown && accounts?.length ? tn('{count} account', '{count} accounts', accounts.length) : undefined,
    bin: binShown && binItems ? `${binItems}${bin?.[bin.length - 1]?.next_cursor ? '+' : ''}` : undefined,
    export: !anyLocked && readyExports ? t('{count} ready', { count: readyExports }) : undefined,
  };
}
