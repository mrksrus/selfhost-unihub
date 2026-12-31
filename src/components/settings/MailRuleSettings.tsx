import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { mailRulesApi, senderCandidatesQueryKey, senderRulesQueryKey, type MailSenderRule, type RuleInput } from '@/lib/mail-rules-api';
import { invalidateMailQueries } from '@/lib/mail-api';
import { useMailAccounts, useMailFolders } from '@/hooks/use-mail-queries';
import { looksLikeAddress, recipientAddress } from '@/lib/recipient-chips';
import { orderMailFolders } from '@/components/mail/mail-page-model';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { t, tn } from '@/i18n';
import { formatDate } from '@/i18n/format';
import { rich } from '@/i18n/rich';

/** `rule.match_value` is empty for a rule whose sender is typed in the dialog. */
type Editing = { id?: string; rule: RuleInput } | null;

const selectClass = 'h-10 w-full rounded-field bg-muted px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

const strong = (text: string) => <span className="font-medium text-foreground">{text}</span>;

/** What was typed as "Sender or domain": an address is one sender, a bare domain everyone at it; null for neither. */
function typedSender(text: string): Pick<RuleInput, 'match_type' | 'match_value'> | null {
  const value = recipientAddress(text).toLowerCase();
  if (looksLikeAddress(value)) return { match_type: 'email', match_value: value };
  const domain = value.replace(/^@/, '');
  return /^[^\s@.]+(\.[^\s@.]+)+$/.test(domain) ? { match_type: 'domain', match_value: domain } : null;
}

function lastSeen(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : t('last {date}', { date: formatDate(date, { year: 'numeric', month: 'numeric', day: 'numeric' }) });
}

