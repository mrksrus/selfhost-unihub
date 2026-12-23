import { useEffect, useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { usePolicies } from '@/hooks/use-policies';
import { ApiError, hasCode } from '@/lib/api-error';
import {
  AI_LEVELS, AI_LEVEL_NAMES, AI_MODULES, AI_MODULE_NAMES, approveAuthorizeRequest, authorizeQueryKey, connectReturnState, fetchAuthorizeRequest,
  type AiKind, type AiLevel, type AiLevels, type AiModule, type AuthorizeAnswer,
} from '@/lib/ai-access-api';
import { useSessionScope } from '@/lib/session-scope';
import { UniHubMark } from '@/components/app-lock/UniHubMark';
import { settingsHref } from '@/components/settings/settings-sections';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Chip, ChipGroup } from '@/components/ui/chips';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ErrorState, LoadingState, StartingScreen } from '@/components/ui/page-states';
import { PolicyNote } from '@/components/ui/policy-note';
import { RadioRow } from '@/components/ui/radio';

// /ai/connect?<the AI client's request>: where an AI client sends the person
// to allow it in (AI access over MCP). It stands alone, outside the app's
// shell: who asks, what it may reach within the administrator's limits, for
// how long, then the person's password and second factor. Someone not signed
// in signs in first and comes back with the request (ai-access-api.ts); the
// request stays in the address, and the server checks it again with the
// answer. The server's refusal is shown as it is, without the form.

const rank = (level: AiLevel) => AI_LEVELS.indexOf(level);
const REFUSED: Record<string, string> = {
  AI_ACCESS_OFF: 'AI access is not available',
  AI_TWO_FACTOR_REQUIRED: 'Two-factor authentication comes first',
  AI_CONNECTION_LIMIT: 'You have no free AI connection',
};
const CHIPS = 'mx-0 flex-wrap overflow-visible px-0';

function Refused({ error }: { error: ApiError }) {
  return (
    <>
      <div className="space-y-2">
        <h1 className="text-xl font-semibold tracking-tight">{REFUSED[error.code ?? ''] ?? 'This request does not work'}</h1>
        <p role="alert" className="text-sm text-muted-foreground">{error.message}</p>
      </div>
      {error.code === 'AI_TWO_FACTOR_REQUIRED' && <Button asChild className="w-full"><Link to={settingsHref('security')}>Open Security and devices</Link></Button>}
      {error.code === 'AI_CONNECTION_LIMIT' && <Button asChild className="w-full"><Link to={settingsHref('ai-access')}>Open AI access</Link></Button>}
      <Button variant="outline" asChild className="w-full"><Link to="/">Open UniHub</Link></Button>
    </>
  );
}

