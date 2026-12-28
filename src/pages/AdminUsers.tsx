import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MoreHorizontal, UserPlus } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { usePeople } from '@/hooks/use-organisation';
import { useToast } from '@/hooks/use-toast';
import { lastActiveLabel } from '@/lib/account-api';
import type { Person } from '@/lib/admin-api';
import { can } from '@/lib/permissions';
import { cn } from '@/lib/utils';
import { AddPersonDialog } from '@/components/admin/AddPersonDialog';
import { usePersonActions } from '@/components/admin/PersonActions';
import { ROLE_LABELS, ROW_LINK, personName, signInState } from '@/components/admin/person-words';
import { Button } from '@/components/ui/button';
import { Chip, ChipGroup } from '@/components/ui/chips';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { PolicyMenuItem } from '@/components/ui/policy-note';
import { PageBody } from '@/components/layout/PageShell';
import { SettingsShell } from '@/components/settings/SettingsPanel';
import { t, tn } from '@/i18n';

// Server › People: everyone with an account on this server, one row each.
// The row opens the person's page; its menu holds the quick account changes.
// On wide windows the facts stand in columns under their headings; on a
// phone the same cells follow the name as one line.

const ALL = 'all';
const NO_GROUP = 'none';
/** The columns after the name: role, groups, sign-in, last active. */
const COLUMNS = 'md:grid md:grid-cols-[minmax(0,2fr)_7rem_minmax(0,1.7fr)_minmax(0,1.4fr)_6.5rem_2.5rem] md:items-center md:gap-x-4';
/** A cell is a column on wide windows and one part of the second line on a phone, the parts set apart by a dot. */
// i18n-skip: classes
const cell = 'max-md:inline max-md:after:text-muted-foreground max-md:after:content-["_·_"] max-md:last:after:content-none md:min-w-0 md:[overflow-wrap:anywhere] md:first-letter:uppercase';

function groupsText(person: Person) {
  if (person.groups.length === 0) return t('No group');
  return person.groups.map(group => (group.role === 'manager' ? t('{name} (manager)', { name: group.name }) : group.name)).join(', ');
}

