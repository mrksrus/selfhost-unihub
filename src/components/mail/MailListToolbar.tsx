import { useState, type ReactNode } from 'react';
import { CheckCircle2, CheckSquare, FolderOpen, Mail, Search, Square, Star, Trash2, X, XCircle } from 'lucide-react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import type { MailAccount, MailFolder } from '@/lib/mail-api';
import type { MailListView } from '@/hooks/use-mail-list-view';
import type { MailListSelection } from '@/hooks/use-mail-list-selection';
import type { MailBulkActions } from '@/hooks/use-mail-bulk-actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { PageHeader } from '@/components/layout/PageShell';
import { cn } from '@/lib/utils';
import { folderMenu, folderName, type MailFolderItem } from '@/components/mail/mail-page-model';
import { t } from '@/i18n';

/** Legacy view: recover checked messages into a receiving account and folder. */
export function MailLegacyRecovery({ accounts, folders, selectedIds, onRecover }: {
  accounts: MailAccount[]; folders: MailFolder[]; selectedIds: string[]; onRecover: (accountId: string, folder: string) => void;
}) {
  const [recoveryAccount, setRecoveryAccount] = useState('');
  const [recoveryFolder, setRecoveryFolder] = useState('inbox');
  return (
    <div className="mx-4 mb-2 space-y-2 rounded-row bg-card p-3.5 text-sm md:mx-6">
      <p>{t('These messages retain their original folders. Some need a receiving account; others await a successful server check. Select messages to recover them. Their original mail source is preserved.')}</p>
      {selectedIds.length > 0 && <div className="flex flex-wrap gap-2">
        <Select value={recoveryAccount} onValueChange={value => { setRecoveryAccount(value); setRecoveryFolder('inbox'); }}>
          <SelectTrigger className="w-56"><SelectValue placeholder={t('Receiving account')} /></SelectTrigger>
          <SelectContent>{accounts.map(account => <SelectItem key={account.id} value={account.id}>{account.email_address}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={recoveryFolder} onValueChange={setRecoveryFolder}>
          <SelectTrigger className="w-48"><SelectValue placeholder={t('Destination folder')} /></SelectTrigger>
          <SelectContent>{folders.filter(folder => folder.selectable !== false && (folder.is_system || folder.mail_account_id === recoveryAccount || folder.connected_account_ids?.includes(recoveryAccount))).map(folder =>
            <SelectItem key={folder.slug} value={folder.slug}>{folderName(folder)}</SelectItem>)}</SelectContent>
        </Select>
        <Button disabled={!recoveryAccount} onClick={() => onRecover(recoveryAccount, recoveryFolder)}>{t('Recover selected mail')}</Button>
      </div>}
    </div>
  );
}

/** The folders messages can move to, as the menu of its button (`children`): subfolders under their parent. */
export function MailMoveMenu({ targets, onMove, align = 'start', children }: { targets: MailFolderItem[]; onMove: (folder: MailFolderItem) => void; align?: 'start' | 'end'; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="max-h-[60vh] overflow-y-auto">
        {folderMenu(targets).map(({ folder, depth, text }) => (
          <DropdownMenuItem key={folder.id} disabled={folder.container} onClick={() => onMove(folder)} style={depth ? { paddingLeft: `${0.5 + depth * 1.25}rem` } : undefined}>
            <folder.icon className="mr-2 h-4 w-4" />{folder.container ? text : t('Move to {text}', { text })}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface ToolbarProps {
  emailCount: number;
  selection: MailListSelection;
  folderLabel: string;
  accountLabel: string;
  /** The selected account view; filters and search appear once there is one. */
  account: string | null;
  list: MailListView;
  bulk: MailBulkActions;
  /** Folders the checked messages can move to. */
  moveTargets: MailFolderItem[];
  syncControl: ReactNode;
  /** The checked messages are in a Download account's Trash and the rules allow deleting them for good. */
  canDeleteForGood?: boolean;
  /** On a phone Move opens the page's "Move to" sheet in place of the menu. */
  onMoveSheet?: () => void;
}

const chip = (on: boolean) => cn('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm touch:h-10 touch:px-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
  on ? 'bg-foreground text-background' : 'bg-muted text-foreground hover:bg-muted/70');

/**
 * The page header of Mail: folder and account, then a row with the unread
 * filter and search, or with the actions for checked messages.
 */
export function MailListToolbar({ emailCount, selection, folderLabel, accountLabel, account, list, bulk,
  moveTargets, syncControl, canDeleteForGood = false, onMoveSheet }: ToolbarProps) {
  const { selectedEmails, selectedIds } = selection;
  const [confirmForGood, setConfirmForGood] = useState(false);
  const selecting = selectedEmails.size > 0;
  const allSelected = emailCount > 0 && selectedEmails.size === emailCount;
  return (
    <PageHeader title={folderLabel} scope={accountLabel} actions={syncControl}>
      {(account || emailCount > 0) && <div className="flex min-h-12 flex-wrap items-center gap-2 px-4 pb-2 touch:gap-1.5 md:px-6">
        {emailCount > 0 && (
          <Button variant="ghost" size="icon-sm" className="shrink-0" onClick={selection.toggleAll}
            aria-label={allSelected ? t('Deselect all') : t('Select all')} title={allSelected ? t('Deselect all') : t('Select all')}>
            {allSelected ? <CheckSquare aria-hidden="true" className="text-accent" /> : <Square aria-hidden="true" />}
          </Button>
        )}
        {selecting ? <>
          <span className="mr-1 text-sm font-medium">{t('{size} selected', { size: selectedEmails.size })}</span>
          <div className="flex items-center gap-2 touch:gap-1.5">
            <Button variant="outline" size="sm" aria-label={t('Mark selected as read')} onClick={() => bulk.setRead(selectedIds, true)} disabled={bulk.readPending(selectedIds, true)}>
              <CheckCircle2 aria-hidden="true" /><span className="hidden sm:inline">{t('Read')}</span>
            </Button>
            <Button variant="outline" size="sm" aria-label={t('Mark selected as unread')} onClick={() => bulk.setRead(selectedIds, false)} disabled={bulk.readPending(selectedIds, false)}>
              <Mail aria-hidden="true" /><span className="hidden sm:inline">{t('Unread')}</span>
            </Button>
            <Button variant="outline" size="sm" aria-label={t('Star selected')} onClick={() => bulk.star(selectedIds)} disabled={bulk.starPending(selectedIds)}>
              <Star aria-hidden="true" /><span className="hidden sm:inline">{t('Star')}</span>
            </Button>
            {onMoveSheet ? <Button variant="outline" size="sm" aria-label={t('Move selected')} onClick={onMoveSheet}><FolderOpen aria-hidden="true" /></Button> : (
              <MailMoveMenu targets={moveTargets} onMove={folder => bulk.move(selectedIds, folder.id, undefined, folder.label)}>
                <Button variant="outline" size="sm" aria-label={t('Move selected')}><FolderOpen aria-hidden="true" /><span className="hidden sm:inline">{t('Move')}</span></Button>
              </MailMoveMenu>
            )}
            <Button variant="outline" size="sm" aria-label={t('Delete selected')} onClick={() => bulk.trash(selectedIds)} disabled={bulk.trashPending(selectedIds)}
              className="text-destructive hover:text-destructive">
              <Trash2 aria-hidden="true" /><span className="hidden sm:inline">{t('Delete')}</span>
            </Button>
            {canDeleteForGood && (
              <Button variant="outline" size="sm" aria-label={t('Delete selected for good')} onClick={() => setConfirmForGood(true)} disabled={bulk.deleteForGoodPending(selectedIds)}
                className="text-destructive hover:text-destructive">
                <XCircle aria-hidden="true" /><span className="hidden sm:inline">{t('Delete for good')}</span>
              </Button>
            )}
          </div>
          <AlertDialog open={confirmForGood && canDeleteForGood} onOpenChange={setConfirmForGood}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{bulk.expand(selectedIds).length === 1 ? t('Delete this message for good?') : t('Delete {count} messages for good?', { count: bulk.expand(selectedIds).length })}</AlertDialogTitle>
                <AlertDialogDescription>{t('UniHub\'s copy is deleted and cannot be restored. The copy on the mail server is not changed.')}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
                <AlertDialogAction onClick={() => bulk.deleteForGood(selectedIds)}>{t('Delete for good')}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </> : account && <>
          <button type="button" className={chip(list.showUnreadOnly)} aria-pressed={list.showUnreadOnly}
            onClick={() => list.setShowUnreadOnly(!list.showUnreadOnly)}>
            {t('Unread only')}
          </button>
          <div className="relative min-w-[160px] flex-1 md:max-w-md">
            <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" placeholder={t('Search mail')} aria-label={t('Search mail')} value={list.searchQuery}
              onChange={(e) => list.setSearchQuery(e.target.value)} className="h-9 pl-9 pr-9 touch:h-10 [&::-webkit-search-cancel-button]:hidden" />
            {list.searchQuery && (
              <Button variant="ghost" size="icon-xs" className="absolute right-1 top-1/2 -translate-y-1/2" aria-label={t('Clear search')}
                onClick={() => list.setSearchQuery('')}><X aria-hidden="true" /></Button>
            )}
          </div>
        </>}
      </div>}
    </PageHeader>
  );
}
