import { useContext, useRef, useState, type RefObject } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Check, UserX } from 'lucide-react';
import { AuthContext } from '@/contexts/auth-context';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useIsMobile } from '@/hooks/use-mobile';
import type { AssignTo } from '@/hooks/use-task-actions';
import { calendarApi, type AssigneeCandidate, type CalendarCalendar, type TaskAssignee } from '@/lib/calendar-api';
import { TEAM_LISTS_ONLY } from '@/lib/tasks';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Initials } from '@/components/todo/TaskMarks';
import { t } from '@/i18n';

interface Choice {
  list: CalendarCalendar;
  current: TaskAssignee | null;
  /** `share`: the person cannot see the list yet and it is shared with them first. */
  onChoose: (person: AssignTo, share?: boolean) => void;
}

const nameOf = (person: Pick<AssigneeCandidate, 'full_name' | 'email'>) => person.full_name || person.email;

function People({ list, current, onChoose }: Choice) {
  const me = useContext(AuthContext)?.user;
  const [text, setText] = useState('');
  const query = useDebouncedValue(text.trim(), 200);
  // Keyed by the text, so an answer to an earlier text never shows under a later one.
  const people = useQuery({
    queryKey: ['calendar-assignees', list.id, query], placeholderData: keepPreviousData,
    queryFn: ({ signal }) => calendarApi.fetchAssignees(list.id, query, signal),
  });
  const [sharing, setSharing] = useState<AssigneeCandidate | null>(null);
  const found = people.data ?? [];
  const seeing = found.filter(person => person.sees && person.id !== me?.id);
  const others = found.filter(person => !person.sees);
  const row = (person: AssigneeCandidate, note: string, select?: () => void) => (
    <CommandItem key={person.id} value={person.id} disabled={!select} onSelect={select} className="gap-2.5">
      <Initials person={{ name: nameOf(person) }} />
      <span className="min-w-0 flex-1 truncate">{nameOf(person)}</span>
      <span className="max-w-[45%] shrink-0 truncate text-xs opacity-70">{note}</span>
      {current?.id === person.id && <Check aria-label={t('Assigned')} className="h-4 w-4 shrink-0" />}
    </CommandItem>
  );
  return (
    <>
      <Command shouldFilter={false} label={t('Assigned to')}>
        <CommandInput value={text} onValueChange={setText} placeholder={t('Name or email')} />
        <CommandList>
          {me && <CommandGroup><CommandItem value="me" onSelect={() => onChoose({ id: me.id, name: me.full_name || me.email })} className="gap-2.5"><Initials person={{ name: me.full_name || me.email }} />{t('Me')}{current?.id === me.id && <Check aria-label={t('Assigned')} className="ml-auto h-4 w-4" />}</CommandItem></CommandGroup>}
          {seeing.length > 0 && <CommandGroup heading={t('Can see this list')}>{seeing.map(person => row(person, person.email, () => onChoose({ id: person.id, name: nameOf(person) })))}</CommandGroup>}
          {others.length > 0 && (
            <CommandGroup heading={t('Cannot see this list yet')}>
              {others.map(person => person.offer === 'share' ? row(person, t('Share to assign'), () => setSharing(person))
                : row(person, list.owner_kind === 'user' && list.owner ? t('Ask {owner} to share the list', { owner: nameOf(list.owner) }) : t('Ask a manager of the list to share it')))}
            </CommandGroup>
          )}
          <CommandGroup><CommandItem value="nobody" onSelect={() => onChoose(null)} className="gap-2.5"><UserX aria-hidden="true" className="h-4 w-4" />{t('Nobody')}{!current && <Check aria-label={t('Assigned')} className="ml-auto h-4 w-4" />}</CommandItem></CommandGroup>
          {people.error ? <p role="alert" className="px-4 py-3 text-sm text-destructive">{people.error.message}</p>
            : query && !people.isFetching && !found.length && <p className="px-4 py-3 text-sm text-muted-foreground">{t('Nobody by that name within your reach.')}</p>}
        </CommandList>
      </Command>
      <AlertDialog open={!!sharing} onOpenChange={open => { if (!open) setSharing(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('Share {name} with {person}?', { name: list.name, person: sharing ? nameOf(sharing) : '' })}</AlertDialogTitle>
            <AlertDialogDescription>{t('They can read the list, add subtasks and move what is given to them. You can change this under Share at any time.')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => sharing && onChoose({ id: sharing.id, name: nameOf(sharing) }, true)}>{t('Share and assign')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/**
 * Who a task or subtask is given to: Me, the people who see the list, while
 * searching people within reach who do not see it yet (the server says
 * whether the person may share it with them), and Nobody last. A popover by the
 * control that opened it (`anchor`, null while closed) with a mouse, a bottom
 * sheet on a phone; focus returns to that control, or to `fallback` where the
 * choice took it away (a person's initials give way to the assign icon).
 */
export function AssigneePicker({ anchor, fallback, onClose, onChoose, ...choice }: Omit<Choice, 'onChoose'> & { anchor: HTMLElement | null; fallback?: RefObject<HTMLElement>; onClose: () => void; onChoose: Choice['onChoose'] }) {
  const phone = useIsMobile();
  // The control is still needed once `anchor` is null again: the picker closes by it, and focus goes back to it.
  const opener = useRef(anchor);
  if (anchor) opener.current = anchor;
  const back = (event: Event) => { event.preventDefault(); (opener.current?.isConnected ? opener.current : fallback?.current)?.focus(); };
  const people = <People {...choice} onChoose={(person, share) => { onClose(); onChoose(person, share); }} />;
  if (phone) return (
    <Sheet open={!!anchor} onOpenChange={open => { if (!open) onClose(); }}>
      {/* Focus goes to the sheet, not its search field: on a phone the keyboard would cover the people. */}
      <SheetContent side="bottom" tabIndex={-1} onOpenAutoFocus={event => { event.preventDefault(); (event.currentTarget as HTMLElement).focus(); }} onCloseAutoFocus={back} className="max-h-[80dvh] outline-none overflow-y-auto p-0 pb-[env(safe-area-inset-bottom)]">
        {/* The title keeps the search field clear of the sheet's Close button. */}
        <SheetTitle className="px-4 pb-3 pt-4 text-base">{t('Assigned to')}</SheetTitle>
        <SheetDescription className="sr-only">{t('Choose who {name} gives this to.', { name: choice.list.name })}</SheetDescription>
        {people}
      </SheetContent>
    </Sheet>
  );
  return (
    <Popover open={!!anchor} onOpenChange={open => { if (!open) onClose(); }} modal>
      <PopoverAnchor virtualRef={opener} />
      <PopoverContent align="end" aria-label={t('Assigned to')} onCloseAutoFocus={back} className="w-80 p-0">{people}</PopoverContent>
    </Popover>
  );
}

/**
 * "Assigned to" in the task dialogs: the chosen person, opening the picker.
 * In a list that takes no assignees it stays in view, greyed, with the reason.
 */
export function AssigneeField({ id, list, value, onChange }: { id: string; list: CalendarCalendar; value: AssignTo; onChange: (person: AssignTo, share?: boolean) => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <Button id={id} type="button" variant="outline" disabled={!list.takes_assignees} aria-describedby={list.takes_assignees ? undefined : `${id}-reason`}
        className="w-full justify-start gap-2.5 font-normal" onClick={event => setAnchor(event.currentTarget)}>
        {value ? <><Initials person={value} className="h-5 w-5" /><span className="truncate">{value.name}</span></> : <span className="text-muted-foreground">{t('Nobody')}</span>}
      </Button>
      {!list.takes_assignees && <p id={`${id}-reason`} className="text-xs text-muted-foreground">{TEAM_LISTS_ONLY}</p>}
      <AssigneePicker anchor={anchor} onClose={() => setAnchor(null)} list={list} onChoose={onChange}
        current={value && { ...value, sees: true }} />
    </>
  );
}
