import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Loader2, MessagesSquare } from 'lucide-react';
import { fetchMailDetail, mailQueryKeys, type Email, type MailFlagKind, type MailListRow, type MailThreadResponse } from '@/lib/mail-api';
import { useOfflineReadOnly } from '@/hooks/use-offline-read-only';
import { cn } from '@/lib/utils';
import { selectUserSetting, userSettingsQueryOptions } from '@/lib/settings-api';
import { MailMessageView } from '@/components/mail/MailMessageView';
import { Initials } from '@/components/todo/TaskMarks';
import { formatListDate } from '@/components/mail/mail-page-model';
import { t } from '@/i18n';

interface Props {
  /** The message opened from the list: shown in full where it sits in the conversation. */
  open: Email;
  thread: MailThreadResponse;
  /** The open message as the reader renders it. */
  children: ReactNode;
  timezone: string | null;
  requestFlag: (email: Email, kind: MailFlagKind, value: boolean) => void;
}

const senderOf = (message: Pick<MailListRow, 'from_name' | 'from_address'>) => message.from_name || message.from_address;

/**
 * The conversation around the open message (Settings, Mail: threaded view):
 * the subject as its title, then its other messages folded to a row each,
 * oldest first, with the open message where it sits; one unfolds in place
 * and is marked read then, as opening does. Each body still renders through SafeEmailContent
 * in MailMessageView.
 */
export function MailConversation({ open, thread, children, timezone, requestFlag }: Props) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  // Another conversation opens folded.
  useEffect(() => { setExpanded(new Set()); }, [thread.thread_key, open.id]);
  const at = thread.messages.findIndex(message => message.id === open.id);
  // The line under the subject counts what is still folded.
  const folded = (messages: readonly MailListRow[]) => messages.filter(message => !expanded.has(message.id)).length;
  const earlier = folded(at < 0 ? thread.messages : thread.messages.slice(0, at)), later = at < 0 ? 0 : folded(thread.messages.slice(at + 1));
  const toggle = (id: string) => setExpanded(current => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const opened = (
    <p className="mb-3 flex items-center gap-2.5">
      <Initials person={{ name: senderOf(open) }} className="h-7 w-7" />
      <span className="min-w-0 truncate font-semibold">{senderOf(open)}</span>
      <span className="shrink-0 text-xs text-muted-foreground">{t('the message you opened')}</span>
    </p>
  );
  return (
    <section aria-label={t('Conversation, {count} messages', { count: thread.messages.length })} className="space-y-1.5">
      <h1 className="text-2xl font-bold">{open.subject || t('(No subject)')}</h1>
      <p className="flex flex-wrap items-center gap-x-2 pb-2.5 text-sm text-muted-foreground">
        <MessagesSquare aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span>{t('Conversation of {count} messages', { count: thread.messages.length + (at < 0 ? 1 : 0) })}</span>
        {earlier + later > 0 && <span className="text-xs">{earlier && later ? t('{earlier} earlier and {later} later, folded', { earlier, later }) : earlier ? t('{earlier} earlier, folded', { earlier }) : t('{later} later, folded', { later })}</span>}
      </p>
      {thread.truncated && <p className="pb-2 text-xs text-muted-foreground">{t('Only the newest 200 messages of this conversation are shown.')}</p>}
      {thread.messages.map(message => message.id === open.id
        ? <div key={message.id} className="py-3">{opened}{children}</div>
        : <CollapsedMessage key={message.id} row={message} expanded={expanded.has(message.id)} onToggle={() => toggle(message.id)}
          openFolder={open.folder} timezone={timezone} requestFlag={requestFlag} />)}
      {/* The open message is always shown, even if the conversation answer lacks it. */}
      {at < 0 && <div className="py-3">{opened}{children}</div>}
    </section>
  );
}

function CollapsedMessage({ row, expanded, onToggle, openFolder, timezone, requestFlag }: {
  row: MailListRow; expanded: boolean; onToggle: () => void; openFolder: string; timezone: string | null;
  requestFlag: (email: Email, kind: MailFlagKind, value: boolean) => void;
}) {
  const detail = useQuery({
    queryKey: mailQueryKeys.detail(row.id),
    queryFn: ({ signal }) => fetchMailDetail(row.id, signal),
    enabled: expanded,
  });
  const readOnOpen = (useQuery({ ...userSettingsQueryOptions, select: selectUserSetting('mail_mark_read') }).data ?? 'open') === 'open';
  const readOnly = useOfflineReadOnly();
  // Unfolding reads the message, as opening one from the list does; offline neither does.
  useEffect(() => {
    if (readOnOpen && !readOnly && expanded && detail.data && !detail.data.is_read && !detail.data.read_sync_pending) requestFlag(detail.data, 'read', true);
    // Once per load; the flag request itself updates what the row shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded, detail.data?.id]);
  const unread = !(detail.data?.is_read ?? row.is_read);
  const snippet = row.body_text?.replace(/\s+/g, ' ').trim().slice(0, 140) || '';
  return (
    <div className="rounded-row bg-muted">
      <button type="button" aria-expanded={expanded} onClick={onToggle}
        className="flex w-full items-center gap-2.5 rounded-row px-3 py-2.5 text-left touch:py-3 hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {expanded ? <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" /> : <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />}
        <Initials person={{ name: senderOf(row) }} className="h-7 w-7" />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={cn('min-w-0 truncate', unread ? 'font-semibold' : 'font-medium')}>{senderOf(row)}</span>
            {unread && <span className="sr-only">{t('(unread)')}</span>}
            {row.folder !== openFolder && <span className="shrink-0 rounded-full bg-foreground/10 px-2 text-xs text-muted-foreground">{row.folder}</span>}
            <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">{formatListDate(row.received_at)}</span>
          </span>
          {!expanded && <span className="mt-0.5 block truncate text-muted-foreground">{snippet || row.subject || t('(No content)')}</span>}
        </span>
      </button>
      {expanded && (
        <div className="px-3 pb-4 pt-1">
          {detail.isLoadingError ? <p className="text-sm text-destructive">{detail.error instanceof Error ? detail.error.message : t('Could not load the message')}</p>
            : detail.data ? <MailMessageView email={detail.data} timezone={timezone} compact />
            : <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />{t('Loading message…')}</p>}
        </div>
      )}
    </div>
  );
}
