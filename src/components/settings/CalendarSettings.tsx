import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useUserSettings } from '@/hooks/use-settings';
import { EVENT_LENGTHS, REMINDER_OPTIONS, calendarApi, calendarQueryKeys, type CalendarCalendar } from '@/lib/calendar-api';
import { defaultEventCalendar, defaultTaskList, listRefusal } from '@/lib/tasks';
import type { UserSettingValues } from '@/lib/settings-api';
import { DEFAULT_USER_SETTINGS } from '@/lib/settings-defaults';
import { Chip } from '@/components/ui/chips';
import { Input } from '@/components/ui/input';
import { ErrorState } from '@/components/ui/page-states';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { ADMIN_REASON } from '@/components/settings/setting-policy';
import { SETTING_WORDS } from '@/components/settings/setting-words';
import { ListChooser } from '@/components/todo/ListChooser';
import { t } from '@/i18n';

const WORDS = SETTING_WORDS.user;
// What each choice of what Calendar shows when it comes back on screen does.
const RETURN_DOES: Record<UserSettingValues['calendar_return'], string> = {
  stay: t('Nothing moves.'),
  period: t('This week, or this month in the month view. The day you had picked stays picked if it lies in it.'),
  today: t('This week or month, with today picked.'),
};
const MOST_MINUTES = 1440;
// The event dialog's choices plus "none"; null is stored for none.
const NO_REMINDER = 'none';
// '' is stored for UniHub's choice; the chooser needs a value of its own for it.
const UNIHUB_CHOICE = { value: 'auto', label: t('Let UniHub choose') };

// A list qualifies as the default task list when every task can go there,
// also one without a date, and it shows in ToDo (the server checks the same).
const taskListCandidates = (calendars: CalendarCalendar[]) => calendars.filter(calendar => calendar.takes_undated_tasks && calendar.auto_todo_enabled && !listRefusal(calendar, { undated: true }));

