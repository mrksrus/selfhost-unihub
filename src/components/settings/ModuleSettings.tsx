import { MoreHorizontal } from 'lucide-react';
import { useModules, useReorderPages, useUpdateModule, useUpdatePage } from '@/hooks/use-modules';
import type { PagePreference } from '@/lib/modules';
import { pageLink } from '@/lib/navigation';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { DragHandle, SortableList, draggingRowClass } from '@/components/ui/sortable-list';
import { PolicyNote, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { ADMIN_REASON } from '@/components/settings/setting-policy';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { usePolicies } from '@/hooks/use-policies';
import { useUserSettings } from '@/hooks/use-settings';
import type { UserSettingValues } from '@/lib/settings-api';
import { moduleLock, pageLock, policyLock } from '@/lib/policies-api';
import { t, tc } from '@/i18n';

const START_PAGES: { value: UserSettingValues['default_start_page']; label: string; path: string }[] = [
  { value: 'mail', label: t('Mail'), path: '/mail' },
  { value: 'calendar', label: t('Calendar'), path: '/calendar' },
  { value: 'todo', label: t('ToDo'), path: '/todo' },
  { value: 'contacts', label: t('Contacts'), path: '/contacts' },
  { value: 'recordings', label: t('Recordings'), path: '/recordings' },
  { value: 'music', label: t('Music'), path: '/music' },
  { value: 'chat', label: t('Chat'), path: '/chat' },
  { value: 'dashboard', label: t('Today'), path: '/dashboard' },
];
const pageId = (page: PagePreference) => page.id;
const pageName = (page: PagePreference) => page.label;

export default function ModuleSettings() {
  const { modules, pages, canAccess, isPending, error, refetch, isFetching } = useModules();
  const start = useUserSettings();
  const update = useUpdateModule();
  const updatePage = useUpdatePage();
  const reorder = useReorderPages();
  // An administrator's rule can take a module or the Music page away: its switches stay, greyed out, with the server's reason.
  const { policies } = usePolicies();
  const phoneContacts = policyLock(policies['contacts.phone_sync']);
  // Dragging a row or Move up/down from its menu saves the whole order, as before; the rail and bottom bar follow.
  const move = (index: number, offset: number) => {
    const order = pages.map(page => page.id);
    [order[index], order[index + offset]] = [order[index + offset], order[index]];
    reorder.mutate(order);
  };
  const failure = update.error || updatePage.error || reorder.error;

  if (isPending) return <LoadingState compact label={t('Loading modules…')} />;
  if (error) return <ErrorState title={t('Could not load modules')} error={error} onRetry={() => void refetch()} retrying={isFetching} />;

  return (
    <>
      {failure && <p role="alert" className="mb-4 text-sm text-destructive">{failure.message}</p>}
      <SettingsSection title={tc('settings', 'Start')}>
        <SettingsRow label={t('Start page')} description={t('The page UniHub opens on. Saved with your account, so every device follows.')} htmlFor="start-page" lock={start.settings.default_start_page.locked ? ADMIN_REASON : undefined}>
          <Select value={start.values.default_start_page} disabled={start.unavailable || start.settings.default_start_page.locked}
            onValueChange={value => start.change({ default_start_page: value as UserSettingValues['default_start_page'] })}>
            <SelectTrigger id="start-page" className="w-full sm:w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              {/* The Music page can be taken away on its own while Recordings stay: it is then no start page to choose. */}
              {START_PAGES.filter(page => (canAccess(page.path) && !(page.value === 'music' && policyLock(policies['pages.music']))) || page.value === start.values.default_start_page).map(page => (
                <SelectItem key={page.value} value={page.value}>{page.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
      </SettingsSection>
      <SettingsSection title={t('Pages')} description={t('Drag a page by its handle, or use its menu. On phones, the first four are in the bottom bar and the rest under More.')}>
        <SortableList items={pages} getId={pageId} getName={pageName} label={t('Pages')} disabled={reorder.isPending} aria-label={t('Pages')} className="px-3.5"
          onReorder={({ order }) => reorder.mutate(order.map(page => page.id))}>
          {(page, row, index) => {
            const Icon = pageLink(page.id).icon;
            const module = modules.find(entry => entry.id === page.module);
            const lock = pageLock(policies, page.id, page.module);
            return (
              <li key={page.id} ref={row.setNodeRef} style={row.style} className={cn('flex items-center justify-between gap-3 py-2', row.dragging && draggingRowClass)}>
                <div className="flex min-w-0 items-center gap-2">
                  <DragHandle {...row.handle} label={t('Reorder {label}', { label: page.label })} dragging={row.dragging} className="sm:-ml-2" />
                  <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0">
                    <h3 className="text-sm font-medium">{page.label}</h3>
                    {lock ? <PolicyNote reason={lock} className="mt-0" />
                      : module && !module.enabled && <p className="text-xs text-muted-foreground">{t('Off while {label} is turned off', { label: module.label })}</p>}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2 touch:gap-3">
                  <label className="flex items-center gap-2 text-sm text-muted-foreground">
                    <span className="hidden sm:inline">{t('Show in navigation')}</span>
                    <Switch aria-label={t('{label}: show in navigation', { label: page.label })} checked={page.visible && !lock} disabled={updatePage.isPending || !!lock} onCheckedChange={visible => updatePage.mutate({ id: page.id, visible })} />
                  </label>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="ghost" size="icon-sm" className="-mr-2 text-muted-foreground" aria-label={t('More actions for {label}', { label: page.label })}>
                        <MoreHorizontal aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem disabled={index === 0 || reorder.isPending} onClick={() => move(index, -1)}>{t('Move up')}</DropdownMenuItem>
                      <DropdownMenuItem disabled={index === pages.length - 1 || reorder.isPending} onClick={() => move(index, 1)}>{t('Move down')}</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </li>
            );
          }}
        </SortableList>
      </SettingsSection>
      <SettingsSection title={t('Modules')} description={t('A module that is off keeps its data, and backups include it.')}>
        {modules.map(module => {
          const lock = moduleLock(policies, module.id);
          return (
          <div key={module.id} className="flex flex-wrap items-center justify-between gap-4 px-3.5 py-3">
            <div className="min-w-32 flex-1">
              <h3 className="text-sm font-medium">{module.label}</h3>
              {pages.filter(page => page.module === module.id).length > 1 && (
                <p className="text-xs text-muted-foreground">{pages.filter(page => page.module === module.id).map(page => page.label).join(', ')}</p>
              )}
              {lock && <PolicyNote reason={lock} />}
              {/* The Android app's copy of the contacts in the phone's own contacts has no switch here: the phone asks. Its rule still shows. */}
              {module.id === 'contacts' && !lock && phoneContacts && <PolicyNote reason={phoneContacts} />}
            </div>
            <div className="flex flex-wrap gap-5">
              {(['enabled', 'background'] as const).filter(key => key !== 'background' || module.backgroundSupported).map(key => (
                <label key={key} className="flex items-center gap-2 text-sm text-muted-foreground">
                  {key === 'enabled' ? t('On') : t('Background work')}
                  <Switch aria-label={key === 'enabled' ? t('{module}: enabled', { module: module.label }) : t('{module}: background', { module: module.label })} checked={module[key] && !lock} disabled={update.isPending || !!lock} onCheckedChange={value => update.mutate({ id: module.id, patch: { [key]: value } })} />
                </label>
              ))}
            </div>
          </div>
          );
        })}
      </SettingsSection>
    </>
  );
}
