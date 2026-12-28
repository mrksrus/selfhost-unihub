import { CalendarSource, ProviderShare } from './CalendarConnections';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Loader2, Monitor, RefreshCw } from 'lucide-react';
import { calendarApi, calendarServerLabel, invalidateCalendarQueries, isRemoteCalendarAccount, type CalendarAccount, type CalendarCalendar, type CalendarProvider } from '@/lib/calendar-api';
import type { ProviderCalendar, ProviderCalendarOutDetails } from '../../../api/src/contracts/calendar-providers';
import { ApiError, hasCode } from '@/lib/api-error';
import { GOOGLE_SETUP_GUIDE_URL } from '@/lib/google-api';
import { markForeground } from '@/lib/accent';
import { usePolicy } from '@/hooks/use-policies';
import { PolicyNote } from '@/components/ui/policy-note';
import { ColorSwatch } from '@/components/ui/color-swatch';
import { ErrorState, LoadingState, RefreshFailed } from '@/components/ui/page-states';
import type { CalendarAccounts, NewCalendarAccount } from '@/hooks/use-calendar-accounts';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { buttonVariants } from '@/components/ui/button-variants';
import { Link } from 'react-router-dom';
import { useAuth } from '@/contexts/useAuth';
import { useCalendarOffer, useSetCalendarView } from '@/hooks/use-calendar-shares';
import { useMyGroups } from '@/hooks/use-organisation';
import { can } from '@/lib/permissions';
import { CalendarShareDialog } from '@/components/calendar/CalendarShareDialog';
import { HandOverDialog } from '@/components/calendar/HandOverDialog';
import { stripName } from '@/components/calendar/strip-words';
import { atLeast, isReached, levelSentence, ownerName } from '@/components/calendar/calendar-access';
import { t, tc } from '@/i18n';
import { rich } from '@/i18n/rich';

const providerOptions: { value: CalendarProvider; label: string; description: string }[] = [
  { value: 'local', label: t('On this server'), description: t('Stored only in UniHub.') },
  { value: 'caldav', label: t('CalDAV server'), description: t('Two-way sync. The server is found from the address; enter it only if it is not found.') },
  { value: 'ics', label: t('Subscription or calendar file'), description: t('An iCalendar address (.ics or webcal://) to read, for example the secret address of a Google calendar. Or a calendar file (.ics), imported once.') },
];

const emptyAccount: NewCalendarAccount = { provider: 'local', account_email: '', display_name: '', username: '', password: '', url: '' };

