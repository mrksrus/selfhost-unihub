import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Check, Copy, Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useModules } from '@/hooks/use-modules';
import { usePolicies, usePolicy } from '@/hooks/use-policies';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useToast } from '@/hooks/use-toast';
import { lastActiveLabel } from '@/lib/account-api';
import {
  AI_MODULE_NAMES, AI_MODULES, aiAccessOffered, aiConnectionsQueryKey, aiRank, changeAiConnection, connectionRef, fetchAiConnections, fetchMcpAddress, levelLines, mcpAddressQueryKey, revokeAiConnection,
  type AiConnection, type AiConnections, type AiLevel, type AiLevels, type AiModule,
} from '@/lib/ai-access-api';
import { hasCode } from '@/lib/api-error';
import { copyText } from '@/lib/platform';
import type { EffectivePolicies } from '@/lib/policies-api';
import { ROW_LINK } from '@/components/admin/person-words';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ErrorState } from '@/components/ui/page-states';
import { AiIdentityFields, AiLevelsChoice } from '@/components/settings/AiLevelsChoice';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { HelpLink } from '@/help/HelpLink';
import { settingsHref } from '@/components/settings/settings-sections';
import { cn } from '@/lib/utils';
import { t } from '@/i18n';
import { formatPattern } from '@/i18n/format';
import { isolated, rich } from '@/i18n/rich';

const day = (iso: string) => formatPattern(new Date(iso), 'd MMM yyyy');

/** A connection's name as a row's label: what the application calls itself, the address it returns to, and its kind. */
export function connectionLabel(connection: AiConnection) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <Bot aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
      <bdi className="min-w-0 truncate">{connection.client_name}</bdi>
      <span className="min-w-0 truncate font-normal text-muted-foreground">{connection.redirect_host}</span>
      {connection.kind === 'admin' && <Badge variant="secondary">{t('Administration')}</Badge>}
    </span>
  );
}

/** What it may do, its dates, and the name the logs know it by. */
export function connectionFacts(connection: AiConnection) {
  return (
    <>
      <span className="block">{connection.kind === 'admin' ? t('The administration tools of this server') : levelLines(connection.levels).join(' · ') || t('No module')}</span>
      <span className="block">{connection.last_used_at
        ? t('Connected {created} · last used {used} · ends {ends}', { created: day(connection.created_at), used: lastActiveLabel(connection.last_used_at), ends: day(connection.expires_at) })
        : t('Connected {created} · not used yet · ends {ends}', { created: day(connection.created_at), ends: day(connection.expires_at) })}</span>
      <span className="block">{rich('In the logs: connection <ref>{ref}</ref>', { ref: text => <span className="font-mono text-xs">{text}</span> }, { ref: connectionRef(connection.id) })}</span>
    </>
  );
}

/** What the rules refuse the connection now, although its levels allow it. */
function blockedNow(connection: AiConnection, policies: EffectivePolicies, ceilings: Record<AiModule, AiLevel>): string | undefined {
  if (policies['ai.access'].value !== 'on') return t('Blocked now: your administrator has turned AI access off.');
  if (connection.kind === 'admin') return policies['ai.admin'].value === 'on' ? undefined : t('Blocked now: your administrator does not allow AI apps to use the administration tools.');
  const cut = AI_MODULES.filter(module => aiRank(connection.levels[module] ?? 'off') > aiRank(ceilings[module]));
  const names = (level: AiLevel) => cut.filter(module => ceilings[module] === level).map(module => AI_MODULE_NAMES[module]).join(', ');
  const [off, read] = [names('off'), names('read')];
  return [
    off && t('Blocked now: {modules}. Your administrator\'s rules do not allow it, or the page is turned off.', { modules: off }),
    read && t('Your administrator\'s rules allow only reading now: {modules}.', { modules: read }),
  ].filter(Boolean).join(' ') || undefined;
}

/**
 * Change: what a connection may do, in the Connect page's own block. Less is
 * saved as it is chosen; more waits for the password and a code, which the
 * server asks for. The saved levels are the list's, so the rows follow.
 */
