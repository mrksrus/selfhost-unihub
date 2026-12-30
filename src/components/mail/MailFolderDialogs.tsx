import { useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Edit, FolderInput, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { ApiError, hasCode } from '@/lib/api-error';
import { invalidateMailQueries, type FolderDeleteRequest, type FolderPartlyDeletedDetails, type MailAccount, type MailFolder } from '@/lib/mail-api';
import { useToast } from '@/hooks/use-toast';
import { useMoveFolder, usePinFolders } from '@/hooks/use-mail-queries';
import { useOfflineReadOnly } from '@/hooks/use-offline-read-only';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { folderDestinations, folderSite, orderMailFolders } from '@/components/mail/mail-page-model';
import { PendingDot } from '@/components/mail/MailPendingMark';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { t, tn } from '@/i18n';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Folders are created on this real account; none in combined or Legacy views. */
  activeMailAccountId: string | null;
  /** The folders visible for the selected account view. */
  folders: MailFolder[];
  accounts: MailAccount[];
  selectedFolder: string;
  onSelectFolder: (slug: string) => void;
  /** After "Reset folders" unpinned the folders shown: folds "More folders". Absent where nothing can be saved (offline). */
  onReset?: () => void;
}

/**
 * Folder management dialog. A folder on a mail server is renamed and moved there (Rename, and Move with the folder to
 * stand inside: the way without dragging), and deleting one here deletes the server copy too.
 */
