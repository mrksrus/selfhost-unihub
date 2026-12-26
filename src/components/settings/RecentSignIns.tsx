import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useToast } from '@/hooks/use-toast';
import { devicesQueryKey } from '@/lib/devices-api';
import { describeUserAgent } from '@/lib/platform';
import { fetchSignIns, markSignInsSeen, reportSignIn, securityQueryKeys, type SignInEntry } from '@/lib/security-api';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/ui/page-states';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { t } from '@/i18n';
import { formatDate } from '@/i18n/format';

const FAILED: Record<Exclude<SignInEntry['kind'], 'signin'>, string> = {
  failed: t('Failed sign-in: wrong password'), two_factor_failed: t('Failed sign-in: wrong two-factor code'), limit_hit: t('Too many sign-in attempts'),
};

/**
 * Settings › Security › Recent sign-ins: the last 20 sign-ins and failed
 * attempts on the account. "That wasn't me" signs that device out, tells the
 * administrators and then asks for a new password (`onReported`).
 */
export function RecentSignIns({ onReported }: { onReported: () => void }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const query = useQuery({ queryKey: securityQueryKeys.signIns, queryFn: ({ signal }) => fetchSignIns(signal) });
  // The list is on screen: the bell's "New sign-in" has been seen.
  const loaded = query.isSuccess;
  useEffect(() => { if (loaded && user) markSignInsSeen(client, user.id); }, [loaded, user, client]);

  const [reporting, setReporting] = useState<SignInEntry | null>(null);
  const report = useSessionMutation({
    mutationFn: (entry: SignInEntry) => reportSignIn(entry.id),
    onSuccess: () => {
      setReporting(null);
      toast({ title: t('That device is signed out'), description: t('Your administrators are told. Choose a new password now.') });
      onReported();
    },
    onError: (error: Error) => toast({ title: t('Could not report the sign-in'), description: error.message, variant: 'destructive' }),
    onSettled: () => Promise.all([client.invalidateQueries({ queryKey: securityQueryKeys.signIns }), client.invalidateQueries({ queryKey: devicesQueryKey })]),
  });

  return (
    <SettingsSection title={t('Recent sign-ins')} description={t('The last 20 sign-ins and failed attempts on your account. If one was not you, say so: that device is signed out and your administrators are told.')}>
      {query.isLoading && <SettingsBlock><p className="text-sm text-muted-foreground">{t('Loading the sign-ins…')}</p></SettingsBlock>}
      {query.error && <SettingsBlock><ErrorState title={t('Could not load the sign-ins')} error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} /></SettingsBlock>}
      {query.isSuccess && !query.data.length && <SettingsBlock><p className="text-sm text-muted-foreground">{t('No sign-ins are on record yet.')}</p></SettingsBlock>}
      {query.data?.map(entry => {
        const device = describeUserAgent(entry.user_agent);
        const when = formatDate(new Date(entry.created_at), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
        return (
          <SettingsRow key={entry.id}
            label={<span className="flex min-w-0 flex-wrap items-center gap-2">
              <span className={entry.kind === 'signin' ? undefined : 'text-warning'}>{entry.kind === 'signin' ? device : FAILED[entry.kind]}</span>
              {entry.this_device && <Badge variant="secondary">{t('This device')}</Badge>}
              {entry.new_device && <Badge variant="outline">{t('New device')}</Badge>}
              {entry.new_network && <Badge variant="outline">{t('New network')}</Badge>}
            </span>}
            description={[entry.kind !== 'signin' && entry.user_agent && device, entry.ip_address, when].filter(Boolean).join(' · ')}>
            {entry.can_report && (
              <Button variant="outline" onClick={() => setReporting(entry)} disabled={report.isPending} aria-label={t('That wasn\'t me: {device}, {when}', { device, when })}>{t('That wasn\'t me')}</Button>
            )}
          </SettingsRow>
        );
      })}
      <AlertDialog open={reporting !== null} onOpenChange={open => { if (!open && !report.isPending) setReporting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('This sign-in was not you?')}</AlertDialogTitle>
            <AlertDialogDescription>
              {reporting && <>{t('{device} is signed out at once and your administrators are told.', { device: describeUserAgent(reporting.user_agent) })} </>}
              {t('Then you choose a new password, which signs out every device.')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={report.isPending}>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={event => { event.preventDefault(); if (reporting) report.mutate(reporting); }} disabled={report.isPending}>
              {report.isPending && <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />}{t('Sign it out')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  );
}
