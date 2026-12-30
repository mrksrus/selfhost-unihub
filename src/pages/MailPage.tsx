import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlarmClock, PenSquare, Plus } from 'lucide-react';
import { bodyPending, captureMailFlagReconciler, fetchMailThread, mailQueryKeys, type Email } from '@/lib/mail-api';
import { selectUserSetting, userSettingsQueryOptions } from '@/lib/settings-api';
import { snoozeChoices, snoozeDescription } from '@/lib/mail-times';
import type { TaskSource } from '@/lib/email-tasks';
import { Button } from '@/components/ui/button';
import { MoveSheet, type MoveTarget } from '@/components/ui/move-sheet';
import { useToast } from '@/hooks/use-toast';
import { useUserTimezone } from '@/contexts/useAuth';
import { useIsMobile } from '@/hooks/use-mobile';
import { useMailAccounts } from '@/hooks/use-mail-queries';
import { useMailAccountSelection, useRememberedMailAccount } from '@/hooks/use-mail-account-selection';
import { useMailFolderView } from '@/hooks/use-mail-folder-view';
import { useMailListView } from '@/hooks/use-mail-list-view';
import { useMailListSelection, useMailListShortcuts } from '@/hooks/use-mail-list-selection';
import { useMailBulkActions } from '@/hooks/use-mail-bulk-actions';
import { useMailReader, useMailReaderRefresh } from '@/hooks/use-mail-reader';
import { useMailFlags } from '@/hooks/use-mail-flags';
import { useMailCompose } from '@/hooks/use-mail-compose';
import { useMailAccountEditor } from '@/hooks/use-mail-account-editor';
import { useMailAccountRemoval } from '@/hooks/use-mail-account-removal';
import { usePolicy } from '@/hooks/use-policies';
import { useMailSyncJobs } from '@/hooks/use-mail-sync-jobs';
import { useMailWritebacks } from '@/hooks/use-mail-writebacks';
import { useMailSnooze } from '@/hooks/use-mail-snooze';
import { useMailSchedule } from '@/hooks/use-mail-schedule';
import { useOfflineReadOnly } from '@/hooks/use-offline-read-only';
import { usePersistedFlag } from '@/hooks/use-persisted-flag';
import { useModules } from '@/hooks/use-modules';
import { MailAccountList, MailPanel } from '@/components/mail/MailPanel';
import { FloatingAction, PageShell } from '@/components/layout/PageShell';
import MailFolderNavigation from '@/components/mail/MailFolderNavigation';
import { MailLegacyRecovery, MailListToolbar } from '@/components/mail/MailListToolbar';
import { MailContextMenu, MailMessageList } from '@/components/mail/MailMessageList';
import { MailDragArea } from '@/components/mail/MailDragArea';
import { EmailTaskDialog } from '@/components/mail/EmailTaskDialog';
import { MailReader, MailReaderLoading } from '@/components/mail/MailReader';
import { MailComposeDialog, MailComposeDialogs, MailInlineCompose } from '@/components/mail/MailCompose';
import { MailAccountDialog } from '@/components/mail/MailAccountDialog';
import { MailAccountRemovalDialogs } from '@/components/mail/MailAccountRemovalDialogs';
import { MailFolderDialogs } from '@/components/mail/MailFolderDialogs';
import { MailSyncControl, type SyncPanelFocus } from '@/components/mail/MailSyncControl';
import { WhenDialog } from '@/components/mail/WhenPicker';
import { folderMenu, systemFolders, ALL_ACCOUNTS, LEGACY_ACCOUNT, ALL_MAIL, SNOOZED } from '@/components/mail/mail-page-model';
import { useSystemBack } from '@/hooks/use-system-back';
import { t } from '@/i18n';

/**
 * Mail: account/folder sidebar, message list and reader (side by side on wide
 * screens). This page wires the mail hooks to the mail components; behavior
 * lives in src/hooks/use-mail-* and src/components/mail/.
 */
