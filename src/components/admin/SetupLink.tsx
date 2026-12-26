import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Copy } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import type { SetupLink } from '@/lib/admin-api';
import { can } from '@/lib/permissions';
import { copyText } from '@/lib/platform';
import { serverMailQueryOptions, type InvitationMail, type MailChoice } from '@/lib/server-mail-api';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { PolicyNote } from '@/components/ui/policy-note';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatDayTime } from '@/components/admin/person-words';
import { t } from '@/i18n';

/** "Also send the link by email", with a note for the mail. Greyed out with the reason while server mail is not set up. */
export function MailLinkFields({ id, value, onChange }: { id: string; value: MailChoice; onChange: (next: MailChoice) => void }) {
  const { user } = useAuth();
  const serverMail = useQuery({ ...serverMailQueryOptions, enabled: can(user, 'server.settings') }).data;
  const ready = !!serverMail?.settings;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3 py-1.5 touch:py-3">
        <Checkbox id={id} checked={ready && value.send} disabled={!ready} onCheckedChange={checked => onChange({ ...value, send: checked === true })} />
        <label htmlFor={id} className={ready ? 'text-sm' : 'text-sm text-muted-foreground'}>{t('Also send the link by email')}</label>
      </div>
      {!ready && (serverMail || !can(user, 'server.settings')) && <PolicyNote className="mt-0"
        reason={serverMail ? t('Server mail is not set up (Server settings › Server mail).') : t('Only someone who manages Server settings can have UniHub mail the link.')} />}
      {ready && value.send && (
        <div className="space-y-2">
          <Label htmlFor={`${id}-note`}>{t('Note in the mail (optional)')}</Label>
          <Textarea id={`${id}-note`} maxLength={1000} value={value.note} onChange={event => onChange({ ...value, note: event.target.value })} aria-describedby={`${id}-note-hint`} />
          <p id={`${id}-note-hint`} className="text-xs text-muted-foreground">{t('Stands in the mail as you write it, above the link. The mail goes to their sign-in address.')}</p>
        </div>
      )}
    </div>
  );
}

/**
 * A setup link, shown once: the server keeps only its hash, so the page
 * that created it is the only place to copy it. The administrator sends it
 * themselves, or had UniHub mail it as well: `mail` is how that went, and a
 * mail that was not sent leaves the link to copy.
 */
export function SetupLinkBlock({ link, mail = null, email }: { link: SetupLink; mail?: InvitationMail; email?: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  // The server gives a path alone when it knows no origin for the request; this page's origin completes it.
  const url = new URL(link.url, window.location.origin).href;
  return (
    <div className="space-y-3">
      {mail?.sent && <p role="status" className="text-sm text-success">{email ? t('Sent to {email} by email.', { email }) : t('Sent to their address by email.')}</p>}
      {mail && !mail.sent && <p role="alert" className="rounded-field bg-warning/10 px-3 py-2 text-sm">{t('The mail could not be sent. {message} Copy the link and send it yourself.', { message: mail.message })}</p>}
      <div className="flex items-stretch gap-2">
        {/* Selected whole on focus, so it can be copied by hand where the clipboard is refused. */}
        <input readOnly aria-label={t('Setup link')} value={url} onFocus={event => event.currentTarget.select()}
          className="h-10 min-w-0 flex-1 rounded-field bg-muted px-3 font-mono text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        <Button type="button" variant="outline" onClick={() => void copyText(url).then(setCopied)}>
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{copied ? t('Copied') : t('Copy link')}
        </Button>
      </div>
      <p role="status" className="text-sm text-destructive empty:hidden">{copied === false ? t('Could not copy. Select the link and copy it by hand.') : ''}</p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        <li>{t('It works once, until {when}.', { when: formatDayTime(link.expires_at) })}</li>
        <li>{mail?.sent ? t('The mail carries this link. You can also copy it here and send it another way: whoever opens it first sets the password.')
          : t('Send it yourself, in a way only they can read: whoever opens it first sets the password.')}</li>
        <li>{t('It is not shown again. A new link from the person\'s page replaces it.')}</li>
      </ul>
    </div>
  );
}

/** The link after "Add person" or "New setup link", until the administrator closes it. */
export function SetupLinkDialog({ link, name, mail, email, onClose }: { link: SetupLink | null; name: string; mail?: InvitationMail; email?: string; onClose: () => void }) {
  return (
    <Dialog open={!!link} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Setup link for {name}', { name })}</DialogTitle>
          <DialogDescription>{t('With this link they choose their own password and are signed in. You never know it.')}</DialogDescription>
        </DialogHeader>
        {link && <SetupLinkBlock link={link} mail={mail} email={email} />}
        <DialogFooter><Button onClick={onClose}>{t('Done')}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