/** Settings → Calendar and ToDo: the week, what Calendar opens on, the reminder and where new tasks and events go. */
export default function CalendarSettings() {
  const { settings, values: preferences, change, unavailable, error, refetch, refetching } = useUserSettings();
  const lock = (key: keyof UserSettingValues) => settings[key].locked ? ADMIN_REASON : undefined;
  const disabled = (key: keyof UserSettingValues) => unavailable || settings[key].locked;
  const calendars = useQuery({ queryKey: calendarQueryKeys.calendars, queryFn: ({ signal }) => calendarApi.fetchCalendars(signal) }).data ?? [];
  const taskLists = taskListCandidates(calendars);
  const storedList = preferences.default_task_list_id;
  const storedCalendar = preferences.default_calendar_id;
  // A choice that no longer qualifies (deleted, read-only, paused) reads as UniHub's choice; the row says which list that is.
  const staleList = !!storedList && calendars.length > 0 && !taskLists.some(list => list.id === storedList);
  const staleCalendar = !!storedCalendar && calendars.length > 0 && !calendars.some(calendar => calendar.id === storedCalendar && !listRefusal(calendar, { undated: false }));
  const listInEffect = defaultTaskList(calendars);
  const calendarInEffect = defaultEventCalendar(calendars);
  const stays = preferences.calendar_return === 'stay';
  const after = preferences.calendar_return_after;
  // The minutes as typed; saved when the field is left or Enter is pressed.
  const [minutes, setMinutes] = useState<string | null>(null);
  const saveMinutes = () => {
    const typed = Math.round(Number(minutes));
    setMinutes(null);
    if (minutes !== null && typed >= 1 && typed !== after) change({ calendar_return_after: Math.min(MOST_MINUTES, typed) });
  };
  // The same for an event's length; what is typed also shows at once which button it matches, if any.
  const [typedLength, setTypedLength] = useState<string | null>(null);
  const length = typedLength === null ? preferences.default_event_length : Math.round(Number(typedLength));
  const saveLength = () => {
    setTypedLength(null);
    if (typedLength !== null && length >= 1 && length !== preferences.default_event_length) change({ default_event_length: Math.min(MOST_MINUTES, length) });
  };

  return (
    <SettingsSection title={t('Calendar and ToDo')} description={t('Saved with your account, so every device follows.')}>
      {error && (
        <div className="py-4">
          <ErrorState title={t('Could not load your preferences')} error={error} onRetry={refetch} retrying={refetching} />
        </div>
      )}
      <SettingsRow label={WORDS.week_start.label} description={t('For the calendar and date pickers.')} htmlFor="week-start" lock={lock('week_start')}>
        <Select value={preferences.week_start} disabled={disabled('week_start')}
          onValueChange={value => change({ week_start: value as UserSettingValues['week_start'] })}>
          <SelectTrigger id="week-start" className="w-full sm:w-56"><SelectValue /></SelectTrigger>
          <SelectContent>
            {Object.entries(WORDS.week_start.values).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
          </SelectContent>
        </Select>
      </SettingsRow>
      <SettingsRow label={WORDS.calendar_return.label} htmlFor="calendar-return" lock={lock('calendar_return')}
        description={<>{t('What it shows when you open it again.')} {RETURN_DOES[preferences.calendar_return]}</>}>
        <Select value={preferences.calendar_return} disabled={disabled('calendar_return')}
          onValueChange={value => change({ calendar_return: value as UserSettingValues['calendar_return'] })}>
          <SelectTrigger id="calendar-return" className="w-full sm:w-56"><SelectValue /></SelectTrigger>
          <SelectContent>
            {Object.entries(WORDS.calendar_return.values).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
          </SelectContent>
        </Select>
      </SettingsRow>
      <SettingsRow label={WORDS.calendar_return_after.label} htmlFor={stays ? undefined : 'calendar-return-after'} lock={lock('calendar_return_after')} className={stays ? 'opacity-60' : undefined}
        description={stays ? t('Calendar stays where you were, so there is nothing to wait for.') : t('How long Calendar has to be out of sight first: another page open, or UniHub in the background or closed.')}>
        {/* Nothing to choose while Calendar stays where it was: the row says why. */}
        {!stays && <>
          <Select value={after === 0 ? 'every' : 'after'} disabled={disabled('calendar_return_after')}
            onValueChange={value => change({ calendar_return_after: value === 'every' ? 0 : DEFAULT_USER_SETTINGS.calendar_return_after })}>
            <SelectTrigger id="calendar-return-after" className="w-full sm:w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="every">{WORDS.calendar_return_after.value(0)}</SelectItem>
              <SelectItem value="after">{t('After a while away')}</SelectItem>
            </SelectContent>
          </Select>
          {after > 0 && <>
            <Input type="number" inputMode="numeric" min={1} max={MOST_MINUTES} aria-label={t('Minutes away')} className="w-20" disabled={disabled('calendar_return_after')}
              value={minutes ?? String(after)} onChange={event => setMinutes(event.target.value)} onBlur={saveMinutes}
              onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
            <span className="text-sm text-muted-foreground">{t('minutes')}</span>
          </>}
        </>}
      </SettingsRow>
      <SettingsRow label={WORDS.default_event_reminder.label} description={t('What a new event starts with. Each event can still be changed.')} htmlFor="default-reminder" lock={lock('default_event_reminder')}>
        <Select value={preferences.default_event_reminder === null ? NO_REMINDER : String(preferences.default_event_reminder)} disabled={disabled('default_event_reminder')}
          onValueChange={value => change({ default_event_reminder: value === NO_REMINDER ? null : Number(value) })}>
          <SelectTrigger id="default-reminder" className="w-full sm:w-56"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_REMINDER}>{WORDS.default_event_reminder.value(null)}</SelectItem>
            {REMINDER_OPTIONS.map(option => <SelectItem key={option.value} value={String(option.value)}>{option.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </SettingsRow>
      <SettingsRow stack label={WORDS.default_event_length.label} description={t('How long a new event lasts at first. Each event can still be changed.')} htmlFor="default-event-length" lock={lock('default_event_length')}>
        <div role="radiogroup" aria-label={t('Common lengths')} className="flex flex-wrap gap-2">
          {EVENT_LENGTHS.map(choice => (
            <Chip key={choice.minutes} selected={length === choice.minutes} disabled={disabled('default_event_length')}
              onSelect={() => change({ default_event_length: choice.minutes })}>{choice.label}</Chip>
          ))}
        </div>
        <Input id="default-event-length" type="number" inputMode="numeric" min={1} max={MOST_MINUTES} className="w-20" disabled={disabled('default_event_length')}
          value={typedLength ?? String(preferences.default_event_length)} onChange={event => setTypedLength(event.target.value)} onBlur={saveLength}
          onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
        <span className="text-sm text-muted-foreground">{t('minutes')}</span>
      </SettingsRow>
      <SettingsRow label={WORDS.default_task_list_id.label} htmlFor="default-task-list" lock={lock('default_task_list_id')}
        description={<>
          {t('The list a new task starts in, in ToDo and from an email; each task can still go elsewhere. Only your own UniHub lists shown in ToDo can take every task. Where mail is sent from is chosen under Settings, Mail.')}
          {staleList && <span className="block text-warning">{listInEffect?.name ? t('The list chosen before is no longer available; new tasks go to {name}.', { name: listInEffect.name }) : t('The list chosen before is no longer available; new tasks go to UniHub’s choice.')}</span>}
        </>}>
        <ListChooser id="default-task-list" calendars={taskLists} value={staleList ? UNIHUB_CHOICE.value : storedList || UNIHUB_CHOICE.value} undated extra={UNIHUB_CHOICE}
          disabled={disabled('default_task_list_id')} className="w-full sm:w-64"
          onChange={value => change({ default_task_list_id: value === UNIHUB_CHOICE.value ? '' : value })} />
      </SettingsRow>
      <SettingsRow label={WORDS.default_calendar_id.label} htmlFor="default-calendar" lock={lock('default_calendar_id')}
        description={<>
          {t('The calendar a new event starts in; any writable calendar, also on a calendar server.')}
          {staleCalendar && <span className="block text-warning">{calendarInEffect?.name ? t('The calendar chosen before is no longer available; new events go to {name}.', { name: calendarInEffect.name }) : t('The calendar chosen before is no longer available; new events go to UniHub’s choice.')}</span>}
        </>}>
        <ListChooser id="default-calendar" calendars={calendars} value={staleCalendar ? UNIHUB_CHOICE.value : storedCalendar || UNIHUB_CHOICE.value} extra={UNIHUB_CHOICE}
          disabled={disabled('default_calendar_id')} className="w-full sm:w-64" placeholder={t('Choose a calendar')}
          onChange={value => change({ default_calendar_id: value === UNIHUB_CHOICE.value ? '' : value })} />
      </SettingsRow>
    </SettingsSection>
  );
}
