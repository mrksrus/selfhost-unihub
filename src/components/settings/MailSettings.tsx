import { Fragment, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useUserSettings } from '@/hooks/use-settings';
import { useMailAccounts } from '@/hooks/use-mail-queries';
import { useModules } from '@/hooks/use-modules';
import { useToast } from '@/hooks/use-toast';
import { androidApp, iosApp } from '@/lib/platform';
import { mailQueryKeys, type MailAccount } from '@/lib/mail-api';
import { createMailTemplate, deleteMailTemplate, fetchMailTemplates, mailTemplatesKey, saveMailSignature, updateMailTemplate, type MailTemplate, type MailTemplateRequest } from '@/lib/mail-essentials-api';
import { htmlToPlainText } from '@/lib/html-text';
import { SEND_DELAYS, snoozeChoiceLabel } from '@/lib/mail-times';
import { ApiError } from '@/lib/api-error';
import { plainTextToHtml, sanitizeComposeHtml } from '@/lib/mail-compose';
import type { SnoozeChoice, UserSettingValues } from '@/lib/settings-api';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { ADMIN_REASON } from '@/components/settings/setting-policy';
import { FROM_ABOVE, settingsHref } from '@/components/settings/settings-sections';
import { SETTING_WORDS } from '@/components/settings/setting-words';
import { RichTextField } from '@/components/settings/RichTextField';
import { SigningSection } from '@/components/settings/MailSmimeSettings';
import { t } from '@/i18n';

type ComposeFormat = UserSettingValues['compose_format'];
const WORDS = SETTING_WORDS.user;

// Every snooze time the registry allows, in its order; the snooze menu
// (mail-times.ts) labels them, so Settings offers what the menu will say.
const SNOOZE_CHOICES: SnoozeChoice[] = ['1h', '3h', 'tomorrow', '1d', '2d', 'next_week', '1w', '2w', '1mo'];
const SNOOZE_OPTIONS = SNOOZE_CHOICES.map(value => ({ value, label: snoozeChoiceLabel(value) }));
const ACCOUNT_NOTE = t('Saved with your account, so every device follows.');
const PREVIEW_LINES = [0, 1, 2, 3, 4, 5];
const COMPOSE_FEATURES: { key: 'compose_templates' | 'compose_scheduled_send' | 'compose_format_switch'; description: string }[] = [
  { key: 'compose_templates', description: t('Start a message or reply from a saved template.') },
  { key: 'compose_scheduled_send', description: t('Send a message at a chosen time.') },
  { key: 'compose_format_switch', description: t('Change a message between formatted and plain text while writing.') },
];

/** Makes UniHub the browser's email app, where the browser lets a website be one (not Safari). */
function MailHandlerRow() {
  const { toast } = useToast();
  if (typeof navigator.registerProtocolHandler !== 'function') {
    return <SettingsRow label={t('Email links on other websites')} description={t('This browser cannot open email links from other websites in UniHub.')} />;
  }
  const register = () => {
    try {
      // The composer page the Android app opens for an email link; signed out, signing in comes first.
      navigator.registerProtocolHandler('mailto', `${window.location.origin}/mail?action=compose&mailto=%s`);
    } catch (error) {
      toast({ title: t('UniHub could not become this browser’s email app'), description: error instanceof Error ? error.message : undefined, variant: 'destructive' });
    }
  };
  return (
    <SettingsRow label={t('Email links on other websites')} description={t('Make UniHub this browser’s email app, so email links elsewhere open its composer. The browser asks you to confirm.')}>
      <Button type="button" variant="outline" onClick={register}>{t('Use UniHub')}</Button>
    </SettingsRow>
  );
}

const activeSenders = (accounts: MailAccount[] | undefined) => (accounts ?? []).filter(account => account.is_active && !account.disconnected_at);

