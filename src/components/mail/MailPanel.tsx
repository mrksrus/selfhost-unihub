import type { ReactNode } from 'react';
import { FolderOpen, Inbox, Loader2, Pencil, Trash2, Users, X } from 'lucide-react';
import type { MailAccount } from '@/lib/mail-api';
import { Button } from '@/components/ui/button';
import { PanelGroup, PanelHeader, PanelItem } from '@/components/layout/PageShell';
import { usePolicy } from '@/hooks/use-policies';
import { signInProvider } from '@/lib/sign-in-api';

import { ALL_ACCOUNTS, LEGACY_ACCOUNT, getServerDeleteStatus } from '@/components/mail/mail-page-model';
import { t } from '@/i18n';

/** Mail's context panel: accounts, then folders. */
export function MailPanel({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelHeader title={t('Mail')} />
      {children}
    </div>
  );
}

interface AccountListProps {
  accounts: MailAccount[];
  loading: boolean;
  /** The selected view: an account id, `all` or `legacy`. */
  selectedAccount: string | null;
  /** Messages in Legacy; null when unknown. */
  legacyCount: number | null;
  /** The add account button (the account dialog trigger). */
  addAccount: ReactNode;
  onSelect: (account: string) => void;
  onEdit: (account: MailAccount) => void;
  onRemove: (account: MailAccount) => void;
}

function AccountState({ account }: { account: MailAccount }) {
  const serverDelete = getServerDeleteStatus(account);
  return <>
    <span className="block truncate">{account.email_address}</span>
    {/* The state keeps clear of the row's two buttons, which stand over its right end. */}
    {account.disconnected_at ? <span className="block pr-16 text-warning touch:pr-24">{t('Disconnected · local mail retained')}</span>
      : !account.is_active && <span className="block pr-16 text-warning touch:pr-24">{signInProvider(account.provider) ? t('Sign in again · edit the account') : t('Paused · edit the account to reconnect')}</span>}
    {serverDelete && <span className="block truncate text-destructive">{serverDelete}</span>}
  </>;
}

export function MailAccountList({ accounts, loading, selectedAccount, legacyCount, addAccount, onSelect, onEdit, onRemove }: AccountListProps) {
  // Greyed with the policy's reason (F13); the server refuses the request anyway.
  const removePolicy = usePolicy('accounts.remove');
  const resetPolicy = usePolicy('accounts.reset');
  return (
    <div role="region" aria-label={t('Mail accounts')} className="shrink-0 max-h-[40%] overflow-y-auto">
      <PanelGroup label={t('Accounts')} action={addAccount}>
        {loading ? (
          <div className="flex justify-center py-3"><Loader2 aria-hidden="true" className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : accounts.length === 0 ? (
          <p className="px-2 py-2 text-sm text-muted-foreground">{t('No accounts yet. Add one to start.')}</p>
        ) : <>
          <PanelItem icon={Users} active={selectedAccount === ALL_ACCOUNTS} onSelect={() => onSelect(ALL_ACCOUNTS)} description={t('Combined view')}>
            {t('All accounts')}
          </PanelItem>
          {/* Mail the old shared-folder migration could not file. Shown unless it is known to be empty. */}
          {legacyCount !== 0 && (
            <PanelItem icon={FolderOpen} active={selectedAccount === LEGACY_ACCOUNT} onSelect={() => onSelect(LEGACY_ACCOUNT)}
              title={t('Legacy: unresolved mail and mail awaiting a successful server folder check')}>
              {legacyCount === null ? t('Legacy') : t('Legacy ({legacyCount})', { legacyCount })}
            </PanelItem>
          )}
          {accounts.map(account => (
            <PanelItem key={account.id} icon={Inbox} active={selectedAccount === account.id} onSelect={() => onSelect(account.id)}
              description={<AccountState account={account} />}
              trailing={<span className="flex gap-0.5 touch:gap-4">
                <Button variant="ghost" size="icon-xs" className="bg-muted" aria-label={t('Edit {email_address}', { email_address: account.email_address })}
                  onClick={() => onEdit(account)}><Pencil aria-hidden="true" /></Button>
                <Button variant="ghost" size="icon-xs" className="bg-muted text-destructive hover:text-destructive"
                  disabled={!!(account.disconnected_at ? resetPolicy.lock : removePolicy.lock)}
                  title={(account.disconnected_at ? resetPolicy.lock : removePolicy.lock) ?? (account.disconnected_at ? t('Delete local data') : t('Disconnect account'))}
                  aria-label={account.disconnected_at ? t('Delete local data of {email_address}', { email_address: account.email_address }) : t('Disconnect {email_address}', { email_address: account.email_address })}
                  onClick={() => onRemove(account)}>
                  {account.disconnected_at ? <Trash2 aria-hidden="true" /> : <X aria-hidden="true" />}
                </Button>
              </span>}>
              {account.display_name || account.email_address}
            </PanelItem>
          ))}
        </>}
      </PanelGroup>
    </div>
  );
}
