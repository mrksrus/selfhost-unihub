import { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/useAuth';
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
import { Loader2, Lock, ShieldCheck } from 'lucide-react';
import { z } from 'zod';

const emailSchema = z.email('Please enter a valid email address');
const passwordSchema = z.string().min(12, 'Password must be at least 12 characters');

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
      toast({ title: 'Could not ask for a reset link', description: error instanceof Error ? error.message : undefined, variant: 'destructive' });
    }
  };
  if (state === 'sent') {
    return (
      <div className="space-y-4">
        <p role="status" className="text-sm">If this address has an account here, a mail with a link is on its way. It works for 60 minutes.</p>
        <Button type="button" variant="outline" className="w-full" autoFocus onClick={onBack}>Back to sign in</Button>
      </div>
    );
  }
  return (
    <form onSubmit={send} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="forgot-email">Email</Label>
        <Input id="forgot-email" type="email" autoComplete="username" autoFocus value={address} onChange={(e) => setAddress(e.target.value)} aria-describedby="forgot-email-hint" required />
        <p id="forgot-email-hint" className="text-xs text-muted-foreground">The address you sign in with. UniHub mails it a link to choose a new password.</p>
      </div>
      <Button type="submit" className="w-full" disabled={state === 'sending'}>
        {state === 'sending' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Send reset link
      </Button>
      <Button type="button" variant="ghost" className="w-full" onClick={onBack}>Back to sign in</Button>
    </form>
  );
}

const Auth = () => {
  const { user, signIn, signUp, verifyTwoFactorLogin, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  // An AI client's Connect request that sent the person here to sign in first: they go back to it, with its query.
  const { state: cameFrom } = useLocation();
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

  useEffect(() => {
    if (user) {
      const connect = connectReturnPath(cameFrom);
      navigate(connect ?? '/', { replace: !!connect });
    }
  }, [user, navigate, cameFrom]);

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
        title: 'Sign in failed',
        description: error.message === 'Invalid login credentials' 
          ? 'Invalid email or password. Please try again.'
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
    const { error, usedRecoveryCode, recoveryCodesRemaining } = await verifyTwoFactorLogin(twoFactorChallengeToken, twoFactorCode);
    setLoading(false);

    if (error) {
      toast({
        title: 'Verification failed',
        description: error.message,
        variant: 'destructive',
      });
      return;
    }

    if (usedRecoveryCode) {
      toast({
        title: 'Recovery code used',
        description: `${recoveryCodesRemaining ?? 0} recovery codes remain. Generate new ones from Settings soon.`,
      });
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (signupMode === 'disabled') {
      toast({
        title: 'Signups are disabled',
        description: 'Contact an administrator if you need an account.',
        variant: 'destructive',
      });
      return;
    }
    if (!validateForm()) return;
    
    setLoading(true);
    const { error, requiresApproval } = await signUp(email, password, fullName, rulesRevision);
    setLoading(false);
    
    if (error) {
      let message = error.message;
      if (error.message.includes('already registered') || error.message.includes('already exists')) {
        message = 'This email is already registered. Please sign in instead.';
      } else if (error.message.includes('Signups are currently disabled')) {
        message = 'Signups are currently disabled. Contact an administrator if you need an account.';
      }
      toast({
        title: error.message.includes('Signups are currently disabled') ? 'Signups are disabled' : 'Sign up failed',
        description: message,
        variant: 'destructive',
      });
    } else if (requiresApproval) {
      toast({
        title: 'Account created',
        description: 'Your account is pending admin approval. You will be able to sign in once an administrator activates your account.',
        duration: 8000,
      });
      // Clear form
      setEmail('');
      setPassword('');
      setFullName('');
    } else {
      toast({
        title: 'Account created',
        description: "You're signed in. Welcome!",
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
          <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center rounded-lg bg-accent text-lg font-semibold text-accent-foreground">U</span>
          <h1 className="text-2xl font-semibold tracking-tight">UniHub</h1>
        </div>
          <Card>
            <CardContent className="pt-6">
              <Tabs defaultValue="signin" className="w-full">
                <TabsList className="grid w-full grid-cols-2 mb-6">
                  <TabsTrigger value="signin">Sign in</TabsTrigger>
                  <TabsTrigger value="signup">Create account</TabsTrigger>
                </TabsList>
                
                <TabsContent value="signin">
                  {twoFactorChallengeToken ? (
                    <form onSubmit={handleTwoFactorSubmit} className="space-y-4">
                      <div className="space-y-2">
                        <Label htmlFor="signin-2fa">Authentication code</Label>
                        <Input
                          id="signin-2fa"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          placeholder="123456 or recovery code"
                          value={twoFactorCode}
                          onChange={(e) => setTwoFactorCode(e.target.value)}
                          required
                        />
                        <p className="text-xs text-muted-foreground">
                          Enter the 6-digit code from your authenticator app, or one unused recovery code.
                        </p>
                      </div>
                      <Button type="submit" className="w-full" disabled={loading}>
                        {loading ? (
                          <>
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            Verifying...
                          </>
                        ) : (
                          'Verify and sign in'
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
                        Use a different account
                      </Button>
                    </form>
                  ) : forgot ? <ForgotPassword address={email} onBack={() => { setForgot(false); setReturned(true); }} /> : (
                    <form onSubmit={handleSignIn} className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="signin-email">Email</Label>
                      <Input
                        id="signin-email"
                        type="email"
                        autoFocus={returned}
                        placeholder="you@example.com"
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
                      <Label htmlFor="signin-password">Password</Label>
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
                          Signing in…
                        </>
                      ) : (
                        'Sign in'
                      )}
                    </Button>
                    {resetOffered && <Button type="button" variant="ghost" className="w-full" onClick={() => setForgot(true)}>Forgot password?</Button>}
                    </form>
                  )}
                </TabsContent>
                
                <TabsContent value="signup">
                  <form onSubmit={handleSignUp} className="space-y-4">
                    {signupMode === 'disabled' && (
                      <Alert>
                        <Lock className="h-4 w-4" />
                        <AlertDescription>
                          New account signups are currently disabled. Contact an administrator if you need access.
                        </AlertDescription>
                      </Alert>
                    )}
                    <div className="space-y-2">
                      <Label htmlFor="signup-name">Full name</Label>
                      <Input
                        id="signup-name"
                        type="text"
                        placeholder="John Doe"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        disabled={signupMode === 'disabled'}
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="signup-email">Email</Label>
                      <Input
                        id="signup-email"
                        type="email"
                        placeholder="you@example.com"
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
                      <Label htmlFor="signup-password">Password</Label>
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
                          <ShieldCheck aria-hidden="true" className="h-4 w-4 text-muted-foreground" />Rules on this server
                        </h2>
                        <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
                          {dataRules.map(rule => <li key={rule}>{rule}</li>)}
                        </ul>
                        <p className="text-xs text-muted-foreground">Set by the administrator. You are told when they change.</p>
                      </section>
                    )}
                    <Button type="submit" className="w-full" disabled={loading || signupMode === 'disabled'}>
                      {loading ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Creating account…
                        </>
                      ) : (
                        'Create account'
                      )}
                    </Button>
                  </form>
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
      </div>
    </div>
  );
};

export default Auth;