export default function MailRuleSettings() {
  const client = useQueryClient();
  const { toast } = useToast();
  const [editing, setEditing] = useState<Editing>(null);
  const [sortCursor, setSortCursor] = useState<string | null>(null);
  const candidates = useQuery({ queryKey: senderCandidatesQueryKey, queryFn: ({ signal }) => mailRulesApi.candidates(signal) });
  const rules = useQuery({ queryKey: senderRulesQueryKey, queryFn: ({ signal }) => mailRulesApi.list(signal) });
  const { data: accounts = [] } = useMailAccounts();
  const { data: folderRows = [] } = useMailFolders();
  // Folders are listed per account; a rule names the folder by its slug.
  // As a tree: a subfolder under its parent, a level that only holds folders greyed.
  const folders = useMemo(() => orderMailFolders([...new Map(folderRows.map(folder => [folder.slug, folder])).values()])
    .map(row => ({ slug: row.folder.slug, path: row.path, name: row.name, depth: row.depth, container: row.folder.selectable === false })), [folderRows]);
  const folderName = (slug: string) => folders.find(folder => folder.slug === slug)?.path || slug;

  const refresh = () => client.invalidateQueries({ queryKey: senderRulesQueryKey });
  const failed = (title: string) => (error: Error) => toast({ title, description: error.message, variant: 'destructive' });

  const save = useMutation({
    mutationFn: ({ id, rule }: { id?: string; rule: RuleInput }) => mailRulesApi.save(id, rule),
    onSuccess: (_data, { id }) => { void refresh(); setEditing(null); toast({ title: id ? t('Rule saved') : t('Rule added') }); },
    onError: failed(t('Could not save the rule')),
  });
  const remove = useMutation({
    mutationFn: (id: string) => mailRulesApi.remove(id),
    onSuccess: () => { void refresh(); setEditing(null); toast({ title: t('Rule deleted') }); },
    onError: failed(t('Could not delete the rule')),
  });
  const sort = useMutation({
    mutationFn: () => mailRulesApi.sortInbox(sortCursor),
    onSuccess: result => {
      setSortCursor(result?.complete === false && result.next_cursor ? result.next_cursor : null);
      void invalidateMailQueries(client);
      const details = [
        t('{moved} of {scanned} inbox emails moved.', { moved: result?.applied ?? 0, scanned: result?.scanned ?? 0 }),
        result?.queued ? t('{queued} also move on the mail server.', { queued: result.queued }) : '',
        result?.skipped ? t('{skipped} skipped because they changed meanwhile or the folder is not on that server.', { skipped: result.skipped }) : '',
      ].filter(Boolean).join(' ');
      toast({ title: result?.complete === false ? t('Sorted part of the inbox') : t('Inbox sorted'), description: details });
    },
    onError: failed(t('Could not sort the inbox')),
  });

  const edit = (match_type: RuleInput['match_type'], match_value: string, existing?: MailSenderRule | null) => setEditing({
    id: existing?.id,
    rule: {
      match_type, match_value,
      target_folder: existing?.target_folder || 'marketing',
      mail_account_id: existing?.mail_account_id || null,
      priority: typeof existing?.priority === 'number' ? existing.priority : 100,
      is_active: existing ? !!existing.is_active : true,
    },
  });

  const ruleText = (rule: MailSenderRule) => {
    const folder = folderName(rule.target_folder);
    if (!rule.is_active) return t('Rule paused ({folder})', { folder });
    if (!rule.mail_account_id) return t('Moves to {folder}', { folder });
    return rule.account_email ? t('Moves to {folder} in {account}', { folder, account: rule.account_email }) : t('Moves to {folder} in one account', { folder });
  };

  const ruleButton = (label: string, onClick: () => void) => <Button variant="ghost" size="sm" className="text-accent hover:text-accent" onClick={onClick}>{label}</Button>;

  const ruleRows = () => {
    if (rules.isLoading) return <SettingsBlock><LoadingState compact label={t('Loading…')} /></SettingsBlock>;
    if (rules.isLoadingError) return <SettingsBlock><ErrorState title={t('Could not load the rules')} error={rules.error} onRetry={() => void rules.refetch()} retrying={rules.isFetching} /></SettingsBlock>;
    if (!rules.data?.length) return <SettingsBlock><p className="text-sm text-muted-foreground">{t('No rules yet. Add one here, or from a sender below.')}</p></SettingsBlock>;
    // By sender; the rule for all accounts before those for one.
    return [...rules.data].sort((a, b) => a.match_value.localeCompare(b.match_value) || (a.account_email ?? '').localeCompare(b.account_email ?? '')).map(rule => (
      <SettingsRow key={rule.id} label={<span className="break-all">{rule.match_value}</span>} description={ruleText(rule)}>
        {ruleButton(t('Edit rule'), () => edit(rule.match_type, rule.match_value, rule))}
      </SettingsRow>
    ));
  };

  const list = (kind: 'domains' | 'senders') => {
    // Without the rules a row could not say whether its sender has one.
    if (candidates.isLoading || rules.isLoading) return <SettingsBlock><LoadingState compact label={t('Loading…')} /></SettingsBlock>;

    if (candidates.isLoadingError) return <SettingsBlock><ErrorState title={t('Could not load senders')} error={candidates.error} onRetry={() => void candidates.refetch()} retrying={candidates.isFetching} /></SettingsBlock>;
    const rows = kind === 'domains'
      ? (candidates.data?.domains ?? []).map(entry => ({ key: entry.domain, label: entry.domain, sub: null as string | null, type: 'domain' as const, value: entry.domain, ...entry }))
      : (candidates.data?.senders ?? []).map(entry => ({ key: entry.sender_email, label: entry.sender_name || entry.sender_email, sub: entry.sender_name ? entry.sender_email : null, type: 'email' as const, value: entry.sender_email, ...entry }));
    if (rows.length === 0) return <SettingsBlock><p className="text-sm text-muted-foreground">{t('Nothing yet. Senders appear here once mail has synced.')}</p></SettingsBlock>;
    return rows.map(row => ({ ...row, rules: (rules.data ?? []).filter(rule => rule.match_type === row.type && rule.match_value === row.value) })).map(row => (
      <SettingsRow key={row.key} label={row.label}
        description={<>
          {row.sub && <span className="block truncate">{row.sub}</span>}
          <span>{[tn('{count} email', '{count} emails', row.email_count), lastSeen(row.last_received_at)].filter(Boolean).join(', ')}</span>
          {row.rules.length > 0 && <span className="block text-foreground">{row.rules.length === 1 ? ruleText(row.rules[0]) : tn('{count} rule', '{count} rules', row.rules.length)}</span>}
        </>}>
        {/* Several, one per account, are edited under Your rules. */}
        {row.rules.length < 2 && ruleButton(row.rules.length ? t('Edit rule') : t('Add rule'), () => edit(row.type, row.value, row.rules[0]))}
      </SettingsRow>
    ));
  };

  return (
    <>
      <SettingsSection title={t('Sender rules')} description={t('Move mail from a domain or sender into a folder when you press Sort now.')}>
        <SettingsRow label={t('Sort the inbox')} description={sortCursor ? t('Part of the inbox is sorted.') : t('Apply the rules to mail already in the inbox.')}>
          <Button variant="outline" onClick={() => sort.mutate()} disabled={sort.isPending}>
            {sort.isPending && <Loader2 aria-hidden="true" className="animate-spin" />}{sortCursor ? t('Continue sorting') : t('Sort now')}
          </Button>
        </SettingsRow>
      </SettingsSection>
      <SettingsSection title={t('Your rules')} action={<Button variant="outline" size="sm" onClick={() => edit('email', '')}>{t('Add rule…')}</Button>}>
        {ruleRows()}
      </SettingsSection>
      {!rules.error && <>
        <SettingsSection title={t('Frequent domains')}>
          {list('domains')}
        </SettingsSection>
        <SettingsSection title={t('Frequent senders')}>
          {list('senders')}
        </SettingsSection>
      </>}

      <RuleDialog editing={editing} onClose={() => setEditing(null)} accounts={accounts} folders={folders}
        saving={save.isPending || remove.isPending}
        onSave={(id, rule) => save.mutate({ id, rule })} onDelete={id => remove.mutate(id)} />
    </>
  );
}