function ConnectForm({ request, search }: { request: AuthorizeAnswer; search: string }) {
  const { user, signOut } = useAuth();
  const { policies } = usePolicies();
  const scope = useSessionScope();
  const id = useId();
  const [kind, setKind] = useState<AiKind | null>(null);
  const [chosen, setChosen] = useState<AiLevels>({});
  const [days, setDays] = useState(request.default_days);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState('');

  const { client, ceilings } = request;
  const nothingOwn = AI_MODULES.every(module => ceilings[module] === 'off');
  const shownKind: AiKind = request.admin_available ? kind ?? (nothingOwn ? 'admin' : 'personal') : 'personal';
  // Read where it is allowed, until the person chooses: changing data is their decision.
  const levelOf = (module: AiModule): AiLevel => {
    const level = chosen[module] ?? 'read';
    return rank(level) > rank(ceilings[module]) ? ceilings[module] : level;
  };
  const levels = Object.fromEntries(AI_MODULES.map(module => [module, levelOf(module)])) as Record<AiModule, AiLevel>;
  const nothingChosen = shownKind === 'personal' && AI_MODULES.every(module => levels[module] === 'off');
  // The administrator's sentence for a lowered module; a limit without one (the overall level, a module switched off) is said once.
  const lockOf = (module: AiModule) => (ceilings[module] === 'read_write' ? undefined : policies[`ai.${module}`].reason ?? undefined);
  const unexplained = AI_MODULES.some(module => ceilings[module] !== 'read_write' && !lockOf(module));
  const account = user?.full_name ? `${user.full_name} (${user.email})` : user?.email;

  const submit = async () => {
    if (busy || !understood || nothingChosen || !password || !code.trim()) return;
    setBusy(true);
    setError('');
    try {
      const redirect = await approveAuthorizeRequest(search, { kind: shownKind, levels: shownKind === 'personal' ? levels : {}, days, password, code: code.trim() });
      // An answer for a session that ended meanwhile goes nowhere.
      if (scope.ended) return;
      setLeaving(true);
      window.location.assign(redirect);
    } catch (refusal) {
      // A code works once; the password is asked again only when it was the one refused.
      setCode('');
      if (hasCode(refusal, 'PASSWORD_INCORRECT')) setPassword('');
      setError(refusal instanceof Error ? refusal.message : 'Could not connect. Try again.');
    } finally {
      setBusy(false);
    }
  };

  if (leaving) return <LoadingState label={`Returning to ${client.name}…`} className="items-start py-0 text-left" />;

  return (
    <form className="flex flex-col gap-6" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <div className="space-y-2">
        <h1 className="text-xl font-semibold tracking-tight">Connect an AI app</h1>
        <p className="text-sm text-muted-foreground">
          You are signed in as <span className="font-medium text-foreground [overflow-wrap:anywhere]">{account}</span>.{' '}
          <button type="button" className="rounded-sm underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:inline-block touch:py-3 touch:-my-3"
            onClick={() => void signOut()} disabled={busy}>Use a different account</button>
        </p>
      </div>

      <section aria-label="What connecting means" className="space-y-2 rounded-row bg-warning/10 p-4 text-sm">
        <p className="text-[15px] font-medium leading-snug [overflow-wrap:anywhere]">
          {shownKind === 'admin'
            ? `An application that calls itself ${client.name} (${client.redirect_host}) can access the administration tools and act on your behalf.`
            : `An application that calls itself ${client.name} (${client.redirect_host}) can access what you allow below and act on your behalf.`}
        </p>
        <p className="text-muted-foreground">Changes it makes are in your Activity log. Your administrator can see and revoke this connection. Malicious content may cause unintended actions. Review permissions and revoke access when no longer needed.</p>
      </section>

      {request.admin_available && (
        <fieldset className="rounded-card bg-card p-1.5">
          <legend className="sr-only">What it connects to</legend>
          <RadioRow id={`${id}-personal`} name={`${id}-kind`} checked={shownKind === 'personal'} disabled={nothingOwn} onChange={() => setKind('personal')}
            label="Your own data" description="Your mail, contacts, Calendar and ToDo and recordings, at the levels you choose below." />
          <RadioRow id={`${id}-admin`} name={`${id}-kind`} checked={shownKind === 'admin'} onChange={() => setKind('admin')}
            label="Administration" description="People, groups, devices, security events and logs of this server. It cannot reach anyone's mail, contacts, calendars or recordings." />
        </fieldset>
      )}

      {shownKind === 'personal' && (
        <section aria-labelledby={`${id}-levels`} className="space-y-2.5">
          <div>
            <h2 id={`${id}-levels`} className="text-base font-semibold">What it may do</h2>
            {unexplained && <PolicyNote reason="Greyed levels are not available for your account." />}
          </div>
          <div className="rounded-card bg-card p-1.5">
            {AI_MODULES.map(module => (
              <div key={module} className="min-h-[52px] px-3.5 py-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                  <p className="text-sm font-medium">{AI_MODULE_NAMES[module]}</p>
                  <ChipGroup label={AI_MODULE_NAMES[module]} className={`${CHIPS} shrink-0`}>
                    {AI_LEVELS.map(level => (
                      <Chip key={level} selected={levels[module] === level} disabled={rank(level) > rank(ceilings[module])}
                        onSelect={() => setChosen(current => ({ ...current, [module]: level }))}>{AI_LEVEL_NAMES[level]}</Chip>
                    ))}
                  </ChipGroup>
                </div>
                {lockOf(module) && <PolicyNote reason={lockOf(module)!} className="mt-2" />}
              </div>
            ))}
          </div>
          {nothingChosen && <p className="text-sm text-muted-foreground">Choose at least one module to connect.</p>}
        </section>
      )}

      <section aria-labelledby={`${id}-days`} className="space-y-2.5">
        <div>
          <h2 id={`${id}-days`} className="text-base font-semibold">How long</h2>
          <p className="mt-1 text-sm text-muted-foreground">The connection ends by itself after this time. You can revoke it earlier under Settings › AI access.</p>
        </div>
        <ChipGroup label="How long" className={CHIPS}>
          {request.lifetimes.map(option => <Chip key={option} selected={days === option} onSelect={() => setDays(option)}>{`${option} days`}</Chip>)}
        </ChipGroup>
      </section>

      <section aria-labelledby={`${id}-you`} className="space-y-4">
        <h2 id={`${id}-you`} className="text-base font-semibold">Confirm it is you</h2>
        <div className="space-y-2">
          <Label htmlFor={`${id}-password`}>Password</Label>
          <Input id={`${id}-password`} type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${id}-code`}>Authentication code</Label>
          <Input id={`${id}-code`} inputMode="numeric" autoComplete="one-time-code" value={code} onChange={event => setCode(event.target.value)} aria-describedby={`${id}-code-hint`} />
          <p id={`${id}-code-hint`} className="text-xs text-muted-foreground">From your authenticator app. A code works once: if you just signed in with one, wait for the next.</p>
        </div>
        <div className="flex items-start gap-3 py-1">
          <Checkbox id={`${id}-understood`} className="mt-0.5" checked={understood} onCheckedChange={checked => setUnderstood(checked === true)} />
          <label htmlFor={`${id}-understood`} className="text-sm">I understand.</label>
        </div>
      </section>

      <p role="alert" className="text-sm text-destructive empty:hidden">{error}</p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" disabled={busy} onClick={() => window.location.assign(request.deny_url)}>Cancel</Button>
        <Button type="submit" disabled={busy || !understood || nothingChosen || !password || !code.trim()}>
          {busy && <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />}Connect
        </Button>
      </div>
    </form>
  );
}

const AiConnect = () => {
  const { user, loading, serverUnavailable, retrySession } = useAuth();
  const { search } = useLocation();
  const navigate = useNavigate();
  const signedOut = !loading && !user && !serverUnavailable;
  useEffect(() => { if (signedOut) navigate('/auth', { replace: true, state: connectReturnState(search) }); }, [signedOut, navigate, search]);

  // Asked once: a refusal is a security entry, and the answer is checked again with the person's choices.
  const request = useQuery({ queryKey: authorizeQueryKey(search), queryFn: ({ signal }) => fetchAuthorizeRequest(search, signal), enabled: !!user,
    retry: false, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false });

  if (!user && !serverUnavailable) return <StartingScreen />;
  const refused = request.error instanceof ApiError && request.error.code?.startsWith('AI_') ? request.error : null;
  return (
    <main className="flex min-h-dvh flex-col overflow-y-auto bg-background px-6 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] pt-[max(1.5rem,env(safe-area-inset-top,0px))]">
      <div className="m-auto flex w-full max-w-lg flex-col gap-6 py-8">
        <UniHubMark />
        {!user ? <ErrorState title="UniHub's server is not answering" error="It may be restarting or busy. Your request is kept." onRetry={() => void retrySession()} retrying={loading} />
          : refused ? <Refused error={refused} />
          : request.data ? <ConnectForm request={request.data} search={search} />
          : request.error ? <ErrorState title="Could not check the request" error={request.error} onRetry={() => void request.refetch()} retrying={request.isFetching} />
          : <LoadingState label="Checking the request…" className="items-start py-0 text-left" />}
      </div>
    </main>
  );
};

export default AiConnect;
