import { useMemo, useState } from 'react';
import { MoreHorizontal, Plus, Rows3, Settings2, Trash2 } from 'lucide-react';
import { calendarServerLabel, isRemoteCalendarAccount, type CalendarAccount, type CalendarCalendar } from '@/lib/calendar-api';
import type { CalendarAccounts } from '@/hooks/use-calendar-accounts';
import { useCalendarOffer } from '@/hooks/use-calendar-shares';
import type { CalendarLayoutState } from '@/hooks/use-calendar-layout';
import { deviceLabel } from '@/lib/devices-api';
import { MailRowGrip } from '@/components/mail/MailDragArea';
import { layoutSummary, usedAgo } from '@/components/calendar/strip-words';
import { usePagePanel } from '@/components/layout/page-panel';
import { useAuth } from '@/contexts/useAuth';
import { isReached, ownerName } from '@/components/calendar/calendar-access';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { buttonVariants } from '@/components/ui/button-variants';
import { PanelGroup, PanelHeader, PanelItem } from '@/components/layout/PageShell';
import { usePolicy } from '@/hooks/use-policies';
import { PolicyMenuItem, PolicyNote } from '@/components/ui/policy-note';
import { t } from '@/i18n';
import { formatAgo } from '@/i18n/format';
import { rich } from '@/i18n/rich';

function accountSyncText(account: CalendarAccount) {
  const last = account.last_synced_at ? new Date(account.last_synced_at) : null;
  const ago = last && !Number.isNaN(last.getTime()) ? formatAgo(last) : null;
  if (!account.is_active || account.sync_status === 'paused') return { text: account.sync_error || t('Sync paused'), error: false };
  if (account.sync_status === 'syncing') return { text: t('Syncing…'), error: false };
  if (account.sync_status === 'error') return { text: account.sync_error || t('Sync failed'), error: true };
  return { text: ago ? t('Synced {ago}', { ago }) : t('Waiting for the first sync'), error: false };
}

type Confirm = { title: string; description: string; action: string; run: () => void };

// Calendars of other people, of groups and of the organisation, under the person's own.
const REACHED = [['user', t('Shared with me')], ['group', t('Groups')], ['organisation', t('Organisation')]] as const;

/** One calendar: shown or not, its name, whose it is and what stands out about it, and its settings. */
function CalendarRow({ calendar, shown, detail, mark, onShow, onSettings }: {
  calendar: CalendarCalendar; shown: boolean; detail?: string | null; mark?: string | null; onShow: (shown: boolean) => void; onSettings: () => void;
}) {
  return (
    // On touch screens a row is as tall as its gear's tap area, so neighbouring rows' areas never overlap.
    // The mouse drags a row onto a strip of the week, or between two.
    <MailRowGrip id={`row:${calendar.id}`} disabled={false}>{grip => (
    <li ref={grip.ref} onMouseDown={grip.onMouseDown} className="group flex items-center gap-1 rounded-[17px] pr-1 touch:min-h-11 hover:bg-muted/50">
      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 px-2 py-1.5 text-sm">
        <input type="checkbox" checked={shown} onChange={event => onShow(event.target.checked)}
          className="h-4 w-4 shrink-0 cursor-pointer rounded" style={{ accentColor: calendar.color }} />
        <span className="min-w-0 flex-1">
          <span className={cn('block truncate', !shown && 'text-muted-foreground')}>{calendar.name}</span>
          {detail && <span className="block truncate text-xs text-muted-foreground">{detail}</span>}
        </span>
        {mark && <span className="shrink-0 text-xs text-muted-foreground">{mark}</span>}
      </label>
      <Button variant="ghost" size="icon-xs" className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
        aria-label={t('Settings for {name}', { name: calendar.name })} onClick={onSettings}>
        <Settings2 aria-hidden="true" />
      </Button>
    </li>
    )}</MailRowGrip>
  );
}

interface Props {
  data: CalendarAccounts;
  shownIds: string[];
  onShow: (calendar: CalendarCalendar, shown: boolean) => void;
  /** This device's strips: another device's are offered while it has none of its own. */
  layout: CalendarLayoutState;
  onStrips: () => void;
  onNewEvent: () => void;
  /** The page's header holds New event, so it does not float over the page as well. */
  newInHeader: boolean;
  onAddAccount: () => void;
  onAddCalendar: (accountId: string) => void;
  onCalendarSettings: (calendar: CalendarCalendar) => void;
  /** "Calendars of this account…" of an account from a calendar server. */
  onAccountCalendars: (accountId: string) => void;
  /** The bin of deleted events, tasks and calendars (0.28). */
  binOpen: boolean;
  onOpenBin: () => void;
}

