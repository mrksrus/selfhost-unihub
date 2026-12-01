import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Loader2 } from 'lucide-react';
import { can } from '@/lib/permissions';
import { copyText } from '@/lib/platform';
import { useAuth } from '@/contexts/useAuth';
import { useToast } from '@/hooks/use-toast';
import { useSecretMutation } from '@/hooks/use-secret-mutation';
import {
  MICROSOFT_SETUP_GUIDE_URL, microsoftRegistrationQueryOptions, registrationWarning, removeMicrosoftRegistration, saveMicrosoftRegistration, secretDaysLeft,
  testMicrosoftRegistration, type MicrosoftAudience, type MicrosoftRegistrationResponse, type MicrosoftTestResponse,
} from '@/lib/microsoft-api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { PageBody, PageHeader, PageShell } from '@/components/layout/PageShell';
import { SettingsPanel } from '@/components/settings/SettingsPanel';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { PasswordConfirmDialog } from '@/components/admin/PasswordConfirmDialog';
import { ROW_LINK, formatDay } from '@/components/admin/person-words';
import { cn } from '@/lib/utils';

// Server › Microsoft 365: the app registration people sign in through. The
// secret is write-only; saving and removing ask for the administrator's
// password, and a change that makes every connected mailbox sign in again
// names their number first.

const AUDIENCES: [MicrosoftAudience, string][] = [
  ['organisation', 'This organisation only'],
  ['organisations', 'Any organisation'],
  ['any', 'Any organisation and private Microsoft accounts'],
];
const mailboxes = (count: number) => `${count} connected ${count === 1 ? 'mailbox' : 'mailboxes'}`;

