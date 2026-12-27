import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MAIL_WINDOW_CHOICES, mailWindowKey, parseMailWindow, type MailWindowDays } from '@/lib/mail-api';
import { cn } from '@/lib/utils';
import { useEffect } from 'react';
import { usePolicies } from '@/hooks/use-policies';
import { PolicyNote } from '@/components/ui/policy-note';
import { policyLock } from '@/lib/policies-api';
import { t, tc } from '@/i18n';
import { HelpLink } from '@/help/HelpLink';

type Mode = 'download' | 'sync';

// Download mode keeps the only copy of mail that backups and exports cannot yet reliably return.
export const ExperimentalNote = () => <span className="block"><span className="font-medium text-warning">{t('Experimental.')} </span>{t('Not a backup, and UniHub has no reliable export yet. Use it only for mail you can afford to lose.')}</span>;

interface Props {
  mode: Mode;
  syncWindow: MailWindowDays;
  trashWindow: MailWindowDays;
  deleteOnServer: boolean;
  /** An existing Sync account switching back must save Download before server deletion can be enabled. */
  saveDownloadFirst?: boolean;
  /** A new account: the administrator's preset mode (mail.mode.new_accounts) applies and locks the choice. */
  isNew?: boolean;
  onModeChange: (mode: Mode) => void;
  onSyncWindowChange: (days: MailWindowDays) => void;
  onTrashWindowChange: (days: MailWindowDays) => void;
  onDeleteChange: (enabled: boolean) => void;
}

const modes: { value: Mode; title: string; summary: string; details: string[] }[] = [
  {
    value: 'sync',
    title: t('Sync — works like a mail client'),
    summary: t('The server decides what you see.'),
    details: [
      t('Reading, starring, moving and deleting here also happen on the server.'),
      t('Mail deleted or moved elsewhere is deleted or moved here too.'),
      t('Gmail messages appear once, and labels show as folders.'),
    ],
  },
  {
    value: 'download',
    title: t('Download — keep a local copy'),
    summary: t('UniHub copies mail and leaves the emails on the server as they are.'),
    details: [
      t('Everything stays in UniHub, even after it is deleted on the server.'),
      t('Reading, starring and filing here stay in UniHub.'),
      t('Optionally, UniHub can delete server copies after download.'),
    ],
  },
];

function WindowSelect({ id, label, hint, value, allLabel, onChange }: {
  id: string; label: string; hint: string; value: MailWindowDays; allLabel: string; onChange: (days: MailWindowDays) => void;
}) {
  return <div className="space-y-1.5">
    <Label htmlFor={id}>{label}</Label>
    <Select value={mailWindowKey(value)} onValueChange={key => onChange(parseMailWindow(key))}>
      <SelectTrigger id={id} aria-describedby={`${id}-hint`}><SelectValue /></SelectTrigger>
      <SelectContent>
        {MAIL_WINDOW_CHOICES.map(choice => <SelectItem key={mailWindowKey(choice.value)} value={mailWindowKey(choice.value)}>
          {choice.value === null ? allLabel : choice.label}
        </SelectItem>)}
      </SelectContent>
    </Select>
    <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>
  </div>;
}

/**
 * The Sync/Download choice with plain explanations, Sync windows and
 * Download's server deletion. A mode a policy forbids is greyed out with the
 * reason; a preset for new accounts selects and locks the mode (F13). The
 * server refuses a forbidden choice anyway.
 */
