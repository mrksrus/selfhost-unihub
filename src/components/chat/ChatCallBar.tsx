import { Phone } from 'lucide-react';
import { CallButton } from '@/components/chat/CallButton';
import { useCallTo, type CallChat } from '@/components/chat/call-state';

/**
 * A group chat's call going on, for someone who is not in it: how many people
 * are in it, and "Join" (greyed with its reason where "Call" would be).
 */
export function ChatCallBar({ chat }: { chat: CallChat }) {
  const to = useCallTo(chat);
  const { call } = chat;
  if (!call || !to || to.here) return null;
  return (
    <div className="flex shrink-0 items-center gap-3 border-b border-border bg-accent/10 py-1.5 pl-4 pr-2 lg:pr-4">
      <Phone aria-hidden="true" className="h-4 w-4 shrink-0 text-accent" />
      <p role="status" className="min-w-0 flex-1 text-sm">
        <span className="font-medium">Call going on</span>
        <span className="block truncate text-xs text-muted-foreground">
          {call.full ? `The call is full: ${call.people} people are in it.` : call.people === 1 ? '1 person is in it.' : `${call.people} people are in it.`}
        </span>
      </p>
      <CallButton primary chat={chat} label="Join" />
    </div>
  );
}