export default function MailSettings() {
  const { settings, values, change, unavailable, error, refetch, refetching } = useUserSettings();
  const accountsQuery = useMailAccounts();
  const tasksOn = useModules().isEnabled('calendar');
  const senders = activeSenders(accountsQuery.data);
  const sendFromChosen = senders.find(account => account.id === values.default_mail_account_id), sendFrom = sendFromChosen ?? senders[0];
  const lock = (key: keyof UserSettingValues) => settings[key].locked ? ADMIN_REASON : undefined;
  const disabled = (key: keyof UserSettingValues) => unavailable || settings[key].locked;
  const chosen = new Set<string>(values.snooze_choices);
  const toggleSnooze = (choice: SnoozeChoice, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(choice); else next.delete(choice);
    change({ snooze_choices: SNOOZE_OPTIONS.filter(option => next.has(option.value)).map(option => option.value) });
  };

  return (
    <>
      <SettingsSection title={t('Writing')} description={ACCOUNT_NOTE}>
        {error && (
          <div className="py-4">
            <ErrorState title={t('Could not load your mail settings')} error={error} onRetry={refetch} retrying={refetching} />
          </div>
        )}
        {senders.length > 0 && (
          <SettingsRow label={WORDS.default_mail_account_id.label} description={t('For new messages written from All accounts. A reply comes from the account that received the message.')} htmlFor="send-from" lock={lock('default_mail_account_id')}>
            <Select value={sendFromChosen?.id ?? 'first'} disabled={disabled('default_mail_account_id')}
              onValueChange={value => change({ default_mail_account_id: value === 'first' ? '' : value })}>
              {/* The address has a line of its own and is cut at its end; the whole of it is the control's title and stands in the list. */}
              <SelectTrigger id="send-from" title={sendFrom.email_address} className="h-auto min-h-10 w-full touch:min-h-11 sm:w-80 [&>span]:line-clamp-none [&>span]:flex-1 [&>span]:[contain:inline-size]">
                <SelectValue>
                  {!sendFromChosen && <span className="block text-xs text-muted-foreground">{t('First account')}</span>}
                  <span className="block truncate">{sendFrom.email_address}</span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="first">{t('First account ({email_address})', { email_address: senders[0].email_address })}</SelectItem>
                {senders.map(account => <SelectItem key={account.id} value={account.id}>{account.email_address}</SelectItem>)}
              </SelectContent>
            </Select>
          </SettingsRow>
        )}
        <SettingsRow label={WORDS.compose_format.label} description={t('How new messages are written.')} htmlFor="compose-format" lock={lock('compose_format')}>
          <Select value={values.compose_format} disabled={disabled('compose_format')} onValueChange={value => change({ compose_format: value as ComposeFormat })}>
            <SelectTrigger id="compose-format" className="w-full sm:w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(WORDS.compose_format.values).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </SettingsRow>
        <SettingsRow label={WORDS.email_link_behavior.label} description={t('When you click an email address.')} htmlFor="email-links" lock={lock('email_link_behavior')}>
          <Select value={values.email_link_behavior} disabled={disabled('email_link_behavior')}
            onValueChange={value => change({ email_link_behavior: value as UserSettingValues['email_link_behavior'] })}>
            <SelectTrigger id="email-links" className="w-full sm:w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(WORDS.email_link_behavior.values).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </SettingsRow>
        {!androidApp() && !iosApp() && <MailHandlerRow />}
      </SettingsSection>

      <SettingsSection title={t('Optional compose features')} description={t('Each one changes the composer only while it is switched on here.')}>
        {COMPOSE_FEATURES.map(feature => (
          <Fragment key={feature.key}>
            <SettingsRow label={WORDS[feature.key].label} description={feature.description} htmlFor={feature.key} lock={lock(feature.key)}>
              <Switch id={feature.key} checked={values[feature.key]} disabled={disabled(feature.key)} onCheckedChange={checked => change({ [feature.key]: checked })} />
            </SettingsRow>
            {feature.key === 'compose_scheduled_send' && (
              <SettingsRow label={WORDS.compose_send_delay.label} description={t('Send waits this long before the message goes out, so you can undo it. Until then it waits in Drafts. While Mail’s background work is off, Send sends at once.')} htmlFor="send-delay" lock={lock('compose_send_delay')}>
                <Select value={String(values.compose_send_delay)} disabled={disabled('compose_send_delay')} onValueChange={value => change({ compose_send_delay: Number(value) })}>
                  <SelectTrigger id="send-delay" className="w-full sm:w-56"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {SEND_DELAYS.map(delay => <SelectItem key={delay.seconds} value={String(delay.seconds)}>{delay.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </SettingsRow>
            )}
          </Fragment>
        ))}
      </SettingsSection>

      <SettingsSection title={t('Reading')}>
        <SettingsRow label={WORDS.reading_format.label} description={t('Match the app’s theme shows the reading view in dark and the original in light. A switch while reading stays for that message.')} htmlFor="reading-format" lock={lock('reading_format')}>
          <Select value={values.reading_format} disabled={disabled('reading_format')} onValueChange={value => change({ reading_format: value as UserSettingValues['reading_format'] })}>
            <SelectTrigger id="reading-format" className="w-full sm:w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(WORDS.reading_format.values).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </SettingsRow>
        <SettingsRow label={WORDS.mail_mark_read.label} description={t('When an unread message becomes read. Replying to all counts as a reply; forwarding does not.')} htmlFor="mail-mark-read" lock={lock('mail_mark_read')}>
          <Select value={values.mail_mark_read} disabled={disabled('mail_mark_read')} onValueChange={value => change({ mail_mark_read: value as UserSettingValues['mail_mark_read'] })}>
            <SelectTrigger id="mail-mark-read" className="w-full sm:w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(WORDS.mail_mark_read.values).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </SettingsRow>
        <SettingsRow label={WORDS.mail_remote_images.label} description={t('UniHub fetches them for you, so their senders never see your address or device, but they can tell that a message was opened. Each message can still show or block them.')} htmlFor="remote-images" lock={lock('mail_remote_images')}>
          <Select value={values.mail_remote_images} disabled={disabled('mail_remote_images')} onValueChange={value => change({ mail_remote_images: value as UserSettingValues['mail_remote_images'] })}>
            <SelectTrigger id="remote-images" className="w-full sm:w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(WORDS.mail_remote_images.values).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </SettingsRow>
        <SettingsRow label={WORDS.mail_threaded_view.label} description={t('Group a message with its replies in the list.')} htmlFor="mail-threaded-view" lock={lock('mail_threaded_view')}>
          <Switch id="mail-threaded-view" checked={values.mail_threaded_view} disabled={disabled('mail_threaded_view')} onCheckedChange={checked => change({ mail_threaded_view: checked })} />
        </SettingsRow>
        <SettingsRow label={WORDS.mail_preview_lines.label} description={t('Lines of the message shown under its subject in the list.')} htmlFor="preview-lines" lock={lock('mail_preview_lines')}>
          <Select value={String(values.mail_preview_lines)} disabled={disabled('mail_preview_lines')} onValueChange={value => change({ mail_preview_lines: Number(value) })}>
            <SelectTrigger id="preview-lines" className="w-full sm:w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              {PREVIEW_LINES.map(lines => <SelectItem key={lines} value={String(lines)}>{WORDS.mail_preview_lines.value(lines)}</SelectItem>)}
            </SelectContent>
          </Select>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title={t('Swipe')} description={t('Swipe a message in the list on a phone. {accountNote}', { accountNote: ACCOUNT_NOTE })}>
        {(['mail_swipe_left', 'mail_swipe_right'] as const).map(key => (
          <SettingsRow key={key} label={WORDS[key].label} htmlFor={key} lock={lock(key)}>
            <Select value={values[key]} disabled={disabled(key)} onValueChange={value => change({ [key]: value as UserSettingValues['mail_swipe_left'] })}>
              <SelectTrigger id={key} className="w-full sm:w-56"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="read">{WORDS[key].values.read}</SelectItem>
                <SelectItem value="delete">{WORDS[key].values.delete}</SelectItem>
                {/* A stored Add task stays shown, as doing nothing, while Calendar and ToDo are off. */}
                {(tasksOn || values[key] === 'task') && <SelectItem value="task" disabled={!tasksOn}>{tasksOn ? WORDS[key].values.task : t('Nothing while Calendar and ToDo are off')}</SelectItem>}
              </SelectContent>
            </Select>
          </SettingsRow>
        ))}
      </SettingsSection>

      <SettingsSection title={t('Snooze')}>
        <SettingsRow label={WORDS.snoozed_messages.label} description={t('Either way the message comes back with a notification at its time.')} htmlFor="snoozed-messages" lock={lock('snoozed_messages')}>
          <Select value={values.snoozed_messages} disabled={disabled('snoozed_messages')} onValueChange={value => change({ snoozed_messages: value as UserSettingValues['snoozed_messages'] })}>
            <SelectTrigger id="snoozed-messages" className="w-full sm:w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(WORDS.snoozed_messages.values).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </SettingsRow>
        <SettingsRow label={t('Choices')} description={chosen.size === 0 ? t('Nothing is offered until a time is chosen.') : t('The times offered when you snooze a message.')} lock={lock('snooze_choices')} stack>
          <div role="group" aria-label={WORDS.snooze_choices.label} className="grid w-full grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 touch:gap-y-4">
            {SNOOZE_OPTIONS.map(option => (
              <label key={option.value} className="flex min-h-6 cursor-pointer items-center gap-2 text-sm touch:min-h-11">
                <Checkbox checked={chosen.has(option.value)} disabled={disabled('snooze_choices')} onCheckedChange={checked => toggleSnooze(option.value, checked === true)} />
                {option.label}
              </label>
            ))}
          </div>
        </SettingsRow>
      </SettingsSection>

      <TemplatesSection defaultFormat={values.compose_format} />
      <SignaturesSection senders={senders} loading={accountsQuery.isLoading} />
      <SigningSection senders={senders} loading={accountsQuery.isLoading} />

      <SettingsSection title={t('Rules')}>
        <SettingsRow label={t('Sender rules')} description={t('Move mail from a domain or sender into a folder when you press Sort now.')}>
          <Button variant="outline" asChild><Link to={settingsHref('mail-rules')} state={FROM_ABOVE}>{t('Open rules')}</Link></Button>
        </SettingsRow>
      </SettingsSection>
    </>
  );
}

const firstLine = (text: string | null | undefined) => (text || '').split('\n').map(line => line.trim()).find(Boolean) || '';

// ---------------------------------------------------------------------------
// Templates: saved starts for new messages and replies (inserted in the composer).

type TemplateDraft = { name: string; subject: string; format: ComposeFormat; body: string };
type TemplateEditing = { id?: string; draft: TemplateDraft } | null;

function templateDraft(template: MailTemplate | null, defaultFormat: ComposeFormat): TemplateDraft {
  if (!template) return { name: '', subject: '', format: defaultFormat, body: '' };
  return template.body_html
    ? { name: template.name, subject: template.subject, format: 'rich', body: sanitizeComposeHtml(template.body_html) }
    : { name: template.name, subject: template.subject, format: 'plain', body: template.body_text };
}
function templateRequest(draft: TemplateDraft): MailTemplateRequest {
  return draft.format === 'rich'
    ? { name: draft.name.trim(), subject: draft.subject.trim(), body_html: draft.body, body_text: htmlToPlainText(draft.body) }
    : { name: draft.name.trim(), subject: draft.subject.trim(), body_html: null, body_text: draft.body };
}

function TemplatesSection({ defaultFormat }: { defaultFormat: ComposeFormat }) {
  const client = useQueryClient();
  const { toast } = useToast();
  const [editing, setEditing] = useState<TemplateEditing>(null);
  const [deleting, setDeleting] = useState<MailTemplate | null>(null);
  // A taken name is said in the dialog, next to the name; any other failure as a toast.
  const [nameTaken, setNameTaken] = useState(false);
  const templates = useQuery({ queryKey: mailTemplatesKey, queryFn: fetchMailTemplates });
  const refresh = () => client.invalidateQueries({ queryKey: mailTemplatesKey });
  const failed = (title: string) => (error: Error) => toast({ title, description: error.message, variant: 'destructive' });
  // Each opened editor has its own number: a save that answers after its
  // editor was closed (and maybe another opened) leaves the open one alone.
  const opened = useRef(0);
  const open = (next: TemplateEditing) => { opened.current += 1; setNameTaken(false); setEditing(next); };
  const close = () => { opened.current += 1; setEditing(null); };
  const save = useMutation({
    mutationFn: ({ id, draft }: { id?: string; draft: TemplateDraft; editor: number }) => id ? updateMailTemplate(id, templateRequest(draft)) : createMailTemplate(templateRequest(draft)),
    onMutate: () => setNameTaken(false),
    onSuccess: (_template, { id, editor }) => { void refresh(); if (editor === opened.current) close(); toast({ title: id ? t('Template saved') : t('Template added') }); },
    onError: (error, { editor }) => {
      if (error instanceof ApiError && error.code === 'TEMPLATE_NAME_TAKEN') { if (editor === opened.current) setNameTaken(true); else failed(t('Could not save the template'))(error); }
      else failed(t('Could not save the template'))(error);
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteMailTemplate(id),
    onSuccess: (_result, id) => { void refresh(); setDeleting(null); setEditing(current => current?.id === id ? null : current); toast({ title: t('Template deleted') }); },
    onError: failed(t('Could not delete the template')),
  });

  const list = () => {
    if (templates.isLoading) return <SettingsBlock><LoadingState compact label={t('Loading templates…')} /></SettingsBlock>;
    if (templates.isLoadingError) return <SettingsBlock><ErrorState title={t('Could not load templates')} error={templates.error} onRetry={() => void templates.refetch()} retrying={templates.isFetching} /></SettingsBlock>;
    const rows = templates.data ?? [];
    if (rows.length === 0) return <SettingsBlock><p className="text-sm text-muted-foreground">{t('No templates yet. Add one to start messages from it.')}</p></SettingsBlock>;
    return rows.map(template => (
      <SettingsRow key={template.id} label={template.name} description={template.subject || firstLine(template.body_text) || t('Empty')}>
        <Button variant="ghost" size="sm" className="tap-area text-accent hover:text-accent" onClick={() => open({ id: template.id, draft: templateDraft(template, defaultFormat) })}>{t('Edit')}</Button>
      </SettingsRow>
    ));
  };

  return (
    <SettingsSection title={t('Templates')} description={t('Saved starts for new messages and replies.')}
      action={<Button variant="outline" onClick={() => open({ draft: templateDraft(null, defaultFormat) })}>{t('New template')}</Button>}>
      {list()}
      <TemplateDialog editing={editing} saving={save.isPending} nameTaken={nameTaken} onClose={close}
        onSave={(id, draft) => save.mutate({ id, draft, editor: opened.current })} onDelete={() => { const current = (templates.data ?? []).find(template => template.id === editing?.id); if (current) setDeleting(current); }} />
      <AlertDialog open={!!deleting} onOpenChange={open => { if (!open) setDeleting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('Delete this template?')}</AlertDialogTitle>
            <AlertDialogDescription>{t('“{name}” is removed. Messages already written from it are not changed.', { name: deleting?.name ?? '' })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={remove.isPending}
              onClick={event => { event.preventDefault(); if (deleting) remove.mutate(deleting.id); }}>
              {remove.isPending && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  );
}

function TemplateDialog({ editing, saving, nameTaken, onClose, onSave, onDelete }: {
  editing: TemplateEditing; saving: boolean; nameTaken: boolean; onClose: () => void; onSave: (id: string | undefined, draft: TemplateDraft) => void; onDelete: () => void;
}) {
  const [draft, setDraft] = useState<TemplateDraft | null>(editing?.draft ?? null);
  useEffect(() => { setDraft(editing?.draft ?? null); }, [editing]);
  const set = <K extends keyof TemplateDraft>(key: K, value: TemplateDraft[K]) => setDraft(prev => prev && { ...prev, [key]: value });
  const switchFormat = (format: ComposeFormat) => setDraft(prev => {
    if (!prev || prev.format === format) return prev;
    return { ...prev, format, body: format === 'plain' ? htmlToPlainText(prev.body) : plainTextToHtml(prev.body) };
  });
  return (
    <Dialog open={!!editing} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{editing?.id ? t('Edit template') : t('New template')}</DialogTitle>
          <DialogDescription>{t('The composer inserts the subject and text when the template is chosen.')}</DialogDescription>
        </DialogHeader>
        {draft && (
          <form className="space-y-4" onSubmit={event => { event.preventDefault(); if (draft.name.trim()) onSave(editing?.id, draft); }}>
            <div className="space-y-2">
              <Label htmlFor="template-name">{t('Name')}</Label>
              <Input id="template-name" value={draft.name} required maxLength={100} aria-invalid={nameTaken || undefined} aria-describedby={nameTaken ? 'template-name-taken' : undefined}
                onChange={event => set('name', event.target.value)} />
              {nameTaken && <p id="template-name-taken" role="alert" className="text-sm text-destructive">{t('You already have a template with this name. Choose another.')}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="template-subject">{t('Subject')}</Label>
              <Input id="template-subject" value={draft.subject} maxLength={500} placeholder={t('Keep the message’s subject')} onChange={event => set('subject', event.target.value)} />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-4">
                <Label htmlFor="template-body">{t('Text')}</Label>
                <Select value={draft.format} onValueChange={value => switchFormat(value as ComposeFormat)}>
                  <SelectTrigger aria-label={t('Template format')} className="h-8 w-36 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="rich">{t('Formatted')}</SelectItem>
                    <SelectItem value="plain">{t('Plain text')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <RichTextField id="template-body" aria-label={t('Text')} format={draft.format} value={draft.body} onChange={value => set('body', value)} placeholder={t('Write the template…')} />
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              {editing?.id && <Button type="button" variant="ghost" className="mr-auto text-destructive hover:text-destructive" disabled={saving} onClick={onDelete}>{t('Delete template')}</Button>}
              <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>{t('Cancel')}</Button>
              <Button type="submit" disabled={saving || !draft.name.trim()}>{saving && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Save')}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Signatures: one per mail account, rich text with its plain version derived.

function SignaturesSection({ senders, loading }: { senders: MailAccount[]; loading: boolean }) {
  const client = useQueryClient();
  const { toast } = useToast();
  const [editing, setEditing] = useState<MailAccount | null>(null);
  // As with templates: a late save closes only the editor it came from.
  const opened = useRef(0);
  const edit = (account: MailAccount | null) => { opened.current += 1; setEditing(account); };
  const save = useMutation({
    mutationFn: ({ account, html }: { account: MailAccount; html: string; editor: number }) => saveMailSignature(account.id, { html, text: htmlToPlainText(html) }),
    onSuccess: (saved, { editor }) => {
      // The composer reads the signature from the accounts query; the answer is the stored signature.
      client.setQueryData<MailAccount[]>(mailQueryKeys.accounts, accounts => accounts?.map(account => account.id === saved.id
        ? { ...account, signature_html: saved.signature_html, signature_text: saved.signature_text } : account));
      if (editor === opened.current) edit(null);
      toast({ title: saved.signature_text ? t('Signature saved') : t('Signature removed') });
    },
    onError: (error: Error) => toast({ title: t('Could not save the signature'), description: error.message, variant: 'destructive' }),
  });
  return (
    <SettingsSection title={t('Signatures')} description={t('Added under new messages, replies and forwards from the account.')}>
      {loading && <SettingsBlock><LoadingState compact label={t('Loading accounts…')} /></SettingsBlock>}
      {!loading && senders.length === 0 && <SettingsBlock><p className="text-sm text-muted-foreground">{t('Add a mail account to write a signature for it.')}</p></SettingsBlock>}
      {senders.map(account => (
        <SettingsRow key={account.id} label={account.email_address}
          description={account.signature_text ? <span className="block truncate">{firstLine(account.signature_text)}</span> : t('No signature')}>
          <Button variant="ghost" size="sm" className="tap-area text-accent hover:text-accent" onClick={() => edit(account)}>{account.signature_text ? t('Edit') : t('Add signature')}</Button>
        </SettingsRow>
      ))}
      <SignatureDialog account={editing} saving={save.isPending} onClose={() => edit(null)} onSave={(account, html) => save.mutate({ account, html, editor: opened.current })} />
    </SettingsSection>
  );
}

function SignatureDialog({ account, saving, onClose, onSave }: {
  account: MailAccount | null; saving: boolean; onClose: () => void; onSave: (account: MailAccount, html: string) => void;
}) {
  const [html, setHtml] = useState('');
  useEffect(() => {
    if (!account) return;
    setHtml(account.signature_html ? sanitizeComposeHtml(account.signature_html) : account.signature_text ? plainTextToHtml(account.signature_text) : '');
  }, [account]);
  const empty = !htmlToPlainText(html).trim();
  return (
    <Dialog open={!!account} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('Signature')}</DialogTitle>
          <DialogDescription>{t('For {address}. Plain-text messages carry it without formatting.', { address: account?.email_address ?? '' })}</DialogDescription>
        </DialogHeader>
        {account && (
          <form className="space-y-4" onSubmit={event => { event.preventDefault(); onSave(account, empty ? '' : html); }}>
            <RichTextField id="signature-body" aria-label={t('Signature')} format="rich" value={html} onChange={setHtml} placeholder={t('Your name, role, company…')} />
            <DialogFooter className="gap-2 sm:gap-0">
              {account.signature_text && <Button type="button" variant="ghost" className="mr-auto text-destructive hover:text-destructive" disabled={saving} onClick={() => onSave(account, '')}>{t('Remove')}</Button>}
              <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>{t('Cancel')}</Button>
              <Button type="submit" disabled={saving}>{saving && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Save')}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