export function AddCalendarAccountDialog({ open, onOpenChange, data }: { open: boolean; onOpenChange: (open: boolean) => void; data: CalendarAccounts }) {
  const [form, setForm] = useState(emptyAccount);
  const { reset } = data.createAccount;
  useEffect(() => { if (open) { setForm(emptyAccount); reset(); } }, [open, reset]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    data.createAccount.mutate(form, { onSuccess: () => onOpenChange(false) });
  };
  const pending = data.createAccount.isPending;
  // A refusal (a rule, a login, a server not found) stays in the dialog with the typed values, for another try.
  const refusal = data.createAccount.error?.message ?? null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Add calendar account')}</DialogTitle>
          <DialogDescription>{t('Calendars of a mail account are set up in that mail account\'s settings.')}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          <div className="space-y-2">
            <Label htmlFor="calendar-account-provider">{t('Type')}</Label>
            <Select value={form.provider} onValueChange={value => setForm(prev => ({ ...prev, provider: value as CalendarProvider }))}>
              <SelectTrigger id="calendar-account-provider"><SelectValue /></SelectTrigger>
              <SelectContent>{providerOptions.map(provider => <SelectItem key={provider.value} value={provider.value}>{provider.label}</SelectItem>)}</SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{providerOptions.find(provider => provider.value === form.provider)?.description}</p>
          </div>
          {form.provider !== 'ics' && (
            <div className="space-y-2">
              <Label htmlFor="calendar-account-email">{t('Email')}</Label>
              <Input id="calendar-account-email" type="email" placeholder="name@example.com" value={form.account_email}
                required={form.provider === 'caldav' && !form.username.trim()}
                onChange={event => setForm(prev => ({ ...prev, account_email: event.target.value }))} />
            </div>
          )}
          {form.provider === 'caldav' && <>
            <div className="space-y-2">
              <Label htmlFor="calendar-account-username">{t('User name (optional)')}</Label>
              <Input id="calendar-account-username" autoComplete="username" placeholder={t('Same as the email if empty')} value={form.username}
                onChange={event => setForm(prev => ({ ...prev, username: event.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="calendar-account-password">{t('Password')}</Label>
              <Input id="calendar-account-password" type="password" autoComplete="current-password" placeholder={t('Password or app password')} required value={form.password}
                onChange={event => setForm(prev => ({ ...prev, password: event.target.value }))} />
            </div>
          </>}
          {form.provider !== 'local' && (
            <div className="space-y-2">
              <Label htmlFor="calendar-account-url">{form.provider === 'ics' ? t('Subscription address') : t('Server address (optional)')}</Label>
              <Input id="calendar-account-url" autoComplete="off" spellCheck={false} required={form.provider === 'ics'} value={form.url}
                placeholder={form.provider === 'ics' ? 'https://calendar.example.com/feed.ics' : t('Found automatically, e.g. https://dav.example.com/')}
                onChange={event => setForm(prev => ({ ...prev, url: event.target.value }))} />
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="calendar-account-name">{t('Display name')}</Label>
            <Input id="calendar-account-name" value={form.display_name} onChange={event => setForm(prev => ({ ...prev, display_name: event.target.value }))} />
          </div>
          {form.provider === 'ics' && <CalendarSource url={form.url} name={form.display_name}
            onFeed={url => setForm(prev => ({ ...prev, url }))} onImported={() => onOpenChange(false)} />}
          {refusal && !pending && <p role="alert" className="text-sm text-destructive">{refusal}</p>}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 aria-hidden="true" className="animate-spin" />}
              {pending && form.provider !== 'local' ? t('Connecting…') : form.provider === 'local' ? t('Create account') : t('Connect')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A new calendar in an account stored on this server. */
export function AddCalendarDialog({ accountId, onClose, data }: { accountId: string | null; onClose: () => void; data: CalendarAccounts }) {
  const { toast } = useToast();
  const localAccounts = data.accounts.filter(account => !isRemoteCalendarAccount(account));
  const [form, setForm] = useState({ account_id: '', name: '', color: '#3b82f6', auto_todo_enabled: true });
  useEffect(() => { if (accountId !== null) setForm({ account_id: accountId, name: '', color: '#3b82f6', auto_todo_enabled: true }); }, [accountId]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!form.account_id) { toast({ title: t('Choose an account'), variant: 'destructive' }); return; }
    data.createCalendar.mutate(form, { onSuccess: onClose });
  };
  return (
    <Dialog open={accountId !== null} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t('Add a calendar')}</DialogTitle></DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          {localAccounts.length > 1 && (
            <div className="space-y-2">
              <Label htmlFor="new-calendar-account">{t('Account')}</Label>
              <Select value={form.account_id} onValueChange={value => setForm(prev => ({ ...prev, account_id: value }))}>
                <SelectTrigger id="new-calendar-account"><SelectValue placeholder={t('Choose an account')} /></SelectTrigger>
                <SelectContent>{localAccounts.map(account => <SelectItem key={account.id} value={account.id}>{account.display_name || account.account_email || t('Account')}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="new-calendar-name">{t('Name')}</Label>
            <Input id="new-calendar-name" required autoFocus value={form.name} onChange={event => setForm(prev => ({ ...prev, name: event.target.value }))} />
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="new-calendar-color" className="font-normal">{t('Color')}</Label>
            <input id="new-calendar-color" type="color" className="h-8 w-14 cursor-pointer touch:h-10 rounded-field bg-transparent" value={form.color}
              onChange={event => setForm(prev => ({ ...prev, color: event.target.value }))} />
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="new-calendar-todo" className="font-normal">{t('Show its events in ToDo')}</Label>
            <Switch id="new-calendar-todo" checked={form.auto_todo_enabled} onCheckedChange={checked => setForm(prev => ({ ...prev, auto_todo_enabled: checked }))} />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={onClose}>{t('Cancel')}</Button>
            <Button type="submit" disabled={data.createCalendar.isPending}>{t('Create calendar')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Where a server account's calendars live, in a sentence: "at Google", "at the calendar server". */
const serverPlace = (account?: CalendarAccount | null) => {
  const label = calendarServerLabel(account);
  return label === 'CalDAV' || account?.provider === 'ics' || !label ? tc('place', 'the calendar server') : label;
};

type CreateNote = { text: string; kind: 'done' | 'error' | 'refused' | 'unknown'; how?: boolean };

/** The dialog's content for one account; mounted anew per account, so a late answer of another account changes nothing here. */
function AccountCalendars({ account }: { account: CalendarAccount }) {
  const client = useQueryClient();
  const place = serverPlace(account);
  const subscription = account.provider === 'ics';
  const removePolicy = usePolicy('accounts.remove');
  // Read from the server each time the dialog opens, never from a kept copy.
  const list = useQuery({ queryKey: ['calendar-provider-calendars', account.id], queryFn: ({ signal }) => calendarApi.fetchProviderCalendars(account.id, signal), gcTime: 0, staleTime: 0 });
  const changed = () => { void list.refetch(); void invalidateCalendarQueries(client); };

  const [ask, setAsk] = useState<{ calendar: ProviderCalendar } & ProviderCalendarOutDetails | null>(null);
  const [failure, setFailure] = useState<{ message: string; retry?: () => void } | null>(null);
  const change = useMutation({
    mutationFn: (input: { calendar: ProviderCalendar; in_unihub: boolean; confirm?: number }) =>
      calendarApi.switchProviderCalendar(account.id, { external_id: input.calendar.external_id, in_unihub: input.in_unihub, confirm: input.confirm }),
    onMutate: () => setFailure(null),
    onSuccess: changed,
    onError: (error: Error, input) => {
      // UniHub added something to its events: ask with the number, and send it back as the confirmation.
      if (hasCode(error, 'CALENDAR_OUT_CONFIRM')) setAsk({ calendar: input.calendar, ...error.details as ProviderCalendarOutDetails });
      else setFailure({ message: error.message, retry: hasCode(error, 'CALENDAR_SYNC_RUNNING') ? () => change.mutate(input) : undefined });
      // No answer, or the server failed on the way: the switch may have gone through, so show the server's list.
      const status = error instanceof ApiError ? error.status : undefined;
      if (!status || status >= 500) void list.refetch();
    },
  });

  const [search, setSearch] = useState('');
  const [form, setFormState] = useState({ name: '', color: '#3b82f6' });
  // One key per calendar asked for: another try after a lost answer makes no second one.
  const createKey = useRef<string | null>(null);
  const setForm: typeof setFormState = update => { createKey.current = null; setFormState(update); };
  const [note, setNote] = useState<CreateNote | null>(null);
  const create = useMutation({
    // Outlook takes only its nine colours: a new calendar gets Outlook's own, changed in the calendar's settings.
    mutationFn: () => calendarApi.createProviderCalendar({ account_id: account.id, name: form.name.trim(), ...(account.provider === 'graph' ? {} : { color: form.color }) },
      createKey.current ??= crypto.randomUUID()),
    onMutate: () => setNote(null),
    onSuccess: result => {
      setForm(prev => ({ ...prev, name: '' }));
      if (!result.calendar) setNote({ kind: 'done', text: result.message ?? t('Created at the server; it appears in UniHub with the next sync.') });
      changed();
    },
    onError: (error: Error) => {
      const status = error instanceof ApiError ? error.status : undefined;
      // No answer, or the server failed on the way: the calendar may have been made. Offline, nothing was sent.
      if (hasCode(error, 'CALENDAR_CREATE_RUNNING') || (status === undefined ? !hasCode(error, 'OFFLINE_WRITE') : status >= 500)) {
        setNote({ kind: 'unknown', text: hasCode(error, 'CALENDAR_CREATE_RUNNING') ? error.message
          : t('{message} The calendar may already exist at {place}. Look at the list above before you try again.', { message: error.message, place }) });
        void list.refetch();
      } else {
        const apiOff = hasCode(error, 'GOOGLE_CALENDAR_API_OFF');
        setNote({ kind: apiOff || hasCode(error, 'CALENDAR_CREATE_REFUSED') ? 'refused' : 'error', text: error.message, how: apiOff });
      }
    },
  });
  // A refusal of the server greys the field out with its sentence, in place of a button that does nothing.
  const refusal = list.data?.create_refusal ? { text: list.data.create_refusal, how: false } : note?.kind === 'refused' ? note : null;
  const boxed = refusal ?? (note?.kind === 'unknown' ? note : null);

  return <>
    {list.isLoading ? <LoadingState compact label={t('Asking {place} for its calendars…', { place })} />
      : !list.data ? <ErrorState title={t('Could not read the calendars')} error={list.error} onRetry={() => { void list.refetch(); }} retrying={list.isFetching} />
      : <>
        <RefreshFailed query={list} what={tc('shown', 'the calendars')} className="mb-0" />
        {list.data.calendars.length > 1 && <Input type="search" aria-label={t('Find a calendar')} placeholder={t('Find a calendar or owner')} value={search} onChange={e => setSearch(e.target.value)} />}
        {list.data.calendars.length === 0 ? <p className="text-sm text-muted-foreground">{t('No calendars at {place} yet.', { place })}</p> : (
          <ul aria-label={t('Calendars')} className="-mx-2">
            {list.data.calendars.filter(calendar => calendar.name.toLowerCase().includes(search.trim().toLowerCase())).map(calendar => {
              const busy = change.isPending && change.variables?.calendar.external_id === calendar.external_id;
              const detail = [calendar.read_only && t('Read-only'),
                !calendar.in_unihub ? t('Not in UniHub. It stays at {place}.', { place }) : !calendar.calendar_id && t('Appears with the next sync.')].filter(Boolean).join(' · ');
              return (
                <li key={calendar.external_id} className="flex min-h-11 items-center gap-3 rounded-[17px] px-2 py-1.5 text-sm">
                  <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full bg-muted-foreground" style={calendar.color ? { backgroundColor: calendar.color } : undefined} />
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate${calendar.in_unihub ? '' : ' text-muted-foreground'}`}>{calendar.name}</span>
                    {detail && <span className="block text-xs text-muted-foreground">{detail}</span>}
                  </span>
                  {busy && <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />}
                  <Switch aria-label={t('{name} in UniHub', { name: calendar.name })} checked={calendar.in_unihub}
                    disabled={change.isPending || subscription || (calendar.in_unihub && !!removePolicy.lock)}
                    onCheckedChange={value => change.mutate({ calendar, in_unihub: value })} />
                </li>
              );
            })}
          </ul>
        )}
        {removePolicy.lock && !subscription && <PolicyNote reason={removePolicy.lock} />}
        {failure && <div role="alert" className="flex items-center justify-between gap-3 text-sm text-destructive">
          <span>{failure.message}</span>
          {failure.retry && <Button variant="outline" size="sm" className="shrink-0" onClick={failure.retry}>{t('Try again')}</Button>}
        </div>}
        <form className="space-y-2 border-t border-border pt-4" onSubmit={(event: FormEvent) => { event.preventDefault(); create.mutate(); }}>
          <Label htmlFor="provider-calendar-name">{t('New calendar at {place}', { place })}</Label>
          <div className="flex items-center gap-2">
            <Input id="provider-calendar-name" className="min-w-0 flex-1" placeholder={t('Name')} required maxLength={255} disabled={!!refusal} value={form.name}
              onChange={event => setForm(prev => ({ ...prev, name: event.target.value }))} />
            {account.provider !== 'graph' && !refusal && (
              <input type="color" aria-label={t('Colour of the new calendar')} className="h-8 w-10 shrink-0 cursor-pointer rounded-field bg-transparent touch:h-10" value={form.color}
                onChange={event => setForm(prev => ({ ...prev, color: event.target.value }))} />
            )}
            <Button type="submit" disabled={!!refusal || create.isPending}>
              {create.isPending && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Create')}
            </Button>
          </div>
          {boxed ? (
            <p role="alert" className="flex items-start gap-2 rounded-row bg-warning/10 p-3 text-sm">
              <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <span>{boxed.text}{boxed.how && <> <a href={GOOGLE_SETUP_GUIDE_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2">{t('How')}</a></>}</span>
            </p>
          ) : note && <p role={note.kind === 'error' ? 'alert' : 'status'} className={note.kind === 'error' ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>{note.text}</p>}
        </form>
      </>}

    <AlertDialog open={!!ask} onOpenChange={open => { if (!open) setAsk(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('Take {name} out of UniHub?', { name: ask?.calendar.name ?? '' })}</AlertDialogTitle>
          <AlertDialogDescription>
            {ask?.events === 1 ? t('Its event stays at {place}. What UniHub added to it (ticks, subtasks, linked emails, people invited) is removed.', { place })
              : t('Its {events} events stay at {place}. What UniHub added to {additions} of them (ticks, subtasks, linked emails, people invited) is removed.', { events: ask?.events ?? 0, place, additions: ask?.additions ?? 0 })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
          <AlertDialogAction className={buttonVariants({ variant: 'destructive' })}
            onClick={() => { if (ask) change.mutate({ calendar: ask.calendar, in_unihub: false, confirm: ask.additions }); }}>{t('Take out')}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}

/**
 * "Calendars of this account…": what the account's server has now, each
 * calendar in UniHub or taken out, and a new calendar made at the server.
 * Nothing is deleted at a server here.
 */
export function AccountCalendarsDialog({ account, onClose }: { account: CalendarAccount | null; onClose: () => void }) {
  const place = serverPlace(account);
  return (
    <Dialog open={!!account} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{account?.display_name || account?.account_email ? t('Calendars of {name}', { name: account.display_name || account.account_email || '' }) : t('Calendars of this account')}</DialogTitle>
          <DialogDescription>
            {[calendarServerLabel(account), account?.account_email].filter(Boolean).join(', ')}. {account?.provider === 'ics' ? t('Its calendar is read from its address.')
              : t('Switch off a calendar you do not want in UniHub; it stays at {place}.', { place })}
          </DialogDescription>
        </DialogHeader>
        {account && <AccountCalendars key={account.id} account={account} />}
        <DialogFooter className="gap-2 sm:items-center sm:justify-between sm:space-x-0">
          <p className="text-xs text-muted-foreground">{t('Deleting a calendar is done at {place}.', { place })}</p>
          <Button onClick={onClose}>{t('Done')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const OUTLOOK_NAMES: Record<string, string> = {
  '#5194f0': t('Light blue'), '#5ec75a': t('Light green'), '#ffb055': t('Light orange'), '#b4b4b4': t('Light gray'), '#ffe16e': t('Light yellow'),
  '#5ed3c4': t('Light teal'), '#ff8dc7': t('Light pink'), '#c29a7b': t('Light brown'), '#ff5a5c': t('Light red'),
};

/**
 * The colour of the person's own calendar of a server account, and where it
 * is kept: the server's (any colour, or Outlook's nine), or the person's own
 * in UniHub where the server keeps none or did not take the change.
 */
function ServerCalendarColor({ calendar, account, pending, onPick }: { calendar: CalendarCalendar; account?: CalendarAccount; pending: boolean; onPick: (color: string | null) => void }) {
  const label = calendarServerLabel(account);
  const place = serverPlace(account);
  const choices = calendar.color_choices;
  // What Microsoft answers can be none of the nine: it stands first, as the colour chosen now.
  const outside = !!choices && !choices.includes(calendar.color);
  const own = calendar.color_kept === 'unihub';
  const why = account?.provider === 'ews' ? t('Exchange keeps no calendar colour UniHub can reach')
    : account?.provider === 'ics' ? t('a subscription has no colour of its own')
    : label === 'Google' ? t('Google did not take the change (a read-only calendar, or the Google Calendar API is not switched on for this server)')
    : t('{place} did not take the change', { place });
  const Icon = own ? Monitor : RefreshCw;
  return <>
    {choices ? (
      <div className="space-y-2">
        <span id="calendar-color-label" className="text-sm">{t('Colour')}</span>
        <div role="radiogroup" aria-labelledby="calendar-color-label" className="flex flex-wrap gap-2 touch:gap-3">
          {(outside ? [calendar.color, ...choices] : choices).map(color => (
            <ColorSwatch key={color} color={color} foreground={markForeground(color)} selected={color === calendar.color} disabled={pending}
              label={OUTLOOK_NAMES[color] ?? (color === calendar.color ? t('The colour Outlook shows now') : color)} onClick={() => { if (color !== calendar.color) onPick(color); }} />
          ))}
        </div>
      </div>
    ) : (
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor="calendar-color" className="font-normal">{t('Colour')}</Label>
        {/* Remounted when the colour changes elsewhere (the server's colour taken back), since the field keeps its own value. */}
        <input key={calendar.color} id="calendar-color" type="color" className="h-8 w-14 cursor-pointer touch:h-10 rounded-field bg-transparent" defaultValue={calendar.color}
          onBlur={event => { if (event.target.value !== calendar.color) onPick(event.target.value); }} />
      </div>
    )}
    <p className="flex items-start gap-2 text-xs text-muted-foreground">
      <Icon aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>
        {own ? t('This colour is kept in UniHub only: {why}. It still follows your account to every device.', { why })
          : choices ? [t('Outlook has nine calendar colours. Pick one of them and it is the same there and here.'), outside && t('The first one is the colour Outlook shows now.')].filter(Boolean).join(' ')
          : t('The same colour at {place} and on every device. A change here is written to {place}; a change at {place} shows here after the next sync.', { place })}
      </span>
    </p>
    {calendar.own_color && (account?.provider === 'caldav' || account?.provider === 'graph') && (
      <div className="flex justify-end"><Button variant="outline" size="sm" disabled={pending} onClick={() => onPick(null)}>{t('Use the server\'s colour')}</Button></div>
    )}
  </>;
}

/**
 * Whose a UniHub calendar is, in its settings. A person's calendar changes
 * hands here: its owner offers it, and so does a manager of a group it is
 * shared with (the server decides which calendars); a pending offer is
 * withdrawn here. A group's or the organisation's calendar points to where
 * it is renamed and deleted.
 */
function CalendarOwnership({ calendar }: { calendar: CalendarCalendar }) {
  const { user } = useAuth();
  const [handing, setHanding] = useState(false);
  const offers = useCalendarOffer();
  const managed = (useMyGroups().data ?? []).filter(group => group.role === 'manager');
  const reached = isReached(calendar);
  const offer = calendar.offer && calendar.offer.to.id !== user?.id ? calendar.offer : null;
  const handsOver = calendar.owner_kind === 'user' && !calendar.archived && !calendar.offer && (reached ? managed.length > 0 && atLeast(calendar, 'read') : true);
  const managedAt = !reached || calendar.owner_kind === 'user' || !atLeast(calendar, 'manage') ? null
    : can(user, 'calendars.manage') ? { to: '/admin/calendars', name: t('Admin › Calendars') }
    : managed.some(group => group.id === calendar.group?.id) ? { to: `/groups/${encodeURIComponent(calendar.group!.id)}`, name: t('the page of {name}', { name: calendar.group!.name }) } : null;
  return <>
    {(offer || handsOver) && <div className="flex min-h-9 items-center justify-between gap-4 text-sm">
      <span>{offer ? t('Offered to {value}', { value: offer.to.full_name || offer.to.email }) : t('Owner')}</span>
      {offer ? <Button variant="outline" size="sm" disabled={offers.end.isPending} onClick={() => offers.end.mutate({ id: calendar.id, withdrawn: true })}>{t('Withdraw offer')}</Button>
        : <Button variant="outline" size="sm" onClick={() => setHanding(true)}>{t('Hand over…')}</Button>}
    </div>}
    {managedAt && <p className="text-sm text-muted-foreground">
      {rich('Rename it, change its color for everyone or delete it on <a>{place}</a>.', { a: text => <Link to={managedAt.to} className="underline underline-offset-2 hover:text-foreground">{text}</Link> }, { place: managedAt.name })}
    </p>}
    {handing && <HandOverDialog calendar={calendar} onClose={() => setHanding(false)} />}
  </>;
}

/**
 * One calendar's settings. The person's own: colour, ToDo, sharing and
 * removal. One they reach: what they may do, their own colour for it, and
 * sharing for those who manage it. Notifications of other people's changes
 * are each person's choice on every UniHub calendar.
 */
export function CalendarSettingsDialog({ calendar, onClose, data, strips, onPlace }: {
  calendar: CalendarCalendar | null; onClose: () => void; data: CalendarAccounts;
  /** The strips of the week on this device, each with its calendars; the calendar moves to one, or with `own` into a strip of its own after its place. */
  strips: readonly (readonly CalendarCalendar[])[]; onPlace: (calendar: CalendarCalendar, index: number, own: boolean) => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [sharing, setSharing] = useState(false);
  const setView = useSetCalendarView();
  useEffect(() => { if (!calendar) setSharing(false); }, [calendar]);
  const account = calendar ? data.accounts.find(entry => entry.id === calendar.account_id) : undefined;
  const remote = isRemoteCalendarAccount(account);
  // Show the cached calendar so switches reflect saved changes at once.
  const current = calendar ? data.calendars.find(entry => entry.id === calendar.id) ?? calendar : null;
  const reached = !!current && isReached(current);
  const owner = current && ownerName(current);
  const strip = current ? strips.findIndex(list => list.some(entry => entry.id === current.id)) : -1;
  return <>
    <Dialog open={!!calendar} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{current?.name}</DialogTitle>
          <DialogDescription>
            {!reached ? account?.display_name || account?.account_email || t('Calendar settings')
              : current.owner_kind === 'user' ? t('Shared by {owner}', { owner: owner ?? '' }) : current.owner_kind === 'group' ? t('Calendar of the group {owner}', { owner: owner ?? '' }) : t('Calendar of the organisation')}
          </DialogDescription>
        </DialogHeader>
        {current && <div className="space-y-4">
          {(reached || current.archived) && <p className="text-sm text-muted-foreground">{levelSentence(current)}</p>}
          {/* Only the person's own calendar of a server account says where its colour is kept; a calendar they reach keeps their view's colour. */}
          {!reached && current.color_kept ? (
            <ServerCalendarColor calendar={current} account={account} pending={data.updateCalendar.isPending}
              onPick={color => data.updateCalendar.mutate({ id: current.id, data: { color } })} />
          ) : <div className="flex items-center justify-between gap-4">
            <Label htmlFor="calendar-color" className="font-normal">{reached ? t('Your colour for it') : t('Colour')}</Label>
            <input id="calendar-color" type="color" className="h-8 w-14 cursor-pointer touch:h-10 rounded-field bg-transparent" defaultValue={current.color}
              onBlur={event => {
                if (event.target.value === current.color) return;
                if (reached) setView.mutate({ id: current.id, color: event.target.value });
                else data.updateCalendar.mutate({ id: current.id, data: { color: event.target.value } });
              }} />
          </div>}
          {strip >= 0 && (strips.length > 1 || strips[strip].length > 1) && <div className="flex items-center justify-between gap-4">
            <Label htmlFor="calendar-strip" className="font-normal">{t('Shown in')}</Label>
            <Select value={String(strip)} onValueChange={value => onPlace(current, value === 'own' ? strip + 1 : Number(value), value === 'own')}>
              <SelectTrigger id="calendar-strip" className="w-56 max-w-[60%]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {strips.map((list, index) => <SelectItem key={list[0].id} value={String(index)}>{t('Strip {value}: {stripName}', { value: index + 1, stripName: stripName(list) })}</SelectItem>)}
                {strips[strip].length > 1 && <SelectItem value="own">{t('A strip of its own')}</SelectItem>}
              </SelectContent>
            </Select>
          </div>}
          {!reached && <div className="flex items-center justify-between gap-4">
            <Label htmlFor="calendar-todo" className="font-normal">{t('Show its events in ToDo')}</Label>
            <Switch id="calendar-todo" checked={current.auto_todo_enabled} disabled={current.archived}
              onCheckedChange={value => data.updateCalendar.mutate({ id: current.id, data: { auto_todo_enabled: value } })} />
          </div>}
          {/* Only UniHub's own calendars are shared here, so only they have other people's changes. */}
          {!remote && current.view && current.permission !== 'freebusy' && current.permission !== 'titles' && <div className="flex items-center justify-between gap-4">
            <Label htmlFor="calendar-notify" className="font-normal">{t('Notify me of others\' changes')}</Label>
            <Switch id="calendar-notify" checked={current.view.notify_changes} disabled={setView.isPending}
              onCheckedChange={value => setView.mutate({ id: current.id, notify_changes: value })} />
          </div>}
          {current.permission && (remote || atLeast(current, 'manage')) && <div className="flex min-h-9 items-center justify-between gap-4 text-sm">
            <span>{t('Sharing')}</span>
            {remote ? <span className="text-right text-muted-foreground">{account?.provider === 'ics' ? t('Read-only, from its address') : t('Shared at its provider')}</span>
              : <Button variant="outline" size="sm" onClick={() => setSharing(true)}>{t('Share')}</Button>}
          </div>}
          {account?.account_email && !current.read_only && (account.provider === 'graph' || account.provider_config?.server?.source === 'google') &&
            <ProviderShare key={current.id} id={current.id} mailbox={account.account_email} microsoft={account.provider === 'graph'} />}
          {!remote && <CalendarOwnership calendar={current} />}
        </div>}
        <DialogFooter className="gap-2 sm:gap-0">
          {!remote && !reached && !current?.archived && <Button variant="ghost" className="mr-auto text-destructive hover:text-destructive" onClick={() => setConfirmDelete(true)}>{t('Delete calendar')}</Button>}
          <Button onClick={onClose}>{t('Done')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {current && <CalendarShareDialog calendar={current} open={sharing} onClose={() => setSharing(false)} />}
    <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('Delete {name}?', { name: current?.name ?? '' })}</AlertDialogTitle>
          <AlertDialogDescription>{t('The calendar and its events go to the bin and can be restored from there.')}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
          <AlertDialogAction className={buttonVariants({ variant: 'destructive' })}
            onClick={() => { if (current) data.deleteCalendar.mutate(current.id, { onSuccess: onClose }); }}>{t('Delete calendar')}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
