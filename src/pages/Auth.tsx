import { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/useAuth';
import { RECOVERY_NOTICE_KEY } from '@/contexts/AuthContext';
import { PASSWORD_CHANGED_KEY } from '@/lib/sign-out';
import { fetchPublicSignupMode, requestPasswordReset } from '@/lib/auth-api';
import { connectReturnPath } from '@/lib/ai-access-api';
import type { SignupMode } from '@/lib/admin-api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useToast } from '@/hooks/use-toast';
import { CircleHelp, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { z } from 'zod';
import { t, tn } from '@/i18n';
import { hasCode } from '@/lib/api-error';

const emailSchema = z.email(t('Please enter a valid email address'));
const passwordSchema = z.string().min(12, t('Password must be at least 12 characters'));

/** "Forgot password?": one field. The answer is the same for every address, so it tells nobody who has an account here. */
function ForgotPassword({ address: initial, onBack }: { address: string; onBack: () => void }) {
  const { toast } = useToast();
  const [address, setAddress] = useState(initial);
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    setState('sending');
    try {
      await requestPasswordReset(address.trim());
      setState('sent');
    } catch (error) {
      setState('idle');
      toast({ title: t('Could not ask for a reset link'), description: error instanceof Error ? error.message : undefined, variant: 'destructive' });
    }
  };
  if (state === 'sent') {
    return (
      <div className="space-y-4">
        <p role="status" className="text-sm">{t('If this address has an account here, a mail with a link is on its way. It works for 60 minutes.')}</p>
        <Button type="button" variant="outline" className="w-full" autoFocus onClick={onBack}>{t('Back to sign in')}</Button>
      </div>
    );
  }
  return (
    <form onSubmit={send} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="forgot-email">{t('Email')}</Label>
        <Input id="forgot-email" type="email" autoComplete="username" autoFocus value={address} onChange={(e) => setAddress(e.target.value)} aria-describedby="forgot-email-hint" required />
        <p id="forgot-email-hint" className="text-xs text-muted-foreground">{t('The address you sign in with. UniHub mails it a link to choose a new password.')}</p>
      </div>
      <Button type="submit" className="w-full" disabled={state === 'sending'}>
        {state === 'sending' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t('Send reset link')}
      </Button>
      <Button type="button" variant="ghost" className="w-full" onClick={onBack}>{t('Back to sign in')}</Button>
    </form>
  );
}

const Auth = () => {
  const { user, signIn, signUp, verifyTwoFactorLogin, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  // An AI client's Connect request that sent the person here to sign in first: they go back to it, with its query.
  const { state: cameFrom } = useLocation();
  // Only the composer an email link opened or a waiting share (AppLayout) comes back after signing in.
  const asked = (cameFrom as { next?: unknown } | null)?.next;
  const next = typeof asked === 'string' && (asked.startsWith('/mail?action=compose') || asked === '/share') ? asked : null;
  const { toast } = useToast();
  
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [twoFactorChallengeToken, setTwoFactorChallengeToken] = useState<string | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [signupMode, setSignupMode] = useState<SignupMode>('disabled');
  // The rules that limit a new person on this server, told before they create the account.
  const [dataRules, setDataRules] = useState<string[]>([]);
  // The revision of the rules shown: sent with the sign-up, so the account confirms those and no later ones.
  const [rulesRevision, setRulesRevision] = useState<number | null>(null);
  // Offered only where the server mails reset links; open while the person asks for one.
  const [resetOffered, setResetOffered] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [returned, setReturned] = useState(false);

  // A password change ended here: said until the next sign-in, also after the sign-out reloaded the page.
  const [passwordChanged] = useState(() => { try { return sessionStorage.getItem(PASSWORD_CHANGED_KEY) !== null; } catch { return false; } });

  // Said once: at the sign-in, or after it reloaded the page into the person's language.
  useEffect(() => {
    if (!user) return;
    try { sessionStorage.removeItem(PASSWORD_CHANGED_KEY); } catch { /* storage off */ }
    let left: string | null = null;
    try { left = sessionStorage.getItem(RECOVERY_NOTICE_KEY); sessionStorage.removeItem(RECOVERY_NOTICE_KEY); } catch { /* storage off */ }
    if (left === null) return;
    toast({ title: t('Recovery code used'), description: tn('{count} recovery code remains. Generate new ones from Settings soon.', '{count} recovery codes remain. Generate new ones from Settings soon.', Number(left)) });
  }, [user, toast]);

  useEffect(() => {
    if (user) {
      const connect = connectReturnPath(cameFrom);
      navigate(connect ?? next ?? '/', { replace: !!connect });
    }
  }, [user, navigate, cameFrom, next]);

  useEffect(() => {
    let cancelled = false;
    void fetchPublicSignupMode().then(({ mode, dataRules: rules, rulesRevision: revision, passwordReset }) => {
      if (cancelled) return;
      setSignupMode(mode);
      setDataRules(rules);
      setRulesRevision(revision);
      setResetOffered(passwordReset);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const validateForm = () => {
    const newErrors: { email?: string; password?: string } = {};
    
    const emailResult = emailSchema.safeParse(email);
    if (!emailResult.success) {
      newErrors.email = emailResult.error.issues[0].message;
    }
    
    const passwordResult = passwordSchema.safeParse(password);
    if (!passwordResult.success) {
      newErrors.password = passwordResult.error.issues[0].message;
    }
    
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;
    
    setLoading(true);
    const { error, requires2fa, challengeToken } = await signIn(email, password);
    setLoading(false);
    
    if (error) {
      toast({
        title: t('Sign in failed'),
        description: hasCode(error, 'INVALID_CREDENTIALS')
          ? t('Invalid email or password. Please try again.')
          : error.message,
        variant: 'destructive',
      });
    } else if (requires2fa && challengeToken) {
      setTwoFactorChallengeToken(challengeToken);
      setTwoFactorCode('');
    }
  };

  const handleTwoFactorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFactorChallengeToken) return;

    setLoading(true);
    const { error } = await verifyTwoFactorLogin(twoFactorChallengeToken, twoFactorCode);
    setLoading(false);

    if (error) {
      toast({
        title: t('Verification failed'),
        description: error.message,
        variant: 'destructive',
      });
      return;
    }

  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (signupMode === 'disabled') {
      toast({
        title: t('Signups are disabled'),
        description: t('Contact an administrator if you need an account.'),
        variant: 'destructive',
      });
      return;
    }
    if (!validateForm()) return;
    
    setLoading(true);
    const { error, requiresApproval } = await signUp(email, password, fullName, rulesRevision);
    setLoading(false);
    
    if (error) {
      // The server answers in the person's language: its code says which refusal it is.
      const closed = hasCode(error, 'SIGNUPS_DISABLED');
      const message = hasCode(error, 'USER_EXISTS') ? t('This email is already registered. Please sign in instead.')
        : closed ? t('Signups are currently disabled. Contact an administrator if you need an account.') : error.message;
      toast({
        title: closed ? t('Signups are disabled') : t('Sign up failed'),
        description: message,
        variant: 'destructive',
      });
    } else if (requiresApproval) {
      toast({
        title: t('Account created'),
        description: t('Your account is pending admin approval. You will be able to sign in once an administrator activates your account.'),
        duration: 8000,
      });
      // Clear form
      setEmail('');
      setPassword('');
      setFullName('');
    } else {
      toast({
        title: t('Account created'),
        description: t('You\'re signed in. Welcome!'),
      });
    }
  };

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-accent" />
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background p-6">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-3">
          <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center rounded-lg bg-accent text-lg font-semibold text-accent-foreground">{t('U')}</span>
          <h1 className="text-2xl font-semibold tracking-tight">{t('UniHub')}</h1>
        </div>
          <Card>
            <CardContent className="pt-6">
              <Tabs defaultValue="signin" className="w-full">
                <TabsList className="grid w-full grid-cols-2 mb-6">
                  <TabsTrigger value="signin">{t('Sign in')}</TabsTrigger>
                  <TabsTrigger value="signup">{t('Create account')}</TabsTrigger>
                </TabsList>
                
                <TabsContent value="signin">
                  {passwordChanged && <p role="status" className="mb-4 rounded-row bg-muted p-3 text-sm text-muted-foreground">
                    <span className="block font-medium text-foreground">{t('Password changed')}</span>
                    {t('All devices were signed out. Sign in again with your new password.')}
                  </p>}
                  {twoFactorChallengeToken ? (
                    <form onSubmit={handleTwoFactorSubmit} className="space-y-4">
                      <div className="space-y-2">
                        <Label htmlFor="signin-2fa">{t('Authentication code')}</Label>
                        <Input
                          id="signin-2fa"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          placeholder={t('123456 or recovery code')}
                          value={twoFactorCode}
                          onChange={(e) => setTwoFactorCode(e.target.value)}
                          required
                        />
                        <p className="text-xs text-muted-foreground">
                          {t('Enter the 6-digit code from your authenticator app, or one unused recovery code.')}
                        </p>
                      </div>
                      <Button type="submit" className="w-full" disabled={loading}>
                        {loading ? (
                          <>
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            {t('Verifying...')}
                          </>
                        ) : (
                          t('Verify and sign in')
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        className="w-full"
                        onClick={() => {
                          setTwoFactorChallengeToken(null);
                          setTwoFactorCode('');
                        }}
                      >
                        {t('Use a different account')}
                      </Button>
                    </form>
                  ) : forgot ? <ForgotPassword address={email} onBack={() => { setForgot(false); setReturned(true); }} /> : (
                    <form onSubmit={handleSignIn} className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="signin-email">{t('Email')}</Label>
                      <Input
                        id="signin-email"
                        type="email"
                        autoFocus={returned}
                        placeholder={t('you@example.com')}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className={errors.email ? 'ring-1 ring-destructive' : ''}
                        required
                      />
                      {errors.email && (
                        <p className="text-sm text-destructive">{errors.email}</p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="signin-password">{t('Password')}</Label>
                      <Input
                        id="signin-password"
                        type="password"
                        placeholder="••••••••"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className={errors.password ? 'ring-1 ring-destructive' : ''}
                        required
                      />
                      {errors.password && (
                        <p className="text-sm text-destructive">{errors.password}</p>
                      )}
                    </div>
                    <Button type="submit" className="w-full" disabled={loading}>
                      {loading ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          {t('Signing in…')}
                        </>
                      ) : (
                        t('Sign in')
                      )}
                    </Button>
                    {resetOffered && <Button type="button" variant="ghost" className="w-full" onClick={() => setForgot(true)}>{t('Forgot password?')}</Button>}
                    </form>
                  )}
                </TabsContent>
                
                <TabsContent value="signup">
                  <form onSubmit={handleSignUp} className="space-y-4">
                    {signupMode === 'disabled' && (
                      <Alert>
                        <Lock className="h-4 w-4" />
                        <AlertDescription>
                          {t('New account signups are currently disabled. Contact an administrator if you need access.')}
                        </AlertDescription>
                      </Alert>
                    )}
                    <div className="space-y-2">
                      <Label htmlFor="signup-name">{t('Full name')}</Label>
                      <Input
                        id="signup-name"
                        type="text"
                        placeholder={t('John Doe')}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        disabled={signupMode === 'disabled'}
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="signup-email">{t('Email')}</Label>
                      <Input
                        id="signup-email"
                        type="email"
                        placeholder={t('you@example.com')}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className={errors.email ? 'ring-1 ring-destructive' : ''}
                        disabled={signupMode === 'disabled'}
                        required
                      />
                      {errors.email && (
                        <p className="text-sm text-destructive">{errors.email}</p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="signup-password">{t('Password')}</Label>
                      <Input
                        id="signup-password"
                        type="password"
                        placeholder="••••••••"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className={errors.password ? 'ring-1 ring-destructive' : ''}
                        disabled={signupMode === 'disabled'}
                        required
                      />
                      {errors.password && (
                        <p className="text-sm text-destructive">{errors.password}</p>
                      )}
                    </div>
                    {dataRules.length > 0 && signupMode !== 'disabled' && (
                      <section aria-labelledby="signup-rules-title" className="space-y-1.5 border-l-2 border-border pl-3 text-sm">
                        <h2 id="signup-rules-title" className="flex items-center gap-1.5 font-medium">
                          <ShieldCheck aria-hidden="true" className="h-4 w-4 text-muted-foreground" />{t('Rules on this server')}
                        </h2>
                        <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
                          {dataRules.map(rule => <li key={rule}>{rule}</li>)}
                        </ul>
                        <p className="text-xs text-muted-foreground">{t('Set by the administrator. You are told when they change.')}</p>
                      </section>
                    )}
                    <Button type="submit" className="w-full" disabled={loading || signupMode === 'disabled'}>
                      {loading ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          {t('Creating account…')}
                        </>
                      ) : (
                        t('Create account')
                      )}
                    </Button>
                  </form>
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
          <p className="mt-4 text-center">
            <Link to="/help" className="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <CircleHelp aria-hidden="true" className="h-4 w-4" />{t('Help')}
            </Link>
          </p>
      </div>
    </div>
  );
};

export default Auth;
