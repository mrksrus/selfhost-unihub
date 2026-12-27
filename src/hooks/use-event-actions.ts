import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/hooks/use-toast';
import {
  calendarApi, invalidateCalendarQueries, writeRefusal,
  type CalendarEvent, type RecurrenceScope, type TaskMoveCancelled,
} from '@/lib/calendar-api';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useBinActions } from '@/hooks/use-bin-actions';
import { useSessionScope } from '@/lib/session-scope';
import { MOVE_DEADLINE_MS, cancelledMoveNotice, confirmedFields, isCurrentWrite, issueWrite, markDeleted, queueTaskWrite, taskKey, writeTaskFields } from '@/lib/task-order-queue';
import { t } from '@/i18n';

export type EventInput = Partial<CalendarEvent> & { title: string };

/** Every change to a calendar event, with its feedback. */
export function useEventActions() {
  const client = useQueryClient();
  const scope = useSessionScope();
  const { toast } = useToast();
  const bin = useBinActions('calendar');
  const refresh = () => { void invalidateCalendarQueries(client); };
  // A write the server refused with a reason (still being moved, changed on
  // the server, not movable on its own) is a plain notice, not a failure; a
  // reason that needs the current lists reloads them first.
  const failed = (title: string) => (error: Error) => {
    const refusal = writeRefusal(error);
    if (refusal?.reload) refresh();
    toast(refusal ? { title: refusal.title, description: refusal.description } : { title, description: error.message, variant: 'destructive' });
  };

  const invite = useSessionMutation({
    mutationFn: ({ event, invitation }: { event: EventInput; invitation: Parameters<typeof calendarApi.inviteGuests>[1] }) =>
      calendarApi.inviteGuests(event, invitation),
    onSuccess: result => {
      refresh();
      toast({ title: t('Meeting submitted'), description: result.conferencePending ? t('Check the meeting for the conference link after sync.') : t('The meeting will appear after sync.') });
    },
    onError: failed(t('Check the organizer calendar before retrying')),
  });

  const create = useMutation({
    mutationFn: (event: EventInput) => calendarApi.createEvent(event),
    onSuccess: () => { refresh(); toast({ title: t('Event created') }); },
    onError: failed(t('Could not create the event')),
  });

  const update = useMutation({
    mutationFn: ({ id, event, scope }: { id: string; event: Partial<CalendarEvent>; scope?: RecurrenceScope }) => calendarApi.updateEvent(id, event, scope),
    // A changed series is expanded again; its occurrences get new ids. A
    // changed calendar is a move: a server copy not yet confirmed ('creating')
    // finishes in the background and the event stays where it was meanwhile.
    onSuccess: ({ replaced, pending, sourceKept }, { scope: which }) => {
      refresh();
      if (pending === 'creating') toast({ title: t('Moving…'), description: t('The calendar server has not confirmed yet. UniHub finishes this in the background.') });
      else toast({ title: replaced || which === 'series' ? t('Series updated') : t('Event updated'),
        ...(sourceKept ? { description: t('Its old copy was changed in another app meanwhile, so it stays in the old calendar too.') } : {}) });
    },
    onError: failed(t('Could not update the event')),
  });

  const remove = useMutation({
    mutationFn: ({ id, scope }: { id: string; scope?: RecurrenceScope }) => calendarApi.deleteEvent(id, scope),
    // Deleted stays deleted, whatever an older reply or an older fetch says (task-order-queue.ts).
    // The event waits in the bin; the notice offers Undo (a server event is created at the provider again).
    // One occurrence of a server series is deleted at the server for good and answers no bin ids:
    // the notice says so plainly, with nothing to undo.
    onSuccess: (binItemIds, { id, scope: which }) => {
      markDeleted(client, taskKey(id)); refresh();
      if (binItemIds.length) bin.movedToBin(which === 'series' ? t('The series') : t('1 event'), binItemIds);
      else if (!scope.ended) toast({ title: which === 'occurrence' ? t('Occurrence deleted') : t('Event deleted'), description: t('It was deleted for good; nothing went to the bin.') });
    },
    // It may be gone already: the list then shows so.
    onError: error => { refresh(); failed(t('Could not delete the event'))(error); },
  });

  // Cancels a move whose new copy is not confirmed yet (the event stays in
  // its calendar), in the same queue as the task writes it would race.
  const cancelMove = useSessionMutation({
    mutationFn: ({ id }: { id: string; from?: string; to?: string }) => queueTaskWrite(client, scope, { kind: 'move', id }, signal => calendarApi.cancelMove(id, signal), MOVE_DEADLINE_MS),
    onMutate: ({ id }) => ({ sequence: issueWrite(client, taskKey(id)) }),
    onSuccess: (result: TaskMoveCancelled, { id, from, to }, { sequence }) => {
      if (result.event && isCurrentWrite(client, taskKey(id), sequence)) writeTaskFields(client, id, confirmedFields(result.event, ['calendar_id', 'move_pending', 'updated_at']));
      if (result.cancelled) toast({ title: t('Move cancelled'), description: cancelledMoveNotice('event', from, to) });
      else { refresh(); toast({ title: t('Nothing to cancel'), description: t('No move was waiting on the calendar server.') }); }
    },
    onError: failed(t('Could not cancel the move')),
  });

  return { create, invite, update, remove, cancelMove };
}

export type EventActions = ReturnType<typeof useEventActions>;
