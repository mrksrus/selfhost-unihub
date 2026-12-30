import { useEffect, useState } from 'react';
import { CloudOff } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { api } from '@/lib/api';
import { onAppEvent } from '@/lib/app-events';
import { isOnline, onConnectivityChange } from '@/lib/platform';
import { captureOfflineSave, getOfflineSnapshotInfo, isOfflineMode, OFFLINE_CONFIRMED_KEY, saveOfflineSnapshot, type OfflineSnapshot } from '@/lib/offline';
import { Button } from '@/components/ui/button';
import { useAfterStart } from '@/lib/start-phase';
import { useToast } from '@/hooks/use-toast';
import { t } from '@/i18n';
import { formatDate } from '@/i18n/format';

const REFRESH_EVERY_MS = 5 * 60_000;
const CHECK_EVERY_MS = 60_000;
// While offline mode is on and the device reports a connection: the server may be back without anyone asking.
const RETRY_EVERY_MS = 15_000;
// The hash of the copy saved at `savedAt` and when the server last confirmed it unchanged.
interface Confirmed { savedAt: string; etag: string; at: string }
function confirmed(savedAt: string): Confirmed | null {
  try {
    const entry = JSON.parse(localStorage.getItem(OFFLINE_CONFIRMED_KEY) || 'null') as Confirmed | null;
    return entry?.savedAt === savedAt ? entry : null;
  } catch { return null; }
}
function confirm(entry: Confirmed) {
  try { localStorage.setItem(OFFLINE_CONFIRMED_KEY, JSON.stringify(entry)); } catch { /* The next refresh fetches the whole copy. */ }
}

/** Shows that UniHub is reading saved data, and keeps that saved copy fresh while online. */
export default function OfflineBanner() {
  const { user, isOffline, offlineSavedAt } = useAuth();
  const [online, setOnline] = useState(() => isOnline() && !isOfflineMode());
  const [savedAt, setSavedAt] = useState(offlineSavedAt);
  const afterStart = useAfterStart();
  const [retrying, setRetrying] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    const status = () => setOnline(isOnline() && !isOfflineMode());
    const info = () => { void getOfflineSnapshotInfo().then(value => setSavedAt(value ? confirmed(value.savedAt)?.at ?? value.savedAt : undefined)); };
    status();
    info();
    const stops = [onConnectivityChange(status), onAppEvent('unihub:offline-mode', status), onAppEvent('unihub:offline-data', info)];
    return () => stops.forEach(stop => stop());
  }, []);

  // Only refreshes a copy the user turned on in Settings, after the start, once it is 5 minutes old.
  useEffect(() => {
    if (!user || isOffline || !afterStart) return;
    const controller = new AbortController();
    let busy = false;
    const refresh = async () => {
      if (busy || !isOnline() || isOfflineMode() || document.visibilityState === 'hidden') return;
      busy = true;
      try {
        const info = await getOfflineSnapshotInfo();
        if (!info || controller.signal.aborted) return;
        const held = confirmed(info.savedAt);
        if (Date.now() - Date.parse(held?.at ?? info.savedAt) < REFRESH_EVERY_MS) return;
        const token = captureOfflineSave(user.id);
        const response = await api.get<{ snapshot: OfflineSnapshot }>('/offline/snapshot', { signal: controller.signal, etag: held?.etag });
        const at = new Date().toISOString();
        if (response.status === 304 && held) {
          confirm({ ...held, at });
          setSavedAt(at);
        } else if (response.data?.snapshot && !controller.signal.aborted) {
          await saveOfflineSnapshot(response.data.snapshot, user, controller.signal, token);
          if (response.etag) confirm({ savedAt: response.data.snapshot.savedAt, etag: response.etag, at });
        }
      } catch {
        // Keep the previous complete snapshot; Settings shows its age and offers a refresh.
      } finally {
        busy = false;
      }
    };
    const trigger = () => { void refresh(); };
    trigger();
    const timer = window.setInterval(trigger, CHECK_EVERY_MS);
    window.addEventListener('focus', trigger);
    const stopConnectivity = onConnectivityChange(online => { if (online) trigger(); });
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', trigger);
      stopConnectivity();
    };
  }, [user, isOffline, afterStart]);

  useEffect(() => {
    if (!isOffline) return;
    const timer = window.setInterval(() => { if (document.visibilityState !== 'hidden') api.checkConnectionQuietly(); }, RETRY_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [isOffline]);

  const retry = async () => {
    setRetrying(true);
    await api.checkConnection(true);
    setRetrying(false);
    if (isOfflineMode() || !isOnline()) toast({ title: t('Still no connection to UniHub') });
  };

  if (online && !isOffline) return null;
  return (
    <div role="status" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 bg-muted px-4 py-2 text-sm">
      <CloudOff aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        {t('Offline. Most changes need a connection.')}{savedAt && <span className="text-muted-foreground"> {t('Saved {when}.', { when: formatDate(new Date(savedAt), { dateStyle: 'medium', timeStyle: 'short' }) })}</span>}
      </span>
      <Button size="sm" variant="outline" type="button" onClick={() => void retry()} disabled={retrying}>{t('Try again')}</Button>
    </div>
  );
}