export function MailAccountModeSettings(props: Props) {
  const { policies } = usePolicies();
  const preset = props.isNew ? policies['mail.mode.new_accounts'] : null;
  const presetMode: Mode | null = preset && preset.value !== 'user_choice' ? (preset.value === 'sync' ? 'sync' : 'download') : null;
  const modeLock = (mode: Mode) => presetMode ? (presetMode === mode ? undefined : preset?.reason ?? undefined)
    : policyLock(policies[mode === 'sync' ? 'mail.mode.sync' : 'mail.mode.download']);
  // For a new account, "required" (mail.provider_delete) or the "download and delete" preset turns server deletion on and locks it.
  const providerDelete = policies['mail.provider_delete'];
  const requiredDelete = !!props.isNew && (providerDelete.value === 'required' || preset?.value === 'download_delete');
  const deleteLock = requiredDelete
    ? (providerDelete.value === 'required' ? providerDelete.reason : preset?.reason) ?? t('Your administrator requires new accounts to delete downloaded mail at the provider.')
    : policyLock(providerDelete);
  const { onModeChange, onDeleteChange, mode, deleteOnServer } = props;
  useEffect(() => { if (presetMode && mode !== presetMode) onModeChange(presetMode); }, [presetMode, mode, onModeChange]);
  useEffect(() => { if (requiredDelete && mode === 'download' && !deleteOnServer) onDeleteChange(true); }, [requiredDelete, mode, deleteOnServer, onDeleteChange]);

  return <fieldset className="space-y-3">
    <legend className="mb-2 text-sm font-medium">{t('How should UniHub handle this account?')}<HelpLink article="mail-download-or-sync" label={t('Help with Download and Sync')} newTab className="ml-1 align-middle" /></legend>
    <div role="radiogroup" aria-label={t('Account mode')} className="grid gap-2 sm:grid-cols-2">
      {modes.map(option => {
        const selected = props.mode === option.value;
        const lock = modeLock(option.value);
        return <label key={option.value}
          className={cn('flex gap-3 rounded-row p-3 text-sm transition-colors motion-reduce:transition-none focus-within:ring-2 focus-within:ring-ring',
            lock ? 'cursor-not-allowed opacity-60' : 'cursor-pointer', selected ? 'bg-accent-soft ring-1 ring-inset ring-accent' : 'bg-muted', !lock && !selected && 'hover:bg-muted/70')}>
          <input type="radio" name="mail-account-mode" value={option.value} checked={selected} disabled={!!lock || (!!presetMode && !selected)}
            onChange={() => props.onModeChange(option.value)}
            aria-describedby={`mail-mode-${option.value}-details`}
            className="mt-0.5 h-4 w-4 shrink-0 accent-accent focus:outline-none" />
          <span className="min-w-0 space-y-1">
            <span className="block font-medium text-foreground">{option.title}</span>
            <span id={`mail-mode-${option.value}-details`} className="block space-y-1 text-xs text-muted-foreground">
              <span className="block text-foreground/80">{option.summary}</span>
              {option.details.map(line => <span key={line} className="block">{line}</span>)}
              {option.value === 'download' && <ExperimentalNote />}
              {lock && <PolicyNote reason={lock} />}
            </span>
          </span>
        </label>;
      })}
    </div>
    {presetMode && preset?.reason && <PolicyNote reason={preset.reason} className="mt-0" />}
    <p className="text-xs text-muted-foreground">{t('Server deletion options exist only in Download mode.')}</p>

    {props.mode === 'sync' ? <div className="grid gap-3 sm:grid-cols-2">
      <WindowSelect id="mail-sync-window" label={t('Keep mail from the last')} value={props.syncWindow} allLabel={t('All mail')}
        hint={t('Older mail stays on the server and is removed from UniHub.')} onChange={props.onSyncWindowChange} />
      <WindowSelect id="mail-trash-window" label={t('Trash & spam: keep the last')} value={props.trashWindow} allLabel={tc('mail', 'All')}
        hint={t('Older trash and spam leaves UniHub, not the server.')} onChange={props.onTrashWindowChange} />
    </div> : props.saveDownloadFirst ? <p className="text-sm text-muted-foreground">
      {t('Save Download mode first. Server deletion stays off; you can turn it on afterward in these settings.')}
    </p> : <label className={cn('flex items-start gap-3 rounded-row bg-muted p-3 text-sm', deleteLock && 'opacity-60')}>
      <Checkbox checked={props.deleteOnServer} disabled={!!deleteLock} onCheckedChange={checked => props.onDeleteChange(checked === true)} />
      <span><span className="font-medium">{t('Delete emails on server after download')}</span>
        <span className="block text-muted-foreground">{t('Off by default. When on, UniHub waits 10 minutes before deleting imported server copies. Switching modes turns this off.')}</span>
        <span className="mt-1 block text-muted-foreground"><ExperimentalNote />{t('The local copy may become your only remaining email. Backups then always include this account\'s mail.')}</span>
        {deleteLock && <PolicyNote reason={deleteLock} />}
      </span>
    </label>}
  </fieldset>;
}