const AdminUsers = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [filter, setFilter] = useState(ALL);
  const [adding, setAdding] = useState(false);
  const { data, isLoading, error, refetch, isFetching } = usePeople();
  const actions = usePersonActions({ people: data });
  const people = data ?? [];

  // The filter's groups are those people are in: a group without members filters nothing.
  const groups = [...new Map(people.flatMap(person => person.groups).map(group => [group.id, group.name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const count = (id: string) => people.filter(person => (id === NO_GROUP ? person.groups.length === 0 : person.groups.some(group => group.id === id))).length;
  // A filter whose group lost its last member reads as All.
  const active = filter === ALL || (filter === NO_GROUP ? count(NO_GROUP) > 0 : groups.some(([id]) => id === filter)) ? filter : ALL;
  const shown = people.filter(person => active === ALL || (active === NO_GROUP ? person.groups.length === 0 : person.groups.some(group => group.id === active)));

  const list = isLoading ? <LoadingState label={t('Loading people…')} />
    : error ? <ErrorState title={t('Could not load people')} error={error} onRetry={() => void refetch()} retrying={isFetching} />
    : (
      <>
        {groups.length > 0 && (
          <ChipGroup label={t('Group')} className="mb-4">
            <Chip selected={active === ALL} onSelect={() => setFilter(ALL)} count={people.length} countLabel={count => tn('{count} person', '{count} people', count)}>{t('Everyone')}</Chip>
            {groups.map(([id, name]) => <Chip key={id} selected={active === id} onSelect={() => setFilter(id)} count={count(id)} countLabel={count => tn('{count} person', '{count} people', count)}>{name}</Chip>)}
            {count(NO_GROUP) > 0 && <Chip selected={active === NO_GROUP} onSelect={() => setFilter(NO_GROUP)} count={count(NO_GROUP)} countLabel={count => tn('{count} person', '{count} people', count)}>{t('No group')}</Chip>}
          </ChipGroup>
        )}
        <div aria-hidden="true" className={cn('hidden px-5 pb-2 text-xs text-muted-foreground', COLUMNS)}>
          <span>{t('Name')}</span><span>{t('Role')}</span><span>{t('Groups')}</span><span>{t('Sign-in')}</span><span>{t('Last active')}</span><span />
        </div>
        <ul aria-label={t('People')} className="rounded-card bg-card px-5 py-1.5">
          {shown.map(person => {
            const able = actions.abilities(person);
            const state = signInState(person);
            return (
              <li key={person.id} className={cn('relative flex items-center gap-3 py-3', COLUMNS)}>
                <div className="min-w-0 flex-1 md:contents">
                  <div className="min-w-0">
                    <p className="flex min-w-0 items-baseline gap-1 text-sm font-medium">
                      {/* The link itself is cut short, not its line: its box then ends where its text does. */}
                      <Link to={`/admin/users/${encodeURIComponent(person.id)}`} className={cn(ROW_LINK, 'truncate')}>{personName(person)}</Link>
                      {able.self && <span className="shrink-0 font-normal text-muted-foreground">{t('(you)')}</span>}
                    </p>
                    {person.full_name && <p className="truncate text-xs text-muted-foreground">{person.email}</p>}
                  </div>
                  <p className="text-xs text-muted-foreground max-md:mt-0.5 md:contents md:text-sm">
                    <span className={cn(cell, person.role !== 'user' && 'md:text-foreground')}><span className="sr-only">{t('Role:')} </span>{ROLE_LABELS[person.role]}</span>
                    <span className={cell} title={groupsText(person)}><span className="sr-only">{t('Groups:')} </span>{groupsText(person)}</span>
                    <span className={cn(cell, state.attention && 'text-warning')}><span className="sr-only">{t('Sign-in:')} </span>{state.text}</span>
                    <span className={cell}><span className="sr-only">{t('Last active:')} </span>{person.last_active_at ? lastActiveLabel(person.last_active_at) : t('never')}</span>
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2 md:justify-end">
                  {able.manage && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" aria-label={t('Actions for {email}', { email: person.email })}><MoreHorizontal aria-hidden="true" /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem asChild><Link to={`/admin/users/${encodeURIComponent(person.id)}`}>{t('Groups, devices and data')}</Link></DropdownMenuItem>
                        {able.activate && <PolicyMenuItem lock={able.activateLock} onClick={() => actions.activate(person)} disabled={actions.busy}>{t('Activate')}</PolicyMenuItem>}
                        {able.role && <PolicyMenuItem lock={able.roleLock} onClick={() => actions.open('role', person)}>{person.role === 'admin' ? t('Remove administrator rights') : t('Make administrator')}</PolicyMenuItem>}
                        {able.setupLink && <PolicyMenuItem lock={able.signInLock} onClick={() => actions.open('setup-link', person)}>{t('New setup link')}</PolicyMenuItem>}
                        {able.revokeLink && <PolicyMenuItem lock={able.signInLock} onClick={() => actions.revokeLink(person)} disabled={actions.busy}>{t('Revoke setup link')}</PolicyMenuItem>}
                        {able.password && <PolicyMenuItem lock={able.signInLock} onClick={() => actions.open('password', person)}>{able.pending ? t('Set a password') : t('Set a new password')}</PolicyMenuItem>}
                        {able.resetTwoFactor && <PolicyMenuItem lock={able.signInLock} onClick={() => actions.open('reset-2fa', person)}>{t('Reset 2FA')}</PolicyMenuItem>}
                        {able.deactivate && <PolicyMenuItem lock={able.protectedLock} onClick={() => actions.open('deactivate', person)}>{t('Deactivate')}</PolicyMenuItem>}
                        {able.remove && <>
                          <DropdownMenuSeparator />
                          <PolicyMenuItem lock={able.protectedLock} className="text-destructive focus:text-destructive" onClick={() => actions.open('delete', person)}>{t('Delete person')}</PolicyMenuItem>
                        </>}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </>
    );

  return (
    <SettingsShell active="admin-users" title={t('People')}>
      <PageBody width="wide">
        {!can(user, 'users.read') ? <p className="text-sm text-muted-foreground">{t('Only administrators can see this page.')}</p> : (
          <>
            <div className="mb-4 flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <div className="min-w-0">
                <h2 className="sr-only">{t('People')}</h2>
                <p className="text-sm text-muted-foreground">{data ? tn('{count} person on this server.', '{count} people on this server.', data.length) : t('Everyone with an account on this server.')}</p>
              </div>
              {can(user, 'users.manage') && <Button onClick={() => setAdding(true)}><UserPlus aria-hidden="true" />{t('Add person')}</Button>}
            </div>
            {list}
          </>
        )}
      </PageBody>
      <AddPersonDialog open={adding} onClose={() => setAdding(false)} onAdded={answer => {
        setAdding(false);
        if (answer.setup_link) actions.showLink(answer.setup_link, personName(answer.user), answer.mail, answer.user.email);
        else toast({ title: t('{name} added', { name: personName(answer.user) }), description: t('They can sign in with the password you set.') });
      }} />
      {actions.dialogs}
    </SettingsShell>
  );
};

export default AdminUsers;
