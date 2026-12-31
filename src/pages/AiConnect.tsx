import { useEffect, useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { ApiError, hasCode } from '@/lib/api-error';
import {
  AI_MODULES, aiRank, approveAuthorizeRequest, authorizeQueryKey, connectReturnState, fetchAuthorizeRequest,
  type AiKind, type AiLevel, type AiLevels, type AiModule, type AuthorizeAnswer,
} from '@/lib/ai-access-api';
import { useSessionScope } from '@/lib/session-scope';
import { UniHubMark } from '@/components/app-lock/UniHubMark';
import { AiIdentityFields, AiLevelsChoice } from '@/components/settings/AiLevelsChoice';
import { settingsHref } from '@/components/settings/settings-sections';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Chip, ChipGroup } from '@/components/ui/chips';
import { ErrorState, LoadingState, StartingScreen } from '@/components/ui/page-states';
import { RadioRow } from '@/components/ui/radio';
import { t, tn } from '@/i18n';
import { isolated, rich } from '@/i18n/rich';

// /ai/connect?<the AI client's request>: where an AI client sends the person
// to allow it in (AI access over MCP). It stands alone, outside the app's
// shell: who asks, what it may reach within the administrator's limits, for
// how long, then the person's password and second factor. Someone not signed
// in signs in first and comes back with the request (ai-access-api.ts); the
// request stays in the address, and the server checks it again with the
// answer. The server's refusal is shown as it is, without the form.

const REFUSED: Record<string, string> = {
  AI_ACCESS_OFF: t('AI access is not available'),
  AI_TWO_FACTOR_REQUIRED: t('Two-factor authentication comes first'),
  AI_CONNECTION_LIMIT: t('You have no free AI connection'),
};
const CHIPS = 'mx-0 flex-wrap overflow-visible px-0';

function Refused({ error }: { error: ApiError }) {
  // Where the app learns of the refusal. Any app can register an address, so only the person's own press goes there.
  const back = error.details as { return_url?: string; redirect_host?: string } | undefined;
  return (
    <>
      <div className="space-y-2">
        <h1 className="text-xl font-semibold tracking-tight">{REFUSED[error.code ?? ''] ?? t('This request does not work')}</h1>
        <p role="alert" className="text-sm text-muted-foreground">{error.message}</p>
      </div>
      {error.code === 'AI_TWO_FACTOR_REQUIRED' && <Button asChild className="w-full"><Link to={settingsHref('security')}>{t('Open Security and devices')}</Link></Button>}
      {error.code === 'AI_CONNECTION_LIMIT' && <Button asChild className="w-full"><Link to={settingsHref('ai-access')}>{t('Open AI access')}</Link></Button>}
      {back?.return_url && (
        <Button variant="outline" className="h-auto min-h-10 w-full whitespace-normal touch:h-auto touch:min-h-11 [overflow-wrap:anywhere]" onClick={() => window.location.assign(back.return_url!)}>
          {t('Back to the AI app at {host}', { host: back.redirect_host ?? '' })}
        </Button>
      )}
      <Button variant="outline" asChild className="w-full"><Link to="/">{t('Open UniHub')}</Link></Button>
    </>
  );
}

