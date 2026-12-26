import { PhoneIncoming, PhoneMissed, PhoneOutgoing } from 'lucide-react';
import type { ChatPeer, ChatThreadCall } from '@/lib/chat/types';
import { cn } from '@/lib/utils';
import { CallButton } from '@/components/chat/CallButton';
import type { CallChat } from '@/components/chat/call-state';
import { callEntryLine, messageTime, missedCall } from '@/components/chat/chat-state';
import { t } from '@/i18n';

/**
 * A call's line in the chat, on the caller's side like a message: how it
 * ended, who called and when, and "Call back". The server wrote it; nobody
 * edits or deletes it, and it has no delivery state. In a group chat (`chat`)
 * it says how many people were in the call and who started it (`starter`),
 * and "Call back" starts the chat's call or joins the one going on.
 */
export function ChatCallEntry({ item, peer, chat, starter }: { item: ChatThreadCall; peer: ChatPeer; chat?: CallChat; starter?: string }) {
  const { call, from_me: mine } = item;
  const missed = missedCall(call, mine);
  const Icon = missed ? PhoneMissed : mine ? PhoneOutgoing : PhoneIncoming;
  return (
    <li id={`chat-message-${item.id}`} className={cn('flex py-1.5', mine ? 'justify-end' : 'justify-start')}>
      <div className="flex max-w-full items-center gap-3 rounded-2xl bg-muted py-1.5 pl-3 pr-1.5 text-sm">
        <Icon aria-hidden="true" className={cn('h-4 w-4 shrink-0', missed ? 'text-destructive' : 'text-muted-foreground')} />
        <div className="min-w-0">
          <p className="font-medium">{callEntryLine(call, mine, !!chat)}</p>
          <p className="truncate text-xs text-muted-foreground">{mine ? t('You called') : chat && !starter ? t('Someone called') : t('{name} called', { name: chat ? starter! : peer.name })}, <time dateTime={call.started_at} className="tabular-nums">{messageTime(call.started_at)}</time></p>
        </div>
        <CallButton quiet person={chat ? undefined : peer} chat={chat} label={t('Call back')} className="shrink-0 text-accent" />
      </div>
    </li>
  );
}
