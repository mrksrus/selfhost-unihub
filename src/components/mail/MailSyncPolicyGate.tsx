import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { ExportFirstLink, TypedAddressConfirm } from '@/components/mail/MailModeImpactPanel';
import { useToast } from '@/hooks/use-toast';
import { ACCOUNT_CHANGED, hasCode } from '@/lib/api-error';
import { addressMatches, confirmMailSyncPolicy, emailCount, mailQueryKeys, mailSyncWarnings, type MailAccount } from '@/lib/mail-api';
import { isOfflineMode } from '@/lib/offline';
import { cn } from '@/lib/utils';
import { t, tn } from '@/i18n';
import { formatNumber } from '@/i18n/format';
import { rich } from '@/i18n/rich';

/** A centered dialog on desktop, a bottom sheet on touch screens. */
const bold = (text: string) => <span className="font-medium">{text}</span>;

function ResponsiveDialog({ open, onOpenChange, touch, title, description, children }: {
  open: boolean; onOpenChange: (open: boolean) => void; touch: boolean; title: string; description: ReactNode; children: ReactNode;
}) {
  if (touch) return <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent side="bottom" className="max-h-[90dvh] space-y-4 overflow-y-auto rounded-t-lg p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
      <div className="space-y-1 pr-8">
        <SheetTitle className="text-base">{title}</SheetTitle>
        <SheetDescription>{description}</SheetDescription>
      </div>
      {children}
    </SheetContent>
  </Sheet>;
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="w-[calc(100vw-1rem)] max-w-md p-4 sm:p-6">
      <div className="space-y-1 pr-6">
        <DialogTitle className="text-base">{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </div>
      {children}
    </DialogContent>
  </Dialog>;
}

/** Typed-address confirmation that lets an existing Sync account follow the server and remove what it no longer has. */
export function MailSyncPolicyConfirmDialog({ account, open, onOpenChange, touch }: {
  account: MailAccount; open: boolean; onOpenChange: (open: boolean) => void; touch: boolean;
}) {
  const client = useQueryClient();
  const { toast } = useToast();
  const [typed, setTyped] = useState('');
  const removals = account.sync_policy_pending_removals ?? 0;
  const matches = addressMatches(typed, account);
  const confirm = useMutation({
    mutationFn: () => confirmMailSyncPolicy(account.id, typed),
    retry: false,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: mailQueryKeys.accounts });
      void client.invalidateQueries({ queryKey: ['mail-accounts-count'] });
      toast({ title: t('Mail-client behavior is on for {email_address}', { email_address: account.email_address }), description: t('UniHub now follows the server for this account.') });
      setTyped('');
      onOpenChange(false);
    },
    onError: error => {
      // The confirmation waited for another change and was refused: nothing was written. The account is read
      // again; the dialog stays with the server's sentence for another try, except when Mail itself is off.
      if (hasCode(error, ACCOUNT_CHANGED) || hasCode(error, 'MODULE_DISABLED')) {
        void client.invalidateQueries({ queryKey: mailQueryKeys.accounts });
      }
      if (hasCode(error, 'MODULE_DISABLED')) {
        toast({ title: t('Mail is turned off'), description: error.message, variant: 'destructive' });
        setTyped('');
        onOpenChange(false);
      }
    },
  });
  const change = (next: boolean) => {
    if (confirm.isPending) return;
    if (!next) { setTyped(''); confirm.reset(); }
    onOpenChange(next);
  };
  return <ResponsiveDialog open={open} onOpenChange={change} touch={touch} title={t('Turn on mail-client behavior')}
    description={rich('UniHub will follow the server for <a>{address}</a>. Nothing changes on the server.', { a: text => <span className="break-all">{text}</span> }, { address: account.email_address })}>
    <form className="space-y-4 text-sm" onSubmit={event => { event.preventDefault(); if (matches && !confirm.isPending) confirm.mutate(); }}>
      <p>
        {removals > 0
          ? (removals === 1 ? rich('<b>{n} email</b> will be removed from UniHub, including attachments. UniHub can’t bring them back afterwards.', { b: bold }, { n: formatNumber(removals) })
            : rich('<b>{n} emails</b> will be removed from UniHub, including attachments. UniHub can’t bring them back afterwards.', { b: bold }, { n: formatNumber(removals) }))
          : t('Nothing is removed now. From then on, mail deleted or moved on the server is removed or moved here too, including attachments.')}
      </p>
      {removals > 0 && <p className="text-muted-foreground">{t('This can be mail that is no longer on the server, of which UniHub has the only copy, mail older than the mail window, and extra copies of the same message.')}</p>}
      <ExportFirstLink />
      <TypedAddressConfirm id={`mail-sync-policy-address-${account.id}`} address={account.email_address}
        value={typed} onChange={setTyped} matches={matches} />
      {confirm.isError && <p role="alert" className="text-destructive">{confirm.error.message}</p>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" disabled={confirm.isPending} onClick={() => change(false)}>{t('Cancel')}</Button>
        <Button type="submit" variant="destructive" disabled={!matches || confirm.isPending || isOfflineMode()}>
          {confirm.isPending && <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 motion-safe:animate-spin" />}
          {removals > 0 ? <>{t('Turn on and remove {emailCount}', { emailCount: emailCount(removals) })}</> : t('Turn on')}
        </Button>
      </div>
    </form>
  </ResponsiveDialog>;
}

/**
 * Upgrade gate for an existing Sync account: nothing is cleaned up until the
 * owner confirms. Compact, so it fits the sync panel and the account dialog.
 */
export function MailSyncPolicyNotice({ account, touch, autoFocus, className }: {
  account: MailAccount; touch: boolean; autoFocus?: boolean; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const removals = account.sync_policy_pending_removals ?? 0;
  const titleId = `mail-sync-policy-${account.id}`;
  return <div role="group" aria-labelledby={titleId} className={cn('space-y-2 rounded-row bg-warning/10 p-2.5 text-xs', className)}>
    <p id={titleId} tabIndex={-1} data-autofocus={autoFocus ? '' : undefined}
      className="rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span aria-hidden="true" className="mr-1.5 inline-block h-2 w-2 rounded-full bg-warning" />
      <span className="font-medium">{rich('Turn on mail-client behavior for <a>{address}</a>:', { a: text => <span className="break-all">{text}</span> }, { address: account.email_address })}</span>{' '}
      {removals > 0
        ? tn('{n} email will be removed from UniHub.', '{n} emails will be removed from UniHub.', removals, { n: formatNumber(removals) })
        : t('nothing is removed now; from then on, mail deleted or moved on the server is removed or moved here too.')}
    </p>
    <div className="flex flex-wrap items-start gap-2">
      <ExportFirstLink label={t('Export first')} />
      <Button type="button" size="sm" className="h-8 text-xs" disabled={isOfflineMode()} onClick={() => setOpen(true)}>{t('Confirm…')}</Button>
    </div>
    <MailSyncPolicyConfirmDialog account={account} open={open} onOpenChange={setOpen} touch={touch} />
  </div>;
}

/** Provider setup warnings for one account (for example Gmail hiding All Mail from IMAP). */
export function MailAccountSyncWarnings({ account, className }: { account: MailAccount; className?: string }) {
  const warnings = mailSyncWarnings(account);
  if (!warnings.length) return null;
  return <ul className={cn('space-y-1 text-xs', className)}>
    {warnings.map(warning => <li key={warning.code} className="flex gap-1.5">
      <span aria-hidden="true" className="mt-1 h-2 w-2 shrink-0 rounded-full bg-warning" />
      <span>{warning.text}</span>
    </li>)}
  </ul>;
}