const MailPage = () => {
  const { toast } = useToast();
  const timezone = useUserTimezone();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const isMobile = useIsMobile();
  const { accountId: activeMailAccountId, queryAccount: selectedAccount, selectAccount: setSelectedAccount } = useMailAccountSelection();
  const { data: accounts = [], isLoading: accountsLoading, isSuccess: accountsKnown } = useMailAccounts();
  const folderView = useMailFolderView(selectedAccount, accounts);
  const { selectedFolder, setSelectedFolder, folders, movableFolderIds } = folderView;
  useRememberedMailAccount(accountsKnown ? accounts : null, selectedAccount, setSelectedAccount, setSelectedFolder);
  // Legacy is hidden once empty, so do not stay in it (remembered, or after recovering the last message).
  useEffect(() => {
    if (selectedAccount === LEGACY_ACCOUNT && folderView.foldersLoaded && folderView.legacyCount === 0) {
      setSelectedAccount(ALL_ACCOUNTS);
      setSelectedFolder('inbox');
    }
  }, [selectedAccount, folderView.foldersLoaded, folderView.legacyCount, setSelectedAccount, setSelectedFolder]);

  const { selectedEmail, setSelectedEmail, isReaderLoading, closeReader, loadEmail } = useMailReader(selectedAccount);
  const { flagRequests, requestFlag } = useMailFlags(setSelectedEmail, (kind, message, unknown) => {
    toast({ title: unknown ? t('No answer from UniHub yet') : kind === 'read' ? t('Failed to update read status') : t('Failed to update star'), description: message, variant: 'destructive' });
  });
  const { refreshSettledEmail, supersedeRefresh } = useMailReaderRefresh(selectedEmail?.id, setSelectedEmail, !isReaderLoading && !!selectedEmail && bodyPending(selectedEmail));
  const accountEditor = useMailAccountEditor();
  const compose = useMailCompose({ activeMailAccountId, selectedAccount, isMobile });
  const accountRemoval = useMailAccountRemoval(() => setSelectedAccount(ALL_ACCOUNTS));
  const addAccountPolicy = usePolicy('accounts.add');
  const deleteForGoodPolicy = usePolicy('bin.delete');
  const [contextMenuEmail, setContextMenuEmail] = useState<{ email: Email; x: number; y: number } | null>(null);
  const [taskEmail, setTaskEmail] = useState<TaskSource | null>(null);
  // Tasks live in Calendar and ToDo: with that module off there is nowhere to add one.
  const addTask = useModules().isEnabled('calendar') ? setTaskEmail : undefined;
  const [folderDialogOpen, setFolderDialogOpen] = useState(false);
  const [moreFoldersOpen, setMoreFoldersOpen] = usePersistedFlag('unihub:mail:custom-folders-open', true);
  const { jobs: syncJobs, requestSync, syncingAccountIds, requestCancel, cancellingAccountIds } = useMailSyncJobs(accounts);
  const writebacks = useMailWritebacks(refreshSettledEmail);
  const [syncPanel, setSyncPanel] = useState<SyncPanelFocus | null>(null);
  // Offline is read-only: snooze and scheduled-send actions wait for a connection.
  const readOnly = useOfflineReadOnly();
  const snoozeTimes = useQuery({ ...userSettingsQueryOptions, select: selectUserSetting('snooze_choices') }).data ?? [];
  const threadedView = useQuery({ ...userSettingsQueryOptions, select: selectUserSetting('mail_threaded_view') }).data ?? false;
  const readOnOpen = (useQuery({ ...userSettingsQueryOptions, select: selectUserSetting('mail_mark_read') }).data ?? 'open') === 'open';
  const snooze = useMailSnooze({ onSnoozedAway: id => { if (selectedEmail?.id === id && !compose.isReplying) closeReader(); },
    onSnoozeChanged: (id, until) => setSelectedEmail(prev => prev?.id === id ? { ...prev, snoozed_until: until } : prev) });
  const schedule = useMailSchedule();
  // The message whose snooze time is being picked (row menu).
  const [snoozeTarget, setSnoozeTarget] = useState<Email | null>(null);

  const list = useMailListView(selectedAccount, selectedFolder);
  const { emails } = list;
  const selection = useMailListSelection(`${selectedAccount ?? ''}\n${selectedFolder}`, emails);
  const { selectedIds } = selection;
  const bulk = useMailBulkActions({ emails, threads: list.threads, selectedEmail, selectedFolder, requestFlag, clearSelection: selection.clearSelection,
    // The open message left this folder: close it, unless a reply is being written.
    onMovedAway: ids => { if (selectedEmail && ids.includes(selectedEmail.id) && !compose.isReplying) closeReader(); } });
  useMailListShortcuts(selection, emails, bulk.trash);

  // The list rows open the reader at once; a link without a row waits for the load.
  const rows = useRef(emails);
  rows.current = emails;
  const openDraft = compose.openDraftForCompose;
  const loadEmailForReader = React.useCallback((emailId: string) => {
    supersedeRefresh();
    const row = rows.current.find(email => email.id === emailId);
    return loadEmail(emailId, {
      onDraft: openDraft,
      reconcileEmail: captureMailFlagReconciler(queryClient),
      ...(readOnOpen ? {
        onMarkRead: (email: Email) => requestFlag(email, 'read', true),
        onUndoMarkRead: (email: Email) => requestFlag({ ...email, is_read: true }, 'read', false),
      } : {}),
      onError: (message) => toast({ title: t('Failed to load email'), description: message, variant: 'destructive' }),
    }, row);
  }, [loadEmail, supersedeRefresh, openDraft, requestFlag, queryClient, toast, readOnOpen]);

  // The conversation around the open message (threaded view). Keyed by the
  // message, so another message never shows this one's conversation.
  const thread = useQuery({
    queryKey: mailQueryKeys.thread(selectedEmail?.id ?? ''),
    queryFn: ({ signal }) => fetchMailThread(selectedEmail!.id, signal),
    enabled: threadedView && !!selectedEmail && !isReaderLoading,
    staleTime: 60000,
  });

  // Open a message linked from a notification, search or task, then drop the
  // parameter. React Router applies that URL change as a transition, so the page
  // renders again (with a new loadEmailForReader) before the link is gone; the
  // effect follows only the URL, or each such render would open the message
  // again, cancelling the load before and repeating the read mark.
  const openLinkedEmail = useRef(loadEmailForReader);
  openLinkedEmail.current = loadEmailForReader;
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const emailId = params.get('email');
    if (!emailId) return;

    void openLinkedEmail.current(emailId);
    params.delete('email');
    navigate({ pathname: location.pathname, search: params.toString(), hash: location.hash }, { replace: true });
  }, [location.pathname, location.search, location.hash, navigate]);

  // The attention tray links here to review mail decisions in the sync panel.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const review = params.get('review');
    if (!review) return;
    setSyncPanel(review === 'attention' || review === 'decision' ? review : 'default');
    params.delete('review');
    navigate({ pathname: location.pathname, search: params.toString(), hash: location.hash }, { replace: true });
  }, [location.pathname, location.search, location.hash, navigate]);

  // A notice or the attention tray links to an account's settings ("sign in again"): they open once the accounts are known.
  const editLinkedAccount = useRef(accountEditor.startEdit);
  editLinkedAccount.current = accountEditor.startEdit;
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const linked = accounts.find(account => account.id === params.get('account'));
    if (!params.has('account') || (!linked && accountsLoading)) return;
    if (linked) editLinkedAccount.current(linked);
    params.delete('account');
    navigate({ pathname: location.pathname, search: params.toString(), hash: location.hash }, { replace: true });
  }, [location.pathname, location.search, location.hash, navigate, accounts, accountsLoading]);

  // A task from the draft being written: the draft is saved first so the task can lead back to it.
  const addTaskFromDraft = async () => {
    let draft: Email | null = null;
    try { draft = await compose.saveCurrentDraft({ includeAttachments: true, quiet: true }); }
    catch (error) { toast({ title: t('Could not save the draft'), description: error instanceof Error ? error.message : undefined, variant: 'destructive' }); return; }
    const id = draft?.id ?? compose.activeDraftId;
    if (!id) { toast({ title: t('Write something first'), description: t('The draft is saved so the task can lead back to it.') }); return; }
    const account = accounts.find(entry => entry.id === compose.fromAccountId);
    setTaskEmail({ id, is_draft: true, subject: compose.composeForm.subject, from_name: account?.display_name ?? null, from_address: account?.email_address ?? '',
      received_at: new Date().toISOString(), attachments: draft?.attachments ?? compose.existingDraftAttachments });
  };

  const selectedAccountData = accounts.find(a => a.id === selectedAccount);
  const selectedFolderData = folders.find((folder) => folder.id === selectedFolder);
  const folderLabel = selectedFolder === ALL_MAIL ? t('All mail') : selectedFolder === SNOOZED ? t('Snoozed') : selectedFolder === 'starred' ? t('Starred') : selectedFolderData?.label || selectedFolder;
  const accountLabel = selectedAccount === LEGACY_ACCOUNT ? t('Legacy — needs review') : selectedAccount === ALL_ACCOUNTS
    ? t('All accounts')
    : selectedAccountData?.display_name || selectedAccountData?.email_address
      // Until the accounts are known and the remembered one is chosen (B-21).
      || (!selectedAccount && (accountsLoading || accounts.length > 0) ? t('Loading…') : t('No account selected'));
  const movableFolders = folders.filter(folder => movableFolderIds.includes(folder.id));
  // For the ticked messages: only what every one of their accounts has.
  const tickedFolders = movableFolders.filter(folder => !emails.some(email => selectedIds.includes(email.id) && folder.missingOn?.includes(email.mail_account_id)));
  // A message is dragged onto exactly the folders its Move menu offers.
  const dropTargets = readOnly ? [] : movableFolders.filter(folder => !folder.container && folder.id !== selectedFolder).map(folder => folder.id);
  // On a phone the ticked messages move through a sheet: the folders, with the open one marked, then Snooze for one message and Trash last.
  const [moveSheet, setMoveSheet] = useState(false);
  const ticked = selectedIds.length === 1 ? emails.find(email => email.id === selectedIds[0]) : undefined;
  const tickedAccount = accounts.find(account => account.id === ticked?.mail_account_id);
  const sheetTargets: MoveTarget[] = [
    ...folderMenu(tickedFolders.filter(folder => folder.id !== 'trash')).map(({ folder, depth, text }) => ({ id: folder.id, label: text, icon: folder.icon, depth,
      here: folder.id === selectedFolder, reason: folder.container ? t('Holds only folders') : null })),
    ...(ticked && !ticked.is_draft && ticked.folder !== 'drafts' ? [{ id: SNOOZED, label: t('Snooze until…'), icon: AlarmClock, reason: readOnly ? t('Not available offline') : null }] : []),
    ...movableFolders.filter(folder => folder.id === 'trash').map(folder => ({ id: folder.id, label: folder.label, icon: folder.icon, here: folder.id === selectedFolder })),
  ];
  const pickFromSheet = (id: string) => {
    if (id === SNOOZED) { if (ticked) setSnoozeTarget(ticked); }
    else if (id === 'trash') bulk.trash(selectedIds);
    else bulk.move(selectedIds, id, undefined, folders.find(folder => folder.id === id)?.label);
  };
  const senderAlreadyInContacts = selectedEmail
    ? compose.contactEmailSuggestions.some((suggestion) => suggestion.email.toLowerCase() === selectedEmail.from_address.toLowerCase())
    : false;

  const backFromReader = () => {
    if (compose.isReplying && compose.isDirty) {
      compose.closeComposeFlow();
      return;
    }
    closeReader();
    compose.resetComposeState();
  };
  useSystemBack(selectedEmail ? backFromReader : isReaderLoading && closeReader);

  const panel = (
    <MailPanel>
      <MailAccountList accounts={accounts} loading={accountsLoading} selectedAccount={selectedAccount} legacyCount={folderView.legacyCount}
        addAccount={<Button variant="ghost" size="icon-xs" aria-label={t('Add mail account')} title={addAccountPolicy.lock ?? t('Add mail account')} disabled={!!addAccountPolicy.lock}
          onClick={accountEditor.openAdd}>
          <Plus aria-hidden="true" />
        </Button>}
        onSelect={id => {
          setSelectedAccount(id);
          if (id === LEGACY_ACCOUNT) setSelectedFolder(ALL_MAIL);
        }}
        onEdit={accountEditor.startEdit}
        onRemove={account => {
          if (account.disconnected_at) void accountRemoval.openPurgePreview(account.id);
          else accountRemoval.requestDisconnect(account.id);
        }} />
      <MailFolderNavigation
        folders={folderView.folderFilters}
        systemIds={systemFolders.map(folder => folder.id)}
        selectedFolder={selectedFolder}
        accountLabel={accountLabel}
        unreadByFolder={folderView.unreadByFolder}
        onSelect={setSelectedFolder}
        onManage={() => setFolderDialogOpen(true)}
        dropTargets={dropTargets}
        moreOpen={moreFoldersOpen} onMoreOpen={setMoreFoldersOpen} canPin={!readOnly}
      />
    </MailPanel>
  );

  return (
    <MailDragArea selectedIds={selectedIds} subjectOf={id => emails.find(email => email.id === id)?.subject || t('(No subject)')}
      onDrop={(ids, folder, label) => { if (folder === 'trash') bulk.trash(ids); else bulk.move(ids, folder, undefined, label); }}>
    <PageShell panel={panel} panelLabel={t('Accounts and folders')}>
    <div className="relative flex h-full min-h-0 overflow-hidden">
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <MailListToolbar emailCount={emails.length}
          selection={selection} folderLabel={folderLabel} accountLabel={accountLabel} account={selectedAccount} list={list}
          bulk={bulk} moveTargets={tickedFolders.filter(folder => folder.id !== selectedFolder)} onMoveSheet={isMobile ? () => setMoveSheet(true) : undefined}
          canDeleteForGood={selectedFolder === 'trash' && !deleteForGoodPolicy.lock && selectedIds.length > 0 && bulk.expand(selectedIds).every(id => {
            const email = emails.find(item => item.id === id) ?? list.threads?.flatMap(thread => thread.messages ?? []).find(item => item.id === id);
            return !!email && accounts.some(account => account.id === email.mail_account_id && account.sync_mode === 'download');
          })}
          syncControl={
            <MailSyncControl accounts={accounts}
              viewAccountIds={activeMailAccountId ? [activeMailAccountId] : accounts.filter(account => account.is_active).map(account => account.id)}
              jobs={syncJobs.data ?? []} jobsError={syncJobs.isError} operations={writebacks.data ?? []} operationsError={writebacks.isError}
              syncing={syncingAccountIds} cancelling={cancellingAccountIds} onSync={requestSync} onCancel={requestCancel}
              panel={syncPanel} onPanelChange={setSyncPanel} touch={isMobile} />
          } />
        {selectedAccount === LEGACY_ACCOUNT && (
          <MailLegacyRecovery accounts={accounts} folders={folderView.mailFolders} selectedIds={selectedIds}
            onRecover={(accountId, folder) => bulk.move(selectedIds, folder, accountId)} />
        )}

        <MailMessageList account={selectedAccount} accountsLoading={accountsLoading} folder={selectedFolder} folderLabel={folderLabel} accountLabel={accountLabel}
          list={list} selection={selection} accounts={accounts} flagRequests={flagRequests} requestFlag={requestFlag}
          onOpen={loadEmailForReader} onContextMenu={(email, x, y) => setContextMenuEmail({ email, x, y })}
          onAddAccount={accountEditor.openAdd} snooze={snooze} schedule={schedule} readOnly={readOnly} draggable={dropTargets.length > 0}
          bulk={bulk} movableFolders={movableFolders} onDeleteDraft={compose.setDraftToDelete} onAddTask={addTask} />
        {/* At the foot of the list; an open message covers it wherever the reader takes the whole window. */}
        <FloatingAction>
          <Button onClick={compose.openCompose} aria-label={t('Compose')}><PenSquare aria-hidden="true" /><span className="max-md:hidden">{t('Compose')}</span></Button>
        </FloatingAction>
      </div>

      {isReaderLoading && !selectedEmail && <MailReaderLoading onCancel={closeReader} />}

      {contextMenuEmail && (
        <MailContextMenu target={contextMenuEmail} onClose={() => setContextMenuEmail(null)} requestFlag={requestFlag}
          movableFolders={movableFolders} bulk={bulk} onDeleteDraft={compose.setDraftToDelete} onAddTask={addTask}
          onSnooze={setSnoozeTarget} onUnsnooze={snooze.unsnooze} readOnly={readOnly} />
      )}
      <MoveSheet open={moveSheet && selectedIds.length > 0} onClose={() => setMoveSheet(false)} find={t('Find a folder')} targets={sheetTargets} onPick={pickFromSheet}
        moving={ticked ? [ticked.subject || t('(No subject)'), tickedAccount?.display_name || tickedAccount?.email_address].filter(Boolean).join(' · ') : t('{count} messages', { count: selectedIds.length })} />
      <WhenDialog open={!!snoozeTarget} onOpenChange={open => { if (!open) setSnoozeTarget(null); }} title={t('Snooze until')}
        description={snoozeDescription(snooze.keep)} choices={snoozeChoices(snoozeTimes)}
        confirmLabel={t('Snooze')} onPick={at => { if (snoozeTarget) snooze.snooze(snoozeTarget, at); }} />
      <WhenDialog open={!!schedule.picking} onOpenChange={open => { if (!open) schedule.setPicking(null); }} title={t('Send later')}
        description={t('The draft is sent at this time.')} initial={schedule.picking?.scheduled_send_status === 'scheduled' && schedule.picking.scheduled_send_at ? new Date(schedule.picking.scheduled_send_at) : null}
        confirmLabel={t('Schedule')} onPick={at => { if (schedule.picking) void schedule.reschedule(schedule.picking, at); }} />
      <EmailTaskDialog email={taskEmail} onClose={() => setTaskEmail(null)} timezone={timezone}
        onCreated={task => setSelectedEmail(prev => prev && prev.id === task.source_email?.email_id ? { ...prev, tasks: [...(prev.tasks ?? []), task] } : prev)} />

      <MailAccountRemovalDialogs removal={accountRemoval} accounts={accounts} />
      {/* Outside the panel, which is a closed sheet on a phone: a link to an account and the empty list's button open it there too. */}
      <MailAccountDialog editor={accountEditor} touch={isMobile} />

      {selectedEmail && (
        <MailReader email={selectedEmail} loading={isReaderLoading} accounts={accounts} location={`${accountLabel} / ${folderLabel}`}
          backLabel={t('Back to {accountLabel}, {folderLabel}', { accountLabel, folderLabel })} isMobile={isMobile} isReplying={compose.isReplying}
          flagRequests={flagRequests} requestFlag={requestFlag} senderInContacts={senderAlreadyInContacts}
          onBack={backFromReader}
          onReply={() => compose.startResponse(selectedEmail, 'reply')}
          onReplyAll={() => compose.startResponse(selectedEmail, 'replyAll')}
          onForward={() => compose.startResponse(selectedEmail, 'forward')}
          onAddTask={addTask && (() => addTask(selectedEmail))} timezone={timezone}
          snooze={{ choices: snoozeChoices(snoozeTimes), onSnooze: at => snooze.snooze(selectedEmail, at), onUnsnooze: () => snooze.unsnooze(selectedEmail),
            pending: snooze.isPending(selectedEmail.id), readOnly, keep: snooze.keep }}
          thread={threadedView ? thread.data ?? null : null}
          inlineCompose={!isMobile && compose.isReplying && <MailInlineCompose compose={compose} onAddTask={addTask && addTaskFromDraft} />} />
      )}

      <MailFolderDialogs open={folderDialogOpen} onOpenChange={setFolderDialogOpen} activeMailAccountId={activeMailAccountId}
        folders={folderView.visibleMailFolders} accounts={accounts} selectedFolder={selectedFolder} onSelectFolder={setSelectedFolder}
        onReset={readOnly ? undefined : () => setMoreFoldersOpen(false)} />

      <MailComposeDialogs compose={compose} />

      <MailComposeDialog compose={compose} accounts={accounts} isMobile={isMobile} onAddTask={addTask && addTaskFromDraft} />

    </div>
    </PageShell>
    </MailDragArea>
  );
};

export default MailPage;
