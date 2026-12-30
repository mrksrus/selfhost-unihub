import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import { AlarmClock, AlarmClockOff, ArrowLeft, CheckCircle2, Forward, ListTodo, Loader2, Mail, Reply, ReplyAll, Star } from 'lucide-react';
import type { Email, MailAccount, MailFlagKind, MailThreadResponse } from '@/lib/mail-api';
import { useResizableWidth } from '@/hooks/use-resizable-width';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { formatWhen, snoozeDescription, type WhenChoice } from '@/lib/mail-times';
import { MailPendingMark } from '@/components/mail/MailPendingMark';
import { MailMessageView } from '@/components/mail/MailMessageView';
import { MailConversation } from '@/components/mail/MailConversation';
import { WhenDialog, WhenMenuItems } from '@/components/mail/WhenPicker';
import { isSnoozed, mailRowId } from '@/components/mail/mail-page-model';
import { t } from '@/i18n';

interface Props {
  /** The open message. The reader hook only sets it for the current selection. */
  email: Email;
  /** The body and attachments are still loading; the header comes from the list row. */
  loading?: boolean;
  accounts: MailAccount[];
  /** "Account / folder" shown next to the back button. */
  location: string;
  backLabel: string;
  isMobile: boolean;
  isReplying: boolean;
  flagRequests: Set<string>;
  requestFlag: (email: Email, kind: MailFlagKind, value: boolean) => void;
  senderInContacts: boolean;
  onBack: () => void;
  onReply: () => void;
  onReplyAll: () => void;
  onForward: () => void;
  /** Opens the dialog that makes a task from this message. */
  onAddTask?: () => void;
  timezone: string | null;
  /** Desktop inline reply editor, shown below the message. */
  inlineCompose: ReactNode;
  /** Snooze: the person's choices and the actions; absent where the reader has none. */
  snooze?: { choices: WhenChoice[]; onSnooze: (at: Date) => void; onUnsnooze: () => void; pending: boolean; readOnly: boolean; keep?: boolean };
  /** The conversation around the message (threaded view), once loaded. */
  thread?: MailThreadResponse | null;
}

/**
 * Reader pane: full screen on narrow screens, the right column of the split
 * view on wide ones, where its left edge can be dragged to change its share
 * of the page (remembered in this browser); the list keeps at least 20rem.
 */
