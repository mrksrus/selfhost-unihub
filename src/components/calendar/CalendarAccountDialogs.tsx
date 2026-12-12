import { useEffect, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { isRemoteCalendarAccount, type CalendarCalendar, type CalendarProvider } from '@/lib/calendar-api';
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

const providerOptions: { value: CalendarProvider; label: string; description: string }[] = [
  { value: 'local', label: 'On this server', description: 'Stored only in UniHub.' },
  { value: 'caldav', label: 'CalDAV server', description: 'Two-way sync. The server is found from the address; enter it only if it is not found.' },
  { value: 'ics', label: 'Subscription (read-only)', description: 'An iCalendar address (.ics or webcal://), for example the secret address of a Google calendar.' },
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
          <DialogTitle>Add calendar account</DialogTitle>
          <DialogDescription>Calendars of a mail account are set up in that mail account's settings.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          <div className="space-y-2">
            <Label htmlFor="calendar-account-provider">Type</Label>
            <Select value={form.provider} onValueChange={value => setForm(prev => ({ ...prev, provider: value as CalendarProvider }))}>
              <SelectTrigger id="calendar-account-provider"><SelectValue /></SelectTrigger>
              <SelectContent>{providerOptions.map(provider => <SelectItem key={provider.value} value={provider.value}>{provider.label}</SelectItem>)}</SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{providerOptions.find(provider => provider.value === form.provider)?.description}</p>
          </div>
          {form.provider !== 'ics' && (
            <div className="space-y-2">
              <Label htmlFor="calendar-account-email">Email</Label>
              <Input id="calendar-account-email" type="email" placeholder="name@example.com" value={form.account_email}
                required={form.provider === 'caldav' && !form.username.trim()}
                onChange={event => setForm(prev => ({ ...prev, account_email: event.target.value }))} />
            </div>
          )}
          {form.provider === 'caldav' && <>
            <div className="space-y-2">
              <Label htmlFor="calendar-account-username">User name (optional)</Label>
              <Input id="calendar-account-username" autoComplete="username" placeholder="Same as the email if empty" value={form.username}
                onChange={event => setForm(prev => ({ ...prev, username: event.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="calendar-account-password">Password</Label>
              <Input id="calendar-account-password" type="password" autoComplete="current-password" placeholder="Password or app password" required value={form.password}
                onChange={event => setForm(prev => ({ ...prev, password: event.target.value }))} />
            </div>
          </>}
          {form.provider !== 'local' && (
            <div className="space-y-2">
              <Label htmlFor="calendar-account-url">{form.provider === 'ics' ? 'Subscription address' : 'Server address (optional)'}</Label>
              <Input id="calendar-account-url" autoComplete="off" spellCheck={false} required={form.provider === 'ics'} value={form.url}
                placeholder={form.provider === 'ics' ? 'https://calendar.example.com/feed.ics' : 'Found automatically, e.g. https://dav.example.com/'}
                onChange={event => setForm(prev => ({ ...prev, url: event.target.value }))} />
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="calendar-account-name">Display name</Label>
            <Input id="calendar-account-name" value={form.display_name} onChange={event => setForm(prev => ({ ...prev, display_name: event.target.value }))} />
          </div>
          {refusal && !pending && <p role="alert" className="text-sm text-destructive">{refusal}</p>}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 aria-hidden="true" className="animate-spin" />}
              {pending && form.provider !== 'local' ? 'Connecting…' : form.provider === 'local' ? 'Create account' : 'Connect'}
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
    if (!form.account_id) { toast({ title: 'Choose an account', variant: 'destructive' }); return; }
    data.createCalendar.mutate(form, { onSuccess: onClose });
  };
  return (
    <Dialog open={accountId !== null} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Add a calendar</DialogTitle></DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          {localAccounts.length > 1 && (
            <div className="space-y-2">
              <Label htmlFor="new-calendar-account">Account</Label>
              <Select value={form.account_id} onValueChange={value => setForm(prev => ({ ...prev, account_id: value }))}>
                <SelectTrigger id="new-calendar-account"><SelectValue placeholder="Choose an account" /></SelectTrigger>
                <SelectContent>{localAccounts.map(account => <SelectItem key={account.id} value={account.id}>{account.display_name || account.account_email || 'Account'}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="new-calendar-name">Name</Label>
            <Input id="new-calendar-name" required autoFocus value={form.name} onChange={event => setForm(prev => ({ ...prev, name: event.target.value }))} />
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="new-calendar-color" className="font-normal">Color</Label>
            <input id="new-calendar-color" type="color" className="h-8 w-14 cursor-pointer touch:h-10 rounded-field bg-transparent" value={form.color}
              onChange={event => setForm(prev => ({ ...prev, color: event.target.value }))} />
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="new-calendar-todo" className="font-normal">Show its events in ToDo</Label>
            <Switch id="new-calendar-todo" checked={form.auto_todo_enabled} onCheckedChange={checked => setForm(prev => ({ ...prev, auto_todo_enabled: checked }))} />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={data.createCalendar.isPending}>Create calendar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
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
    : can(user, 'calendars.manage') ? { to: '/admin/calendars', name: 'Admin › Calendars' }
    : managed.some(group => group.id === calendar.group?.id) ? { to: `/groups/${encodeURIComponent(calendar.group!.id)}`, name: `the page of ${calendar.group!.name}` } : null;
  return <>
    {(offer || handsOver) && <div className="flex min-h-9 items-center justify-between gap-4 text-sm">
      <span>{offer ? `Offered to ${offer.to.full_name || offer.to.email}` : 'Owner'}</span>
      {offer ? <Button variant="outline" size="sm" disabled={offers.end.isPending} onClick={() => offers.end.mutate({ id: calendar.id, withdrawn: true })}>Withdraw offer</Button>
        : <Button variant="outline" size="sm" onClick={() => setHanding(true)}>Hand over…</Button>}
    </div>}
    {managedAt && <p className="text-sm text-muted-foreground">
      Rename it, change its color for everyone or delete it on <Link to={managedAt.to} className="underline underline-offset-2 hover:text-foreground">{managedAt.name}</Link>.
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
            {!reached ? account?.display_name || account?.account_email || 'Calendar settings'
              : current.owner_kind === 'user' ? `Shared by ${owner}` : current.owner_kind === 'group' ? `Calendar of the group ${owner}` : 'Calendar of the organisation'}
          </DialogDescription>
        </DialogHeader>
        {current && <div className="space-y-4">
          {(reached || current.archived) && <p className="text-sm text-muted-foreground">{levelSentence(current)}</p>}
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="calendar-color" className="font-normal">{reached ? 'Your color for it' : 'Color'}</Label>
            <input id="calendar-color" type="color" className="h-8 w-14 cursor-pointer touch:h-10 rounded-field bg-transparent" defaultValue={current.color}
              onBlur={event => {
                if (event.target.value === current.color) return;
                if (reached) setView.mutate({ id: current.id, color: event.target.value });
                else data.updateCalendar.mutate({ id: current.id, data: { color: event.target.value } });
              }} />
          </div>
          {strip >= 0 && (strips.length > 1 || strips[strip].length > 1) && <div className="flex items-center justify-between gap-4">
            <Label htmlFor="calendar-strip" className="font-normal">Shown in</Label>
            <Select value={String(strip)} onValueChange={value => onPlace(current, value === 'own' ? strip + 1 : Number(value), value === 'own')}>
              <SelectTrigger id="calendar-strip" className="w-56 max-w-[60%]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {strips.map((list, index) => <SelectItem key={list[0].id} value={String(index)}>{`Strip ${index + 1}: ${stripName(list)}`}</SelectItem>)}
                {strips[strip].length > 1 && <SelectItem value="own">A strip of its own</SelectItem>}
              </SelectContent>
            </Select>
          </div>}
          {!reached && <div className="flex items-center justify-between gap-4">
            <Label htmlFor="calendar-todo" className="font-normal">Show its events in ToDo</Label>
            <Switch id="calendar-todo" checked={current.auto_todo_enabled} disabled={current.archived}
              onCheckedChange={value => data.updateCalendar.mutate({ id: current.id, data: { auto_todo_enabled: value } })} />
          </div>}
          {/* Only UniHub's own calendars are shared here, so only they have other people's changes. */}
          {!remote && current.view && current.permission !== 'freebusy' && <div className="flex items-center justify-between gap-4">
            <Label htmlFor="calendar-notify" className="font-normal">Notify me of others' changes</Label>
            <Switch id="calendar-notify" checked={current.view.notify_changes} disabled={setView.isPending}
              onCheckedChange={value => setView.mutate({ id: current.id, notify_changes: value })} />
          </div>}
          {current.permission && (remote || atLeast(current, 'manage')) && <div className="flex min-h-9 items-center justify-between gap-4 text-sm">
            <span>Sharing</span>
            {remote ? <span className="text-right text-muted-foreground">{account?.provider === 'ics' ? 'Read-only, from its address' : 'Shared at its provider'}</span>
              : <Button variant="outline" size="sm" onClick={() => setSharing(true)}>Share</Button>}
          </div>}
          {!remote && <CalendarOwnership calendar={current} />}
        </div>}
        <DialogFooter className="gap-2 sm:gap-0">
          {!remote && !reached && !current?.archived && <Button variant="ghost" className="mr-auto text-destructive hover:text-destructive" onClick={() => setConfirmDelete(true)}>Delete calendar</Button>}
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {current && <CalendarShareDialog calendar={current} open={sharing} onClose={() => setSharing(false)} />}
    <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {current?.name}?</AlertDialogTitle>
          <AlertDialogDescription>The calendar and its events go to the bin and can be restored from there.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction className={buttonVariants({ variant: 'destructive' })}
            onClick={() => { if (current) data.deleteCalendar.mutate(current.id, { onSuccess: onClose }); }}>Delete calendar</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
