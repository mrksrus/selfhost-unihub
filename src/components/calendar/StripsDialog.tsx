import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Monitor, MoreHorizontal, Smartphone } from 'lucide-react';
import type { CalendarCalendar } from '@/lib/calendar-api';
import type { CalendarLayoutState } from '@/hooks/use-calendar-layout';
import { joinAbove, moveStrip, oneStrip, splitStrip } from '@/lib/calendar-strips';
import { deviceLabel, fetchCalendarLayouts } from '@/lib/devices-api';
import { layoutSummary, stripName, usedAgo } from '@/components/calendar/strip-words';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { RadioRow } from '@/components/ui/radio';
import { t } from '@/i18n';

interface Props { open: boolean; onClose: () => void; state: CalendarLayoutState; calendars: readonly CalendarCalendar[] }

/** Every strip of this device with what dragging does, as buttons: its order, joining, and a strip for each calendar. */
export function StripsDialog({ open, onClose, state, calendars }: Props) {
  const [copying, setCopying] = useState(false);
  const { strips, off } = state.layout;
  const of = (strip: string[]) => strip.flatMap(id => calendars.find(calendar => calendar.id === id) ?? []);
  return <>
    <Dialog open={open && !copying} onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Strips on this device')}</DialogTitle>
          <DialogDescription>{t('Each strip shows the same week for its calendars. A calendar changes its strip in its own settings, under "Shown in".')}</DialogDescription>
        </DialogHeader>
        <ol className="max-h-[50vh] space-y-2 overflow-y-auto">
          {strips.map((strip, index) => {
            const name = t('strip {value}, {stripName}', { value: index + 1, stripName: stripName(of(strip)) });
            return (
              <li key={strip[0]} className="flex items-center gap-1 rounded-row bg-muted/50 py-2 pl-3.5 pr-1.5">
                <ul className="min-w-0 flex-1 space-y-0.5 text-sm">
                  {of(strip).map(calendar => (
                    <li key={calendar.id} className={cn('flex items-center gap-2', off.includes(calendar.id) && 'text-muted-foreground')}>
                      <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: calendar.color }} />
                      <span className="truncate">{calendar.name}</span>
                      {off.includes(calendar.id) && <span className="shrink-0 text-xs">{t('Not ticked')}</span>}
                    </li>
                  ))}
                </ul>
                <Button variant="ghost" size="icon-sm" aria-label={t('Move {name} up', { name })} disabled={index === 0} onClick={() => state.update(layout => moveStrip(layout, index, -1))}><ArrowUp aria-hidden="true" /></Button>
                <Button variant="ghost" size="icon-sm" aria-label={t('Move {name} down', { name })} disabled={index === strips.length - 1} onClick={() => state.update(layout => moveStrip(layout, index, 1))}><ArrowDown aria-hidden="true" /></Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={t('More for {name}', { name })} disabled={index === 0 && strip.length < 2}><MoreHorizontal aria-hidden="true" /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem disabled={index === 0} onClick={() => state.update(layout => joinAbove(layout, index))}>{t('Join with the strip above')}</DropdownMenuItem>
                    <DropdownMenuItem disabled={strip.length < 2} onClick={() => state.update(layout => splitStrip(layout, index))}>{t('Give each calendar its own strip')}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            );
          })}
        </ol>
        <Button variant="outline" className="justify-self-start" onClick={() => setCopying(true)}>{t('Copy from another device…')}</Button>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="ghost" className="sm:mr-auto" disabled={strips.length < 2} onClick={() => state.update(oneStrip)}>{t('One strip for everything')}</Button>
          <Button onClick={onClose}>{t('Done')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <CopyLayoutDialog open={open && copying} onClose={() => setCopying(false)} state={state} />
  </>;
}

/** The person's other devices with a layout; the chosen one's is copied here as it is now. */
function CopyLayoutDialog({ open, onClose, state }: Omit<Props, 'calendars'>) {
  // Asked each time the dialog opens: another device may have changed since.
  const query = useQuery({ queryKey: ['calendar-layouts'], queryFn: ({ signal }) => fetchCalendarLayouts(signal), enabled: open, staleTime: 0, gcTime: 0 });
  const [picked, setPicked] = useState<string | null>(null);
  const devices = query.data ?? [];
  const device = devices.find(one => one.id === picked) ?? devices[0];
  return (
    <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Copy the layout from another device')}</DialogTitle>
          <DialogDescription>{t('This device takes its strips and which calendars are ticked, as they are now. Your layout here is replaced; later changes there do not follow.')}</DialogDescription>
        </DialogHeader>
        {query.isPending ? <LoadingState compact label={t('Loading your devices…')} />
          : query.isLoadingError ? <ErrorState title={t('Could not load your devices')} error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
          : devices.length === 0 ? <p className="text-sm text-muted-foreground">{t('No other device has a layout yet.')}</p>
          : (
            <div role="radiogroup" aria-label={t('Devices')} className="max-h-[50vh] space-y-1 overflow-y-auto">
              {devices.map(one => {
                const Icon = one.kind === 'android' || one.kind === 'ios' ? Smartphone : Monitor;
                const holds = layoutSummary(one);
                return (
                  <RadioRow key={one.id} id={`layout-of-${one.id}`} name="layout-device" checked={one.id === device?.id} onChange={() => setPicked(one.id)} rowClassName="items-center"
                    label={<span className="flex items-center gap-2"><Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />{deviceLabel(one)}</span>}
                    description={`${usedAgo(one)} · ${holds.strips}, ${holds.ticked}`} />
                );
              })}
            </div>
          )}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button>
          <Button disabled={!device} onClick={() => { if (device) state.copy(device); onClose(); }}>{t('Copy to this device')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