function ConnectForm({ request, search }: { request: AuthorizeAnswer; search: string }) {
  const { user, signOut } = useAuth();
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
    return aiRank(level) > aiRank(ceilings[module]) ? ceilings[module] : level;
  };
  const levels = Object.fromEntries(AI_MODULES.map(module => [module, levelOf(module)])) as Record<AiModule, AiLevel>;
  const nothingChosen = shownKind === 'personal' && AI_MODULES.every(module => levels[module] === 'off');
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
      setError(refusal instanceof Error ? refusal.message : t('Could not connect. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  if (leaving) return <LoadingState label={rich('Returning to <name>{name}</name>…', ...isolated(client.name))} className="items-start py-0 text-left" />;

  return (
    <form className="flex flex-col gap-6" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <div className="space-y-2">
        <h1 className="text-xl font-semibold tracking-tight">{t('Connect an AI app')}</h1>
        <p className="text-sm text-muted-foreground">
          {rich('You are signed in as <b>{account}</b>.', { b: text => <span className="font-medium text-foreground [overflow-wrap:anywhere]">{text}</span> }, { account: account ?? '' })}{' '}
          <button type="button" className="rounded-sm underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:inline-block touch:py-3 touch:-my-3"
            onClick={() => void signOut()} disabled={busy}>{t('Use a different account')}</button>
        </p>
      </div>

      <section aria-label={t('What connecting means')} className="space-y-2 rounded-row bg-warning/10 p-4 text-sm">
        <p className="text-[15px] font-medium leading-snug [overflow-wrap:anywhere]">
          {shownKind === 'admin'
            ? rich('This app calls itself <name>{name}</name>. If you connect it, it can use your administration tools and act for you.', ...isolated(client.name))
            : rich('This app calls itself <name>{name}</name>. If you connect it, it can use the data you allow below and act for you.', ...isolated(client.name))}
        </p>
        <p>
          <span className="text-muted-foreground">{t('It returns you to this address:')}</span>
          <strong className="block text-[15px] font-medium [overflow-wrap:anywhere]">{client.redirect_host}</strong>
        </p>
        <p className="text-muted-foreground">{t('Check the address and permissions before you connect. Hidden instructions can trick the app into doing things you did not ask for. Your Activity log shows what it changed. Your administrator can see and revoke this connection. Revoke it in Settings › AI access when you no longer need it.')}</p>
      </section>

      {request.admin_available && (
        <fieldset className="rounded-card bg-card p-1.5">
          <legend className="sr-only">{t('What it connects to')}</legend>
          <RadioRow id={`${id}-personal`} name={`${id}-kind`} checked={shownKind === 'personal'} disabled={nothingOwn} onChange={() => setKind('personal')}
            label={t('Your own data')} description={t('Your mail, contacts, Calendar and ToDo and recordings, at the levels you choose below.')} />
          <RadioRow id={`${id}-admin`} name={`${id}-kind`} checked={shownKind === 'admin'} onChange={() => setKind('admin')}
            label={t('Administration')} description={t('People, groups, devices, security events and logs of this server. It cannot reach anyone\'s mail, contacts, calendars or recordings.')} />
        </fieldset>
      )}

      {shownKind === 'personal' && (
        <AiLevelsChoice ceilings={ceilings} levels={levels} onChoose={(module, level) => setChosen(current => ({ ...current, [module]: level }))}>
          {nothingChosen && <p className="text-sm text-muted-foreground">{t('Choose at least one module to connect.')}</p>}
        </AiLevelsChoice>
      )}

      <section aria-labelledby={`${id}-days`} className="space-y-2.5">
        <div>
          <h2 id={`${id}-days`} className="text-base font-semibold">{t('How long')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('The connection ends by itself after this time. You can revoke it earlier under Settings › AI access.')}</p>
        </div>
        <ChipGroup label={t('How long')} className={CHIPS}>
          {request.lifetimes.map(option => <Chip key={option} selected={days === option} onSelect={() => setDays(option)}>{tn('{count} day', '{count} days', option)}</Chip>)}
        </ChipGroup>
      </section>

      <section aria-labelledby={`${id}-you`} className="space-y-4">
        <h2 id={`${id}-you`} className="text-base font-semibold">{t('Confirm it is you')}</h2>
        <AiIdentityFields password={password} onPassword={setPassword} code={code} onCode={setCode} />
        <div className="flex items-start gap-3 py-1">
          <Checkbox id={`${id}-understood`} className="mt-0.5" checked={understood} onCheckedChange={checked => setUnderstood(checked === true)} />
          <label htmlFor={`${id}-understood`} className="text-sm">{t('I understand.')}</label>
        </div>
      </section>

      <p role="alert" className="text-sm text-destructive empty:hidden">{error}</p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" disabled={busy} onClick={() => window.location.assign(request.deny_url)}>{t('Cancel')}</Button>
        <Button type="submit" disabled={busy || !understood || nothingChosen || !password || !code.trim()}>
          {busy && <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />}{t('Connect')}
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
        {!user ? <ErrorState title={t('UniHub\'s server is not answering')} error={t('It may be restarting or busy. Your request is kept.')} onRetry={() => void retrySession()} retrying={loading} />
          : refused ? <Refused error={refused} />
          : request.data ? <ConnectForm request={request.data} search={search} />
          : request.isLoadingError ? <ErrorState title={t('Could not check the request')} error={request.error} onRetry={() => void request.refetch()} retrying={request.isFetching} />
          : <LoadingState label={t('Checking the request…')} className="items-start py-0 text-left" />}
      </div>
    </main>
  );
};

export default AiConnect;
