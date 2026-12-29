import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, UserPlus } from 'lucide-react';
import { bodyPending, contentRefused, type Email, type EmailAttachment } from '@/lib/mail-api';
import { useContactActions } from '@/hooks/use-contact-actions';
import { useEmailLink } from '@/hooks/use-email-link';
import { Button } from '@/components/ui/button';
import { LoadingState } from '@/components/ui/page-states';
import { SafeEmailContent } from '@/components/mail/SafeEmailContent';
import { selectUserSetting, userSettingsQueryOptions } from '@/lib/settings-api';
import { EmailTasks } from '@/components/mail/EmailTasks';
import { AttachmentList } from '@/components/mail/AttachmentList';
import { AttachmentViewer } from '@/components/mail/AttachmentViewer';
import { SmimeBadge } from '@/components/mail/SmimeBadge';
import { deriveContactNameFromEmail } from '@/components/mail/mail-page-model';
import { t } from '@/i18n';
import { messageDate } from '@/lib/mail-times';

interface Props {
  email: Email;
  /** The body and attachments are still loading; the header is already known. */
  loading?: boolean;
  timezone: string | null;
  /** Offers "Add contact" for the sender when false. */
  senderInContacts?: boolean;
  /** Opens an attachment some other way; without it a row opens the built-in viewer. */
  onOpenAttachment?: (attachment: EmailAttachment) => void;
  /** A notice shown under the subject (e.g. "Local copy"). */
  notice?: ReactNode;
  /** Smaller subject for compact places such as the peek sheet. */
  compact?: boolean;
  /** The subject stands above already, as the conversation's title. */
  untitled?: boolean;
}

/**
 * One message as the reader shows it: subject, who and when, the tasks made
 * from it, attachments and the body. Used by the mail reader and by the peek
 * that other pages open on a linked email.
 */
export function MailMessageView({ email, loading = false, timezone, senderInContacts = true, onOpenAttachment, notice, compact = false, untitled = false }: Props) {
  const { create: createContact } = useContactActions();
  const readingFormat = useQuery({ ...userSettingsQueryOptions, select: selectUserSetting('reading_format') }).data;
  const composeLink = useEmailLink();
  const remoteImages = useQuery({ ...userSettingsQueryOptions, select: selectUserSetting('mail_remote_images') }).data;
  // Tied to the message, so another message never opens with this one's attachment.
  const [viewing, setViewing] = useState<{ emailId: string; attachmentId: string } | null>(null);
  const openId = viewing?.emailId === email.id ? viewing.attachmentId : null;
  const openAttachment = onOpenAttachment ?? ((attachment: EmailAttachment) => setViewing({ emailId: email.id, attachmentId: attachment.id }));
  const waiting = loading || bodyPending(email);
  const refused = waiting ? null : contentRefused(email);
  return (
    <div className="space-y-4">
      <div>
        {!untitled && <h1 className={compact ? 'mb-3 text-lg font-semibold' : 'mb-4 text-2xl font-bold'}>{email.subject || t('(No subject)')}</h1>}
        {notice}
        <div className="space-y-2 text-sm text-muted-foreground">
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 break-all">
              <span className="font-medium text-foreground">{t('From:')}</span> {email.from_name ? `${email.from_name} <${email.from_address}>` : email.from_address}
            </span>
            {!senderInContacts && (
              <Button type="button" variant="outline" size="sm" className="h-7 gap-1.5" disabled={createContact.isPending}
                onClick={() => createContact.mutate({ name: deriveContactNameFromEmail(email), emails: [email.from_address] })}>
                {createContact.isPending ? <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" /> : <UserPlus aria-hidden="true" className="h-3.5 w-3.5" />}
                {t('Add contact')}
              </Button>
            )}
          </div>
          {!!email.reply_to_addresses?.length && <div className="break-words"><span className="font-medium text-foreground">{t('Reply to:')}</span> {email.reply_to_addresses.join(', ')}</div>}
          <div><span className="font-medium text-foreground">{t('To:')}</span> {email.to_addresses?.join(', ') || t('N/A')}</div>
          {!!email.cc_addresses?.length && <div><span className="font-medium text-foreground">{t('Cc:')}</span> {email.cc_addresses.join(', ')}</div>}
          {!!email.bcc_addresses?.length && <div><span className="font-medium text-foreground">{t('Bcc:')}</span> {email.bcc_addresses.join(', ')}</div>}
          <div><span className="font-medium text-foreground">{t('Date:')}</span> {messageDate(email.received_at, timezone)}</div>
          <SmimeBadge email={email} />
        </div>
      </div>

      {!loading && email.tasks && <EmailTasks tasks={email.tasks} timezone={timezone} />}

      {waiting && <LoadingState label={t('Loading email…')} compact />}

      {!loading && email.attachments && <AttachmentList attachments={email.attachments} onOpen={openAttachment} />}
      {!onOpenAttachment && email.attachments && <AttachmentViewer attachments={email.attachments} openId={openId} onClose={() => setViewing(null)} />}

      {refused && <p role="status" className="py-4 text-sm text-muted-foreground">{refused}</p>}
      {!waiting && !refused && (
        <div className="pt-2">
          <SafeEmailContent emailId={email.id} bodyHtml={email.body_html} bodyText={email.body_text} readingFormat={readingFormat} composeLink={composeLink} remoteImages={remoteImages}
            couldBeChanged={email.smime_detail?.integrity !== 'none' ? undefined : email.smime_signature ? 'unconfirmed' : 'unsigned'} />
        </div>
      )}
    </div>
  );
}
