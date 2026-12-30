import { onAppEvent } from '@/lib/app-events';
import { useModules, moduleForPath } from '@/hooks/use-modules';
import { useAppLock } from '@/hooks/use-app-lock';
import { Lock } from 'lucide-react';
import { UnlockDialog } from '@/components/app-lock/UnlockDialog';
import { areaLabel, LOCKABLE_MODULES } from '@/components/app-lock/area-names';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Calendar, CheckSquare, CircleHelp, Keyboard, Mail, Mic, Plus, Settings, UserCheck, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { navigationPages } from '@/lib/navigation';
import { KeyboardShortcuts } from '@/components/KeyboardShortcuts';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command';
import { t } from '@/i18n';
import { formatPattern } from '@/i18n/format';
import { parseISO } from 'date-fns';
import { formatEventTime } from '@/lib/calendar-api';
import { systemFolders } from '@/components/mail/mail-page-model';
import { useAuth } from '@/contexts/useAuth';
import { searchHelp } from '@/help/search';
import { helpHref, storedHelpLanguage, storedReader, useHelpArticles } from '@/help/use-help';

type SearchResult = {
  id: string;
  type: 'contact' | 'mail' | 'calendar' | 'todo' | 'recording';
  title: string;
  subtitle?: string;
  href: string;
  /** A message: who sent it and the folder it is in, by stored name and by the name its mail server or the person gave it. */
  sender?: string;
  folder?: string;
  folder_name?: string;
  /** An event or a task: when it is, and whether it has a day at all. */
  date?: string | null;
  all_day?: boolean;
  start_date?: string | null;
  undated?: boolean;
};

// The second line of an event, a task or a recording without a description: its day as elsewhere, in the person's zone; an all-day one without a time.
function secondLine(result: SearchResult, timezone: string | null) {
  if (result.type === 'mail' && result.folder) return `${result.sender} • ${systemFolders.find(folder => folder.id === result.folder)?.label ?? result.folder_name}`;
  if (result.type !== 'calendar' && result.type !== 'todo' && (result.type !== 'recording' || result.subtitle)) return result.subtitle;
  if (result.undated || !result.date) return t('No date');
  const day = new Date(result.date).getFullYear() === new Date().getFullYear() ? 'EEE d MMM' : 'EEE d MMM yyyy';
  if (result.all_day) return result.start_date ? formatPattern(parseISO(result.start_date), day) : formatEventTime(result.date, day, timezone);
  return formatEventTime(result.date, `${day}, HH:mm`, timezone);
}

// Things to start from anywhere. Each link opens its page with the new item's form.
const createActions = [
  { id: 'compose', label: t('New email'), href: '/mail?action=compose', icon: Mail },
  { id: 'new-event', label: t('New event'), href: '/calendar?action=new', icon: Calendar },
  { id: 'new-task', label: t('New task'), href: '/todo?action=new', icon: CheckSquare },
  { id: 'new-contact', label: t('New contact'), href: '/contacts?action=new', icon: Users },
];

function getResultIcon(type: SearchResult['type']) {
  if (type === 'contact') return Users;
  if (type === 'mail') return Mail;
  if (type === 'recording') return Mic;
  if (type === 'todo') return CheckSquare;
  return Calendar;
}

