import { MeetingReply } from './MeetingReply';
import { useMemo, useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Repeat } from 'lucide-react';
import {
  EVENT_LENGTHS, REMINDER_OPTIONS, allDayTimes, browserTimeZone, calendarApi, eventDays, isRemoteCalendarAccount, localDatetimeToIso, toDatetimeLocalValue,
  type CalendarAccount, type CalendarCalendar, type CalendarEvent, type RecurrenceScope,
} from '@/lib/calendar-api';
import type { EventActions } from '@/hooks/use-event-actions';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chips';
import { buttonVariants } from '@/components/ui/button-variants';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { LinkedText } from '@/components/ui/linked-text';
import { SourceEmailBlock } from '@/components/todo/SourceEmail';
import { useSourceEmailUnlink } from '@/hooks/use-source-email-unlink';
import { selectUserSetting, userSettingsQueryOptions } from '@/lib/settings-api';
import { defaultEventCalendar, movingTo } from '@/lib/tasks';
import { ListChooser } from '@/components/todo/ListChooser';
import { Subtasks } from '@/components/todo/TaskRow';
import { useTaskActions } from '@/hooks/use-task-actions';
import { atLeast, isReached, readOnlyReason, sameOwner } from '@/components/calendar/calendar-access';
import { RepeatField } from '@/components/calendar/RepeatField';
import { followStart, isRepeating, sameRule, type RepeatRule } from '@/components/calendar/repeat';
import { t, tc } from '@/i18n';
import { formatPattern } from '@/i18n/format';

/** What the dialog shows: a new event (optionally on a day) or an existing one. */
/** `timed`: the date's time of day is the new event's start; otherwise it starts at 09:00 of that day. */
export type EventDialogTarget = { kind: 'new'; date?: Date; timed?: boolean; /** Where it starts instead of the default calendar. */ calendarId?: string } | { kind: 'edit'; event: CalendarEvent } | null;

/** A question before a repeating event changes: this date or all, or (stop) the end of a local series. */
type PendingScope = { kind: 'update' | 'delete' | 'stop'; event: CalendarEvent; recurring: boolean };

// start_time and end_time are what the fields show, without a zone. start_at and end_at are the moments they stand for where
// UniHub filled them in: on the night the clocks go back, one shown time is two moments.
// length: the minutes the End keeps behind the Start, or null once the person typed an End.
const emptyForm = { calendar_id: '', title: '', description: '', start_time: '', end_time: '', start_at: '', end_at: '', length: null as number | null, all_day: false, location: '', color: '#3b82f6', reminders: [0] as number[], attendee_emails: '', repeat: null as RepeatRule | null };
type Form = typeof emptyForm;

/** The moment a field stands for, in ms; NaN while it is empty or half typed. */
function moment(shown: string, at: string, timezone: string | null) {
  if (at && toDatetimeLocalValue(at, timezone) === shown) return Date.parse(at);
  try { return Date.parse(localDatetimeToIso(shown, timezone)); } catch { return NaN; }
}
const startOf = (form: Form, timezone: string | null) => moment(form.start_time, form.start_at, timezone);
const endOf = (form: Form, timezone: string | null) => moment(form.end_time, form.end_at, timezone);

/** What a field shows, counted as UTC counts it: every day has 24 hours. */
const wall = (shown: string) => Date.parse(`${shown}Z`);

/** The End this long after the Start, where it stays until the person types one. All day, the length is one of whole days, whatever the clocks do between. */
function withLength(form: Form, length: number, timezone: string | null): Form {
  if (form.all_day) {
    const end = wall(form.start_time) + length * 60_000;
    return { ...form, length, ...(Number.isNaN(end) ? {} : { end_at: '', end_time: new Date(end).toISOString().slice(0, 16) }) };
  }
  const start = startOf(form, timezone);
  if (Number.isNaN(start)) return { ...form, length };
  const end_at = new Date(start + length * 60_000).toISOString();
  return { ...form, length, end_at, end_time: toDatetimeLocalValue(end_at, timezone) };
}

/** An all-day event's dates. A length under a day is one day, also when its hours run past midnight. */
const daysOf = (form: Form) => {
  const first = form.start_time.slice(0, 10);
  return { first, last: form.length !== null && form.length < 24 * 60 ? first : form.end_time.slice(0, 10) };
};

