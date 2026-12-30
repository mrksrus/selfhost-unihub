import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { PASSWORD_CHANGED_KEY } from '@/lib/sign-out';
import { changePassword, disableTwoFactor, fetchTwoFactorStatus, regenerateRecoveryCodes, startTwoFactorSetup, twoFactorStatusQueryKey, type TwoFactorSetup } from '@/lib/auth-api';
import { useModules } from '@/hooks/use-modules';
import { usePolicy } from '@/hooks/use-policies';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ErrorState } from '@/components/ui/page-states';
import { RecoveryCodes, TwoFactorSetupDialog } from '@/components/settings/TwoFactorSetupDialog';
import { PolicyNote } from '@/components/ui/policy-note';
import { Devices } from '@/components/settings/Devices';
import { RecentSignIns } from '@/components/settings/RecentSignIns';
import { YourActivity } from '@/components/settings/YourActivity';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { t, tn } from '@/i18n';


const message = (error: unknown) => error instanceof Error ? error.message : t('Unknown error');
const emptyPasswordForm = { current_password: '', new_password: '', confirm_password: '' };

function Field({ id, label, ...props }: { id: string; label: string } & React.ComponentProps<typeof Input>) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} {...props} />
    </div>
  );
}

function PasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { signOut } = useAuth();
  const { toast } = useToast();
  const [form, setForm] = useState(emptyPasswordForm);
  const [busy, setBusy] = useState(false);
  // The shortest password the administrator's rule accepts for this person; the server checks it anyway.
  const minimum = usePolicy('auth.password_min_length');
  const modules = useModules();
  const close = (next: boolean) => { onOpenChange(next); if (!next) setForm(emptyPasswordForm); };

  const submit = async () => {
    if (form.new_password !== form.confirm_password) { toast({ title: t('The new passwords do not match'), variant: 'destructive' }); return; }
    if (form.new_password.length < minimum.value) { toast({ title: t('Use at least {minimum} characters for the new password', { minimum: minimum.value }), variant: 'destructive' }); return; }
    setBusy(true);
    try {
      await changePassword(form.current_password, form.new_password);
      // A notice here would go with the session: the sign-in page says it.
      try { sessionStorage.setItem(PASSWORD_CHANGED_KEY, '1'); } catch { /* storage off: the sign-in page opens without the notice */ }
      close(false);
      await signOut();
    } catch (error) {
      toast({ title: t('Could not change the password'), description: message(error), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Change password')}</DialogTitle>
          <DialogDescription>{modules.isEnabled('chat') ? t('Every device, including this one, is signed out afterwards. Chat then shows your earlier messages only after you enter your chat passphrase.')
            : t('Every device, including this one, is signed out afterwards.')}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={event => { event.preventDefault(); void submit(); }}>
          <Field id="current-password" label={t('Current password')} type="password" autoComplete="current-password"
            value={form.current_password} onChange={event => setForm(prev => ({ ...prev, current_password: event.target.value }))} />
          <div>
            <Field id="new-password" label={t('New password')} type="password" autoComplete="new-password" aria-describedby="new-password-hint"
              value={form.new_password} onChange={event => setForm(prev => ({ ...prev, new_password: event.target.value }))} />
            <div id="new-password-hint">
              {minimum.source === 'policy' && minimum.reason
                ? <PolicyNote reason={minimum.reason} />
                : <p className="mt-1 text-xs text-muted-foreground">{t('At least {minimum} characters.', { minimum: minimum.value })}</p>}
            </div>
          </div>
          <Field id="confirm-password" label={t('New password again')} type="password" autoComplete="new-password"
            value={form.confirm_password} onChange={event => setForm(prev => ({ ...prev, confirm_password: event.target.value }))} />
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="ghost" onClick={() => close(false)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={busy}>{busy && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Change password')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function SecuritySettings() {
  const { user, setUser } = useAuth();
  const { toast } = useToast();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [disableOpen, setDisableOpen] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [code, setCode] = useState('');
  const [disableForm, setDisableForm] = useState({ current_password: '', code: '' });
  const [newCodes, setNewCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);

  const statusQuery = useQuery({
    queryKey: twoFactorStatusQueryKey,
    queryFn: ({ signal }) => fetchTwoFactorStatus(signal),
    enabled: !!user,
  });
  const status = statusQuery.data;

  const run = async <T,>(failure: string, request: () => Promise<T>, done: (data: T) => Promise<void> | void) => {
    setBusy(true);
    try {
      await done(await request());
    } catch (error) {
      toast({ title: failure, description: message(error), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  // Required by the administrator: turning it off is refused by the server, and the button says why.
  const requirement = usePolicy('auth.two_factor');
  const required = requirement.value === 'required' ? requirement.reason ?? t('Your administrator requires two-factor authentication.') : undefined;

  const startSetup = () => {
    setNewCodes(null);
    void run<TwoFactorSetup | null>(t('Could not start two-factor authentication setup'), startTwoFactorSetup, setSetup);
  };

  const disable = () => void run(t('Could not turn off two-factor authentication'), () => disableTwoFactor(disableForm), async () => {
    setDisableOpen(false);
    setDisableForm({ current_password: '', code: '' });
    setNewCodes(null);
    setUser(user ? { ...user, two_factor_enabled: false } : user);
    await statusQuery.refetch();
    toast({ title: t('Two-factor authentication is off') });
  });

  const regenerate = () => void run(t('Could not create new recovery codes'),
    () => regenerateRecoveryCodes(code), async recoveryCodes => {
      setNewCodes(recoveryCodes);
      setRecoveryOpen(false);
      setCode('');
      await statusQuery.refetch();
      toast({ title: t('New recovery codes created') });
    });


  return (
    <>
      <SettingsSection title={t('Sign-in')}>
        <SettingsRow label={t('Password')} description={t('Changing it signs out every device.')}>
          <Button variant="outline" onClick={() => setPasswordOpen(true)}>{t('Change password')}</Button>
        </SettingsRow>
        <SettingsRow label={t('Two-factor authentication')} lock={required}
          description={statusQuery.isLoading ? t('Checking…')
            : status?.enabled ? tn('On. {count} recovery code left.', 'On. {count} recovery codes left.', status.recoveryCodesRemaining)
            : t('Ask for a code from an authenticator app when signing in.')}>
          {status?.enabled ? (
            <>
              {/* New codes need a readable authenticator key; without one the server refuses. */}
              {status.secretReadable !== false && <Button variant="outline" onClick={() => setRecoveryOpen(true)}>{t('New recovery codes')}</Button>}
              <Button variant="outline" onClick={() => setDisableOpen(true)} disabled={!!required}>{t('Turn off')}</Button>
            </>
          ) : statusQuery.isLoading || statusQuery.error ? null : (
            <Button variant="outline" onClick={startSetup} disabled={busy}>{busy && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Set up')}</Button>
          )}
        </SettingsRow>
        {status?.enabled && status.secretReadable === false && (
          <SettingsBlock>
            <p role="alert" className="text-sm text-destructive">
              {t('Authenticator codes cannot be checked because the server encryption key changed. Turn two-factor authentication off with a recovery code and set it up again.')}
            </p>
          </SettingsBlock>
        )}
        {statusQuery.error && (
          <SettingsBlock>
            <ErrorState title={t('Could not check two-factor authentication')} error={statusQuery.error} onRetry={() => void statusQuery.refetch()} retrying={statusQuery.isFetching} />
          </SettingsBlock>
        )}
        {newCodes && newCodes.length > 0 && !setup && (
          <SettingsBlock>
            <p className="mb-1 text-sm font-medium">{t('Your new recovery codes')}</p>
            <p className="mb-3 text-sm text-muted-foreground">{t('Keep them somewhere safe. Each one signs you in once if you lose your authenticator app.')}</p>
            <RecoveryCodes codes={newCodes} />
          </SettingsBlock>
        )}
      </SettingsSection>

      <Devices />
      <RecentSignIns onReported={() => setPasswordOpen(true)} />
      <YourActivity />

      <PasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} />

      <Dialog open={recoveryOpen} onOpenChange={open => { setRecoveryOpen(open); if (!open) setCode(''); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('New recovery codes')}</DialogTitle>
            <DialogDescription>{t('Enter a code from your authenticator app. Unused old recovery codes stop working.')}</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={event => { event.preventDefault(); regenerate(); }}>
            <Field id="recovery-verify-code" label={t('Authenticator code')} inputMode="numeric" autoComplete="one-time-code" value={code} onChange={event => setCode(event.target.value)} />
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="ghost" onClick={() => setRecoveryOpen(false)}>{t('Cancel')}</Button>
              <Button type="submit" disabled={busy || !code.trim()}>{busy && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Create new codes')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={disableOpen} onOpenChange={open => { setDisableOpen(open); if (!open) setDisableForm({ current_password: '', code: '' }); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t('Turn off two-factor authentication')}</DialogTitle></DialogHeader>
          <form className="space-y-4" onSubmit={event => { event.preventDefault(); disable(); }}>
            <Field id="disable-2fa-password" label={t('Current password')} type="password" autoComplete="current-password"
              value={disableForm.current_password} onChange={event => setDisableForm(prev => ({ ...prev, current_password: event.target.value }))} />
            <Field id="disable-2fa-code" label={t('Authenticator or recovery code')} autoComplete="one-time-code"
              value={disableForm.code} onChange={event => setDisableForm(prev => ({ ...prev, code: event.target.value }))} />
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="ghost" onClick={() => setDisableOpen(false)}>{t('Cancel')}</Button>
              <Button type="submit" variant="destructive" disabled={busy}>{busy && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Turn off')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <TwoFactorSetupDialog setup={setup} onClose={() => setSetup(null)} onEnabled={async recoveryCodes => { setNewCodes(recoveryCodes); await statusQuery.refetch(); }} />
    </>
  );
}