/** Calendar's context panel: accounts, their calendars and which ones are shown. */
export function CalendarPanel({ data, shownIds, onShow, layout, onStrips, onNewEvent, newInHeader, onAddAccount, onAddCalendar, onCalendarSettings, onAccountCalendars, binOpen, onOpenBin }: Props) {
  const { accounts, calendars, accountsQuery, calendarsQuery } = data;
  const { user } = useAuth();
  const { nested } = usePagePanel();
  const offers = useCalendarOffer();
  // A calendar only offered to the person shows as its offer card, not as a "Busy only" row.
  const reached = useMemo(() => calendars.filter(calendar => isReached(calendar) && !(calendar.offer?.to.id === user?.id && calendar.permission === 'freebusy')), [calendars, user?.id]);
  // The server refuses what a policy forbids; the entries only show the reason (F13).
  const removePolicy = usePolicy('accounts.remove');
  const addPolicy = usePolicy('accounts.add');
  const lastLocal = accounts.filter(account => account.provider === 'local').length < 2;
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const groups = useMemo(() => {
    const grouped = new Map<string, { account: CalendarAccount | null; calendars: CalendarCalendar[] }>();
    for (const account of accounts) grouped.set(account.id, { account, calendars: [] });
    for (const calendar of calendars) {
      if (isReached(calendar)) continue;
      const entry = grouped.get(calendar.account_id) || { account: null, calendars: [] };
      entry.calendars.push(calendar);
      grouped.set(calendar.account_id, entry);
    }
    return [...grouped.values()];
  }, [accounts, calendars]);

  const row = (calendar: CalendarCalendar, readOnly: boolean) => {
    const offer = calendar.offer && (calendar.offer.to.id === user?.id ? t('Offered to you') : t('Offered to {value}', { value: calendar.offer.to.full_name || calendar.offer.to.email }));
    return (
      <CalendarRow key={calendar.id} calendar={calendar} shown={shownIds.includes(calendar.id)} onShow={shown => onShow(calendar, shown)} onSettings={() => onCalendarSettings(calendar)}
        detail={[calendar.owner_kind === 'organisation' ? null : ownerName(calendar), offer].filter(Boolean).join(' · ')}
        mark={calendar.archived ? t('Archived') : calendar.permission === 'freebusy' ? t('Busy only') : calendar.permission === 'titles' ? t('Times and titles') : readOnly || calendar.permission === 'read' ? t('Read-only') : null} />
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelHeader title={t('Calendar')} action={!(nested && newInHeader) && <Button size="sm" onClick={onNewEvent}><Plus aria-hidden="true" />{t('New event')}</Button>} />
      <div className="min-h-0 flex-1 overflow-y-auto pb-3">
        {accountsQuery.isLoadingError || calendarsQuery.isLoadingError ? (
          <div className="px-3"><ErrorState title={t('Could not load calendars')} error={calendarsQuery.error ?? accountsQuery.error}
            onRetry={() => { void accountsQuery.refetch(); void calendarsQuery.refetch(); }}
            retrying={accountsQuery.isFetching || calendarsQuery.isFetching} /></div>
        ) : accountsQuery.isLoading || calendarsQuery.isLoading ? (
          <LoadingState compact label={t('Loading calendars…')} />
        ) : <>
          {layout.offered && (
            <section aria-label={t('Strips from another device')} className="mx-3 mb-2 rounded-row bg-muted p-3 text-sm">
              <p className="font-medium">{t('Use your strips from another device?')}</p>
              <p className="mt-1 text-xs text-muted-foreground">{t('{device} has {strips}. {used}.', { device: deviceLabel(layout.offered), strips: layoutSummary(layout.offered).strips, used: usedAgo(layout.offered) })}</p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <Button size="sm" onClick={() => layout.copy(layout.offered!)}>{t('Use them here')}</Button>
                <Button size="sm" variant="outline" onClick={layout.dismissOffer}>{t('Not now')}</Button>
              </div>
            </section>
          )}
          {/* A calendar someone offers the person: theirs once they accept. */}
          {calendars.filter(calendar => calendar.offer?.to.id === user?.id).map(calendar => {
            const from = calendar.offer!.by ?? calendar.owner;
            return (
              <section key={calendar.id} aria-label={t('Offer of {name}', { name: calendar.name })} className="mx-3 mb-2 rounded-row bg-muted p-3 text-sm">
                <p>{rich('<b>{from}</b> offers you the calendar <b>{name}</b>.', { b: text => <span className="font-medium">{text}</span> }, { from: from?.full_name || from?.email || t('Someone'), name: calendar.name })}</p>
                <p className="mt-1 text-xs text-muted-foreground">{ownerName(calendar) ? t('If you accept, it is yours with all its events. {owner} can still edit it.', { owner: ownerName(calendar) ?? '' }) : t('If you accept, it is yours with all its events. Its owner can still edit it.')}</p>
                <div className="mt-2.5 flex gap-2">
                  <Button size="sm" disabled={offers.accept.isPending || offers.end.isPending} onClick={() => offers.accept.mutate({ id: calendar.id, name: calendar.name })}>{t('Accept')}</Button>
                  <Button size="sm" variant="outline" disabled={offers.accept.isPending || offers.end.isPending} onClick={() => offers.end.mutate({ id: calendar.id })}>{t('Decline')}</Button>
                </div>
              </section>
            );
          })}
        {groups.length === 0 && reached.length === 0 ? (
          <p className="px-4 py-2 text-sm text-muted-foreground">{t('No calendars yet. Add an account to start.')}</p>
        ) : groups.map(({ account, calendars: accountCalendars }) => {
          const remote = isRemoteCalendarAccount(account);
          const status = account && remote ? accountSyncText(account) : null;
          const name = account?.display_name || account?.account_email || t('Calendars');
          return (
            <section key={account?.id ?? accountCalendars[0]?.account_id} aria-label={name} className="px-2 py-2">
              <div className="flex items-start gap-1 px-2 pb-1 touch:pb-2.5">
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-xs font-medium text-muted-foreground" title={name}>{name}</h2>
                  <p className={cn('text-xs', status?.error ? 'text-destructive' : 'text-muted-foreground/80')}>
                    {status ? status.text : calendarServerLabel(account)}
                    {/* The line breaks before this part, not inside it. */}
                    {account?.mail_account_id && <>{' '}<span className="whitespace-nowrap">{t(' · from a mail account').trim()}</span></>}
                  </p>
                </div>
                {account && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-xs" className="shrink-0" aria-label={t('Actions for {name}', { name })}><MoreHorizontal aria-hidden="true" /></Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {remote && account.is_active && (
                        <DropdownMenuItem disabled={data.syncAccount.isPending} onClick={() => data.syncAccount.mutate(account.id)}>{t('Sync now')}</DropdownMenuItem>
                      )}
                      {remote && (
                        <DropdownMenuItem onClick={() => data.setAccountActive.mutate({ id: account.id, active: !account.is_active })}>
                          {account.is_active ? t('Pause sync') : t('Resume sync')}
                        </DropdownMenuItem>
                      )}
                      {remote && <DropdownMenuItem onClick={() => onAccountCalendars(account.id)}>{t('Calendars of this account…')}</DropdownMenuItem>}
                      {!remote && <DropdownMenuItem onClick={() => onAddCalendar(account.id)}>{t('Add a calendar')}</DropdownMenuItem>}
                      <DropdownMenuSeparator />
                      <PolicyMenuItem lock={remote ? removePolicy.lock : lastLocal ? t('Your only local account.') : undefined} destructive onClick={() => setConfirm(remote ? {
                        title: t('Remove {name}?', { name }),
                        description: t('Its calendars and events are removed from UniHub. Nothing is deleted on the calendar server.'),
                        action: t('Remove account'), run: () => data.deleteAccount.mutate(account.id),
                      } : {
                        title: t('Delete {name}?', { name }),
                        description: t('All its calendars and their events are deleted. This cannot be undone.'),
                        action: t('Delete account'), run: () => data.deleteAccount.mutate(account.id),
                      })}>
                        {remote ? t('Remove account') : t('Delete account')}
                      </PolicyMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
              <ul className="space-y-0.5">
                {accountCalendars.map(calendar => row(calendar, calendar.read_only || remote && account?.provider === 'ics'))}
              </ul>
            </section>
          );
        })}
        </>}
        {!calendarsQuery.isLoading && !calendarsQuery.error && REACHED.map(([kind, title]) => {
          const list = reached.filter(calendar => calendar.owner_kind === kind);
          return list.length > 0 && (
            <section key={kind} aria-label={title} className="px-2 py-2">
              <h2 className="truncate px-2 pb-1 text-xs font-medium text-muted-foreground">{title}</h2>
              <ul className="space-y-0.5">{list.map(calendar => row(calendar, false))}</ul>
            </section>
          );
        })}
        {/* In the sidebar its plus stands under the tick boxes. */}
        <div className={cn('pt-2', nested ? 'px-2' : 'px-4')}>
          <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={onAddAccount} disabled={!!addPolicy.lock}><Plus aria-hidden="true" />{t('Add calendar account')}</Button>
          {addPolicy.lock && <PolicyNote reason={addPolicy.lock} />}
        </div>
        <PanelGroup className="mt-2">
          <PanelItem icon={Rows3} onSelect={onStrips}>{t('Strips…')}</PanelItem>
          <PanelItem icon={Trash2} active={binOpen} onSelect={onOpenBin}>{t('Bin')}</PanelItem>
        </PanelGroup>
      </div>

      <AlertDialog open={!!confirm} onOpenChange={open => { if (!open) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirm?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: 'destructive' })} onClick={() => confirm?.run()}>{confirm?.action}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
