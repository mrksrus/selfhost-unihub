import { Lock, Phone } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useCallTo, type CallChat, type CallPerson } from '@/components/chat/call-state';
import { t } from '@/i18n';

interface Props {
  person?: CallPerson | undefined;
  /** A group chat in place of a person: its call is started, or joined while one goes on. */
  chat?: CallChat;
  /** "Call back" under a call's entry; the default is "Call", or "Join" while a group chat's call goes on. */
  label?: string;
  /** In a chat's header: the handset alone. */
  icon?: boolean;
  /** Under a call's entry: without the outline, so a row of entries stays quiet. */
  quiet?: boolean;
  /** The one action of its row ("Join" in the bar of a call going on). */
  primary?: boolean;
  className?: string;
}

/** "Call": starts a voice call with the person or in the group chat. Greyed, it opens its reason when pressed. */
export function CallButton({ person, chat, label, icon = false, quiet = false, primary = false, className }: Props) {
  const target = chat ?? person;
  const call = useCallTo(target);
  if (!call || !target) return null;
  const { reason } = call;
  // Someone in the chat's call is not offered to join it.
  const joins = !!chat?.call && !call.here;
  label ??= joins ? t('Join') : t('Call');
  const button = (
    <Button variant={icon || quiet ? 'ghost' : primary ? 'default' : 'outline'} size={icon ? 'icon' : 'sm'} aria-label={icon ? (joins ? t('Join {name}', { name: target.name }) : t('Call {name}', { name: target.name })) : undefined} aria-disabled={reason ? true : undefined} title={reason}
      className={cn(reason && 'opacity-50', className)} onClick={reason ? undefined : call.start}>
      <Phone aria-hidden="true" />{!icon && label}
    </Button>
  );
  if (!reason) return button;
  return (
    <Popover>
      <PopoverTrigger asChild>{button}</PopoverTrigger>
      <PopoverContent align="end" className="flex w-64 items-start gap-2 p-3 text-sm">
        <Lock aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />{reason}
      </PopoverContent>
    </Popover>
  );
}
