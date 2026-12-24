import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import type { MailAccountRemoval } from '@/hooks/use-mail-account-removal';
import type { MailAccount } from '@/lib/mail-api';
import type { MailPurgePreview } from '@/components/mail/mail-page-model';
import { usePolicy } from '@/hooks/use-policies';
import { PolicyNote } from '@/components/ui/policy-note';
import { t, tn } from '@/i18n';


function describePreview(preview: MailPurgePreview) {
  const parts = [tn('{count} email', '{count} emails', preview.email_count), tn('{count} attachment', '{count} attachments', preview.attachment_count), tn('{count} raw message', '{count} raw messages', preview.raw_count)];
  if (preview.calendar_accounts) parts.push(t('{accounts} with {events}', {
    accounts: tn('{count} linked calendar account', '{count} linked calendar accounts', preview.calendar_accounts), events: tn('{count} event', '{count} events', preview.calendar_events ?? 0) }));
  return t('{parts}; {count} unresolved operations.', { parts: parts.join(', '), count: preview.unresolved_operations });
}

/**
 * One of the two ways to remove a connected account (D27): a row with the
 * choice as its title and what it does beneath, the whole row the button.
 */
function RemovalChoice({ title, children, destructive = false, disabled, lock, onClick }: {
  title: string; children: string; destructive?: boolean; disabled?: boolean; lock?: string; onClick: () => void;
}) {
  return (
    <button type="button" disabled={disabled || !!lock} onClick={onClick}
      className="flex w-full flex-col items-start gap-0.5 rounded-row bg-muted px-3 py-2.5 text-left hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">
      <span className={destructive ? 'text-sm font-medium text-destructive' : 'text-sm font-medium'}>{title}</span>
      <span className="text-sm text-muted-foreground">{children}</span>
      {lock && <PolicyNote reason={lock} />}
    </button>
  );
}

/**
 * Removing a connected account offers two choices: disconnect and keep the
 * mail, or remove the account with UniHub's copy of its mail (D27). The second
 * continues in a guarded, typed confirmation that shows what is removed. The
 * provider keeps its mail either way.
 */
export function MailAccountRemovalDialogs({ removal, accounts }: { removal: MailAccountRemoval; accounts: MailAccount[] }) {
  const { accountToDelete, deleteAccount, accountToPurge, purgeDisconnects, purgePreview, purgePreviewError, purgeConfirmation, purgeAccount } = removal;
  const deleteAddress = accounts.find(account => account.id === accountToDelete)?.email_address ?? t('this account');
  const purgeAddress = accounts.find(account => account.id === accountToPurge)?.email_address ?? '';
  const confirmed = !!purgeAddress && purgeConfirmation.trim().toLowerCase() === purgeAddress.toLowerCase();
  const removePolicy = usePolicy('accounts.remove');
  const resetPolicy = usePolicy('accounts.reset');
  return <>
    <AlertDialog open={!!accountToDelete} onOpenChange={(open) => !open && removal.cancelDisconnect()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('Disconnect mail account?')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('Choose what happens to {deleteAddress} in UniHub. Your mail at the provider stays either way.', { deleteAddress })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-2">
          <RemovalChoice title={t('Disconnect and keep mail')} disabled={deleteAccount.isPending} lock={removePolicy.lock}
            onClick={() => accountToDelete && deleteAccount.mutate(accountToDelete)}>
            {t('Sync stops and the saved password is removed. Your mail, attachments and linked calendar stay in UniHub. Reconnect any time by editing the account.')}
          </RemovalChoice>
          <RemovalChoice title={t('Remove the account with its mail')} destructive disabled={deleteAccount.isPending} lock={removePolicy.lock ?? resetPolicy.lock}
            onClick={() => accountToDelete && void removal.openPurgePreview(accountToDelete, { disconnect: true })}>
            {t('Deletes UniHub\'s copy of the account, its mail, attachments and linked calendar. You confirm next by typing the address.')}
          </RemovalChoice>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('Keep connected')}</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <AlertDialog open={!!accountToPurge} onOpenChange={open => { if (!open) removal.closePurge(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{purgeDisconnects ? t('Remove the account with its mail?') : t('Permanently delete local data?')}</AlertDialogTitle>
          <AlertDialogDescription>
            {purgeDisconnects
              ? t('This removes the account from UniHub with its local mail, attachments and linked calendar. Only UniHub\'s copy is deleted: the messages and events stay at the provider.')
              : t('This removes the disconnected account from UniHub with its local mail, attachments and linked calendar. Messages and events at the provider are not deleted.')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {resetPolicy.lock && <PolicyNote reason={resetPolicy.lock} />}
        {purgePreviewError && <p role="alert" className="text-sm text-destructive">{purgePreviewError}</p>}
        {!purgePreview && !purgePreviewError && <p role="status">{t('Loading preview…')}</p>}
        {purgePreview && <div className="space-y-2 text-sm">
          <p>{purgeAddress || t('This account')}: {describePreview(purgePreview)}</p>
          {purgePreview.blocked ? <p role="alert">{purgeDisconnects ? t('Removal blocked:') : t('Delete blocked:')} {purgePreview.reason || t('Provider effects are unresolved. Keep the journal and check again later.')}</p> : <>
            <Label htmlFor="confirm-mail-purge">{t('Type the account address to confirm permanent deletion: {purgeAddress}', { purgeAddress })}</Label>
            <Input id="confirm-mail-purge" value={purgeConfirmation} onChange={event => removal.setPurgeConfirmation(event.target.value)} autoComplete="off" />
          </>}
        </div>}
        <AlertDialogFooter>
          <AlertDialogCancel>{purgeDisconnects ? t('Keep the account') : t('Keep local data')}</AlertDialogCancel>
          <Button type="button" variant="destructive" disabled={!!resetPolicy.lock || !purgePreview || purgePreview.blocked || purgePreview.account_id !== accountToPurge || !confirmed || purgeAccount.isPending}
            onClick={() => accountToPurge && purgeAccount.mutate({ id: accountToPurge, disconnect: purgeDisconnects, address: purgeConfirmation })}>
            {purgeDisconnects ? t('Remove account and mail') : t('Delete local data')}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