const GlobalCommandPalette = () => {
  const { pages, modules, canNavigate, canAccess } = useModules();
  const lock = useAppLock();
  const navigate = useNavigate();
  const timezone = useAuth().user?.timezone ?? null;
  const [open, setOpen] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  // A locked module's items are neither started nor listed; one row per locked module offers the unlock.
  const openHere = (href: string) => { const id = moduleForPath(href); return canAccess(href) && (!id || !lock.locked(id)); };
  const lockedModules = LOCKABLE_MODULES.filter(id => canAccess(`/${id}`) && lock.locked(id));
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, 200);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((current) => !current);
      }
    };

    const openCommandPalette = () => setOpen(true);

    window.addEventListener('keydown', onKeyDown);
    const stopListening = onAppEvent('unihub:open-search', openCommandPalette);
    const stopClosing = onAppEvent('unihub:app-open', () => { setOpen(false); setShortcuts(false); });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      stopListening();
      stopClosing();
    };
  }, []);

  const { data: searchResults = [], isFetching } = useQuery({
    queryKey: ['global-search', debouncedQuery],
    queryFn: async ({ signal }) => {
      const response = await api.get<{ results: SearchResult[] }>(`/search?q=${encodeURIComponent(debouncedQuery)}&limit=6`, { signal });
      if (response.error) throw new Error(response.error);
      return response.data?.results || [];
    },
    enabled: open && debouncedQuery.trim().length >= 2,
    staleTime: 30000,
  });

  // Help's articles, searched on the device for the reader and language Help last had here; only whole matches,
  // and only articles that are about the words: one that merely holds them somewhere would stand among the results looked for.
  const helpWanted = open && query.trim().length >= 2;
  const helpArticles = useHelpArticles(storedHelpLanguage(), helpWanted).data;
  const helpHits = useMemo(() => {
    const found = helpWanted && helpArticles ? searchHelp(helpArticles, storedReader(), query) : null;
    return found && !found.close ? found.hits.filter(hit => hit.named).slice(0, 4) : [];
  }, [helpWanted, helpArticles, query]);

  const commands = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matches = (label: string) => !needle || label.toLowerCase().includes(needle);
    return {
      create: createActions.filter(action => openHere(action.href) && matches(action.label)),
      pages: [
        ...navigationPages(pages, canNavigate).map(page => ({ id: page.id, label: page.name, href: page.href, icon: page.icon })),
        ...(canNavigate('/todo') ? [{ id: 'assigned', label: t('Assigned to me'), href: '/todo?view=assigned', icon: UserCheck }] : []),
        { id: 'settings', label: t('Settings'), href: '/settings', icon: Settings },
        { id: 'help', label: t('Help'), href: '/help', icon: CircleHelp },
      ].filter(page => matches(page.label)),
      shortcuts: matches(t('Keyboard shortcuts')),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, pages, canNavigate, canAccess, lock.status, lock.scope]);

  const runCommand = (href: string) => {
    setOpen(false);
    setQuery('');
    navigate(href);
  };

  return (
    <>
    <CommandDialog open={open} onOpenChange={setOpen} title={t('Search')}>
      <CommandInput
        placeholder={t('Search or go to…')}
        value={query}
        onValueChange={setQuery}
      />
      <CommandList>
        {helpHits.length === 0 && <CommandEmpty>{isFetching ? t('Searching…') : t('Nothing found.')}</CommandEmpty>}
        {commands.create.length > 0 && (
          <CommandGroup heading={t('Create')}>
            {commands.create.map(action => (
              <CommandItem key={action.id} value={action.label} onSelect={() => runCommand(action.href)}>
                <Plus className="mr-2 h-4 w-4" />
                <span>{action.label}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {(commands.pages.length > 0 || commands.shortcuts) && (
          <CommandGroup heading={t('Go to')}>
            {commands.pages.map(page => (
              <CommandItem key={page.id} value={`Go to ${page.label}`} onSelect={() => runCommand(page.href)}>
                <page.icon className="mr-2 h-4 w-4" />
                <span>{page.label}</span>
              </CommandItem>
            ))}
            {commands.shortcuts && (
              <CommandItem value="Keyboard shortcuts" onSelect={() => { setOpen(false); setQuery(''); setShortcuts(true); }}>
                <Keyboard className="mr-2 h-4 w-4" />
                <span>{t('Keyboard shortcuts')}</span>
              </CommandItem>
            )}
          </CommandGroup>
        )}
        {lockedModules.length > 0 && debouncedQuery.trim().length >= 2 && (
          <CommandGroup heading={t('Locked')} forceMount>
            {/* forceMount (group and row): the row stays whatever is typed; the search filter must not hide the way to unlock. */}
            {lockedModules.map(id => (
              <CommandItem key={`locked-${id}`} forceMount value={`${areaLabel(id, modules)} is locked: unlock to search it`} onSelect={() => { setOpen(false); setUnlocking(true); }}>
                <Lock className="mr-2 h-4 w-4" />
                <span>{t('{name} is locked: unlock to search it', { name: areaLabel(id, modules) })}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {searchResults.some(result => openHere(result.href)) && (
          <>
            <CommandSeparator />
            <CommandGroup heading={t('Results')}>
              {searchResults.filter(result => openHere(result.href)).map((result) => {
                const Icon = getResultIcon(result.type);
                const line = secondLine(result, timezone);
                return (
                  <CommandItem
                    key={result.id}
                    value={`${result.type} ${result.title} ${line || ''}`}
                    onSelect={() => runCommand(result.href)}
                  >
                    <Icon className="mr-2 h-4 w-4" />
                    <div className="min-w-0">
                      <p className="truncate">{result.title}</p>
                      {line && <p className="truncate text-xs text-muted-foreground">{line}</p>}
                    </div>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </>
        )}
        {helpHits.length > 0 && (
          <CommandGroup heading={t('Help')} forceMount>
            {/* forceMount: found by Help's own search (other words for it, a typo), which the list's filter would hide. */}
            {helpHits.map(hit => (
              <CommandItem key={hit.article.id} forceMount value={`help ${hit.article.id}`} onSelect={() => runCommand(helpHref(hit.article.id))}>
                <CircleHelp className="mr-2 h-4 w-4 shrink-0" />
                <div className="min-w-0">
                  <p className="truncate">{hit.title}</p>
                  {hit.line && <p className="truncate text-xs text-muted-foreground">{hit.line}</p>}
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
      </CommandDialog>
      <KeyboardShortcuts open={shortcuts} onOpenChange={setShortcuts} />
      <UnlockDialog open={unlocking} onOpenChange={setUnlocking} onSuccess={() => setOpen(true)} />
    </>
  );
};

export default GlobalCommandPalette;
