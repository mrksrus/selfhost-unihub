import { useEffect, useMemo, useState } from 'react';
import { AlarmClock, FolderOpen, Mail, ShieldAlert } from 'lucide-react';
import type { MailAccount } from '@/lib/mail-api';
import { useFoldersBeingMoved, useMailFolders, useMailUnreadCounts } from '@/hooks/use-mail-queries';
import { ALL_ACCOUNTS, ALL_MAIL, LEGACY_ACCOUNT, SNOOZED, folderSite, orderMailFolders, systemFolders, type FolderMode, type MailFolderItem } from '@/components/mail/mail-page-model';
import { t } from '@/i18n';

/**
 * The selected folder and the folders shown for the selected account view
 * (one account, all accounts, or Legacy), with move targets and unread counts.
 */
export function useMailFolderView(selectedAccount: string | null, accounts: MailAccount[]) {
  const [selectedFolder, setSelectedFolder] = useState<FolderMode>('inbox');
  const { data: loadedFolders, isError: foldersFailed } = useMailFolders();
  // A folder whose move is still on its way to UniHub counts as moving, as one the server lists so.
  const sent = useFoldersBeingMoved();
  const mailFolders = useMemo(() => (loadedFolders ?? []).map(folder => sent.includes(folder.slug) ? { ...folder, moving: true } : folder), [loadedFolders, sent]);
  const foldersLoaded = loadedFolders !== undefined;

  // null: unknown because the folders could not be loaded, so Legacy stays reachable.
  const legacyCount = !foldersLoaded && foldersFailed ? null
    : mailFolders.reduce((total, folder) => total + (folder.legacy_count || 0), 0);
  const visibleMailFolders = useMemo(() => mailFolders.filter(folder => {
    if (selectedAccount === LEGACY_ACCOUNT) return (folder.legacy_count || 0) > 0;
    if (folder.is_system) return true;
    const linked = folder.connected_account_ids || [];
    if (selectedAccount === ALL_ACCOUNTS) return !!folder.mail_account_id || linked.length > 0 || (folder.legacy_count || 0) > 0;
    return folder.mail_account_id === selectedAccount || linked.includes(selectedAccount || '');
  }), [mailFolders, selectedAccount]);

  const folders = useMemo<MailFolderItem[]>(() => {
    const systemBySlug = new Map(systemFolders.map(folder => [folder.id, folder]));
    // A Sync account whose folders the server has listed. Trash is made there when something is deleted.
    const listed = accounts.filter(account => account.sync_mode === 'sync' && account.is_active && mailFolders.some(folder => folder.connected_account_ids?.includes(account.id)));
    if (mailFolders.length === 0) return systemFolders.map(folder => ({ ...folder, legacy: false, accountId: null as string | null }));
    return orderMailFolders(visibleMailFolders, mailFolders).map(({ folder, parent, name, path }) => {
      const container = folder.selectable === false;
      const systemFolder = systemBySlug.get(folder.special_use || folder.slug);
      const account = accounts.find(account => account.id === folder.mail_account_id);
      // Pins are a mail account's: the one in view, or in the view of all accounts the folder's own.
      const pinAccount = folder.is_system || container || selectedAccount === LEGACY_ACCOUNT ? -1 : accounts.findIndex(entry => entry.id === (selectedAccount === ALL_ACCOUNTS ? folder.mail_account_id : selectedAccount));
      const place = folder.pins?.[accounts[pinAccount]?.id];
      return {
        id: folder.slug,
        label: selectedAccount === ALL_ACCOUNTS && account ? `${path} · ${account.email_address}` : path,
        name, parent: parent?.slug ?? null, container,
        icon: folder.special_use === 'junk' ? ShieldAlert : systemFolder?.icon || FolderOpen,
        legacy: false,
        accountId: folder.mail_account_id || null,
        missingOn: folder.is_system && folder.slug !== 'trash' ? listed.filter(account => !folder.connected_account_ids?.includes(account.id)).map(account => account.id) : [],
        pin: pinAccount === -1 ? undefined : { account: accounts[pinAccount].id, ref: `folder:${folder.id}` as const, place: place === undefined ? null : pinAccount * 1000 + place },
        site: selectedAccount === LEGACY_ACCOUNT ? undefined : folderSite(folder), moving: folder.moving,
      };
    }).sort((a, b) => Number(a.legacy) - Number(b.legacy));
  }, [mailFolders, visibleMailFolders, selectedAccount, accounts]);

  useEffect(() => {
    if (mailFolders.length && selectedFolder !== ALL_MAIL && selectedFolder !== 'starred' && selectedFolder !== SNOOZED && !visibleMailFolders.some(folder => folder.slug === selectedFolder)) {
      setSelectedFolder(selectedAccount === LEGACY_ACCOUNT ? ALL_MAIL : 'inbox');
    }
  }, [mailFolders, visibleMailFolders, selectedFolder, selectedAccount]);

  const folderFilters = useMemo<MailFolderItem[]>(() => {
    // Starred is a virtual IMAP flag view, not a physical mailbox row; Snoozed
    // lists the messages waiting to come back (they keep their folders).
    const starred = { ...systemFolders.find(folder => folder.id === 'starred')!, legacy: false, accountId: null };
    const snoozed: MailFolderItem = { id: SNOOZED, label: t('Snoozed'), icon: AlarmClock, legacy: false, accountId: null };
    const listedFolders = folders.filter(folder => folder.id !== 'starred');
    const insertAfter = listedFolders.findIndex(folder => folder.id === 'drafts') + 1;
    const orderedFolders = selectedAccount === LEGACY_ACCOUNT ? listedFolders : [
      ...listedFolders.slice(0, Math.max(insertAfter, 0)),
      starred,
      snoozed,
      ...listedFolders.slice(Math.max(insertAfter, 0)),
    ];
    return [{ id: ALL_MAIL, label: t('All mail'), icon: Mail, legacy: false, accountId: null }, ...orderedFolders];
  }, [folders, selectedAccount]);

  const movableFolderIds = useMemo(() => {
    if (selectedAccount === LEGACY_ACCOUNT) return [];
    const viewed = accounts.filter(account => selectedAccount === ALL_ACCOUNTS || account.id === selectedAccount);
    return folders.filter(folder => (!folder.accountId || folder.accountId === selectedAccount) && !(viewed.length && viewed.every(account => folder.missingOn?.includes(account.id))))
      .map(folder => folder.id).filter(folderId => folderId !== 'starred' && folderId !== SNOOZED);
  }, [folders, selectedAccount, accounts]);

  const { data: unreadCountsData } = useMailUnreadCounts(selectedAccount);
  const unreadByFolder = unreadCountsData?.unreadByFolder || {};

  return {
    selectedFolder, setSelectedFolder, mailFolders, foldersLoaded, legacyCount, visibleMailFolders, folders, folderFilters, movableFolderIds, unreadByFolder,
  };
}