// The fields of an all-day event keep a time of day out of sight, for switching back.
const withDay = (shown: string, day: string, time: string) => day && `${day}T${shown.slice(11) || time}`;

function toggleAllDay(form: Form, timezone: string | null): Form {
  const length = (endOf(form, timezone) - startOf(form, timezone)) / 60_000;
  if (!form.all_day) return { ...form, all_day: true, length: length >= 0 ? (wall(form.end_time) - wall(form.start_time)) / 60_000 : null };
  return length > 0 ? { ...form, all_day: false, length: form.length === null ? null : length } : withLength({ ...form, all_day: false }, 60, timezone);
}

// A new event starts with the account's default reminder and length (Settings, Calendar and ToDo).
// In a calendar someone else owns, the reminders are the person's own: none until they set some.
function formFor(target: Exclude<EventDialogTarget, null>, timezone: string | null, calendarId: string, defaultReminder: number | null, reached: boolean, defaultLength: number): Form {
  if (target.kind === 'edit') {
    const event = target.event;
    const days = eventDays(event, timezone);
    const form = {
      calendar_id: event.calendar_id || '', title: event.title, description: event.description || '',
      ...(event.all_day ? { start_time: withDay('', days.first, '09:00'), end_time: withDay('', days.last, '10:00'), start_at: '', end_at: '' }
        : { start_time: toDatetimeLocalValue(event.start_time, timezone), end_time: toDatetimeLocalValue(event.end_time, timezone), start_at: event.start_time, end_at: event.end_time }),
      length: null, all_day: event.all_day, location: event.location || '', color: event.color, reminders: event.reminders || (reached ? [] : [0]),
      attendee_emails: (event.attendees || []).map(attendee => attendee.email).join(', '), repeat: null,
    };
    // An opened event has its length too: the End follows a changed Start until the person types one.
    const length = (event.all_day ? wall(form.end_time) - wall(form.start_time) : Date.parse(event.end_time) - Date.parse(event.start_time)) / 60_000;
    return { ...form, length: length > 0 ? length : null };
  }
  const day = target.date ?? new Date();
  const start = new Date(day);
  if (!target.timed) start.setHours(9, 0, 0, 0);
  return withLength({ ...emptyForm, calendar_id: calendarId, start_time: formatPattern(start, "yyyy-MM-dd'T'HH:mm"),
    reminders: defaultReminder === null ? [] : [defaultReminder] }, defaultLength, timezone);
}

interface Props {
  target: EventDialogTarget;
  onClose: () => void;
  calendars: CalendarCalendar[];
  accounts: CalendarAccount[];
  actions: EventActions;
  timezone: string | null;
  /** The events on show, so an open event's subtasks follow what was just added or ticked. */
  events?: readonly CalendarEvent[];
}

/** An event's subtasks in its dialog: everyone who reads the event sees them; who may add or change them follows the level. */
function EventSubtasks({ event, level, list, timezone }: { event: CalendarEvent; level: 'read' | 'contribute' | 'edit'; list?: CalendarCalendar; timezone: string | null }) {
  const actions = useTaskActions();
  return (
    <section aria-label={t('Subtasks')} className="space-y-1">
      <h3 className="text-sm font-medium">{t('Subtasks')}</h3>
      <Subtasks task={event} actions={actions} readOnly={level === 'read'} ownOnly={level === 'contribute'} canReorder={level === 'edit'} autoFocus={false}
        list={list?.takes_assignees ? list : undefined} timezone={timezone} />
    </section>
  );
}

function ReadText({ label, text }: { label: string; text: string }) {
  return text ? (
    <div className="space-y-2">
      <p className="text-sm font-medium leading-none">{label}</p>
      <p className="whitespace-pre-wrap break-words rounded-field bg-muted px-3 py-2 text-sm"><LinkedText text={text} /></p>
    </div>
  ) : null;
}