export function MailFolderDialogs({ open, onOpenChange, activeMailAccountId, folders, accounts, selectedFolder, onSelectFolder, onReset }: Props) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [folderToDelete, setFolderToDelete] = useState<MailFolder | null>(null);
  const [deleteOnServer, setDeleteOnServer] = useState(false);
  // A folder deleted on some of its servers only: what happened on each.
  const [partlyDeleted, setPartlyDeleted] = useState<{ name: string; details: FolderPartlyDeletedDetails } | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  // The folder a new one goes inside; none makes it beside the account's other folders.
  const [inside, setInside] = useState(NOT_INSIDE);
  // As a tree, each with its whole name; a level that only holds folders can take a new folder but is nothing to manage.
  const rows = useMemo(() => orderMailFolders(folders).map(row => ({ ...row, site: folderSite(row.folder) })), [folders]);
  const nameOf = (folder: MailFolder) => rows.find(row => row.folder === folder)?.path ?? folder.display_name;
  const parents = rows.filter(row => !row.folder.is_system && row.folder.mail_account_id === activeMailAccountId);
  const subfolders = folders.filter(folder => folderToDelete && folder.parent_id === folderToDelete.id).length;
  // The row being renamed (`value`: the name typed) or moved (`value`: the folder chosen to stand inside, or the top level; none while nothing is chosen).
  const [editing, setEditing] = useState<{ slug: string; how: 'rename' | 'move'; value: string } | null>(null);
  const mover = useMoveFolder();
  const offline = useOfflineReadOnly();
  // The button that opened a row's edit takes the focus back when the edit ends.
  const opener = useRef<string | null>(null);
  const close = () => { opener.current = editing && `${editing.how}:${editing.slug}`; setEditing(null); };
  const focusBack = (key: string) => (button: HTMLButtonElement | null) => { if (button && opener.current === key) { opener.current = null; button.focus(); } };
  const save = () => {
    const row = rows.find(entry => entry.folder.slug === editing?.slug), into = rows.find(entry => entry.folder.id === editing?.value);
    if (!editing || !row) return;
    if (editing.how === 'rename') mover.mutate({ slug: editing.slug, label: row.name, name: editing.value.trim(), back: { name: row.name } });
    else mover.mutate({ slug: editing.slug, label: row.name, parentId: into?.folder.id ?? null, parentLabel: into?.name, back: { parentId: row.folder.parent_id ?? null } });
    close();
  };
  const pins = usePinFolders();
  // The accounts whose pins the list shows: the one in view, or each that pins a folder shown.
  const pinningAccounts = [...new Set(folders.flatMap(folder => Object.keys(folder.pins ?? {})))].filter(id => !activeMailAccountId || id === activeMailAccountId);

  const createFolder = useMutation({
    networkMode: 'always',
    mutationFn: async (displayName: string) => {
      const response = await api.post<{ folder: MailFolder; remoteFolder?: { status: string } }>('/mail/folders',
        { display_name: displayName, mail_account_id: activeMailAccountId, parent_id: parents.some(row => row.folder.id === inside) ? inside : undefined });
      if (response.error) throw new Error(response.error);
      return response.data;
    },
    onSuccess: (result) => {
      const folder = result?.folder;
      queryClient.invalidateQueries({ queryKey: ['mail-folders'] });
      queryClient.invalidateQueries({ queryKey: ['mail-unread-counts'] });
      if (folder?.slug) onSelectFolder(folder.slug);
      setNewFolderName('');
      toast({ title: t('Folder created for this account'), description: result?.remoteFolder?.status === 'partial' ? t('Saved locally. The mail provider could not create the folder; provider sync is not established yet.') : undefined });
    },
    onError: (error: Error) => {
      toast({ title: t('Failed to create folder'), description: error.message, variant: 'destructive' });
    },
  });

  const deleteFolder = useMutation({
    // Offline it fails at once and says so; the default would hold it and delete when the connection returns.
    networkMode: 'always',
    // The copies the person was shown go with the request: the server deletes only those, while each is still the folder shown.
    mutationFn: async ({ folder }: { folder: MailFolder }) => {
      const copies = folder.server_copies ?? [];
      const server = copies.length > 0;
      const body: FolderDeleteRequest | undefined = server ? { copies } : undefined;
      const response = await api.delete<{ deletedMessages: number; movedMessages: number }>(`/mail/folders/${encodeURIComponent(folder.slug)}${server ? '?server=1' : ''}`, body);
      if (response.error) throw new ApiError(response);
      return { slug: folder.slug, server, deleted: response.data?.deletedMessages ?? 0, moved: response.data?.movedMessages ?? 0 };
    },
    onSuccess: ({ slug, server, deleted, moved }) => {
      void invalidateMailQueries(queryClient);
      if (selectedFolder === slug) onSelectFolder('inbox');
      const parts = [];
      if (server) parts.push(tn('{count} message was deleted on the server.', '{count} messages were deleted on the server.', deleted));
      if (moved > 0 || !server) parts.push(server ? tn('{count} message stayed and was filed again.', '{count} messages stayed and were filed again.', moved)
        : tn('{count} message moved back to Inbox.', '{count} messages moved back to Inbox.', moved));
      toast({ title: server ? t('Folder deleted on the server') : t('Folder deleted'), description: parts.join(' ') });
    },
    onError: (error: Error, { folder }) => {
      // Whatever the answer, the folders are read again: a part may have gone, or the server holds something else now.
      void invalidateMailQueries(queryClient);
      // Deleted on some servers only (409), or a server that never answered its DELETE (502): each server's result.
      if ((hasCode(error, 'FOLDER_PARTLY_DELETED') || hasCode(error, 'MAIL_SERVER_ERROR')) && Array.isArray((error.details as FolderPartlyDeletedDetails | undefined)?.copies)) {
        setPartlyDeleted({ name: folder.display_name, details: error.details as FolderPartlyDeletedDetails });
        return;
      }
      // Nothing deleted: the mail server failed or refused (502, in UniHub's words), the folder changed since it was
      // shown (FOLDER_CHANGED), the account changed meanwhile, a rule, Mail off or a restore refused. The server's sentence says which.
      toast({ title: t('Folder not deleted'), description: error.message, variant: 'destructive', duration: 10000 });
    },
  });

  // A folder is on the server when the listing names server copies of it; deleting it deletes those. (An offline
  // copy of the list has none; there the connected accounts tell, and nothing can be deleted until back online.)
  const serverAccountIds = [...new Set(folderToDelete?.server_copies ? folderToDelete.server_copies.map(copy => copy.account_id)
    : [folderToDelete?.mail_account_id, ...(folderToDelete?.connected_account_ids ?? [])].filter((id): id is string => !!id))];
  const onServer = serverAccountIds.length > 0;
  const serverAccounts = serverAccountIds.map(id => accounts.find(account => account.id === id)?.email_address).filter(Boolean).join(', ');
  const total = folderToDelete?.total_count ?? 0;


  return <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('Mail folders')}</DialogTitle>
          <DialogDescription>
            {t('Select one mail account to create a folder on that account. In Sync mode, new moves to connected server folders also move mail on the server. Download mode, local copies and Legacy mail keep moves local. Existing server folders are connected during sync. A folder on a mail server can be renamed and moved here, and deleted together with its server copy.')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {!activeMailAccountId && <p className="text-sm text-muted-foreground">{t('Choose a mail account in the sidebar before adding a folder.')}</p>}
          <div className="flex gap-2">
            <Input
              value={newFolderName}
              onChange={(event) => setNewFolderName(event.target.value)}
              placeholder={t('New folder name')}
            />
            <Button
              type="button"
              onClick={() => {
                const name = newFolderName.trim();
                if (name) createFolder.mutate(name);
              }}
              disabled={offline || createFolder.isPending || !newFolderName.trim() || !activeMailAccountId}
              title={offline ? t('Not available offline') : undefined}
            >
              <Plus className="h-4 w-4 mr-2" />
              {t('Add')}
            </Button>
          </div>
          {activeMailAccountId && parents.length > 0 && <div className="flex items-center gap-3">
            <Label htmlFor="new-folder-inside" className="shrink-0">{t('Inside')}</Label>
            <Inside id="new-folder-inside" value={parents.some(row => row.folder.id === inside) ? inside : NOT_INSIDE} onChange={setInside} none={t('No folder')} rows={parents} />
          </div>}
          {onReset && <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">{activeMailAccountId ? t('Unpins every folder of this account and folds "More folders". No folder and no message is touched.') : t('Unpins every folder shown here and folds "More folders". No folder and no message is touched.')}</p>
            <Button type="button" variant="outline" className="shrink-0" disabled={pins.isPending}
              onClick={() => { for (const account of pinningAccounts) pins.mutate({ account, refs: [] }); onReset(); toast({ title: t('Folders reset') }); }}>
              <RotateCcw className="h-4 w-4 mr-2" />
              {t('Reset folders')}
            </Button>
          </div>}
          <div className="space-y-2 max-h-[360px] overflow-y-auto">
            {rows.filter(row => row.folder.selectable !== false).map(row => {
              const { folder, path, site } = row, edit = editing?.slug === folder.slug ? editing : null;
              // Why this folder is not renamed or moved here; a folder only UniHub has is renamed, and has no place to move to.
              const lock = offline ? t('Not available offline')
                : folder.is_system || folder.special_use ? t('System folders cannot be moved or renamed')
                : folders.some(other => other.moving && other.mail_account_id === folder.mail_account_id) ? t('A folder of this account is still being moved')
                  : folder.server_copies?.length && !site?.movable ? t('Rename or move this folder at your mail provider') : null;
              const changed = edit?.how === 'rename' ? !!edit.value.trim() && edit.value.trim() !== row.name : !!edit?.value && edit.value !== (folder.parent_id ?? NOT_INSIDE);
              return (
                <div key={folder.slug} className="flex flex-wrap items-center gap-2 rounded-row bg-muted px-3 py-2">
                  {edit?.how === 'rename' ? (
                    <Input value={edit.value} onChange={event => setEditing({ ...edit, value: event.target.value })}
                      // Not the Enter's default: the Rename button gets the focus back and would be pressed by it.
                      onKeyDown={event => { if (event.key === 'Enter' && changed) { event.preventDefault(); save(); } }}
                      autoFocus aria-label={t('New name of {path}', { path })} className="h-8 min-w-0 flex-1 bg-card" />
                  ) : (
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-sm truncate">{path}</p>
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        {folder.moving ? <><PendingDot />{t('Waiting for the mail server. If this stays, sync the account.')}</>
                          : <>{tn('{count} messages •', '{count} messages •', folder.total_count || 0)} {folder.is_system ? t('system') : folder.mail_account_id ? accounts.find(account => account.id === folder.mail_account_id)?.email_address : t('Shared server folder')}</>}
                      </p>
                    </div>
                  )}
                  {edit?.how === 'move' && <div className="order-last flex w-full items-center gap-3">
                    <span aria-hidden="true" className="shrink-0 text-sm font-medium">{t('Inside')}</span>
                    <Inside label={t('Move {path} inside', { path })} className="bg-card" value={edit.value} onChange={value => setEditing({ ...edit, value })} none={t('Top level')} rows={folderDestinations(rows, row)} />
                  </div>}
                  {edit ? (
                    <>
                      <Button type="button" size="sm" onClick={save} disabled={!changed || offline}>{edit.how === 'move' ? t('Move') : t('Save')}</Button>
                      <Button type="button" size="sm" variant="ghost" onClick={close}>{t('Cancel')}</Button>
                    </>
                  ) : (
                    <>
                      <Button ref={focusBack(`rename:${folder.slug}`)} type="button" size="icon" variant="ghost" onClick={() => setEditing({ slug: folder.slug, how: 'rename', value: row.name })}
                        disabled={!!lock} aria-label={t('Rename {path}', { path })} title={lock ?? t('Rename')}>
                        <Edit className="h-4 w-4" />
                      </Button>
                      <Button ref={focusBack(`move:${folder.slug}`)} type="button" size="icon" variant="ghost"
                        // A folder inside one that cannot be chosen (the Inbox) opens with nothing chosen: the top level is a move for it.
                        onClick={() => setEditing({ slug: folder.slug, how: 'move', value: !folder.parent_id ? NOT_INSIDE : folderDestinations(rows, row).find(place => place.folder.id === folder.parent_id)?.folder.id ?? '' })}
                        disabled={!!lock || !site?.movable} aria-label={t('Move {path}', { path })} title={lock ?? (site?.movable ? t('Move') : t('Only a folder on a mail server can be moved'))}>
                        <FolderInput className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() => { setDeleteOnServer(false); setFolderToDelete(folder); }}
                        disabled={folder.is_system || offline}
                        aria-label={t('Delete {path}', { path })}
                        title={offline ? t('Not available offline') : folder.is_system ? t('System folders cannot be deleted') : t('Delete folder')}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </DialogContent>
    </Dialog>

    <AlertDialog open={!!folderToDelete} onOpenChange={(open) => !open && setFolderToDelete(null)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{subfolders ? (folderToDelete ? t('{name} has subfolders', { name: nameOf(folderToDelete) }) : t('This folder has subfolders'))
            : folderToDelete ? t('Delete {name}?', { name: nameOf(folderToDelete) }) : t('Delete this folder?')}</AlertDialogTitle>
          <AlertDialogDescription>
            {subfolders === 1 ? t('Delete its subfolder first. Mail servers differ in what they do with the subfolders of a deleted folder, so UniHub deletes one folder at a time.')
              : subfolders ? t('Delete its {count} subfolders first. Mail servers differ in what they do with the subfolders of a deleted folder, so UniHub deletes one folder at a time.', { count: subfolders })
              : onServer && !total ? t('This folder is on the mail server ({accounts}), so it can only be deleted together with the server copy. This cannot be undone.', { accounts: serverAccounts || t('your account') })
              : onServer
              ? tn('This folder is on the mail server ({accounts}), so it can only be deleted together with the server copy. {count} message in it goes with it; a message the server still has elsewhere, a draft or a local copy stays and is filed again. This cannot be undone.',
                'This folder is on the mail server ({accounts}), so it can only be deleted together with the server copy. {count} messages in it go with it; a message the server still has elsewhere, a draft or a local copy stays and is filed again. This cannot be undone.',
                total, { accounts: serverAccounts || t('your account') })
              : tn('{count} message and the rules filing into it move back to Inbox.', '{count} messages and the rules filing into it move back to Inbox.', total)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {onServer && !subfolders && (
          <label className="flex items-start gap-3 rounded-row bg-muted p-3 text-sm">
            <Checkbox checked={deleteOnServer} onCheckedChange={value => setDeleteOnServer(value === true)} className="mt-0.5" />
            <span>{t('Delete it on the mail server as well, with its messages')}</span>
          </label>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{subfolders ? t('Close') : t('Cancel')}</AlertDialogCancel>
          {!subfolders && <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            disabled={onServer && !deleteOnServer}
            onClick={() => {
              if (folderToDelete) {
                deleteFolder.mutate({ folder: folderToDelete });
                setFolderToDelete(null);
              }
            }}
          >
            {onServer ? t('Delete on server and in UniHub') : t('Delete folder')}
          </AlertDialogAction>}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <AlertDialog open={!!partlyDeleted} onOpenChange={(open) => !open && setPartlyDeleted(null)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {partlyDeleted?.details.copies.every(copy => copy.outcome === 'deleted')
              ? t('{name} was deleted on the mail server', { name: partlyDeleted.name })
              : partlyDeleted?.details.copies.some(copy => copy.outcome === 'deleted')
                ? t('{name} was deleted on some servers only', { name: partlyDeleted.name })
                : partlyDeleted?.name ? t('{name} may not have been deleted', { name: partlyDeleted.name }) : t('The folder may not have been deleted')}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {partlyDeleted?.details.copies.some(copy => copy.outcome === 'unknown')
              ? t('A server did not answer. Refresh the folders to see what is still there.')
              : partlyDeleted?.details.settled === false
                ? t('UniHub could not update its own copy yet. Delete the folder again to finish.')
                : t('It stays in UniHub for the servers that still have it.')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="rounded-row bg-muted text-sm" aria-label={t('Result on each mail server')}>
          {partlyDeleted?.details.copies.map(copy => (
            <li key={`${copy.account_id}:${copy.email_address}`} className="px-3 py-2">
              <p className="truncate font-medium">{copy.email_address}</p>
              <p className={copy.outcome === 'deleted' ? 'text-muted-foreground' : 'text-warning'}>{COPY_OUTCOME[copy.outcome]}</p>
            </li>
          ))}
        </ul>
        <AlertDialogFooter>
          <AlertDialogAction onClick={() => setPartlyDeleted(null)}>{t('Close')}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}

const NOT_INSIDE = 'none';

type InsideRow = { folder: MailFolder; depth: number; name: string; path: string };
/** The folder another one is made or moved inside, as a tree; `none` are the words for no folder. */
function Inside({ id, label, className, value, onChange, none, rows }: { id?: string; label?: string; className?: string; value: string; onChange: (value: string) => void; none: string; rows: InsideRow[] }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} aria-label={label} className={className}><SelectValue placeholder={t('Choose a place')} /></SelectTrigger>
      <SelectContent>
        <SelectItem value={NOT_INSIDE}>{none}</SelectItem>
        {rows.map(row => <SelectItem key={row.folder.id} value={row.folder.id} style={row.depth ? { paddingLeft: `${2 + row.depth * 1.25}rem` } : undefined}>{row.depth ? row.name : row.path}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

// What each server's copy needs after a partial delete, in the person's words.
const COPY_OUTCOME: Record<FolderPartlyDeletedDetails['copies'][number]['outcome'], string> = {
  deleted: t('Deleted'),
  changed: t('Not deleted: the folder changed on this server since it was shown. Check it, then delete it again.'),
  failed: t('Not deleted: the server did not delete it. Try again later.'),
  unknown: t('Unknown: the server did not answer. Refresh the folders to see whether it is still there.'),
  not_tried: t('Not deleted: stopped after an earlier server failed. Delete the folder again.'),
};
