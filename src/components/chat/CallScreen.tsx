import { useContext, useSyncExternalStore } from 'react';
import { Mic, MicOff, Phone, PhoneOff, Users, Volume2 } from 'lucide-react';
import { AuthContext } from '@/contexts/auth-context';
import type { CallView, ChatCalls } from '@/lib/chat/call';
import { callAudioRoutes, subscribeCallAudioRoutes } from '@/lib/platform';
import { cn } from '@/lib/utils';
import { AlertDialogDescription, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { callerOf, callTime, callWords, isGroupCall, waitsForOthers } from '@/components/chat/call-state';
import { t } from '@/i18n';

interface Props {
  calls: ChatCalls;
  call: CallView;
  name: string | null;
  connected: boolean;
  /** The dialog the call is drawn in, for its title and description; none on the call's own page. */
  dialog?: 'alert' | 'dialog';
  /** Answers; the call's own page names the call it was opened for. */
  onAnswer: () => void;
  onOpenChat?: () => void;
  /** Puts the screen aside while the call goes on. */
  onHide?: () => void;
}

const initials = (name: string) => name.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase();

/** The call: who, what it is doing, and what can be done now. */
export function CallBody({ calls, call, name, connected, dialog, onAnswer, onOpenChat, onHide }: Props) {
  const Title = dialog === 'alert' ? AlertDialogTitle : dialog === 'dialog' ? DialogTitle : 'h1';
  const Description = dialog === 'alert' ? AlertDialogDescription : dialog === 'dialog' ? DialogDescription : 'p';
  const { state } = call;
  const ringing = state === 'ringing';
  const ended = state === 'ended';
  const words = callWords(call, name, connected);
  const ownId = useContext(AuthContext)?.user?.id;
  // A group call's people while it lasts: those in it and those still rung. None while Chat is locked here.
  const people = name && !ringing && !ended ? call.members?.filter(member => member.state === 'joined' || member.state === 'ringing') : undefined;
  const who = ringing ? callerOf(call, name) : name;
  const group = isGroupCall(call);
  const { routes, choose } = useSyncExternalStore(subscribeCallAudioRoutes, callAudioRoutes);
  const route = routes.find(item => item.active);

  return (
    <div className="flex flex-col items-center gap-5 text-center">
      {people?.length ? (
        <ul aria-label={t('People in the call')} className="flex w-full flex-wrap justify-center gap-x-2 gap-y-3">
          {people.map(member => {
            const own = member.user_id === ownId;
            const rung = member.state === 'ringing';
            // The own tile follows the own "Mute"; this device does not measure its own voice, so it never shows as speaking.
            const muted = own ? call.muted : member.muted;
            return (
              <li key={member.user_id} className="flex w-[4.5rem] flex-col items-center gap-1 text-xs">
                <span aria-hidden="true" className={cn('relative flex h-12 w-12 items-center justify-center rounded-full bg-muted text-sm font-medium text-muted-foreground ring-2 ring-offset-2 ring-offset-background',
                  member.speaking ? 'ring-accent' : 'ring-transparent')}>
                  <span className={cn(rung && 'opacity-50')}>{initials(member.name)}</span>
                  {muted && <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-background text-foreground"><MicOff className="h-3 w-3" /></span>}
                </span>
                <span className={cn('line-clamp-2 max-w-full leading-tight [overflow-wrap:anywhere]', rung && 'text-muted-foreground')}>{own ? t('You') : member.name}</span>
                {rung ? <span className="-mt-1 leading-tight text-muted-foreground">{t('ringing…')}</span> : <span className="sr-only">{muted ? t(', muted') : member.speaking ? t(', speaking') : ''}</span>}
              </li>
            );
          })}
        </ul>
      ) : (
        <span aria-hidden="true" className="relative flex h-16 w-16 items-center justify-center rounded-full bg-muted text-lg font-medium text-muted-foreground">
          {(ringing || state === 'calling') && <span className="absolute inset-0 rounded-full border-2 border-accent motion-safe:animate-ping" />}
          {!who ? <Phone className="h-6 w-6" /> : group && !ringing ? <Users className="h-6 w-6" /> : initials(who)}
        </span>
      )}
      <div className="max-w-full space-y-1.5">
        <Title className="break-words text-xl font-semibold leading-tight tracking-tight">{ringing ? (who ? t('{who} is calling', { who }) : t('Incoming call')) : name ?? t('Voice call')}</Title>
        {/* The time is not in the announced line: it would be read out every second. */}
        <Description role="status" className={cn('break-words text-sm text-muted-foreground', state === 'active' && !waitsForOthers(call) && 'sr-only', ended && 'text-foreground')}>
          {ringing ? (!name ? t('You can answer without unlocking UniHub.') : call.members ? t('Voice call in {name}', { name }) : words) : words}
        </Description>
        {/* A group call's time runs from when a second person joined. */}
        {(state === 'active' || state === 'reconnecting') && (!call.members || call.answered_at) && (
          <p role="timer" aria-label={t('Call time')} className={cn('text-3xl font-semibold tabular-nums tracking-tight', state === 'reconnecting' && 'text-muted-foreground')}>{callTime(call)}</p>
        )}
        {call.through_server && <p className="text-xs text-muted-foreground">{t('Through UniHub')}</p>}
        {call.muted && !ended && <p className="text-sm text-muted-foreground">{t('Your microphone is off.')}</p>}
      </div>
      {call.silenced && <Button variant="secondary" onClick={() => calls.play()}><Volume2 aria-hidden="true" />{t('Tap for sound')}</Button>}
      {/* One row: "Hang up" ("Leave" in a group call) stays where "Decline" was, also with the routes' button beside "Mute". */}
      <div className="flex w-full justify-center gap-2">
        {ringing ? <>
          <Button variant="destructive" className="min-w-28" onClick={() => void calls.decline()}><PhoneOff aria-hidden="true" />{t('Decline')}</Button>
          <Button className="min-w-28" onClick={onAnswer}><Phone aria-hidden="true" />{t('Answer')}</Button>
        </> : ended ? (
          call.ended !== 'other-tab' && <Button variant="outline" className="min-w-28" onClick={() => calls.dismiss()}>{t('Close')}</Button>
        ) : <>
          {/* Where "Decline" was: a second tap meant for "Answer" must not land on it. */}
          <Button variant="destructive" className="min-w-28" onClick={() => void calls.hangUp()}><PhoneOff aria-hidden="true" />{group ? t('Leave') : t('Hang up')}</Button>
          <Button variant={call.muted ? 'secondary' : 'outline'} className="min-w-28" aria-pressed={call.muted} onClick={() => calls.mute(!call.muted)}>
            {call.muted ? <MicOff aria-hidden="true" /> : <Mic aria-hidden="true" />}{t('Mute')}
          </Button>
          {routes.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" aria-label={route?.name ? t('Sound: {name}', { name: route.name }) : t('Sound: choose where')} title={route?.name}><Volume2 aria-hidden="true" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuRadioGroup value={route?.id} onValueChange={choose}>
                  {routes.map(route => <DropdownMenuRadioItem key={route.id} value={route.id}>{route.name}</DropdownMenuRadioItem>)}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </>}
      </div>
      {!ringing && (onOpenChat || (onHide && !ended)) && (
        <div className="flex flex-wrap justify-center gap-1">
          {onOpenChat && <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={onOpenChat}>{t('Open chat')}</Button>}
          {onHide && !ended && <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={onHide}>{t('Hide')}</Button>}
        </div>
      )}
    </div>
  );
}
