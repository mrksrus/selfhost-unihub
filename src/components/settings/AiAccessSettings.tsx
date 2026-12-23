import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Bot, Check, Copy, Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { usePolicies, usePolicy } from '@/hooks/use-policies';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useToast } from '@/hooks/use-toast';
import { lastActiveLabel } from '@/lib/account-api';
import { aiAccessOffered, aiConnectionsQueryKey, connectionRef, fetchAiConnections, fetchMcpAddress, levelLines, mcpAddressQueryKey, revokeAiConnection, type AiConnection } from '@/lib/ai-access-api';
import { copyText } from '@/lib/platform';
import { ROW_LINK } from '@/components/admin/person-words';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { ErrorState } from '@/components/ui/page-states';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { settingsHref } from '@/components/settings/settings-sections';
import { cn } from '@/lib/utils';

const day = (iso: string) => format(new Date(iso), 'd MMM yyyy');

/** A connection's name as a row's label: what the application calls itself, the address it returns to, and its kind. */
export function connectionLabel(connection: AiConnection) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <Bot aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 truncate">{connection.client_name}</span>
      <span className="min-w-0 truncate font-normal text-muted-foreground">{connection.redirect_host}</span>
      {connection.kind === 'admin' && <Badge variant="secondary">Administration</Badge>}
    </span>
  );
}

/** What it may do, its dates, and the name the logs know it by. */
export function connectionFacts(connection: AiConnection) {
  return (
    <>
      <span className="block">{connection.kind === 'admin' ? 'The administration tools of this server' : levelLines(connection.levels).join(' · ') || 'No module'}</span>
      <span className="block">Connected {day(connection.created_at)} · {connection.last_used_at ? `last used ${lastActiveLabel(connection.last_used_at)}` : 'not used yet'} · ends {day(connection.expires_at)}</span>
      <span className="block">In the logs: connection <span className="font-mono text-xs">{connectionRef(connection.id)}</span></span>
    </>
  );
}

/**
 * Settings › AI access: the AI apps the person let in, each with
 * Revoke, and the address to give an application. Shown while the
 * administrator's rules let the person connect something, or a connection is left to revoke.
 */
export default function AiAccessSettings() {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const [revoking, setRevoking] = useState<AiConnection | null>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  const limit = usePolicy('ai.connections_per_person').value;
  // With a connection left but nothing to connect any more, the page is only for revoking.
  const offered = aiAccessOffered(usePolicies().policies, user);
  const query = useQuery({ queryKey: aiConnectionsQueryKey, queryFn: ({ signal }) => fetchAiConnections(signal) });
  const address = useQuery({ queryKey: mcpAddressQueryKey, queryFn: ({ signal }) => fetchMcpAddress(signal), staleTime: 5 * 60 * 1000, enabled: offered });
  const revoke = useSessionMutation({
    mutationFn: (id: string) => revokeAiConnection(id),
    onSuccess: () => { toast({ title: 'Connection revoked' }); setRevoking(null); },
    onError: (error: Error) => toast({ title: 'Could not revoke the connection', description: error.message, variant: 'destructive' }),
    onSettled: () => client.invalidateQueries({ queryKey: aiConnectionsQueryKey }),
  });

  return (
    <>
      <div className="mb-8 rounded-card bg-warning/10 p-4">
        <p className="max-w-prose text-sm">An application you connect can access what you allowed and act on your behalf. Changes it makes are in your Activity log. Your administrator can see and revoke your connections. Malicious content may cause unintended actions. Review permissions and revoke access when no longer needed.</p>
      </div>

      <SettingsSection title="Connections" description={limit === 1 ? 'The AI app you let into your UniHub. You can have one at a time; it ends by itself on its date.'
        : `The AI apps you let into your UniHub. You can have ${limit} at a time; each ends by itself on its date.`}>
        {query.isLoading && <SettingsBlock><p className="text-sm text-muted-foreground">Loading the connections…</p></SettingsBlock>}
        {query.error && (
          <SettingsBlock>
            <ErrorState title="Could not load the connections" error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
          </SettingsBlock>
        )}
        {query.data?.map(connection => (
          <SettingsRow key={connection.id} label={connectionLabel(connection)} description={connectionFacts(connection)}>
            <Button variant="destructive" onClick={() => setRevoking(connection)} disabled={revoke.isPending} aria-label={`Revoke ${connection.client_name}`}>Revoke</Button>
          </SettingsRow>
        ))}
        {query.data?.length === 0 && <SettingsBlock><p className="text-sm text-muted-foreground">Nothing is connected. To connect an AI app, give it the address below.</p></SettingsBlock>}
      </SettingsSection>

      {offered && <SettingsSection title="Connect an AI app"
        description="Add UniHub in the AI app as a connector (an MCP server) with this address. The app opens UniHub's Connect page, where you choose what it may do and confirm with your password and an authentication code.">
        <SettingsBlock className="space-y-2">
          {address.data ? (
            <div className="flex items-stretch gap-2">
              {/* Selected whole by one press, so it can be copied by hand where the clipboard is refused. */}
              <p aria-label="Address for AI apps" className="flex min-h-10 min-w-0 flex-1 select-all items-center break-all rounded-field bg-muted px-3 py-2 font-mono text-xs">{address.data}</p>
              <Button type="button" variant="outline" onClick={() => void copyText(address.data!).then(setCopied)}>
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
          ) : address.isLoading ? <p className="text-sm text-muted-foreground">Loading the address…</p>
            : address.error ? <ErrorState title="Could not load the address" error={address.error} onRetry={() => void address.refetch()} retrying={address.isFetching} />
            : <p className="text-sm text-muted-foreground">AI access is off on this server right now.</p>}
          <p role="status" className="text-sm text-destructive empty:hidden">{copied === false ? 'Could not copy. Select the address and copy it by hand.' : ''}</p>
          {user?.two_factor_enabled === false && (
            <p className="text-sm text-warning">
              Connecting needs two-factor authentication. <Link to={settingsHref('security')} className={cn(ROW_LINK, 'underline underline-offset-2')}>Set it up under Security and devices</Link>.
            </p>
          )}
        </SettingsBlock>
      </SettingsSection>}

      <AlertDialog open={revoking !== null} onOpenChange={open => { if (!open && !revoke.isPending) setRevoking(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke {revoking?.client_name ?? 'this connection'}?</AlertDialogTitle>
            <AlertDialogDescription>
              It loses its access at once. Nothing in UniHub is deleted, and what it changed stays. To use it again, connect it again from the AI app.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revoke.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={event => { event.preventDefault(); if (revoking) revoke.mutate(revoking.id); }} disabled={revoke.isPending}>
              {revoke.isPending && <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />}Revoke
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