function Registration({ data }: { data: MicrosoftRegistrationResponse }) {
  const { toast } = useToast();
  const client = useQueryClient();
  const id = useId();
  const stored = data.registration;
  // The fields start from what the server holds and stay the administrator's own until they save.
  const [form, setForm] = useState({ client_id: stored?.client_id ?? '', tenant_id: stored?.tenant_id ?? '', secret: '', secret_expires_on: stored?.secret_expires_on ?? '',
    audience: stored?.audience ?? 'organisation' as MicrosoftAudience,
    redirect_origin: [window.location.origin, stored?.redirect_origin].find(origin => origin && data.origins.includes(origin)) ?? data.origins[0] ?? '' });
  const set = (patch: Partial<typeof form>) => setForm(previous => ({ ...previous, ...patch }));
  const [asking, setAsking] = useState<'save' | 'remove' | null>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  const [tested, setTested] = useState<MicrosoftTestResponse | null>(null);

  const redirectUri = form.redirect_origin ? `${form.redirect_origin}/api/oauth/microsoft/callback` : null;
  const changed = !stored || form.secret !== '' || (['client_id', 'tenant_id', 'audience', 'redirect_origin'] as const).some(field => form[field].trim() !== stored[field])
    || form.secret_expires_on !== (stored.secret_expires_on ?? '');
  const complete = !!form.client_id.trim() && !!form.tenant_id.trim() && !!form.redirect_origin && (!!form.secret || !!stored?.has_secret);
  // Another client ID, or none: the tokens of every connected mailbox stop working.
  const signInAgain = !!stored && data.accounts > 0 && (asking === 'remove' || form.client_id.trim() !== stored.client_id);
  const settled = (title: string) => { setAsking(null); setTested(null); void client.invalidateQueries({ queryKey: microsoftRegistrationQueryOptions.queryKey }); toast({ title }); };
  const refused = (title: string) => (error: Error) => {
    // The number of mailboxes changed meanwhile: the dialog names the new one.
    void client.invalidateQueries({ queryKey: microsoftRegistrationQueryOptions.queryKey });
    toast({ title, description: error.message, variant: 'destructive' });
  };
  const save = useSecretMutation({
    mutationFn: (password: string) => saveMicrosoftRegistration({ client_id: form.client_id.trim(), tenant_id: form.tenant_id.trim(), audience: form.audience, redirect_origin: form.redirect_origin,
      secret: form.secret || undefined, secret_expires_on: form.secret_expires_on || null, current_password: password, ...(signInAgain ? { confirm_accounts: data.accounts } : {}) }),
    onSuccess: () => settled('Microsoft 365 registration saved'),
    onError: refused('Could not save the registration'),
  });
  const remove = useSecretMutation({
    mutationFn: (password: string) => removeMicrosoftRegistration({ current_password: password, ...(data.accounts ? { confirm_accounts: data.accounts } : {}) }),
    onSuccess: () => settled('Microsoft 365 registration removed'),
    onError: refused('Could not remove the registration'),
  });
  const test = useMutation({
    mutationFn: testMicrosoftRegistration,
    onSuccess: setTested,
    onError: (error: Error) => toast({ title: 'Could not run the test', description: error.message, variant: 'destructive' }),
  });
  const days = stored ? secretDaysLeft(stored) : null;
  const warning = registrationWarning(stored);
  const mono = 'w-full font-mono text-xs sm:w-80';

  return (
    <>
      <p className="mb-8 max-w-prose text-sm text-muted-foreground">
        People connect a Microsoft 365 mailbox and its calendar by signing in at Microsoft. For that, UniHub needs an app registration in your organisation's Microsoft Entra admin center.{' '}
        <a href={MICROSOFT_SETUP_GUIDE_URL} target="_blank" rel="noopener noreferrer" className={cn(ROW_LINK, 'text-accent underline underline-offset-2')}>The steps at Microsoft</a>
      </p>

      <SettingsSection title="Redirect address" description="Enter it at Microsoft as the registration's redirect URI, platform “Web”. Microsoft sends people back to exactly this address.">
        {redirectUri ? (
          <SettingsBlock className="space-y-2">
            <div className="flex items-stretch gap-2">
              {/* Whole on a phone too, and selected whole by one press, so it can be copied by hand where the clipboard is refused. */}
              <p aria-label="Address to enter at Microsoft" className="flex min-h-10 min-w-0 flex-1 select-all items-center break-all rounded-md border border-input bg-muted/40 px-3 py-2 font-mono text-xs">{redirectUri}</p>
              <Button type="button" variant="outline" onClick={() => void copyText(redirectUri).then(setCopied)}>
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <p role="status" className="text-sm text-destructive empty:hidden">{copied === false ? 'Could not copy. Select the address and copy it by hand.' : ''}</p>
            {stored && !data.origins.includes(stored.redirect_origin) && <p className="text-sm text-warning">
              The saved address, {stored.redirect_origin}, is no longer one of this server's. Save to use the address above, and change the redirect URI at Microsoft with it. Connected mailboxes are not affected.
            </p>}
          </SettingsBlock>
        ) : (
          <SettingsBlock><p className="text-sm text-warning">
            Microsoft only sends people back to an HTTPS address. Open UniHub over HTTPS at one of its allowed addresses (ALLOWED_ORIGINS) to set this up; until then nothing can be saved.
          </p></SettingsBlock>
        )}
        {data.origins.length > 1 && (
          <SettingsRow label="UniHub's address" htmlFor={`${id}-origin`} description="The address people open UniHub at. Sign-ins run on it.">
            <Select value={form.redirect_origin} onValueChange={redirect_origin => { set({ redirect_origin }); setCopied(null); }}>
              <SelectTrigger id={`${id}-origin`} className={mono}><SelectValue /></SelectTrigger>
              <SelectContent>{data.origins.map(origin => <SelectItem key={origin} value={origin}>{origin}</SelectItem>)}</SelectContent>
            </Select>
          </SettingsRow>
        )}
      </SettingsSection>

      <SettingsSection title="App registration" description="Copied from the registration at Microsoft. Saving asks for your password.">
        <SettingsRow label="Application (client) ID" htmlFor={`${id}-client`}
          description={stored && data.accounts > 0 ? `Another client ID makes the ${mailboxes(data.accounts)} sign in again.` : 'On the registration\'s Overview.'}>
          <Input id={`${id}-client`} className={mono} autoComplete="off" spellCheck={false} value={form.client_id} onChange={event => set({ client_id: event.target.value })} />
        </SettingsRow>
        <SettingsRow label="Directory (tenant) ID" htmlFor={`${id}-tenant`} description="On the registration's Overview.">
          <Input id={`${id}-tenant`} className={mono} autoComplete="off" spellCheck={false} value={form.tenant_id} onChange={event => set({ tenant_id: event.target.value })} />
        </SettingsRow>
        <SettingsRow label="Client secret" htmlFor={`${id}-secret`}
          description={stored?.has_secret ? 'Saved. It is never shown again; leave the field empty to keep it.' : 'The secret\'s Value, not its ID. Microsoft shows it only once.'}>
          <Input id={`${id}-secret`} type="password" className={mono} autoComplete="off" placeholder={stored?.has_secret ? 'Saved' : undefined}
            value={form.secret} onChange={event => set({ secret: event.target.value })} />
        </SettingsRow>
        <SettingsRow label="Secret expires on" htmlFor={`${id}-expires`} description="The date beside the secret at Microsoft. UniHub cannot read it there, and tells administrators 30 and 7 days before.">
          <Input id={`${id}-expires`} type="date" className="w-full sm:w-44" value={form.secret_expires_on} onChange={event => set({ secret_expires_on: event.target.value })} />
        </SettingsRow>
        <SettingsRow label="Who may sign in" htmlFor={`${id}-audience`} description="Must equal “Supported account types” of the registration at Microsoft.">
          <Select value={form.audience} onValueChange={audience => set({ audience: audience as MicrosoftAudience })}>
            <SelectTrigger id={`${id}-audience`} className="w-full sm:w-80"><SelectValue /></SelectTrigger>
            <SelectContent>{AUDIENCES.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
          </Select>
        </SettingsRow>
        <SettingsBlock className="flex justify-end">
          <Button onClick={() => setAsking('save')} disabled={!changed || !complete}>{stored ? 'Save changes…' : 'Save…'}</Button>
        </SettingsBlock>
      </SettingsSection>

      <SettingsSection title="Status">
        <SettingsRow label="Test" description={tested
          ? <span role="status" className={tested.result === 'ok' ? 'text-success' : 'text-destructive'}>{tested.message}</span>
          : !stored ? 'Save the registration first.'
          : 'Asks Microsoft for an app token with the saved client ID, secret and tenant ID. The redirect address is proven by the first sign-in.'}>
          <Button variant="outline" onClick={() => test.mutate()} disabled={!stored || changed || test.isPending}>
            {test.isPending && <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}Test
          </Button>
        </SettingsRow>
        <SettingsRow label="Mailboxes connected" description={stored ? 'Mail accounts that sign in through this registration.' : 'None: nobody can sign in with Microsoft yet.'}>
          <span className="font-mono text-sm tabular-nums">{data.accounts}</span>
        </SettingsRow>
        {stored && <SettingsRow label="Secret's expiry" description={warning
          ? <span className={stored.refused_since || (days ?? 1) <= 7 ? 'text-destructive' : 'text-warning'}>{warning}{stored.refused_since && ` Refused since ${formatDay(stored.refused_since)}.`}</span>
          : days === null ? 'No expiry date entered: UniHub cannot warn before it expires.' : `Expires on ${formatDay(`${stored.secret_expires_on}T00:00`)}.`}>
          {days !== null && days >= 0 && <span className="font-mono text-sm tabular-nums">{days} {days === 1 ? 'day' : 'days'} left</span>}
        </SettingsRow>}
        {stored && <SettingsRow tone="destructive" label="Remove the registration"
          description="Nobody can sign in with Microsoft until one is entered again. Connected mailboxes keep their mail and wait.">
          <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => setAsking('remove')}>Remove…</Button>
        </SettingsRow>}
      </SettingsSection>

      <PasswordConfirmDialog open={asking !== null} onClose={() => setAsking(null)} destructive={asking === 'remove' || signInAgain} pending={save.isPending || remove.isPending}
        title={asking === 'remove' ? 'Remove the Microsoft 365 registration?' : 'Save the Microsoft 365 registration?'}
        description={asking === 'remove' ? 'Nobody can sign in with Microsoft until a registration is entered again. No mail is deleted.'
          : 'People sign in at Microsoft through this registration from now on. The secret is stored encrypted and is not shown again.'}
        actionLabel={asking === 'remove' ? 'Remove registration' : 'Save registration'}
        onConfirm={password => (asking === 'remove' ? remove : save).mutate(password)}>
        {signInAgain && <p role="alert" className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
          {asking === 'remove' ? `The ${mailboxes(data.accounts)} stop syncing and sending until a registration with the same client ID is entered again.`
            : `The client ID changed: the ${mailboxes(data.accounts)} will have to sign in again. Their mail is kept.`}
        </p>}
      </PasswordConfirmDialog>
    </>
  );
}

const AdminMicrosoft = () => {
  const { user } = useAuth();
  const allowed = can(user, 'server.settings');
  const query = useQuery({ ...microsoftRegistrationQueryOptions, enabled: allowed });
  return (
    <PageShell panel={<SettingsPanel active="admin-settings" />} panelLabel="Settings sections" panelId="settings">
      <PageHeader title="Settings" scope="Microsoft 365" />
      <PageBody width="reading">
        {!allowed ? <p className="text-sm text-muted-foreground">Only administrators can see this page.</p>
          : query.isLoading ? <LoadingState label="Loading the Microsoft 365 registration…" />
          : query.error || !query.data ? <ErrorState title="Could not load the Microsoft 365 registration" error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
          // Remounted when the stored registration changes, so the fields follow a save or a removal.
          : <Registration key={query.data.registration?.changed_at ?? 'none'} data={query.data} />}
      </PageBody>
    </PageShell>
  );
};

export default AdminMicrosoft;
