import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AppWindow, Globe, Loader2, Smartphone, type LucideIcon } from 'lucide-react';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useToast } from '@/hooks/use-toast';
import { useModules } from '@/hooks/use-modules';
import { deviceLabel, devicesQueryKey, devicesQueryOptions, removeDevice, type DeviceKind, type DeviceSummary, type LockMethod } from '@/lib/devices-api';
import { lastActiveLabel } from '@/lib/account-api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { ErrorState } from '@/components/ui/page-states';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { describeScope } from '@/components/app-lock/area-names';
import type { ModulePreference } from '@/lib/modules';
import { t } from '@/i18n';
import { formatPattern } from '@/i18n/format';

export const DEVICE_KIND_ICONS: Record<DeviceKind, LucideIcon> = { web: Globe, pwa: AppWindow, android: Smartphone, ios: Smartphone };
const METHOD_WORDS: Record<LockMethod, string> = { biometric: t('fingerprint or face'), device_credential: t('the phone\'s PIN'), pin: t('UniHub PIN') };
const IPHONE_METHOD_WORDS: Partial<Record<LockMethod, string>> = { biometric: t('Face ID or Touch ID'), device_credential: t('the iPhone\'s passcode') };

/** "App lock: fingerprint or face, Mail and Contacts" or "App lock off"; an iPhone's row names its own ways to unlock. */
export function describeDeviceLock(device: Pick<DeviceSummary, 'lock' | 'kind'>, modules: readonly ModulePreference[]) {
  const { lock } = device;
  if (!lock || !lock.scope.length) return t('App lock off');
  const method = (device.kind === 'ios' && IPHONE_METHOD_WORDS[lock.method]) || METHOD_WORDS[lock.method];
  return t('App lock: {method}, {scope}', { method, scope: describeScope(lock.scope, modules) });
}

/**
 * Settings → Security → Devices: this person's browsers, installed web apps
 * and Android apps with a live session (F5). One action per row: Sign out,
 * which ends that device's sessions and notifications at once. This device
 * signs out from the account menu.
 */
export function Devices() {
  const { toast } = useToast();
  const client = useQueryClient();
  const { modules } = useModules();
  const [leaving, setLeaving] = useState<DeviceSummary | null>(null);
  const query = useQuery(devicesQueryOptions);
  const signOut = useSessionMutation({
    mutationFn: (id: string) => removeDevice(id),
    onSuccess: () => { toast({ title: t('Device signed out') }); setLeaving(null); },
    onError: (error: Error) => toast({ title: t('Could not sign out the device'), description: error.message, variant: 'destructive' }),
    onSettled: () => client.invalidateQueries({ queryKey: devicesQueryKey }),
  });

  return (
    <SettingsSection title={t('Devices')} description={t('Where this account is signed in. Sign out a device you do not recognise, then change your password. A device marked Chat holds your chat keys and receives your messages; one marked Waiting for Chat gets nothing of Chat until you let it in.')}>
      {query.isLoading && <SettingsBlock><p className="text-sm text-muted-foreground">{t('Loading devices…')}</p></SettingsBlock>}
      {query.error && (
        <SettingsBlock>
          <ErrorState title={t('Could not load the devices')} error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
        </SettingsBlock>
      )}
      {query.data?.map(device => {
        const Icon = DEVICE_KIND_ICONS[device.kind] ?? Globe;
        const label = deviceLabel(device);
        return (
          <SettingsRow key={device.id}
            label={<span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"><Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 break-words">{label}</span>{device.current && <Badge variant="secondary" className="shrink-0 whitespace-nowrap">{t('This device')}</Badge>}{device.chat && <Badge variant="outline" className="shrink-0 whitespace-nowrap">{device.chat_waiting ? t('Waiting for Chat') : t('Chat')}</Badge>}</span>}
            description={<>
              <span className="block">{device.current ? t('In use now') : t('Last used {when}', { when: lastActiveLabel(device.last_seen_at) })} {t('· signed in since {date}', { date: formatPattern(new Date(device.created_at), 'd MMM yyyy') })}</span>
              <span className="block">{device.notifications ? t('{lock} · Notifications on', { lock: describeDeviceLock(device, modules) }) : t('{lock} · Notifications off', { lock: describeDeviceLock(device, modules) })}</span>
            </>}>
            {!device.current && (
              <Button variant="destructive" onClick={() => setLeaving(device)} disabled={signOut.isPending} aria-label={t('Sign out {label}', { label })}>{t('Sign out')}</Button>
            )}
          </SettingsRow>
        );
      })}
      {query.data?.length === 1 && <SettingsBlock><p className="text-sm text-muted-foreground">{t('No other device is signed in.')}</p></SettingsBlock>}
      <AlertDialog open={leaving !== null} onOpenChange={open => { if (!open && !signOut.isPending) setLeaving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{leaving ? t('Sign out {device}?', { device: deviceLabel(leaving) }) : t('Sign out this device?')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('It is signed out at once and stops receiving notifications. Its offline copy and app lock are removed the next time it opens UniHub. Nothing on the server changes.')}
              {leaving?.chat && !leaving.chat_waiting && t(' It also leaves your chats: the next message goes to your other devices only.')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={signOut.isPending}>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={event => { event.preventDefault(); if (leaving) signOut.mutate(leaving.id); }} disabled={signOut.isPending}>
              {signOut.isPending && <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />}{t('Sign out')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  );
}