export function MailReader({ email, loading = false, accounts, location, backLabel, isMobile, isReplying, flagRequests, requestFlag,
  senderInContacts, onBack, onReply, onReplyAll, onForward, onAddTask, timezone, inlineCompose, snooze, thread }: Props) {
  const pane = useRef<HTMLDivElement>(null);
  const [pickingSnooze, setPickingSnooze] = useState(false);
  const snoozed = isSnoozed(email);
  const width = useResizableWidth('unihub:mail:reader-width', { element: pane, defaultValue: 0.45, min: 0.3, max: 0.7 });
  // For the keyboard: an opened message takes the focus, so Tab goes on in it and not through the rest of the list;
  // closing it gives the focus back to the message's row. A layout effect: its clean-up still finds the focus in the pane.
  useLayoutEffect(() => {
    if (!pane.current?.contains(document.activeElement)) pane.current?.focus();
    const reader = pane.current;
    return () => {
      const active = document.activeElement;
      // Closed with the mouse, the list stays where it was scrolled to.
      if (reader?.contains(active)) document.getElementById(mailRowId(email.id))?.focus({ preventScroll: !active?.matches(':focus-visible') });
    };
  }, [email.id]);
  return (
    <div ref={pane} tabIndex={-1} role="region" aria-label={t('Open message')} style={{ '--reader-width': `${(width.value * 100).toFixed(1)}%` } as CSSProperties}
      className="fixed inset-0 z-50 bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring xl:relative xl:inset-auto xl:z-auto xl:my-3 xl:mr-3 xl:w-[var(--reader-width)] xl:max-w-[calc(100%-20rem)] xl:shrink-0 xl:rounded-card xl:bg-card">
      {/* The handle stands on the card's left edge; a thin accent line shows it while hovered, dragged or focused. */}
      <div {...width.handle} aria-label={t('Reader width')} title={t('Drag to resize, double-click to reset')}
        className={cn('absolute inset-y-5 -left-1.5 z-10 hidden w-2 cursor-col-resize touch-none select-none xl:block focus-visible:outline-none',
          "before:absolute before:inset-y-0 before:left-[3px] before:w-0.5 before:rounded-full before:bg-accent before:opacity-0 before:transition-opacity before:content-['']",
          'hover:before:opacity-100 active:before:opacity-100 focus-visible:before:opacity-100')} />
      <div className="flex h-full flex-col xl:overflow-hidden xl:rounded-card">
        {/* Header: where the message is and its marks, then what to do with it. */}
        <div className="shrink-0 space-y-2 p-3 sm:px-5 sm:pt-4">
          <div className="flex min-w-0 items-center gap-2">
            <Button variant="ghost" size="icon" className="[&_svg]:size-5 touch:[&_svg]:size-5" aria-label={backLabel} title={backLabel} onClick={onBack}>
              <ArrowLeft />
            </Button>
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{location}</span>
            <MailPendingMark email={email} saving={flagRequests.has(`read:${email.id}`) || flagRequests.has(`star:${email.id}`)} className="h-8 w-8" />
            {snooze && (snoozed ? (
              <Button variant="outline" size="sm" onClick={snooze.onUnsnooze} disabled={loading || snooze.pending || snooze.readOnly}
                title={snooze.readOnly ? t('Not available offline') : undefined}>
                {snooze.pending ? <Loader2 className="animate-spin" /> : <AlarmClockOff />}
                {t('Unsnooze')}
              </Button>
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" aria-label={t('Snooze')} disabled={loading || snooze.pending || snooze.readOnly} title={snooze.readOnly ? t('Not available offline') : t('Snooze')}>
                    {snooze.pending ? <Loader2 className="animate-spin" /> : <AlarmClock />}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-[14rem]">
                  <WhenMenuItems choices={snooze.choices} onPick={snooze.onSnooze} onPickCustom={() => setPickingSnooze(true)} />
                </DropdownMenuContent>
              </DropdownMenu>
            ))}
            <Button variant="outline" size="icon" aria-label={email.is_read ? t('Mark unread') : t('Mark read')} title={email.is_read ? t('Mark unread') : t('Mark read')}
              onClick={() => requestFlag(email, 'read', !email.is_read)}>
              {email.is_read ? <Mail /> : <CheckCircle2 />}
            </Button>
            <Button variant="outline" size="icon" aria-label={email.is_starred ? t('Unstar message') : t('Star message')}
              onClick={() => requestFlag(email, 'star', !email.is_starred)}>
              <Star className={email.is_starred ? 'fill-warning text-warning' : undefined} />
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" className="bg-foreground text-background hover:bg-foreground/90" onClick={onReply} disabled={loading}><Reply />{t('Reply')}</Button>
            <Button variant="outline" size="sm" onClick={onReplyAll} disabled={loading}><ReplyAll />{t('Reply all')}</Button>
            <Button variant="outline" size="sm" onClick={onForward} disabled={loading}><Forward />{t('Forward')}</Button>
            {onAddTask && <Button variant="outline" size="sm" onClick={onAddTask} disabled={loading}><ListTodo />{t('Add task')}</Button>}
            {accounts.find(account => account.id === email.mail_account_id)?.disconnected_at && <span className="text-xs text-muted-foreground">{t('Disconnected · retained locally; provider presence unverified')}</span>}
            {email.remote_missing && <span className="text-xs text-muted-foreground">{t('Local copy · provider presence unverified')}</span>}
          </div>
        </div>

        {/* Email Content */}
        <div className={`flex-1 overflow-auto px-4 pb-6 pt-2 sm:px-6 ${!isMobile && isReplying ? 'pb-0' : ''}`}>
          <div className="max-w-4xl mx-auto">
            {(() => {
              const conversation = !loading && !!thread?.messages.some(message => message.id !== email.id);
              const view = <MailMessageView email={email} loading={loading} timezone={timezone} senderInContacts={senderInContacts} untitled={conversation}
                notice={<>
                  {snoozed && <p className="mb-4 rounded-row bg-muted p-3 text-sm text-muted-foreground">{snooze?.keep
                    ? t('Snoozed until {when}. It stays in its folder; you get a notification then.', { when: formatWhen(email.snoozed_until!) })
                    : t('Snoozed: this message comes back to its folder at the chosen time.')}</p>}
                  {email.remote_missing && <p className="mb-4 rounded-row bg-muted p-3 text-sm text-muted-foreground">{t('Local copy: this email was not found on the server during the last complete sync. Its content and attachments are kept here.')}</p>}
                </>} />;
              return thread && conversation
                ? <MailConversation open={email} thread={thread} timezone={timezone} requestFlag={requestFlag}>{view}</MailConversation>
                : view;
            })()}
          </div>
        </div>

        {inlineCompose}
      </div>
      {snooze && <WhenDialog open={pickingSnooze} onOpenChange={setPickingSnooze} title={t('Snooze until')} choices={snooze.choices}
        description={snoozeDescription(!!snooze.keep)} confirmLabel={t('Snooze')} onPick={snooze.onSnooze} />}
    </div>
  );
}

/** Shown while a message loads; cancelling abandons the request. */
export function MailReaderLoading({ onCancel }: { onCancel: () => void }) {
  return <div role="status" className="fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full bg-popover py-2 pl-4 pr-2 shadow-lg"><Loader2 className="h-4 w-4 animate-spin" />{t('Loading email…')}<Button size="sm" variant="ghost" onClick={onCancel}>{t('Cancel')}</Button></div>;
}
