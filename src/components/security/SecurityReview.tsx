import { useEffect, useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useToast } from '@/hooks/use-toast';
import { adminUsersQueryKey, setUserActive } from '@/lib/admin-api';
import { can } from '@/lib/permissions';
import {
  acknowledgeFindings, fetchFindings, fetchSecuritySummary, findingFacts, findingTitle, reviewFinding, securityQueryKeys, setFindingsCount, type SecurityFinding,
} from '@/lib/security-api';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ErrorState } from '@/components/ui/page-states';
import { PasswordConfirmDialog } from '@/components/admin/PasswordConfirmDialog';
import { formatDayTime, ROW_LINK } from '@/components/admin/person-words';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { cn } from '@/lib/utils';

const REVIEWED: Record<SecurityFinding['state'], string> = { open: 'Open', fine: 'Fine', ended: 'Ended', reported: 'Reported' };
const NO_DECISION = 'Only an administrator who manages people decides here.';

function facts(finding: SecurityFinding) {
  const [who, ...rest] = findingFacts(finding);
  // The person's name leads to their page, where the account is managed.
  const person = finding.user && who ? <Link key="who" to={`/admin/users/${encodeURIComponent(finding.user.id)}`} className={ROW_LINK}>{who}</Link> : who;
  return [person, ...rest].filter(Boolean).flatMap((fact, index) => index ? [' · ', fact] : [fact]);
}

/**
 * Admin › Security › Review: what the checks flagged, newest first. Fine
 * remembers the network for that person; End it signs the named device out
 * and asks for the password. Acknowledge only clears the count: an item
 * leaves the list by a decision or its age.
 */
