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
  testMicrosoftRegistration, type MicrosoftAudience, type MicrosoftRegistration, type MicrosoftTestResponse,
} from '@/lib/microsoft-api';
import {
  GOOGLE_SETUP_GUIDE_URL, googleRegistrationQueryOptions, googleRegistrationWarning, removeGoogleRegistration, saveGoogleRegistration,
  type GoogleRegistration, type GoogleRegistrationResponse,
} from '@/lib/google-api';
import { SIGN_IN_PROVIDERS, type SignInProvider } from '@/lib/sign-in-api';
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

// Server › Microsoft 365 and Server › Google: the registration people sign in
// through at that provider, one page with each provider's own fields. The
// secret is write-only; saving and removing ask for the administrator's
// password, and a change that makes every connected mailbox sign in again
// names their number first.

// What both providers' registrations hold, and what only Microsoft's has.
type Stored = GoogleRegistration & Partial<Pick<MicrosoftRegistration, 'tenant_id' | 'audience' | 'secret_expires_on'>>;
type Data = Omit<GoogleRegistrationResponse, 'registration'> & { registration: Stored | null };

const PAGES = {
  microsoft: {
    name: 'Microsoft 365', guide: MICROSOFT_SETUP_GUIDE_URL,
    intro: 'People connect a Microsoft 365 mailbox and its calendar by signing in at Microsoft. For that, UniHub needs an app registration in your organisation\'s Microsoft Entra admin center.',
    redirect: 'Enter it at Microsoft as the registration\'s redirect URI, platform “Web”. Microsoft sends people back to exactly this address.',
    noAddress: 'Microsoft only sends people back to an HTTPS address. Open UniHub over HTTPS at one of its allowed addresses (ALLOWED_ORIGINS) to set this up; until then nothing can be saved.',
    section: 'App registration', copiedFrom: 'the registration', clientId: 'Application (client) ID', clientIdHint: 'On the registration\'s Overview.',
    secretHint: 'The secret\'s Value, not its ID. Microsoft shows it only once.',
  },
  google: {
    name: 'Google', guide: GOOGLE_SETUP_GUIDE_URL,
    intro: 'People connect a Gmail or Google Workspace mailbox and its calendars by signing in at Google. For that, UniHub needs an OAuth client of your own at Google.',
    redirect: 'Enter it at Google as an “Authorized redirect URI” of the client, type “Web application”. Google sends people back to exactly this address.',
    noAddress: 'Google only sends people back to an HTTPS address under a domain name, not to an IP address or a name without a dot. Open UniHub at such an address, one of its allowed addresses (ALLOWED_ORIGINS), to set this up; until then nothing can be saved.',
    section: 'OAuth client', copiedFrom: 'the client', clientId: 'Client ID', clientIdHint: 'It ends in .apps.googleusercontent.com.',
    secretHint: 'Google shows it only once, when the client is created.',
  },
} as const;

// The kind of app chosen at Google decides who can connect; UniHub cannot widen or narrow it.
const GOOGLE_KINDS: [kind: string, means: string, avoid?: boolean][] = [
  ['Internal', 'For a Google Workspace organisation. Everyone in it can connect, without a warning from Google.'],
  ['External, in production', 'For private Google accounts. Each person passes Google\'s warning “Google hasn\'t verified this app” once; Google allows 100 people at most.'],
  ['Personal', 'For a server with one person. Only the Google account that created the client can connect.'],
  ['External, in testing', 'Do not use it: Google ends every sign-in after 7 days.', true],
];

const AUDIENCES: [MicrosoftAudience, string][] = [
  ['organisation', 'This organisation only'],
  ['organisations', 'Any organisation'],
  ['any', 'Any organisation and private Microsoft accounts'],
];
const mailboxes = (count: number) => `${count} connected ${count === 1 ? 'mailbox' : 'mailboxes'}`;

