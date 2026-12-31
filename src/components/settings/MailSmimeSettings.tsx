import { useEffect, useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useMailAccountSettings } from '@/hooks/use-settings';
import { useToast } from '@/hooks/use-toast';
import { mailQueryKeys, type MailAccount } from '@/lib/mail-api';
import { accountCertificatesQueryOptions, expiryWords, fileBase64, installOwnCertificate, removeOwnCertificate, type SmimeCertificate } from '@/lib/smime-api';
import { DEFAULT_MAIL_ACCOUNT_SETTINGS, defaultsResolved } from '@/lib/settings-api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { LoadingState } from '@/components/ui/page-states';
import { SettingsBlock, SettingsSection } from '@/components/settings/SettingsLayout';
import { ADMIN_REASON } from '@/components/settings/setting-policy';
import { SETTING_WORDS } from '@/components/settings/setting-words';
import { t } from '@/i18n';

// Settings › Mail › Signing and encryption (S/MIME): each account's certificates, the
// person's own .p12 for an account, and "sign by default". Whether an account
// can sign and which certificate may be removed are the server's answers.

type Editing = { account: MailAccount; remove?: SmimeCertificate } | null;

export function SigningSection({ senders, loading }: { senders: MailAccount[]; loading: boolean }) {
  const client = useQueryClient();
  const { toast } = useToast();
  const [editing, setEditing] = useState<Editing>(null);
  const settings = useMailAccountSettings(senders.some(account => account.smime?.can_sign));
  const changed = (account: MailAccount) => {
    void client.invalidateQueries({ queryKey: accountCertificatesQueryOptions(account.id).queryKey });
    void client.invalidateQueries({ queryKey: mailQueryKeys.accounts });
  };
  const remove = useMutation({
    mutationFn: ({ account, remove }: { account: MailAccount; remove: SmimeCertificate }) => removeOwnCertificate(account.id, remove.id),
    onSuccess: (_answer, { account }) => { changed(account); setEditing(null); toast({ title: t('Certificate removed') }); },
    onError: (error: Error) => toast({ title: t('Could not remove the certificate'), description: error.message, variant: 'destructive' }),
  });
  return (
    <SettingsSection title={t('Signing and encryption (S/MIME)')} description={t('A signed message shows its recipients that it comes from your address and was not changed on the way. It needs a certificate for the account\'s address; the same certificate opens mail that was encrypted for you.')}>
      {loading && <SettingsBlock><LoadingState compact label={t('Loading accounts…')} /></SettingsBlock>}
      {!loading && senders.length === 0 && <SettingsBlock><p className="text-sm text-muted-foreground">{t('Add a mail account to sign its messages.')}</p></SettingsBlock>}
      {senders.map(account => {
        const resolved = settings.accounts[account.id] ?? defaultsResolved(DEFAULT_MAIL_ACCOUNT_SETTINGS);
        return (
          <AccountSigning key={account.id} account={account} onAdd={() => setEditing({ account })} onRemove={certificate => setEditing({ account, remove: certificate })}
            signByDefault={resolved.smime_sign.value} locked={resolved.smime_sign.locked} unavailable={settings.unavailable}
            onSignByDefault={smime_sign => settings.change(account.id, { smime_sign })} />
        );
      })}
      <AddCertificateDialog account={editing && !editing.remove ? editing.account : null} onClose={() => setEditing(null)}
        onInstalled={account => { changed(account); setEditing(null); toast({ title: t('Certificate installed') }); }} />
      <AlertDialog open={!!editing?.remove} onOpenChange={open => { if (!open && !remove.isPending) setEditing(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('Remove this certificate?')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('Its key is deleted from this server at once; your .p12 file is the only other copy. {address} signs no more messages with it, and mail encrypted for it that arrives later cannot be opened. Mail already opened stays readable.', { address: editing?.account.email_address ?? '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={remove.isPending}
              onClick={event => { event.preventDefault(); if (editing?.remove) remove.mutate({ account: editing.account, remove: editing.remove }); }}>
              {remove.isPending && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Remove certificate')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  );
}

function AccountSigning({ account, onAdd, onRemove, signByDefault, locked, unavailable, onSignByDefault }: {
  account: MailAccount; onAdd: () => void; onRemove: (certificate: SmimeCertificate) => void;
  signByDefault: boolean; locked: boolean; unavailable: boolean; onSignByDefault: (on: boolean) => void;
}) {
  const id = useId();
  // Only an account that has a certificate is asked for its list.
  const certificates = useQuery({ ...accountCertificatesQueryOptions(account.id), enabled: !!account.smime });
  return (
    <SettingsBlock className="space-y-3">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h3 className="break-words text-sm font-medium">{account.email_address}</h3>
          {!account.smime && <p className="mt-0.5 text-sm text-muted-foreground">{t('No certificate. Messages from this account are not signed.')}</p>}
        </div>
        <Button variant="ghost" size="sm" className="tap-area shrink-0 text-accent hover:text-accent" onClick={onAdd}>{t('Add certificate')}</Button>
      </div>
      {certificates.isError && <p role="alert" className="text-sm text-destructive">{t('Could not load this account\'s certificates.')}</p>}
      {!!certificates.data?.length && (
        <ul aria-label={t('Certificates of {email_address}', { email_address: account.email_address })} className="space-y-3">
          {certificates.data.map(certificate => {
            const expiry = expiryWords(certificate);
            const own = certificate.source === 'person';
            return (
              <li key={certificate.id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                <p className="min-w-0 break-words text-sm text-muted-foreground">
                  <span className="text-foreground">{t('Issued by {issuer}.', { issuer: certificate.issuer })}</span> <span className={expiry.className}>{expiry.text}.</span> {own ? t('Installed by you.') : t('Installed by an administrator.')}{!certificate.can_sign && t(' Cannot sign.')}
                  {!own && <span className="block">{t('An administrator removes it.')}</span>}
                </p>
                <Button variant="outline" size="sm" className="shrink-0 self-start text-destructive hover:text-destructive sm:self-auto" disabled={!own} onClick={() => onRemove(certificate)}>{t('Remove…')}</Button>
              </li>
            );
          })}
        </ul>
      )}
      {account.smime?.can_sign && (
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <Label htmlFor={id} className="text-sm font-normal">{SETTING_WORDS.mail_account.smime_sign.label}</Label>
            {locked && <p className="text-sm text-muted-foreground">{ADMIN_REASON}</p>}
          </div>
          <Switch id={id} checked={signByDefault} disabled={unavailable || locked} onCheckedChange={onSignByDefault} />
        </div>
      )}
    </SettingsBlock>
  );
}

function AddCertificateDialog({ account, onClose, onInstalled }: { account: MailAccount | null; onClose: () => void; onInstalled: (account: MailAccount) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  // The server's refusal, said in the dialog beside the fields it is about.
  const [refusal, setRefusal] = useState<string | null>(null);
  useEffect(() => { setFile(null); setPassword(''); setRefusal(null); }, [account]);
  const install = useMutation({
    mutationFn: async ({ account, file, password }: { account: MailAccount; file: File; password: string }) => installOwnCertificate(account.id, { file_base64: await fileBase64(file), password }),
    onMutate: () => setRefusal(null),
    onSuccess: (_answer, { account }) => onInstalled(account),
    onError: (error: Error) => setRefusal(error.message),
  });
  return (
    <Dialog open={!!account} onOpenChange={open => { if (!open && !install.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('Add certificate')}</DialogTitle>
          <DialogDescription>{t('For {address}. The file\'s certificate must name this address; its key is stored encrypted on this server.', { address: account?.email_address ?? '' })}</DialogDescription>
        </DialogHeader>
        {account && (
          <form className="space-y-4" onSubmit={event => { event.preventDefault(); if (file) install.mutate({ account, file, password }); }}>
            <div className="space-y-2">
              <Label htmlFor="smime-file">{t('Certificate file (.p12 or .pfx)')}</Label>
              <Input id="smime-file" type="file" accept=".p12,.pfx,application/x-pkcs12" onChange={event => { setFile(event.target.files?.[0] ?? null); setRefusal(null); }} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="smime-file-password">{t('The file\'s password')}</Label>
              <Input id="smime-file-password" type="password" autoComplete="new-password" value={password} onChange={event => { setPassword(event.target.value); setRefusal(null); }} />
            </div>
            {refusal && <p role="alert" className="text-sm text-destructive">{refusal}</p>}
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="ghost" onClick={onClose} disabled={install.isPending}>{t('Cancel')}</Button>
              <Button type="submit" disabled={!file || install.isPending}>{install.isPending && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Install')}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
