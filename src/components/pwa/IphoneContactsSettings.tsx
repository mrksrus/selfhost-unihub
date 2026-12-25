import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useModules } from '@/hooks/use-modules';
import { usePolicy } from '@/hooks/use-policies';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { appContacts, type AppContactsState } from '@/lib/platform';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { buttonVariants } from '@/components/ui/button-variants';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { t, tn } from '@/i18n';
import { formatDate } from '@/i18n/format';

const when = (value: string) => formatDate(new Date(value), { dateStyle: 'medium', timeStyle: 'short' });

function describe(state: AppContactsState) {
  if (!state.enabled) return state.count ? tn('Off. {count} contact from UniHub is still on this iPhone.', 'Off. {count} contacts from UniHub are still on this iPhone.', state.count) : t('Off for this iPhone.');
  return state.lastSync ? tn('On. {count} contact on this iPhone, last synced {when}.', 'On. {count} contacts on this iPhone, last synced {when}.', state.count, { when: when(state.lastSync) }) : t('On. Not synced yet.');
}

/**
 * In the iPhone app: UniHub's contacts in the phone's own contacts. The app
 * syncs and holds the state; this page says where the contacts go before it
 * turns the sync on, and takes the phone's copies away on request.
 */
export default function IphoneContactsSettings() {
  // One per mount; the bridge itself does not change while the page is open.
  const app = useMemo(appContacts, []);
  const { user } = useAuth();
  const { isEnabled } = useModules();
  const rule = usePolicy('contacts.phone_sync');
  const client = useQueryClient();
  const key = ['app-contacts', user?.id];
  // iOS's own settings can change the access while the page is in the background: read again on return.
  const status = useQuery({ queryKey: key, queryFn: () => app!.status(), enabled: !!app && !!user, staleTime: 0, retry: false });
  const [asking, setAsking] = useState<'enable' | 'remove' | null>(null);
  const change = useSessionMutation({
    mutationFn: (action: 'enable' | 'disable' | 'remove') => app![action](),
    onSuccess: (state: AppContactsState) => client.setQueryData(key, state),
    // The app said no with its reason; what it holds now is read again.
    onError: () => void status.refetch(),
  });
  if (!app || !isEnabled('contacts')) return null;

  const state = status.data;
  const busy = change.isPending;
  const run = (action: 'enable' | 'disable' | 'remove') => { setAsking(null); change.mutate(action); };
  const problem = change.error?.message ?? state?.message ?? status.error?.message;
  const spinner = busy && <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />;

  return (
    <>
      <SettingsSection title={t('Contacts on this iPhone')} description={t('Your UniHub contacts in this iPhone’s own contacts, in a group named UniHub. They sync when you open UniHub and when you leave it.')}>
        <SettingsRow label={t('Sync with this iPhone')} description={state ? describe(state) : status.error ? t('Not available right now.') : t('Checking…')} lock={rule.lock}>
          {state && !rule.lock && (state.enabled
            ? <Button variant="outline" disabled={busy} onClick={() => run('disable')}>{spinner}{t('Turn off')}</Button>
            : <Button disabled={busy} onClick={() => setAsking('enable')}>{spinner}{t('Turn on…')}</Button>)}
        </SettingsRow>
        {state && (state.enabled || state.count > 0) && (
          <SettingsRow label={t('Remove UniHub’s contacts from this iPhone')} description={t('Deletes them from this iPhone’s contacts and stops the sync. They stay in UniHub.')}>
            <Button variant="outline" className="text-destructive hover:text-destructive" disabled={busy} onClick={() => setAsking('remove')}>{t('Remove…')}</Button>
          </SettingsRow>
        )}
        {problem && <SettingsBlock><p role="status" className="text-sm text-destructive">{problem}</p></SettingsBlock>}
        <SettingsBlock>
          <p className="max-w-prose text-xs text-muted-foreground">{t('Turning this off leaves the contacts on the iPhone. Signing out of UniHub removes them from the iPhone; deleting the app does not. Which address books reach your phones is chosen in Contacts, with “On my phones” at each book.')}</p>
        </SettingsBlock>
      </SettingsSection>

      <AlertDialog open={asking === 'enable'} onOpenChange={open => { if (!open) setAsking(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('Put your UniHub contacts on this iPhone?')}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-left">
                <p>{t('They go into a group named UniHub in this iPhone’s default contacts account. If that account is iCloud, they also reach your other Apple devices.')}</p>
                <p>{t('Someone who is already in your contacts may then appear twice. UniHub leaves the contacts you already have as they are.')}</p>
                <p>{t('What you change in the UniHub group on the iPhone is saved to UniHub. A contact you delete there stays in UniHub and comes back to the iPhone.')}</p>
                <p>{t('If you delete the UniHub app, these contacts stay on the iPhone. To take them off, remove them here first.')}</p>
                <p>{t('The iPhone asks next whether UniHub may use your contacts. It needs full access.')}</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => run('enable')}>{t('Turn on')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={asking === 'remove'} onOpenChange={open => { if (!open) setAsking(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('Remove UniHub’s contacts from this iPhone?')}</AlertDialogTitle>
            <AlertDialogDescription>
              {state?.count ? tn('{count} contact is deleted from this iPhone’s contacts, and the sync stops.', '{count} contacts are deleted from this iPhone’s contacts, and the sync stops.', state.count) : t('The sync stops.')} {t('Nothing is deleted in UniHub. The contacts you had before stay. If this iPhone keeps its contacts in iCloud, UniHub’s contacts also leave your other Apple devices.')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: 'destructive' })} onClick={() => run('remove')}>{t('Remove from this iPhone')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