export function SecurityReview() {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const decides = can(user, 'users.manage');
  const summary = useQuery({ queryKey: securityQueryKeys.summary, queryFn: ({ signal }) => fetchSecuritySummary(signal) });
  const findings = useQuery({ queryKey: securityQueryKeys.findings, queryFn: ({ signal }) => fetchFindings(signal) });
  const unacknowledged = findings.data?.unacknowledged;
  // The bell's count follows what this list last heard.
  useEffect(() => { if (unacknowledged !== undefined) setFindingsCount(client, unacknowledged); }, [client, unacknowledged]);
  const refresh = () => Promise.all([client.invalidateQueries({ queryKey: securityQueryKeys.findings }), client.invalidateQueries({ queryKey: securityQueryKeys.summary, exact: true })]);

  const acknowledge = useSessionMutation({
    mutationFn: acknowledgeFindings,
    onError: (error: Error) => toast({ title: 'Could not acknowledge', description: error.message, variant: 'destructive' }),
    onSettled: refresh,
  });
  const fine = useSessionMutation({
    mutationFn: (finding: SecurityFinding) => reviewFinding(finding.id, 'fine'),
    onError: (error: Error) => toast({ title: 'Could not mark it as fine', description: error.message, variant: 'destructive' }),
    onSettled: refresh,
  });

  const [ending, setEnding] = useState<SecurityFinding | null>(null);
  const [deactivate, setDeactivate] = useState(false);
  const deactivateId = useId();
  const end = useSessionMutation({
    mutationFn: async ({ finding, password, alsoDeactivate }: { finding: SecurityFinding; password: string; alsoDeactivate: boolean }) => {
      await reviewFinding(finding.id, 'end', password);
      if (!alsoDeactivate || !finding.user) return null;
      // The sign-in is ended either way; a refused deactivation is said, not hidden.
      return setUserActive(finding.user.id, false, password).then(() => null, (error: Error) => error);
    },
    onSuccess: (notDeactivated, { alsoDeactivate }) => {
      setEnding(null);
      if (notDeactivated) toast({ title: 'Signed out, but the account was not deactivated', description: notDeactivated.message, variant: 'destructive' });
      else toast({ title: alsoDeactivate ? 'Signed out and deactivated' : 'Signed out', description: 'The device has to sign in again.' });
      if (alsoDeactivate) void client.invalidateQueries({ queryKey: adminUsersQueryKey });
    },
    onError: (error: Error) => toast({ title: 'Could not end it', description: error.message, variant: 'destructive' }),
    onSettled: refresh,
  });
  const busy = fine.isPending || end.isPending;

  const open = findings.data?.open ?? [];
  const reviewed = findings.data?.reviewed ?? [];
  return (
    <>
      {summary.data?.single_address && (
        <SettingsSection title="Check the reverse proxy">
          <SettingsRow label={<span className="text-warning">Every sign-in reaches UniHub from {summary.data.single_address}</span>}
            description="UniHub probably sees your reverse proxy instead of the visitors. Until that proxy is trusted, the network checks say nothing and every address in these lists is the proxy's.">
            <Button asChild variant="outline"><Link to={{ search: '?tab=checks' }}>Trusted proxies</Link></Button>
          </SettingsRow>
        </SettingsSection>
      )}

      <SettingsSection title="To review" description="What the security checks flagged. Fine remembers the network for that person. End it signs that device out at once."
        action={!!unacknowledged && (
          <Button variant="outline" onClick={() => acknowledge.mutate()} disabled={acknowledge.isPending}>
            {acknowledge.isPending && <Loader2 aria-hidden="true" className="animate-spin" />}Acknowledge all ({unacknowledged})
          </Button>
        )}>
        {findings.isLoading && <SettingsBlock><p className="text-sm text-muted-foreground">Loading…</p></SettingsBlock>}
        {findings.error && <SettingsBlock><ErrorState title="Could not load the list" error={findings.error} onRetry={() => void findings.refetch()} retrying={findings.isFetching} /></SettingsBlock>}
        {findings.isSuccess && !open.length && <SettingsBlock><p className="text-sm text-muted-foreground">Nothing to review.</p></SettingsBlock>}
        {open.map(finding => {
          const title = findingTitle(finding);
          // Each button says which item it decides: several rows can carry the same title.
          const named = [title, ...findingFacts(finding)].join(', ');
          const mine = fine.isPending && fine.variables?.id === finding.id;
          return (
            <SettingsRow key={finding.id}
              label={<span className="flex items-start gap-2">
                {!finding.acknowledged && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-warning"><span className="sr-only">New: </span></span>}
                <span>{title}</span>
              </span>}
              description={<><span className="block">{facts(finding)}</span><span className="block">{formatDayTime(finding.last_seen_at)}</span></>}
              lock={decides ? undefined : NO_DECISION}>
              {/* Both are the decision: the one row with two buttons. */}
              <Button onClick={() => fine.mutate(finding)} disabled={!decides || busy} aria-label={`Fine: ${named}`}>
                {mine && <Loader2 aria-hidden="true" className="animate-spin" />}Fine
              </Button>
              {finding.user && finding.device && (
                <Button variant="outline" className="text-destructive" onClick={() => { setDeactivate(false); setEnding(finding); }} disabled={!decides || busy} aria-label={`End it: ${named}`}>End it</Button>
              )}
            </SettingsRow>
          );
        })}
      </SettingsSection>

      {!!reviewed.length && (
        <SettingsSection title="Reviewed" description="The last 50 decisions.">
          {reviewed.map(finding => (
            <SettingsRow key={finding.id} label={findingTitle(finding)}
              description={<>
                <span className="block">{facts(finding)}</span>
                <span className="block">
                  <span className={cn('font-medium', finding.state === 'ended' ? 'text-destructive' : 'text-foreground')}>{REVIEWED[finding.state]}</span>
                  {finding.reviewed_by && ` by ${finding.reviewed_by.email ?? 'a deleted account'}`}{finding.reviewed_at && ` · ${formatDayTime(finding.reviewed_at)}`}
                </span>
              </>} />
          ))}
        </SettingsSection>
      )}

      <PasswordConfirmDialog open={ending !== null} onClose={() => setEnding(null)} title="End this sign-in?" destructive actionLabel="End it" pending={end.isPending}
        target={ending?.user ? (ending.user.full_name && ending.user.email ? `${ending.user.full_name} (${ending.user.email})` : ending.user.email ?? ending.user.full_name ?? undefined) : undefined}
        description="The device is signed out at once and has to sign in again. Nothing is deleted. The person should change their password if the sign-in was not theirs."
        onConfirm={password => { if (ending) end.mutate({ finding: ending, password, alsoDeactivate: deactivate }); }}>
        <div className="flex items-start gap-3">
          <Checkbox id={deactivateId} className="mt-0.5" checked={deactivate} onCheckedChange={next => setDeactivate(next === true)} />
          <label htmlFor={deactivateId} className="text-sm">Also deactivate this account
            <span className="block text-muted-foreground">Nobody can sign in to it until an administrator activates it again. Its data stays.</span>
          </label>
        </div>
      </PasswordConfirmDialog>
    </>
  );
}
