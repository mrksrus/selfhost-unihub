import { useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/useAuth';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useToast } from '@/hooks/use-toast';
import { can } from '@/lib/permissions';
import {
  fetchSecuritySummary, saveSecuritySettings, saveTrustedProxies, securityQueryKeys, startSecurityQueryOptions,
  type SecurityRuleSwitch, type SecuritySummaryResponse, type TrustedProxiesView,
} from '@/lib/security-api';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { PasswordConfirmDialog } from '@/components/admin/PasswordConfirmDialog';
import { SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { t, tc, tn } from '@/i18n';
import { rich } from '@/i18n/rich';

const RULES: [SecurityRuleSwitch, string, string][] = [
  ['attacks', t('Failed sign-ins'), t('10 failures from one network in 15 minutes, 5 on one account from 3 or more networks in an hour, or a sign-in on a new device right after several failures.')],
  ['new_device', t('New device'), t('A sign-in from a browser or app never seen for that person. The person is told and can answer “That wasn\'t me”; for an administrator\'s account every administrator is told.')],
  ['admin_changes', t('Changes on administrators\' accounts'), t('Two-factor authentication turned off, new recovery codes, or someone made administrator.')],
  ['mass_changes', t('Mass changes'), t('One person binning, deleting or moving 500 or more items in 10 minutes.')],
];
const RETENTIONS = [30, 90, 180, 365] as const;
const NO_SETTINGS = t('Only an administrator who may change server settings changes this.');
const CHECKS_OFF = t('Security checks are off.');

const ranges = (text: string) => text.split(/[\s,]+/).filter(Boolean);

/** The hop UniHub takes for the visitor, when another address stands left of it: it may be a proxy to trust. */
function proxyCandidate(view: TrustedProxiesView) {
  let index = view.hops.length - 1;
  while (index >= 0 && view.hops[index].trusted) index -= 1;
  return index > 0 && view.hops[index].address === view.resolved ? { proxy: view.resolved, passedOn: view.hops[index - 1].address } : null;
}

function TrustedProxies({ view }: { view: TrustedProxiesView }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const id = useId();
  const edits = can(user, 'server.settings');
  // What the dialog proposes: ranges to save, or null for the installation's value.
  const [proposal, setProposal] = useState<{ text: string } | { reset: true } | null>(null);
  const text = proposal && 'text' in proposal ? proposal.text : null;
  const proposed = text === null ? null : ranges(text).join(',');
  // The server says what it would see with the proposed ranges; nothing is worked out here.
  const preview = useQuery({
    queryKey: securityQueryKeys.preview(proposed ?? ''),
    queryFn: ({ signal }) => fetchSecuritySummary(signal, proposed ?? ''),
    enabled: !!proposed,
  });
  const wouldSee = proposed ? preview.data?.proxies.preview : undefined;
  const save = useSessionMutation({
    mutationFn: (password: string) => saveTrustedProxies(text === null ? null : ranges(text), password),
    onSuccess: proxies => {
      client.setQueryData<SecuritySummaryResponse>(securityQueryKeys.summary, current => current && { ...current, proxies });
      setProposal(null);
      toast({ title: t('Trusted proxies saved'), description: t('UniHub sees you as {resolved}.', { resolved: proxies.resolved }) });
    },
    onError: (error: Error) => toast({ title: t('Could not save the trusted proxies'), description: error.message, variant: 'destructive' }),
    onSettled: () => client.invalidateQueries({ queryKey: securityQueryKeys.summary }),
  });
  const inForce = view.saved ?? view.configured;
  const candidate = proxyCandidate(view);

  return (
    <SettingsSection title={t('Trusted proxies')} description={t('A reverse proxy in front of UniHub passes the visitor\'s address on. UniHub believes that only from the proxies trusted here; from anyone else it would let a visitor choose their own address.')}>
      <SettingsRow label={t('UniHub sees you as {resolved}', { resolved: view.resolved })} lock={edits ? undefined : NO_SETTINGS}
        description={candidate ? t('Requests reach UniHub from {proxy}, which passed on {passedOn} as the visitor. If {proxy} is your reverse proxy, trust it.', { proxy: candidate.proxy, passedOn: candidate.passedOn })
          : view.hops.length ? t('Passed on to UniHub: {addresses}.', { addresses: view.hops.map(hop => hop.trusted ? t('{address} (trusted)', { address: hop.address }) : hop.address).join(', ') })
          : view.socket ? t('The connection came from {address} and passed no other address on.', { address: view.socket })
          : t('The connection came from an unknown address and passed no other address on.')}>
        {candidate && <Button variant="outline" disabled={!edits} onClick={() => setProposal({ text: [...inForce, candidate.proxy].join('\n') })}>{t('Trust {proxy}', { proxy: candidate.proxy })}</Button>}
      </SettingsRow>
      <SettingsRow label={t('From the installation')} description={t('TRUSTED_PROXY_CIDRS in Compose or the TrueNAS form. A value saved here takes its place.')}>
        <span className="break-all font-mono text-xs text-muted-foreground">{view.configured.join(', ') || tc('proxies', 'None')}</span>
      </SettingsRow>
      <SettingsRow label={t('Saved here')} description={view.saved ? <span className="break-all font-mono text-xs">{view.saved.join(', ')}</span> : t('Nothing: the installation\'s value applies.')}>
        <Button variant="outline" disabled={!edits} onClick={() => setProposal({ text: inForce.join('\n') })}>{t('Change…')}</Button>
        {view.saved && <Button variant="outline" disabled={!edits} onClick={() => setProposal({ reset: true })}>{t('Use the installation\'s value')}</Button>}
      </SettingsRow>

      <PasswordConfirmDialog open={proposal !== null} onClose={() => setProposal(null)} pending={save.isPending} actionLabel={text === null ? t('Use the installation\'s value') : t('Save')}
        title={text === null ? t('Use the installation\'s value?') : t('Trusted proxies')}
        description={text !== null ? t('Trust only your own reverse proxies. The change takes effect at once, without a restart, and nobody is locked out by it.')
          : view.configured.length ? t('The value saved here is removed, and UniHub trusts {proxies} again. It takes effect at once.', { proxies: view.configured.join(', ') })
          : t('The value saved here is removed, and UniHub trusts no proxy again. It takes effect at once.')}
        confirmDisabled={text !== null && !wouldSee}
        onConfirm={password => save.mutate(password)}>
        {text !== null && (
          <div className="space-y-2">
            <Label htmlFor={`${id}-ranges`}>{t('Addresses and ranges')}</Label>
            <Textarea id={`${id}-ranges`} value={text} onChange={event => setProposal({ text: event.target.value })} rows={4} spellCheck={false} className="font-mono text-xs" aria-describedby={`${id}-preview`} />
            <p id={`${id}-preview`} role="status" className="text-sm text-muted-foreground">
              {!proposed ? t('Enter at least one address or range, one per line.')
                : preview.isFetching ? t('Asking UniHub what it would see…')
                : preview.error ? t('Could not ask UniHub: {message}', { message: preview.error.message })
                : wouldSee ? rich('UniHub would then see you as <b>{address}</b>.', { b: shown => <span className="font-medium text-foreground">{shown}</span> }, { address: wouldSee })
                : t('UniHub cannot use these: each line is one address or range, at most /8 wide for IPv4 and /32 for IPv6.')}
            </p>
          </div>
        )}
      </PasswordConfirmDialog>
    </SettingsSection>
  );
}

/** Admin › Security › Checks: what is flagged, how long addresses are kept, and which proxies are believed. */
export function SecurityChecks() {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const id = useId();
  const edits = can(user, 'server.settings');
  const summary = useQuery({ queryKey: securityQueryKeys.summary, queryFn: ({ signal }) => fetchSecuritySummary(signal) });
  // Whether the Activity log is on, as the start answer said; mass changes need it.
  const activity = useQuery({ ...startSecurityQueryOptions, enabled: false }).data?.activity;
  const save = useSessionMutation({
    mutationFn: saveSecuritySettings,
    onSuccess: settings => client.setQueryData<SecuritySummaryResponse>(securityQueryKeys.summary, current => current && { ...current, settings }),
    onError: (error: Error) => toast({ title: t('Could not save'), description: error.message, variant: 'destructive' }),
  });

  if (summary.isLoading) return <LoadingState label={t('Loading the checks…')} />;
  if (summary.error || !summary.data) return <ErrorState title={t('Could not load the checks')} error={summary.error ?? t('The server did not answer.')} onRetry={() => void summary.refetch()} retrying={summary.isFetching} />;
  const { settings, proxies } = summary.data;
  const fixed = !edits || save.isPending;

  return (
    <>
      <SettingsSection title={t('What is flagged')} description={t('What UniHub puts under Review and tells administrators about. Nothing is blocked. Sign-ins are recorded either way.')}>
        <SettingsRow label={t('Security checks')} htmlFor={`${id}-checks`} lock={edits ? undefined : NO_SETTINGS}
          description={settings.checks ? t('On: the checks below flag what they find.') : t('Off: nothing is flagged and nobody is told of a new sign-in.')}>
          <Switch id={`${id}-checks`} checked={settings.checks} disabled={fixed} onCheckedChange={checks => save.mutate({ checks })} />
        </SettingsRow>
        {RULES.map(([rule, label, description]) => {
          const needsActivity = rule === 'mass_changes' && activity === false;
          return (
            <SettingsRow key={rule} label={label} htmlFor={`${id}-${rule}`} description={description}
              lock={!settings.checks ? CHECKS_OFF : needsActivity ? t('Needs the Activity log (Admin › Logs).') : undefined}>
              <Switch id={`${id}-${rule}`} checked={settings.rules[rule]} disabled={fixed || !settings.checks || needsActivity} onCheckedChange={on => save.mutate({ rules: { [rule]: on } })} />
            </SettingsRow>
          );
        })}
      </SettingsSection>

      <SettingsSection title={t('Addresses')}>
        <SettingsRow label={t('Erase addresses and device details after')} htmlFor={`${id}-retention`} lock={edits ? undefined : NO_SETTINGS}
          description={t('The entries stay for their time; only the network address and the browser or app are removed from them.')}>
          <Select value={String(settings.ip_retention_days)} disabled={fixed} onValueChange={days => save.mutate({ ip_retention_days: Number(days) as typeof RETENTIONS[number] })}>
            <SelectTrigger id={`${id}-retention`} className="w-full sm:w-40"><SelectValue /></SelectTrigger>
            <SelectContent>{RETENTIONS.map(days => <SelectItem key={days} value={String(days)}>{tn('{count} day', '{count} days', days)}</SelectItem>)}</SelectContent>
          </Select>
        </SettingsRow>
      </SettingsSection>

      <TrustedProxies view={proxies} />
    </>
  );
}