export function EventDialog({ target, onClose, calendars, accounts, actions, timezone, events }: Props) {
  const { toast } = useToast();
  const [personal, setPersonal] = useState(false);
  const [guests, setGuests] = useState('');
  const [conference, setConference] = useState(false);
  const [invitationId, setInvitationId] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [formTarget, setFormTarget] = useState<EventDialogTarget>(null);
  const [pendingScope, setPendingScope] = useState<PendingScope | null>(null);
  // A calendar change a server has not confirmed yet (202 'creating'): the
  // dialog says so instead of closing. Each opening is numbered, so a late
  // answer from an earlier opening changes nothing here.
  const [movePending, setMovePending] = useState<string | null>(null);
  const opening = useRef(0);
  const editing = target?.kind === 'edit' ? target.event : null;
  // The rule a local series had when the dialog read it, and whether the person changed it by hand
  // (a rule that only followed a moved start still leaves "This event" open).
  const [storedRule, setStoredRule] = useState<{ id: string; rule: RepeatRule | null } | null>(null);
  const [ruleTouched, setRuleTouched] = useState(false);
  const defaultReminder = useQuery({ ...userSettingsQueryOptions, select: selectUserSetting('default_event_reminder') }).data;
  const defaultLength = useQuery({ ...userSettingsQueryOptions, select: selectUserSetting('default_event_length') }).data;

  const calendarById = useMemo(() => new Map(calendars.map(calendar => [calendar.id, calendar])), [calendars]);
  const accountOf = (calendarId?: string | null) => {
    const calendar = calendarId ? calendarById.get(calendarId) : undefined;
    return calendar ? accounts.find(account => account.id === calendar.account_id) ?? null : null;
  };
  const isReadOnly = (calendarId?: string | null) => {
    const calendar = calendarId ? calendarById.get(calendarId) : undefined;
    return Boolean(calendar && (calendar.read_only || accountOf(calendarId)?.provider === 'ics'));
  };
  // What the person's level in the event's calendar leaves them: below edit the
  // fields are read-only and the dialog says why; a contributor still adds
  // subtasks, and everyone who reads the event keeps reminders of their own.
  const eventCalendar = editing?.calendar_id ? calendarById.get(editing.calendar_id) : undefined;
  const levelReason = eventCalendar ? readOnlyReason(eventCalendar) : null;
  const busy = eventCalendar?.permission === 'freebusy' || eventCalendar?.permission === 'titles';
  const reached = !!eventCalendar && isReached(eventCalendar);
  // A meeting is changed where its people are told of it; a Microsoft 365 or Exchange calendar keeps one reminder per event.
  const eventAccount = accountOf(editing?.calendar_id ?? form.calendar_id);
  const microsoft = eventAccount?.provider === 'graph' || eventAccount?.provider === 'ews';
  // i18n-skip: product names
  const meetingApp = microsoft ? 'Outlook' : eventAccount?.provider_config?.server?.source === 'google' ? 'Google Calendar' : t('your calendar app');
  const mailbox = eventAccount?.account_email?.toLowerCase();
  const organizer = !editing && mailbox && (eventAccount?.provider === 'graph' || eventAccount?.provider_config?.server?.source === 'google');
  const recipients = [...new Set(guests.split(',').map(value => value.trim().toLowerCase()).filter(Boolean))];
  const sending = !!organizer && recipients.length > 0;
  const maxReminders = accountOf(form.calendar_id)?.capabilities?.reminders === 1 ? 1 : 3;
  const readOnly = Boolean(editing && (isReadOnly(editing.calendar_id) || levelReason || editing.meeting));
  // An archived calendar of the person's own takes no reminders either: there they are the event's.
  const ownReminders = !!levelReason && !busy && reached;
  const isRemote = (event: CalendarEvent) => isRemoteCalendarAccount(accountOf(event.calendar_id));
  // A date of a repeating event in one of UniHub's own calendars: its rule and zone come with the event itself.
  const localSeries = !!editing && isRepeating(editing) && !isRemote(editing);
  const detail = useQuery({
    queryKey: ['calendar-event-rule', editing?.id], queryFn: ({ signal }) => calendarApi.fetchEvent(editing!.id, signal), enabled: localSeries && !busy, staleTime: 0, gcTime: 0,
  }).data;
  // undefined while a series' rule is still on its way: nothing about the rule is sent then.
  const stored = !localSeries ? null : storedRule?.id === editing?.id ? storedRule!.rule : undefined;
  const ruleChanged = stored !== undefined && !sameRule(form.repeat, stored);
  const repeatable = !busy && !editing?.is_todo_only && !editing?.source_email && !isRemoteCalendarAccount(accountOf(form.calendar_id)) && !(readOnly && !form.repeat);
  // Changing the rule or the calendar concerns every date of a series.
  const wholeOnly = localSeries && ((ruleTouched && ruleChanged) || form.calendar_id !== editing?.calendar_id);
  const shown = editing ? events?.find(event => event.id === editing.id) ?? editing : null;
  const subtaskLevel = !shown || !eventCalendar || busy || isRemoteCalendarAccount(accountOf(shown.calendar_id)) || (!reached && shown.subtasks.length === 0) ? null
    : eventCalendar.archived || !atLeast(eventCalendar, 'contribute') ? (shown.subtasks.length > 0 ? 'read' as const : null)
    : atLeast(eventCalendar, 'edit') ? 'edit' as const : 'contribute' as const;
  const unlink = useSourceEmailUnlink();
  // The open event is a copy from the list; once unlinked, its block goes until the list refreshes.
  const [unlinkedId, setUnlinkedId] = useState<string | null>(null);
  // A read-only event still shows its own calendar in the picker. An event that
  // exists moves only between calendars of one owner, so only those are listed;
  // a new one goes to the person's own calendars or one they may edit. Those
  // that take nothing new are greyed out with the server's reason (contracts/tasks.ts).
  const options = readOnly && eventCalendar ? [eventCalendar]
    : eventCalendar ? calendars.filter(calendar => sameOwner(calendar, eventCalendar) && !(localSeries && isRemoteCalendarAccount(accountOf(calendar.id))))
    : calendars.filter(calendar => !isReached(calendar) || !calendar.write_block);

  // The form is filled while rendering a new target, so the dialog never shows
  // an empty form first. Later calendar refreshes do not reset what was typed.
  if (target !== formTarget) {
    setFormTarget(target);
    setPersonal(false);
    setGuests('');
    setConference(false);
    setInvitationId(target?.kind === 'new' ? crypto.randomUUID().replace(/-/g, '') : '');
    // An event opened while its move waits for the calendar server shows that state, with the move's cancellation.
    setMovePending(target?.kind === 'edit' ? movingTo(target.event, calendars) : null);
    opening.current += 1;
    setStoredRule(null);
    setRuleTouched(false);
    // A new event starts in the calendar the server marks as the default (Settings → General, else UniHub's choice).
    if (target) {
      const calendar = target.kind === 'edit' && target.event.calendar_id ? calendarById.get(target.event.calendar_id) : undefined;
      setForm(formFor(target, timezone, (target.kind === 'new' && target.calendarId) || defaultEventCalendar(calendars)?.id || '', defaultReminder === undefined ? 0 : defaultReminder, !!calendar && isReached(calendar), defaultLength ?? 60));
    }
  }

  // The rule of the series arrives after the form: it joins it once, following a start moved meanwhile.
  if (editing && localSeries && detail?.id === editing.id && storedRule?.id !== editing.id) {
    const rule = detail.repeat ?? null;
    setStoredRule({ id: editing.id, rule });
    setForm(prev => ({ ...prev, repeat: followStart(rule, new Date(`${eventDays(editing, timezone).first}T00:00`), new Date(prev.start_time)) }));
  }

  const times = (): Partial<CalendarEvent> => {
    if (!form.all_day) return { all_day: false, start_time: new Date(startOf(form, timezone)).toISOString(), end_time: new Date(endOf(form, timezone)).toISOString(), time_zone: timezone ?? browserTimeZone() };
    const days = daysOf(form);
    // Dates nobody changed are not sent: they stay as whoever wrote the event has them.
    const kept = editing?.all_day ? eventDays(editing, timezone) : null;
    return kept?.first === days.first && kept.last === days.last ? {} : allDayTimes(days, timezone);
  };

  const payload = (scope?: RecurrenceScope): Partial<CalendarEvent> & { title: string } => ({
    calendar_id: form.calendar_id || undefined,
    title: form.title.trim(),
    description: form.description || null,
    ...times(),
    location: form.location || null,
    color: form.color,
    reminders: form.reminders.slice(0, maxReminders),
    ...(calendarById.get(form.calendar_id)?.owner_kind === 'group' ||
      (editing && form.attendee_emails === editing.attendees.map(person => person.email).join(', ')) ? {} : {
      attendees: form.attendee_emails.split(',').map(email => email.trim().toLowerCase()).filter(Boolean)
        .map(email => editing?.attendees.find(person => person.email.toLowerCase() === email) ?? { email, response_status: 'needsAction' as const }) as CalendarEvent['attendees'],
    }),
    // A rule goes with a new event, and with a change of every date (null ends the series); one date keeps the series' rule.
    ...(repeatable && (editing ? ruleChanged && scope !== 'occurrence' : form.repeat) ? { repeat: form.repeat } : {}),
  });

  const save = (scope?: RecurrenceScope) => {
    if (editing) {
      const submitted = { id: editing.id, opening: opening.current, calendarName: calendarById.get(form.calendar_id)?.name ?? t('its new calendar') };
      actions.update.mutate({ id: editing.id, event: payload(scope), scope }, {
        onSuccess: result => {
          if (submitted.opening !== opening.current || formTarget?.kind !== 'edit' || formTarget.event.id !== submitted.id) return;
          if (result.pending === 'creating') setMovePending(submitted.calendarName); else onClose();
        },
      });
    } else if (sending && mailbox) {
      actions.invite.mutate({ event: payload(), invitation: { mailbox, guests: recipients, requestId: invitationId, conference } }, { onSuccess: onClose });
    } else actions.create.mutate(payload(), { onSuccess: onClose });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    // Below edit only the person's own reminders are sent.
    if (editing && ownReminders) { actions.update.mutate({ id: editing.id, event: { reminders: form.reminders } }, { onSuccess: onClose }); return; }
    if (actions.invite?.isPending) return;
    if (sending && form.all_day) { toast({ title: t('Choose a start and end time to send invitations'), variant: 'destructive' }); return; }
    if (!form.title.trim()) { toast({ title: t('Add a title'), variant: 'destructive' }); return; }
    const days = daysOf(form);
    if (form.all_day ? !days.first || !days.last : Number.isNaN(startOf(form, timezone) + endOf(form, timezone))) { toast({ title: t('Choose a start and an end'), variant: 'destructive' }); return; }
    if (!form.calendar_id) { toast({ title: t('Choose a calendar'), variant: 'destructive' }); return; }
    if (form.all_day ? days.last < days.first : endOf(form, timezone) < startOf(form, timezone)) { toast({ title: t('The end must be after the start'), variant: 'destructive' }); return; }
    // Server events that repeat ask whether the change applies to this occurrence or the series.
    if (editing?.recurrence && isRemote(editing) && form.calendar_id === editing.calendar_id) {
      setPendingScope({ kind: 'update', event: editing, recurring: true });
      return;
    }
    if (editing && localSeries) { setPendingScope({ kind: ruleChanged && !form.repeat ? 'stop' : 'update', event: editing, recurring: true }); return; }
    save();
  };

  /** Local events are deleted at once (they wait in the bin); repeating ones ask for a scope, server events are confirmed. */
  const requestDelete = (event: CalendarEvent) => {
    if (!isRemote(event) && !localSeries) { actions.remove.mutate({ id: event.id }, { onSuccess: onClose }); return; }
    setPendingScope({ kind: 'delete', event, recurring: localSeries || Boolean(event.recurrence) });
  };

  const runScope = (scope?: RecurrenceScope) => {
    if (!pendingScope) return;
    if (pendingScope.kind === 'delete') actions.remove.mutate({ id: pendingScope.event.id, scope }, { onSuccess: onClose });
    else save(scope);
    setPendingScope(null);
  };

  const changeStart = (value: string) => setForm(prev => {
    const start_time = prev.all_day ? withDay(prev.start_time, value, '09:00') : value;
    const next = { ...prev, start_time, repeat: followStart(prev.repeat, new Date(prev.start_time), new Date(start_time)) };
    return prev.length === null ? next : withLength(next, prev.length, timezone);
  });
  const changeEnd = (value: string) => setForm(prev => ({ ...prev, length: null, end_time: prev.all_day ? withDay(prev.end_time, value, '10:00') : value }));

  const saving = actions.invite?.isPending || actions.create.isPending || actions.update.isPending;
  const cancelMove = () => {
    if (!editing) return;
    const submitted = { id: editing.id, opening: opening.current };
    actions.cancelMove.mutate({ id: editing.id, from: calendarById.get(editing.calendar_id ?? '')?.name, to: movePending ?? undefined }, {
      onSuccess: () => { if (submitted.opening === opening.current && formTarget?.kind === 'edit' && formTarget.event.id === submitted.id) onClose(); },
    });
  };

  return <>
    <Dialog open={!!target} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>{eventCalendar?.permission === 'freebusy' ? t('Busy') : readOnly ? t('Event') : editing ? t('Edit event') : t('New event')}</DialogTitle>
          {(readOnly || (editing && isRepeating(editing))) && (
            <DialogDescription>
              {editing && isRepeating(editing) && <Repeat className="mr-1.5 inline h-3.5 w-3.5 align-[-0.125em]" aria-hidden />}
              {readOnly ? levelReason ?? (editing?.meeting ? t('Meetings are changed in {meetingApp}. Use the original calendar for changes to the meeting details.', { meetingApp })
                : t('This calendar is read-only. Change the event where the calendar is published.'))
                : t('Repeating event. Saving asks whether to change only this event or the whole series.')}
            </DialogDescription>
          )}
        </DialogHeader>
        {editing?.meeting && !editing.recurrence && !busy && !reached && !isReadOnly(editing.calendar_id) &&
          (eventAccount?.provider === 'graph' || eventAccount?.provider_config?.server?.source === 'google') && (
          <MeetingReply key={editing.id} id={editing.id} provider={meetingApp} timezone={timezone} />
        )}
        {editing && eventCalendar?.owner_kind === 'group' && editing.attendees.length > 0 && (
          <p className="break-words text-sm text-muted-foreground">{t('Previously listed · No invitations sent. {addresses}', { addresses: editing.attendees.map(person => person.email).join(', ') })}</p>
        )}
        {editing && !busy && eventAccount?.provider === 'ics' && (
          <div className="flex flex-wrap gap-2">
            {calendars.filter(cal => !isReached(cal) && !cal.read_only && !cal.archived && accountOf(cal.id)?.provider === 'local').slice(0, 1).map(cal => (
              <Button key={cal.id} type="button" size="sm" variant="outline" disabled={personal || actions.create.isPending}
                onClick={() => actions.create.mutate({ title: editing.title, start_time: editing.start_time, end_time: editing.end_time,
                  all_day: editing.all_day, ...(editing.all_day ? allDayTimes(eventDays(editing, timezone), timezone) : {}), calendar_id: cal.id, description: editing.description, location: editing.location }, { onSuccess: () => setPersonal(true) })}>
                {personal ? t('Copied') : t('Copy this date to {name}', { name: cal.name })}
              </Button>
            ))}
          </div>
        )}
        {editing?.source_email && unlinkedId !== editing.id && (
          <SourceEmailBlock source={editing.source_email} timezone={timezone} unlinking={unlink.isPending}
            onUnlink={readOnly ? undefined : () => unlink.mutate(editing, { onSuccess: () => setUnlinkedId(editing.id) })} />
        )}
        {movePending ? (
          <div className="space-y-4">
            <p className="flex items-center gap-2 text-sm" role="status">
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />
              {t('Moving… UniHub finishes this in the background and the event shows in {movePending} once the calendar server has stored it. Until then it stays where it was.', { movePending })}
            </p>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" disabled={actions.cancelMove.isPending} onClick={cancelMove}>
                {actions.cancelMove.isPending && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Cancel move')}
              </Button>
              <Button type="button" onClick={onClose}>{t('Close')}</Button>
            </DialogFooter>
          </div>
        ) : (
        // Subtasks have forms of their own, so they stand outside the event's form and the buttons name it:
        // after it, or before it for a contributor, to whom they are the one thing to do here.
        <div className="space-y-4">
          {shown && subtaskLevel === 'contribute' && <EventSubtasks event={shown} level={subtaskLevel} list={eventCalendar} timezone={timezone} />}
        <form id="event-form" onSubmit={submit} className="space-y-4">
          <fieldset disabled={readOnly || actions.invite?.isPending} className="min-w-0 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="event-title">{t('Title')}</Label>
              <Input id="event-title" autoFocus={!editing} value={form.title} onChange={event => setForm(prev => ({ ...prev, title: event.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="event-calendar">{t('Calendar')}</Label>
              <ListChooser id="event-calendar" calendars={options} value={form.calendar_id} placeholder={t('Choose a calendar')}
                onChange={value => {
                  setForm(prev => ({ ...prev, calendar_id: value }));
                  setGuests('');
                  setConference(false);
                  setInvitationId(crypto.randomUUID().replace(/-/g, ''));
                }} />
            </div>
            <div className="space-y-2">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="event-start">{tc('time', 'Start')}</Label>
                  <Input id="event-start" type={form.all_day ? 'date' : 'datetime-local'} value={form.all_day ? daysOf(form).first : form.start_time} onChange={event => changeStart(event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="event-end">{t('End')}</Label>
                  <Input id="event-end" type={form.all_day ? 'date' : 'datetime-local'} value={form.all_day ? daysOf(form).last : form.end_time} onChange={event => changeEnd(event.target.value)} />
                </div>
              </div>
              {/* A length sets the end from the start and keeps it there; an end typed by hand that matches none leaves none chosen. */}
              <div role="radiogroup" aria-label={t('Length')} className="flex flex-wrap gap-2">
                {EVENT_LENGTHS.map(choice => (
                  <Chip key={choice.minutes} selected={!form.all_day && endOf(form, timezone) - startOf(form, timezone) === choice.minutes * 60_000} disabled={!form.start_time}
                    onSelect={() => setForm(prev => withLength({ ...prev, all_day: false }, choice.minutes, timezone))}>{choice.label}</Chip>
                ))}
                <Chip selected={form.all_day} onSelect={() => setForm(prev => toggleAllDay(prev, timezone))}>{t('All day')}</Chip>
              </div>
            </div>
            {repeatable && <RepeatField key={editing?.id ?? 'new'} value={form.repeat} start={new Date(form.start_time)} disabled={stored === undefined}
              onChange={repeat => { setRuleTouched(true); setForm(prev => ({ ...prev, repeat })); }} />}
            {/* A free/busy holder gets the times only; below edit, a field nobody filled in is left out. */}
            {/* Read-only, the place and the notes are text whose web addresses can be pressed (a meeting's link); a field nobody filled in is left out. */}
            {!busy && (readOnly ? <ReadText label={t('Location')} text={form.location} /> : <div className="space-y-2">
              <Label htmlFor="event-location">{t('Location')}</Label>
              <Input id="event-location" value={form.location} onChange={event => setForm(prev => ({ ...prev, location: event.target.value }))} />
            </div>)}
            {!busy && (readOnly ? <ReadText label={t('Notes')} text={form.description} /> : <div className="space-y-2">
              <Label htmlFor="event-description">{t('Notes')}</Label>
              <Textarea id="event-description" rows={3} value={form.description} onChange={event => setForm(prev => ({ ...prev, description: event.target.value }))} />
            </div>)}
            {organizer && <div className="space-y-2">
              <Label htmlFor="meeting-guests">{t('Invite guests with {meetingApp}', { meetingApp })}</Label>
              <Input id="meeting-guests" value={guests} placeholder={t('Email addresses, separated by commas')} onChange={event => setGuests(event.target.value)} />
              {sending && <>
                <Label className="flex items-center justify-between gap-2">{microsoft ? t('Add Microsoft Teams') : t('Add Google Meet')}
                  <Switch checked={conference} onCheckedChange={setConference} />
                </Label>
                <p className="break-words text-sm text-muted-foreground">{t('Send from {mailbox} to {guests}. Guests can see the meeting details and may see each other’s addresses.', { mailbox, guests: recipients.join(', ') })}</p>
              </>}
            </div>}
            {/* Local people lists do not send invitations. */}
            {!busy && calendarById.get(form.calendar_id)?.owner_kind !== 'group' && !(levelReason && !form.attendee_emails) && !isRemoteCalendarAccount(accountOf(form.calendar_id)) && (
              <div className="space-y-2">
                <Label htmlFor="event-attendees">{t('Attendees')}</Label>
                <Input id="event-attendees" placeholder="alice@example.com, bob@example.com" value={form.attendee_emails}
                  onChange={event => setForm(prev => ({ ...prev, attendee_emails: event.target.value }))} />
                <p className="text-xs text-muted-foreground">{t('These addresses stay in UniHub. No invitation is sent.')}</p>
              </div>
            )}
          </fieldset>
          {!busy && (
            <fieldset disabled={readOnly && !ownReminders} className="min-w-0 space-y-2">
              <legend className="text-sm font-medium">{maxReminders === 1 ? (accountOf(form.calendar_id)?.provider === 'ews' ? t('Reminder (Exchange keeps one)') : t('Reminder (Microsoft 365 keeps one)')) : reached ? t('Your reminders (up to 3)') : t('Reminders (up to 3)')}</legend>
              <div className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">
                {REMINDER_OPTIONS.map(option => (
                  <label key={option.value} className="flex items-center gap-2 text-sm touch:min-h-11">
                    <input type="checkbox" className="h-4 w-4 accent-[hsl(var(--accent))]" checked={form.reminders.includes(option.value)}
                      disabled={maxReminders > 1 && !form.reminders.includes(option.value) && form.reminders.length >= 3}
                      onChange={event => setForm(prev => ({ ...prev, reminders: event.target.checked
                        ? Array.from(new Set([...prev.reminders, option.value])).slice(-maxReminders)
                        : prev.reminders.filter(value => value !== option.value) }))} />
                    {option.label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
        </form>
          {shown && subtaskLevel && subtaskLevel !== 'contribute' && <EventSubtasks event={shown} level={subtaskLevel} list={eventCalendar} timezone={timezone} />}
          <DialogFooter className="gap-2 sm:gap-0">
            {editing && !readOnly && (
              <Button type="button" variant="ghost" className="mr-auto text-destructive hover:text-destructive" disabled={actions.remove.isPending}
                onClick={() => requestDelete(editing)}>{t('Delete')}</Button>
            )}
            <Button type="button" variant="outline" onClick={onClose}>{readOnly ? t('Close') : t('Cancel')}</Button>
            {(!readOnly || ownReminders) && (
              <Button type="submit" form="event-form" disabled={saving}>{saving && <Loader2 aria-hidden="true" className="animate-spin" />}{ownReminders ? t('Save reminders') : editing ? t('Save') : sending ? t('Send invitations ({count})', { count: recipients.length }) : t('Create')}</Button>
            )}
          </DialogFooter>
        </div>
        )}
      </DialogContent>
    </Dialog>

    <AlertDialog open={pendingScope !== null} onOpenChange={open => { if (!open) setPendingScope(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{pendingScope?.kind === 'stop' ? t('Stop repeating?') : pendingScope?.kind === 'update' ? t('Change repeating event') : pendingScope?.recurring ? t('Delete repeating event') : t('Delete event')}</AlertDialogTitle>
          <AlertDialogDescription>
            {pendingScope?.kind === 'stop' ? t('This event stays, as a single event. The other events of the series go to the bin together and can be restored from there.')
              : pendingScope?.kind === 'update' ? (!localSeries
                ? [t('Apply the change to this event only, or to every event in the series?'), microsoft ? t('The time of every event is changed in Outlook.') : t('Changing the series time also resets ToDo progress of its events.')].join(' ')
                : <>
                  {!wholeOnly ? t('Apply the change to this event only, or to every event in the series? Each event keeps its ToDo progress and subtasks.')
                    : ruleTouched && ruleChanged ? t('The new rule applies to every event in the series. Dates that no longer fit it are removed; those with ToDo progress, subtasks or attendees go to the bin as single events.')
                    : t('A repeating event moves to another calendar only as a whole, with every event in the series.')}
                  {form.all_day !== editing?.all_day && t(' Switching all events between all-day and timed makes their dates anew: dates with ToDo progress, subtasks or attendees go to the bin as single events.')}
                </>)
              : localSeries ? t('Delete only this event, or every event in the series? What you delete goes to the bin.')
              : pendingScope?.recurring
                ? t('Delete only this event, or every event in the series? It is also deleted on the calendar server.')
                : t('Delete “{title}”? It is also deleted on the calendar server.', { title: pendingScope?.event.title ?? '' })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
          {pendingScope?.kind === 'stop' ? <AlertDialogAction onClick={() => runScope()}>{t('Stop repeating')}</AlertDialogAction> : pendingScope?.recurring ? <>
            {!(pendingScope.kind === 'update' && wholeOnly) && <AlertDialogAction className={buttonVariants({ variant: 'outline' })} onClick={() => runScope('occurrence')}>{t('This event')}</AlertDialogAction>}
            <AlertDialogAction onClick={() => runScope('series')}>{t('All events')}</AlertDialogAction>
          </> : <AlertDialogAction className={buttonVariants({ variant: 'destructive' })} onClick={() => runScope()}>{t('Delete')}</AlertDialogAction>}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