function ChangeLevels({ connection, ceilings, onClose }: { connection: AiConnection; ceilings: Record<AiModule, AiLevel>; onClose: () => void }) {
  const client = useQueryClient();
  // The levels chosen above what the connection has: not saved yet.
  const [more, setMore] = useState<AiLevels>({});
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [said, setSaid] = useState<{ error: boolean; text: string } | null>(null);
  const has = (module: AiModule): AiLevel => {
    const level = connection.levels[module] ?? 'off';
    return aiRank(level) > aiRank(ceilings[module]) ? ceilings[module] : level;
  };
  const raising = Object.keys(more).length > 0;
  const save = useSessionMutation({
    mutationFn: (change: { levels: AiLevels; password?: string; code?: string }) => changeAiConnection(connection.id, change),
    onSuccess: (levels, change) => {
      client.setQueryData<AiConnections>(aiConnectionsQueryKey, current => current && { ...current, connections: current.connections.map(entry => (entry.id === connection.id ? { ...entry, levels } : entry)) });
      if (change.password) { setMore({}); setPassword(''); setCode(''); }
      setSaid({ error: false, text: t('Saved. The app follows it from its next request.') });
    },
    onError: (refusal: Error) => {
      // A code works once; the password is asked again only when it was the one refused.
      setCode('');
      if (hasCode(refusal, 'PASSWORD_INCORRECT')) setPassword('');
      setSaid({ error: true, text: refusal.message });
    },
    onSettled: () => client.invalidateQueries({ queryKey: aiConnectionsQueryKey }),
  });
  const choose = (module: AiModule, level: AiLevel) => {
    setSaid(null);
    setMore(({ [module]: _dropped, ...rest }) => (aiRank(level) > aiRank(has(module)) ? { ...rest, [module]: level } : rest));
    if (aiRank(level) < aiRank(has(module))) save.mutate({ levels: { [module]: level } });
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (raising && password && code.trim() && !save.isPending) save.mutate({ levels: more, password, code: code.trim() });
  };
  return (
    <Dialog open onOpenChange={open => { if (!open && !save.isPending) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{rich('Change the permissions of <name>{name}</name>', ...isolated(connection.client_name))}</DialogTitle>
          <DialogDescription>{t('Less access is saved at once. More access needs your password and an authentication code.')}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4 pt-2" onSubmit={submit}>
          <AiLevelsChoice ceilings={ceilings} levels={Object.fromEntries(AI_MODULES.map(module => [module, more[module] ?? has(module)])) as Record<AiModule, AiLevel>}
            onChoose={choose} disabled={save.isPending} />
          {raising && <AiIdentityFields password={password} onPassword={setPassword} code={code} onCode={setCode} />}
          <p role={said?.error ? 'alert' : 'status'} className={cn('text-sm empty:hidden', said?.error ? 'text-destructive' : 'text-muted-foreground')}>{said?.text}</p>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>{raising ? t('Cancel') : t('Close')}</Button>
            {raising && (
              <Button type="submit" disabled={save.isPending || !password || !code.trim()}>
                {save.isPending && <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />}{t('Save')}
              </Button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Settings › AI access: the AI apps the person let in, each with Change and
 * Revoke, and the address to give an application. Shown while the
 * administrator's rules let the person connect something, or a connection is left to revoke.
 */
export default function AiAccessSettings() {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const [revoking, setRevoking] = useState<AiConnection | null>(null);
  const [changingId, setChangingId] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  const limit = usePolicy('ai.connections_per_person').value;
  // With a connection left but nothing to connect any more, the page is only for revoking.
  const { policies, loaded } = usePolicies();
  const offered = aiAccessOffered(policies, user, useModules().isEnabled);
  const query = useQuery({ queryKey: aiConnectionsQueryKey, queryFn: ({ signal }) => fetchAiConnections(signal) });
  const address = useQuery({ queryKey: mcpAddressQueryKey, queryFn: ({ signal }) => fetchMcpAddress(signal), staleTime: 5 * 60 * 1000, enabled: offered });
  // The row as the list has it now, so the dialog shows what was saved; gone from the list, the dialog goes too.
  const changing = query.data?.connections.find(connection => connection.id === changingId);
  const revoke = useSessionMutation({
    mutationFn: (id: string) => revokeAiConnection(id),
    onSuccess: () => { toast({ title: t('Connection revoked') }); setRevoking(null); },
    onError: (error: Error) => toast({ title: t('Could not revoke the connection'), description: error.message, variant: 'destructive' }),
    onSettled: () => client.invalidateQueries({ queryKey: aiConnectionsQueryKey }),
  });

  return (
    <>
      <div className="mb-8 rounded-card bg-warning/10 p-4">
        <p className="max-w-prose text-sm">{t('An app can use the data you allow and act for you. Hidden instructions can trick it into doing things you did not ask for. Your Activity log shows what it changed. Your administrator can see and revoke your connections. Check each app\'s permissions. Choose Revoke when you no longer need the app.')}</p>
      </div>

      <SettingsSection title={t('Connections')} description={limit === 1 ? t('The AI app you let into your UniHub. You can have one at a time; it ends by itself on its date.')
        : t('The AI apps you let into your UniHub. You can have {count} at a time; each ends by itself on its date.', { count: limit })}
        action={<HelpLink article="account-ai-access" label={t('Help with AI access')} />}>
        {query.isLoading && <SettingsBlock><p className="text-sm text-muted-foreground">{t('Loading the connections…')}</p></SettingsBlock>}
        {query.error && (
          <SettingsBlock>
            <ErrorState title={t('Could not load the connections')} error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
          </SettingsBlock>
        )}
        {query.data?.connections.map(connection => (
          <SettingsRow key={connection.id} label={connectionLabel(connection)} description={connectionFacts(connection)}
            lock={loaded ? blockedNow(connection, policies, query.data.ceilings) : undefined}>
            {/* An administration connection has no module levels. */}
            {connection.kind === 'personal' && <Button variant="outline" onClick={() => setChangingId(connection.id)} disabled={revoke.isPending} aria-label={t('Change {client_name}', { client_name: connection.client_name })}>{t('Change')}</Button>}
            <Button variant="destructive" onClick={() => setRevoking(connection)} disabled={revoke.isPending} aria-label={t('Revoke {client_name}', { client_name: connection.client_name })}>{t('Revoke')}</Button>
          </SettingsRow>
        ))}
        {query.data?.connections.length === 0 && <SettingsBlock><p className="text-sm text-muted-foreground">{t('Nothing is connected. To connect an AI app, give it the address below.')}</p></SettingsBlock>}
      </SettingsSection>

      {offered && <SettingsSection title={t('Connect an AI app')}
        description={t('Add UniHub in the AI app as a connector (an MCP server) with this address. The app opens UniHub\'s Connect page, where you choose what it may do and confirm with your password and an authentication code.')}>
        <SettingsBlock className="space-y-2">
          {address.data ? (
            <div className="flex items-stretch gap-2">
              {/* Selected whole by one press, so it can be copied by hand where the clipboard is refused. */}
              <p aria-label={t('Address for AI apps')} className="flex min-h-10 min-w-0 flex-1 select-all items-center break-all rounded-field bg-muted px-3 py-2 font-mono text-xs">{address.data}</p>
              <Button type="button" variant="outline" onClick={() => void copyText(address.data!).then(setCopied)}>
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{copied ? t('Copied') : t('Copy')}
              </Button>
            </div>
          ) : address.isLoading ? <p className="text-sm text-muted-foreground">{t('Loading the address…')}</p>
            : address.isLoadingError ? <ErrorState title={t('Could not load the address')} error={address.error} onRetry={() => void address.refetch()} retrying={address.isFetching} />
            : <p className="text-sm text-muted-foreground">{t('AI access is off on this server right now.')}</p>}
          <p role="status" className="text-sm text-destructive empty:hidden">{copied === false ? t('Could not copy. Select the address and copy it by hand.') : ''}</p>
          {user?.two_factor_enabled === false && (
            <p className="text-sm text-warning">
              {rich('Connecting needs two-factor authentication. <a>Set it up under Security and devices</a>.', { a: text => <Link to={settingsHref('security')} className={cn(ROW_LINK, 'underline underline-offset-2')}>{text}</Link> })}
            </p>
          )}
        </SettingsBlock>
      </SettingsSection>}

      {changing && query.data && <ChangeLevels connection={changing} ceilings={query.data.ceilings} onClose={() => setChangingId(null)} />}

      <AlertDialog open={revoking !== null} onOpenChange={open => { if (!open && !revoke.isPending) setRevoking(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{revoking?.client_name ? rich('Revoke <name>{name}</name>?', ...isolated(revoking.client_name)) : t('Revoke this connection?')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('It loses its access at once. Nothing in UniHub is deleted, and what it changed stays. To use it again, connect it again from the AI app.')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revoke.isPending}>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={event => { event.preventDefault(); if (revoking) revoke.mutate(revoking.id); }} disabled={revoke.isPending}>
              {revoke.isPending && <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />}{t('Revoke')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
