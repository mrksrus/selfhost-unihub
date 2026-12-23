import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { RESET_INVALID, checkPasswordReset, completePasswordReset } from '@/lib/auth-api';
import { hasCode } from '@/lib/api-error';
import { useLinkToken } from '@/hooks/use-link-token';
import { UniHubMark } from '@/components/app-lock/UniHubMark';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LoadingState } from '@/components/ui/page-states';
import { t } from '@/i18n';
import { rich } from '@/i18n/rich';

// /reset-password#<token>: the link of a "Forgot password?" mail. Public and
// alone on the page, like a setup link's. Setting the password signs nobody
// in and ends every session of the person: they sign in afterwards, with
// their second factor. The server answers one "invalid" for a link that is
// unknown, used, replaced, expired or no longer allowed.

// A full load, not a route change: a session this browser still showed has just ended.
const toSignIn = (label: string, outline = false) => <Button asChild variant={outline ? 'outline' : 'default'} className="w-full"><a href="/auth">{label}</a></Button>;

const ResetPassword = () => {
  const token = useLinkToken();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [state, setState] = useState<'open' | 'used' | 'done'>('open');

  const check = useQuery({ queryKey: ['password-reset', token], queryFn: () => checkPasswordReset(token!), enabled: !!token, retry: false, staleTime: Infinity, gcTime: 0 });
  const invalid = !token || state === 'used' || hasCode(check.error, RESET_INVALID);

  const submit = async () => {
    if (!token || busy) return;
    if (password !== again) { setError(t('The two passwords do not match.')); return; }
    setBusy(true);
    setError('');
    try {
      await completePasswordReset(token, password);
      setState('done');
    } catch (failure) {
      if (hasCode(failure, RESET_INVALID)) setState('used');
      else setError(failure instanceof Error ? failure.message : t('The password could not be changed.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-dvh flex-col overflow-y-auto bg-background px-6 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] pt-[max(1.5rem,env(safe-area-inset-top,0px))]">
      <div className="m-auto flex w-full max-w-sm flex-col gap-6 py-8">
        <UniHubMark />
        {state === 'done' ? (
          <>
            <div className="space-y-2" role="status">
              <h1 className="text-xl font-semibold tracking-tight">{t('Password changed')}</h1>
              <p className="text-sm text-muted-foreground">{t('Sign in with your new password. Every device that was signed in has been signed out.')}</p>
            </div>
            {toSignIn(t('Sign in'))}
          </>
        ) : invalid ? (
          <>
            <div className="space-y-2">
              <h1 className="text-xl font-semibold tracking-tight">{t('This reset link does not work')}</h1>
              <p className="text-sm text-muted-foreground">{t('It was used already, replaced by a newer one, or has expired. Ask for a new one with “Forgot password?” on the sign-in page.')}</p>
            </div>
            {toSignIn(t('Go to sign in'), true)}
          </>
        ) : check.isLoading ? <LoadingState label={t('Checking the link…')} className="items-start py-0 text-left" />
        : check.error || !check.data ? (
          <>
            <div className="space-y-2">
              <h1 className="text-xl font-semibold tracking-tight">{t('Could not check the link')}</h1>
              <p role="alert" className="text-sm text-muted-foreground">{check.error?.message ?? t('The server gave no answer.')} {t('The link itself is not used up.')}</p>
            </div>
            <Button variant="outline" className="w-full" disabled={check.isFetching} onClick={() => void check.refetch()}>{check.isFetching ? t('Trying…') : t('Try again')}</Button>
          </>
        ) : (
          <>
            <div className="space-y-2">
              <h1 className="text-xl font-semibold tracking-tight">{t('Choose a new password')}</h1>
              <p className="text-sm text-muted-foreground">{rich('For the UniHub account <b>{email}</b>. Afterwards you sign in with it; every device that is signed in now is signed out.', { b: text => <span className="font-medium text-foreground [overflow-wrap:anywhere]">{text}</span> }, { email: check.data.email })}</p>
            </div>
            <form className="space-y-4" onSubmit={event => { event.preventDefault(); void submit(); }}>
              <div className="space-y-2">
                <Label htmlFor="reset-password">{t('New password')}</Label>
                <Input id="reset-password" type="password" autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} aria-describedby="reset-password-hint" />
                <p id="reset-password-hint" className="text-xs text-muted-foreground">{t('At least {minimum} characters.', { minimum: check.data.minimum })}</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="reset-password-again">{t('New password again')}</Label>
                <Input id="reset-password-again" type="password" autoComplete="new-password" value={again} onChange={event => setAgain(event.target.value)} />
              </div>
              <p role="alert" className="text-sm text-destructive empty:hidden">{error}</p>
              <Button type="submit" className="w-full" disabled={busy || !password || !again}>
                {busy && <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />}{t('Change password')}
              </Button>
            </form>
            <p className="text-xs text-muted-foreground">{t('The link works once, for 60 minutes after you asked for it.')}</p>
          </>
        )}
      </div>
    </main>
  );
};

export default ResetPassword;