function Registration({ provider, data }: { provider: SignInProvider; data: Data }) {
  const { toast } = useToast();
  const client = useQueryClient();
  const id = useId();
  const microsoft = provider === 'microsoft';
  const page = PAGES[provider];
  const { name: at, note } = SIGN_IN_PROVIDERS[provider];
  const stored = data.registration;
  // The fields start from what the server holds and stay the administrator's own until they save.
  const [form, setForm] = useState({ client_id: stored?.client_id ?? '', tenant_id: stored?.tenant_id ?? '', secret: '', secret_expires_on: stored?.secret_expires_on ?? '',
    audience: stored?.audience ?? 'organisation' as MicrosoftAudience,
    redirect_origin: [window.location.origin, stored?.redirect_origin].find(origin => origin && data.origins.includes(origin)) ?? data.origins[0] ?? '' });
  const set = (patch: Partial<typeof form>) => setForm(previous => ({ ...previous, ...patch }));
  const [asking, setAsking] = useState<'save' | 'remove' | null>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  const [tested, setTested] = useState<MicrosoftTestResponse | null>(null);

  const redirectUri = form.redirect_origin ? `${form.redirect_origin}/api/oauth/${provider}/callback` : null;
  const changed = !stored || form.secret !== '' || (microsoft ? ['client_id', 'tenant_id', 'audience', 'redirect_origin'] as const : ['client_id', 'redirect_origin'] as const).some(field => form[field].trim() !== stored[field])
    || form.secret_expires_on !== (stored.secret_expires_on ?? '');
  const complete = !!form.client_id.trim() && (!microsoft || !!form.tenant_id.trim()) && !!form.redirect_origin && (!!form.secret || !!stored?.has_secret);
  // Another client ID, or none: the tokens of every connected mailbox stop working.
  const signInAgain = !!stored && data.accounts > 0 && (asking === 'remove' || form.client_id.trim() !== stored.client_id);
  const settled = (title: string) => { setAsking(null); setTested(null); void client.invalidateQueries({ queryKey: ['admin', provider] }); toast({ title }); };
  const refused = (title: string) => (error: Error) => {
    // The number of mailboxes changed meanwhile: the dialog names the new one.
    void client.invalidateQueries({ queryKey: ['admin', provider] });
    toast({ title, description: error.message, variant: 'destructive' });
  };
  const save = useSecretMutation({
    mutationFn: (password: string) => {
      const input = { client_id: form.client_id.trim(), redirect_origin: form.redirect_origin, secret: form.secret || undefined, current_password: password, ...(signInAgain ? { confirm_accounts: data.accounts } : {}) };
      return microsoft ? saveMicrosoftRegistration({ ...input, tenant_id: form.tenant_id.trim(), audience: form.audience, secret_expires_on: form.secret_expires_on || null }) : saveGoogleRegistration(input);
    },
    onSuccess: () => settled(`${page.name} registration saved`),
    onError: refused('Could not save the registration'),
  });
  const remove = useSecretMutation({
    mutationFn: (password: string) => (microsoft ? removeMicrosoftRegistration : removeGoogleRegistration)({ current_password: password, ...(data.accounts ? { confirm_accounts: data.accounts } : {}) }),
    onSuccess: () => settled(`${page.name} registration removed`),
    onError: refused('Could not remove the registration'),
  });
  const test = useMutation({
    mutationFn: testMicrosoftRegistration,
    onSuccess: setTested,
    onError: (error: Error) => toast({ title: 'Could not run the test', description: error.message, variant: 'destructive' }),
  });
  const days = stored && microsoft ? secretDaysLeft({ secret_expires_on: stored.secret_expires_on ?? null }) : null;
  const warning = microsoft ? registrationWarning(stored as MicrosoftRegistration | null) : googleRegistrationWarning(stored);
  const mono = 'w-full font-mono text-xs sm:w-80';

  return (
    <>
      <p className={cn('max-w-prose text-sm text-muted-foreground', note ? 'mb-2' : 'mb-8')}>
        {page.intro}{' '}
        <a href={page.guide} target="_blank" rel="noopener noreferrer" className={cn(ROW_LINK, 'text-accent underline underline-offset-2')}>The steps at {at}</a>
      </p>
      {note && <p className="mb-8 max-w-prose text-sm text-muted-foreground">{note}</p>}

      {!microsoft && <SettingsSection title="Who can connect"
        description="Every person on this server may connect a Google account. Which accounts Google lets in is decided by the kind of app you choose there when you create the client.">
        {GOOGLE_KINDS.map(([kind, means, avoid]) => <SettingsRow key={kind} label={kind} description={avoid ? <span className="text-warning">{means}</span> : means} />)}
      </SettingsSection>}

      <SettingsSection title="Redirect address" description={page.redirect}>
        {redirectUri ? (
          <SettingsBlock className="space-y-2">
            <div className="flex items-stretch gap-2">
              {/* Whole on a phone too, and selected whole by one press, so it can be copied by hand where the clipboard is refused. */}
              <p aria-label={`Address to enter at ${at}`} className="flex min-h-10 min-w-0 flex-1 select-all items-center break-all rounded-md border border-input bg-muted/40 px-3 py-2 font-mono text-xs">{redirectUri}</p>
              <Button type="button" variant="outline" onClick={() => void copyText(redirectUri).then(setCopied)}>
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <p role="status" className="text-sm text-destructive empty:hidden">{copied === false ? 'Could not copy. Select the address and copy it by hand.' : ''}</p>
            {stored && !data.origins.includes(stored.redirect_origin) && <p className="text-sm text-warning">
              The saved address, {stored.redirect_origin}, is no longer one of this server's. Save to use the address above, and change the redirect URI at {at} with it. Connected mailboxes are not affected.
            </p>}
          </SettingsBlock>
        ) : (
          <SettingsBlock><p className="text-sm text-warning">{page.noAddress}</p></SettingsBlock>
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

      <SettingsSection title={page.section} description={`Copied from ${page.copiedFrom} at ${at}. Saving asks for your password.`}>
        {/* Google's client ID is about 70 characters: under its label it shows whole. */}
        <SettingsRow label={page.clientId} htmlFor={`${id}-client`} stack={!microsoft}
          description={stored && data.accounts > 0 ? `Another client ID makes the ${mailboxes(data.accounts)} sign in again.` : page.clientIdHint}>
          <Input id={`${id}-client`} className={microsoft ? mono : 'w-full font-mono text-xs'} autoComplete="off" spellCheck={false} value={form.client_id} onChange={event => set({ client_id: event.target.value })} />
        </SettingsRow>
        {microsoft && <SettingsRow label="Directory (tenant) ID" htmlFor={`${id}-tenant`} description="On the registration's Overview.">
          <Input id={`${id}-tenant`} className={mono} autoComplete="off" spellCheck={false} value={form.tenant_id} onChange={event => set({ tenant_id: event.target.value })} />
        </SettingsRow>}
        <SettingsRow label="Client secret" htmlFor={`${id}-secret`}
          description={stored?.has_secret ? 'Saved. It is never shown again; leave the field empty to keep it.' : page.secretHint}>
          <Input id={`${id}-secret`} type="password" className={mono} autoComplete="off" placeholder={stored?.has_secret ? 'Saved' : undefined}
            value={form.secret} onChange={event => set({ secret: event.target.value })} />
        </SettingsRow>
        {microsoft && <SettingsRow label="Secret expires on" htmlFor={`${id}-expires`} description="The date beside the secret at Microsoft. UniHub cannot read it there, and tells administrators 30 and 7 days before.">
          <Input id={`${id}-expires`} type="date" className="w-full sm:w-44" value={form.secret_expires_on} onChange={event => set({ secret_expires_on: event.target.value })} />
        </SettingsRow>}
        {microsoft && <SettingsRow label="Who may sign in" htmlFor={`${id}-audience`} description="Must equal “Supported account types” of the registration at Microsoft.">
          <Select value={form.audience} onValueChange={audience => set({ audience: audience as MicrosoftAudience })}>
            <SelectTrigger id={`${id}-audience`} className="w-full sm:w-80"><SelectValue /></SelectTrigger>
            <SelectContent>{AUDIENCES.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
          </Select>
        </SettingsRow>}
        <SettingsBlock className="flex justify-end">
          <Button onClick={() => setAsking('save')} disabled={!changed || !complete}>{stored ? 'Save changes…' : 'Save…'}</Button>
        </SettingsBlock>
      </SettingsSection>

      <SettingsSection title="Status">
        {/* Google has no request that proves a secret without a person: the first sign-in is the test. */}
        {!microsoft && <SettingsRow label="Test" description={stored ? 'Connect your own mailbox to test: Mail, Add mail account, “Gmail (sign in with Google)”.' : 'Save the registration first, then connect your own mailbox to test.'} />}
        {microsoft && <SettingsRow label="Test" description={tested
          ? <span role="status" className={tested.result === 'ok' ? 'text-success' : 'text-destructive'}>{tested.message}</span>
          : !stored ? 'Save the registration first.'
          : 'Asks Microsoft for an app token with the saved client ID, secret and tenant ID. The redirect address is proven by the first sign-in.'}>
          <Button variant="outline" onClick={() => test.mutate()} disabled={!stored || changed || test.isPending}>
            {test.isPending && <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}Test
          </Button>
        </SettingsRow>}
        <SettingsRow label="Mailboxes connected" description={stored ? 'Mail accounts that sign in through this registration.' : `None: nobody can sign in with ${at} yet.`}>
          <span className="font-mono text-sm tabular-nums">{data.accounts}</span>
        </SettingsRow>
        {stored && !microsoft && warning && <SettingsRow label="Client ID and secret"
          description={<span className="text-destructive">{warning} Refused since {formatDay(stored.refused_since!)}.</span>} />}
        {stored && microsoft && <SettingsRow label="Secret's expiry" description={warning
          ? <span className={stored.refused_since || (days ?? 1) <= 7 ? 'text-destructive' : 'text-warning'}>{warning}{stored.refused_since && ` Refused since ${formatDay(stored.refused_since)}.`}</span>
          : days === null ? 'No expiry date entered: UniHub cannot warn before it expires.' : `Expires on ${formatDay(`${stored.secret_expires_on}T00:00`)}.`}>
          {days !== null && days >= 0 && <span className="font-mono text-sm tabular-nums">{days} {days === 1 ? 'day' : 'days'} left</span>}
        </SettingsRow>}
        {stored && <SettingsRow tone="destructive" label="Remove the registration"
          description={`Nobody can sign in with ${at} until one is entered again. Connected mailboxes keep their mail and wait.`}>
          <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => setAsking('remove')}>Remove…</Button>
        </SettingsRow>}
      </SettingsSection>

      <PasswordConfirmDialog open={asking !== null} onClose={() => setAsking(null)} destructive={asking === 'remove' || signInAgain} pending={save.isPending || remove.isPending}
        title={asking === 'remove' ? `Remove the ${page.name} registration?` : `Save the ${page.name} registration?`}
        description={asking === 'remove' ? `Nobody can sign in with ${at} until a registration is entered again. No mail is deleted.`
          : `People sign in at ${at} through this registration from now on. The secret is stored encrypted and is not shown again.`}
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

const AdminProviderRegistration = ({ provider }: { provider: SignInProvider }) => {
  const { user } = useAuth();
  const allowed = can(user, 'server.settings');
  const { name } = PAGES[provider];
  // Each provider's own request: one not set up, refused or down never shows on the other's page.
  const microsoft = useQuery({ ...microsoftRegistrationQueryOptions, enabled: allowed && provider === 'microsoft' });
  const google = useQuery({ ...googleRegistrationQueryOptions, enabled: allowed && provider === 'google' });
  const query = provider === 'microsoft' ? microsoft : google;
  return (
    <PageShell panel={<SettingsPanel active="admin-settings" />} panelLabel="Settings sections" panelId="settings">
      <PageHeader title="Settings" scope={name} />
      <PageBody width="reading">
        {!allowed ? <p className="text-sm text-muted-foreground">Only administrators can see this page.</p>
          : query.isLoading ? <LoadingState label={`Loading the ${name} registration…`} />
          : query.error || !query.data ? <ErrorState title={`Could not load the ${name} registration`} error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
          // Remounted when the provider or the stored registration changes, so the fields follow a save or a removal.
          : <Registration key={`${provider}-${query.data.registration?.changed_at ?? 'none'}`} provider={provider} data={query.data} />}
      </PageBody>
    </PageShell>
  );
};

export default AdminProviderRegistration;