function RuleDialog({ editing, onClose, accounts, folders, saving, onSave, onDelete }: {
  editing: Editing; onClose: () => void; saving: boolean;
  accounts: { id: string; email_address: string; display_name?: string | null }[];
  folders: { slug: string; path: string; name: string; depth: number; container: boolean }[];
  onSave: (id: string | undefined, rule: RuleInput) => void; onDelete: (id: string) => void;
}) {
  const [rule, setRule] = useState<RuleInput | null>(editing?.rule ?? null);
  const [typed, setTyped] = useState('');
  const [refused, setRefused] = useState(false);
  useEffect(() => { setRule(editing?.rule ?? null); setTyped(''); setRefused(false); }, [editing]);
  const typing = !!editing && !editing.rule.match_value;
  const set = <K extends keyof RuleInput>(key: K, value: RuleInput[K]) => setRule(prev => prev && { ...prev, [key]: value });

  return (
    <Dialog open={!!editing} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing?.id ? t('Edit rule') : t('Add rule')}</DialogTitle>
          <DialogDescription>{typing ? t('Move mail from a domain or sender into a folder when you press Sort now.') : rule?.match_type === 'domain' ? rich('Mail from any address at <b>{sender}</b>', { b: strong }, { sender: rule.match_value }) : rich('Mail from <b>{sender}</b>', { b: strong }, { sender: rule?.match_value ?? '' })}</DialogDescription>
        </DialogHeader>
        {rule && (
          <form className="space-y-4" onSubmit={event => {
            event.preventDefault();
            const sender = typing ? typedSender(typed) : rule;
            if (!sender) { setRefused(true); return; }
            onSave(editing?.id, { ...rule, match_type: sender.match_type, match_value: sender.match_value, priority: Number(rule.priority) || 100 });
          }}>
            {typing && <div className="space-y-2">
              <Label htmlFor="rule-sender">{t('Sender or domain')}</Label>
              <Input id="rule-sender" value={typed} autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false} aria-invalid={refused} aria-describedby={refused ? 'rule-sender-error' : undefined}
                onChange={event => { setTyped(event.target.value); setRefused(false); }} />
              {refused && <p id="rule-sender-error" role="alert" className="text-sm text-destructive">{t('Enter an email address or a domain.')}</p>}
            </div>}
            <div className="space-y-2">
              <Label htmlFor="rule-folder">{t('Move to')}</Label>
              <select id="rule-folder" className={selectClass} value={rule.target_folder} onChange={event => set('target_folder', event.target.value)}>
                {!folders.some(folder => folder.slug === rule.target_folder) && <option value={rule.target_folder}>{rule.target_folder}</option>}
                {folders.map(folder => <option key={folder.slug} value={folder.slug} disabled={folder.container}>{folder.depth ? `${'\u00a0\u00a0\u00a0'.repeat(folder.depth)}${folder.name}` : folder.path}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="rule-account">{t('For')}</Label>
              <select id="rule-account" className={selectClass} value={rule.mail_account_id ?? ''} onChange={event => set('mail_account_id', event.target.value || null)}>
                <option value="">{t('All accounts')}</option>
                {accounts.map(account => <option key={account.id} value={account.id}>{account.display_name || account.email_address}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="rule-priority">{t('Priority')}</Label>
                <Input id="rule-priority" type="number" value={rule.priority} onChange={event => set('priority', Number.parseInt(event.target.value || '100', 10) || 100)} />
                <p className="text-xs text-muted-foreground">{t('When rules overlap, the lower number wins.')}</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="rule-active">{t('Active')}</Label>
                <div className="flex h-10 items-center"><Switch id="rule-active" checked={rule.is_active} onCheckedChange={checked => set('is_active', !!checked)} /></div>
              </div>
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              {editing?.id && <Button type="button" variant="ghost" className="mr-auto text-destructive hover:text-destructive" disabled={saving} onClick={() => onDelete(editing.id!)}>{t('Delete rule')}</Button>}
              <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>{t('Cancel')}</Button>
              <Button type="submit" disabled={saving}>{saving && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Save')}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
