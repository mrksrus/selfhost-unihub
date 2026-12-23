import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSecretMutation } from '@/hooks/use-secret-mutation';
import { useAdminPolicies, useRetentionPreview, useTwoFactorPreview } from '@/hooks/use-organisation';
import { useToast } from '@/hooks/use-toast';
import { adminGroupsQueryKey, adminPoliciesQueryKey, adminPoliciesQueryKeyFor, adminUsersQueryKey, retentionWordTyped, saveAdminPolicies, shorterRetention, type AdminPolicy, type BinMinimum, type PolicyPreviewPerson, type PolicyScope } from '@/lib/admin-api';
import { acknowledgePolicies, policiesQueryKey, type PolicyKey, type PolicyValues } from '@/lib/policies-api';
import { fetchMcpAddress, mcpAddressQueryKey } from '@/lib/ai-access-api';
import { fetchLogsSummary, logsQueryKeys, saveLogSettings, type ActivityRetentionDays } from '@/lib/logs-api';
import type { AppLockArea } from '@/lib/devices-api';
import { serverMailQueryOptions } from '@/lib/server-mail-api';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { AREA_LABELS, LOCKABLE_MODULES } from '@/components/app-lock/area-names';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { PasswordConfirmDialog } from '@/components/admin/PasswordConfirmDialog';
import { ROW_LINK, formatDay, formatDayTime, personName } from '@/components/admin/person-words';
import { cn } from '@/lib/utils';
import { RetentionPending, RetentionWarning } from '@/components/organisation/ChatRetention';
import { AiTurnOn, EuRecommended, UnmarkedJustification, type EuSet } from '@/components/organisation/AiAccessPolicies';

// The rules of one scope (F13 on F1): Everyone, which is the installation,
// or one group (0.30). Each key is one row; the values come from the server,
// and a change is saved with the administrator's password in one transaction
// with its activity-log entry. Changing a rule never deletes data, with one
// exception: a shorter chat retention, which warns first (ChatRetention.tsx).
//
// A group can only make a rule stricter: its rows offer the values at least
// as strict as Everyone's, name Everyone's beside each, and choosing
// Everyone's value takes the group's own rule away. Where a person is in
// several groups the strictest applies; the server resolves that, this page
// only edits one scope at a time.
//
// One rule reads as a minimum: while deleting from the bin is forbidden,
// how long the bin keeps items (bin_min_retention).

/** The bin's minimum is not a policy key: it travels as its own field and has this row key here. */
const BIN_MINIMUM_KEY = 'bin.min_retention';
const RETENTION_KEY = 'chat.retention_days';
const AI_GROUP = 'AI access';
type RowKey = PolicyKey | typeof BIN_MINIMUM_KEY;
/** `everyoneOnly`: a rule of the installation, which a group's page does not list. */
type Row = { key: RowKey; label: string; description: string; everyoneOnly?: true };

const GROUPS: { title: string; description?: string; rows: Row[] }[] = [
  {
    title: 'Sign-in',
    rows: [
      { key: 'auth.two_factor', label: 'Two-factor authentication', description: 'Applies to administrators too. A person without it is reminded at every start.' },
      { key: 'auth.password_min_length', label: 'Shortest password', description: '' },
      { key: 'auth.password_reset_email', label: 'Resetting a forgotten password by email', description: 'People ask with “Forgot password?” on the sign-in page and get a link at their sign-in address.' },
      { key: 'auth.session_max_days', label: 'Longest time signed in', description: 'Counted from the sign-in, also while in use. Three weeks without use always end a sign-in.' },
    ],
  },
  {
    title: 'Modules and pages',
    description: 'A module that is not allowed is off for people and leaves their navigation. Its data stays, and backups include it.',
    rows: [
      { key: 'modules.mail', label: 'Mail', description: '' },
      { key: 'modules.calendar', label: 'Calendar and ToDo', description: '' },
      { key: 'modules.contacts', label: 'Contacts', description: '' },
      { key: 'modules.recordings', label: 'Recordings and Music', description: '' },
      { key: 'modules.chat', label: 'Chat', description: '' },
      { key: 'pages.music', label: 'Music page', description: 'The page alone, without turning Recordings off.' },
    ],
  },
  {
    title: 'Notifications',
    rows: [
      { key: 'notifications.detail', label: 'Notifications show at most', description: 'People may show less, never more. A reminder has no sender: it keeps its content unless nothing may show. A chat notification never shows a message\'s text: the server cannot read it.' },
    ],
  },
  {
    title: 'Chat',
    description: 'What people may switch themselves under Settings › Chat, how long messages are kept, how large a file may be, whom members may add and whether people may call each other. Messages are always encrypted between the people of a chat; no rule changes that.',
    rows: [
      { key: 'chat.presence', label: 'Presence', description: 'Whether people who chat with each other see that the other has UniHub open.' },
      { key: 'chat.read_receipts', label: 'Read receipts', description: 'Whether the sender sees that a message was read.' },
      { key: RETENTION_KEY, label: 'Delete chat messages after', description: 'Their files too, for everyone in the chat. A chat follows the shortest time among its members.' },
      { key: 'chat.attachment_max_mb', label: 'Largest file in a chat', description: 'Each file or voice message a person sends.' },
      { key: 'chat.reach', label: 'Who members may add to a group chat', description: 'Administrators add anyone. A chat between two people is open to everyone either way.' },
      { key: 'chat.calls', label: 'Calls', description: 'Voice calls between two people, from a chat or from Contacts.' },
    ],
  },
  {
    title: 'Calendar and ToDo',
    rows: [
      { key: 'calendar.reach', label: 'Who members may share calendars and task lists with', description: 'Tasks can be given to anyone who sees the list. Administrators share with anyone; members always share with their own groups.' },
    ],
  },
  {
    title: 'Contacts',
    rows: [
      { key: 'contacts.directory', label: 'Company directory shows', description: 'Whom a person sees under Contacts, Company, in the search, as a suggested recipient and in the phone\'s contacts. Administrators see everyone; a person in no group sees only themselves.' },
    ],
  },
  {
    title: 'Phone and offline',
    rows: [
      { key: 'contacts.phone_sync', label: 'Contacts on the phone', description: 'The Android app\'s copy of UniHub contacts in the phone\'s own contacts.' },
      { key: 'offline.copies', label: 'Offline reading', description: 'Mail, contacts and events kept on a device to read without a connection. A device that never comes back online keeps its copy.' },
    ],
  },
  {
    title: 'Mail accounts',
    description: 'Existing accounts keep their mode; a rule applies when an account is added or changed.',
    rows: [
      { key: 'mail.mode.new_accounts', label: 'New accounts use', description: 'Preselected and locked in the account dialog when set.' },
      { key: 'mail.mode.download', label: 'Download mode', description: 'UniHub keeps a copy and never changes the mail server.' },
      { key: 'mail.mode.sync', label: 'Sync mode', description: 'The mail server decides what people see.' },
      { key: 'mail.provider_delete', label: 'Deleting downloaded mail at the provider', description: '' },
    ],
  },
  {
    title: 'Accounts',
    rows: [
      { key: 'accounts.add', label: 'Adding mail and calendar accounts', description: '' },
      { key: 'accounts.remove', label: 'Removing accounts', description: 'Disconnecting a mail account, removing a calendar account, turning a linked calendar off.' },
      { key: 'accounts.reset', label: 'Deleting UniHub\'s copy of an account\'s mail', description: 'The provider keeps its mail either way.' },
      { key: 'account.delete', label: 'Deleting one\'s own UniHub account', description: '' },
    ],
  },
  {
    title: 'Bin and data',
    rows: [
      { key: 'bin.delete', label: 'Users may empty the bin or delete for good', description: 'While not allowed, people cannot delete anything from their bin, or from the Trash of a Download mail account, themselves. The automatic clean-up still runs: it keeps items at least the time below, or longer where a person keeps them longer.' },
      { key: BIN_MINIMUM_KEY, label: 'Deleted items are kept at least', description: 'Applies while the rule above is not allowed. People may keep items longer, never shorter. With Until restored, nothing in a bin is deleted on its own.' },
      { key: 'data.export', label: 'Settings › Export my data', description: 'Creating an export of one\'s own data. Exports already made can still be downloaded and deleted.' },
      { key: 'data.clear', label: 'Settings › Delete data', description: 'Deleting every contact, event, mail account or recording at once. Never allowed while the bin rule forbids deleting.' },
    ],
  },
  {
    title: 'App lock',
    description: 'Every device of a person, administrators included. The lock is a fingerprint, face or phone PIN in the Android app and a PIN kept in the browser on the web.',
    rows: [
      { key: 'app_lock.required', label: 'App lock required', description: 'What every device must lock before it can open it.' },
      { key: 'app_lock.max_background', label: 'Longest time in the background', description: 'How long UniHub may stay unlocked while people use something else.' },
      { key: 'app_lock.screenshots', label: 'Screenshots in the Android app', description: 'Also screen recording and the picture in the recent apps.' },
    ],
  },
  {
    title: AI_GROUP,
    description: 'Whether people may connect AI apps to their UniHub (over MCP), and the most such a connection may do. A person chooses less for a connection, never more. Chat is never reachable. AI access needs the Activity log on.',
    rows: [
      { key: 'ai.access', label: 'AI access', description: 'On, people connect an AI app with their password and two-factor authentication.', everyoneOnly: true },
      { key: 'ai.level', label: 'Most a connection may do', description: 'In every module; the four rows below can lower it for one module, never raise it. Read and write also lets a connection create, change, move and bin items, share calendars and task lists and give tasks to people.' },
      { key: 'ai.mail', label: 'Mail for AI', description: '' },
      { key: 'ai.contacts', label: 'Contacts for AI', description: '' },
      { key: 'ai.calendar', label: 'Calendar and ToDo for AI', description: '' },
      { key: 'ai.recordings', label: 'Recordings for AI', description: 'With their audio. Recordings can hold special-category data.' },
      { key: 'ai.outgoing', label: 'Messages the AI sends', description: 'Mail and invitations to people outside UniHub. UniHub\'s notice is the first line: "An AI assistant sent this message on behalf of" and the person\'s name.', everyoneOnly: true },
      { key: 'ai.admin', label: 'Administrator AI access', description: 'Lets administrators connect an AI app to the administration tools: people, groups, devices, security events and logs. Such a connection reaches nobody\'s mail, contacts, calendars or recordings.', everyoneOnly: true },
      { key: 'ai.connection_max_days', label: 'Longest connection', description: 'People choose up to this when they connect; then the connection ends by itself.', everyoneOnly: true },
      { key: 'ai.connections_per_person', label: 'Connections per person', description: '', everyoneOnly: true },
    ],
  },
];
// The Activity log's switch is on Admin › Logs; here it is named only in what the EU recommended settings change.
const labelOf = (key: RowKey) => GROUPS.flatMap(group => group.rows).find(row => row.key === key)?.label ?? (key === 'logs.activity' ? 'Activity log' : key);

const VALUE_LABELS: Record<string, string> = {
  allowed: 'Allowed', forbidden: 'Not allowed', user_choice: 'Their choice', download: 'Download', download_delete: 'Download and delete at the provider',
  sync: 'Sync', required: 'Required for new accounts', always: 'Always', available: 'Available',
  '30': '30 days', '90': '90 days', forever: 'Until restored',
};
const ON_OFF = { on: 'On', off: 'Off' };
const AI_LEVEL_LABELS = { read_write: 'Read and write', read: 'Read', off: 'Off' };
/** Labels a value has only under one key. */
const VALUE_LABELS_BY_KEY: Partial<Record<RowKey, Record<string, string>>> = {
  'app_lock.max_background': { none: 'No limit', '900': '15 minutes', '300': '5 minutes', '60': '1 minute', '0': 'Every time it opens' },
  'app_lock.screenshots': { allowed: 'Allowed', forbidden: 'Blocked' },
  'auth.two_factor': { optional: 'Optional', required: 'Required' },
  'auth.password_min_length': { '12': '12 characters', '14': '14 characters', '16': '16 characters', '20': '20 characters' },
  'auth.session_max_days': { none: 'No limit', '30': '30 days', '14': '14 days', '7': '7 days', '1': '1 day' },
  'notifications.detail': { full: 'Everything', sender: 'The sender only', none: 'No details' },
  'chat.presence': { on: 'Always on', off: 'Always off' },
  'chat.read_receipts': { on: 'Always on', off: 'Always off' },
  [RETENTION_KEY]: { null: 'Never' },
  'chat.attachment_max_mb': { '10': '10 MB', '25': '25 MB', '50': '50 MB', '100': '100 MB' },
  'chat.reach': { own_groups: 'People in their own groups', organisation: 'Anyone in the organisation' },
  'calendar.reach': { own_groups: 'People in their own groups', organisation: 'Anyone in the organisation' },
  'contacts.directory': { own_groups: 'Own groups', organisation: 'Whole organisation' },
  'logs.activity': ON_OFF,
  'ai.access': ON_OFF,
  'ai.admin': ON_OFF,
  'ai.level': AI_LEVEL_LABELS,
  'ai.mail': AI_LEVEL_LABELS,
  'ai.contacts': AI_LEVEL_LABELS,
  'ai.calendar': AI_LEVEL_LABELS,
  'ai.recordings': AI_LEVEL_LABELS,
  'ai.outgoing': { drafts: 'Drafts only', notice: 'Send with UniHub\'s notice', unmarked: 'No additional UniHub notice' },
  'ai.connections_per_person': { '1': '1', '2': '2', '3': '3', '5': '5', '10': '10' },
};
const NEVER_DELETES = 'Changing a rule never deletes data, except a shorter time under "Delete chat messages after", which says what it deletes before you save.';
const NONE = 'none';
const valueKey = (value: unknown) => value === null ? NONE : String(value);
const valueLabel = (value: unknown, key?: RowKey): string => Array.isArray(value) ? requiredLabel(value as AppLockArea[])
  : (key && VALUE_LABELS_BY_KEY[key]?.[String(value)]) ?? (value === null ? 'No minimum' : typeof value === 'number' ? `${value} days` : VALUE_LABELS[String(value)] ?? String(value));
const requiredLabel = (areas: readonly AppLockArea[]) => areas.includes('app') ? 'Whole app' : areas.length ? areas.map(area => AREA_LABELS[area as keyof typeof AREA_LABELS]).join(', ') : 'Not required';
/** Equal values, lists included (the app lock's required areas are a list). */
const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The minimum retention row of a server without the field: shown, greyed, with the reason. */
const BIN_MINIMUM_FALLBACK: AdminPolicy<never> = { value: 'forever' as never, source: 'default', default: 'forever' as never, values: ['30', '90', 'forever'] as never[], effect: null };
const BIN_MINIMUM_MISSING = 'This server does not offer a minimum yet: items stay in the bin until they are restored.';

/** The select for one policy: the default marked (for a group, Everyone's value), the effect of the chosen value under it. */
function PolicySelect({ id, rowKey, policy, value, onChange, disabled, group }: { id: string; rowKey?: RowKey; policy: AdminPolicy; value: unknown; onChange: (next: unknown) => void; disabled?: boolean; group: boolean }) {
  const byKey = new Map(policy.values.map(entry => [valueKey(entry), entry]));
  return (
    <Select value={valueKey(value)} onValueChange={key => onChange(byKey.get(key) ?? null)} disabled={disabled}>
      <SelectTrigger id={id} className="w-full sm:w-72"><SelectValue /></SelectTrigger>
      <SelectContent>
        {policy.values.map(entry => (
          <SelectItem key={valueKey(entry)} value={valueKey(entry)}>{valueLabel(entry, rowKey)}{sameValue(entry, policy.default) ? (group ? ' (as everyone)' : ' (default)') : ''}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

type RequiredChoice = 'none' | 'app' | 'modules';
const requiredChoiceOf = (value: readonly AppLockArea[]): RequiredChoice => value.includes('app') ? 'app' : value.length ? 'modules' : 'none';

/**
 * The required app lock: nothing, the whole app, or chosen modules with their
 * boxes under the select. The value is the list the server keeps ([] for
 * nothing, ['app'] for the whole app, otherwise module ids). `floor` is what
 * Everyone must lock already: a group adds to it and cannot take from it.
 */
function AppLockRequiredControl({ id, value, floor, onChange, disabled }: { id: string; value: readonly AppLockArea[]; floor: readonly AppLockArea[]; onChange: (next: AppLockArea[]) => void; disabled?: boolean }) {
  const [choice, setChoice] = useState<RequiredChoice | null>(null);
  const shown = choice ?? requiredChoiceOf(value);
  const least = requiredChoiceOf(floor);
  const choose = (next: RequiredChoice) => {
    setChoice(next === 'modules' ? next : null);
    if (next === 'none') onChange([]);
    else if (next === 'app') onChange(['app']);
    else if (value.includes('app')) onChange([...floor]);
  };
  const toggle = (moduleId: AppLockArea, checked: boolean) => onChange(LOCKABLE_MODULES.filter(area => floor.includes(area) || (area === moduleId ? checked : value.includes(area))));
  return (
    <div className="w-full space-y-2">
      <Select value={shown} onValueChange={key => choose(key as RequiredChoice)} disabled={disabled || least === 'app'}>
        <SelectTrigger id={id} className="w-full sm:w-72"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="none" disabled={least !== 'none'}>Not required (default)</SelectItem>
          <SelectItem value="app">Whole app</SelectItem>
          <SelectItem value="modules">Chosen modules</SelectItem>
        </SelectContent>
      </Select>
      {shown === 'modules' && (
        <ul aria-label="Required modules" className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
          {LOCKABLE_MODULES.map(moduleId => (
            <li key={moduleId} className="flex items-center gap-3 py-1.5 touch:py-3">
              <Checkbox id={`${id}-${moduleId}`} checked={value.includes(moduleId) || floor.includes(moduleId)} disabled={disabled || floor.includes(moduleId)} onCheckedChange={checked => toggle(moduleId, checked === true)} />
              <label htmlFor={`${id}-${moduleId}`} className="text-sm">{AREA_LABELS[moduleId as keyof typeof AREA_LABELS]}</label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Before two-factor authentication becomes required: who it reaches that has
 * none yet. Only those new to the rule get 7 days; a rule of another scope
 * already started the others, who are still in their 7 days or past them.
 */
function TwoFactorPreview({ without, inGrace }: { without: number; inGrace: readonly PolicyPreviewPerson[] }) {
  const now = Date.now();
  const ended = inGrace.filter(person => new Date(person.grace_ends_at).getTime() <= now);
  const counting = inGrace.filter(person => !ended.includes(person));
  const fresh = without - inGrace.length;
  return (
    <div className="rounded-field bg-muted px-3 py-2 text-sm" data-testid="two-factor-preview">
      <p className="font-medium">
        {without === 0 ? 'Everyone this covers has two-factor authentication.'
          : `${without} ${without === 1 ? 'person' : 'people'} this covers ${without === 1 ? 'has' : 'have'} no two-factor authentication.`}
      </p>
      {fresh > 0 && (
        <p className="mt-1 text-muted-foreground">
          {fresh === without ? 'They get' : `${fresh} of them ${fresh === 1 ? 'gets' : 'get'}`} 7 days from now to set it up, with a reminder at every start. After that they can only set it up or sign out.
        </p>
      )}
      {counting.length > 0 && (
        <ul aria-label="Already in their 7 days" className="mt-2 space-y-0.5 text-muted-foreground">
          {counting.map(person => <li key={person.id}>{personName(person)}: until {formatDay(person.grace_ends_at)}, from an earlier rule</li>)}
        </ul>
      )}
      {ended.length > 0 && (
        <ul aria-label="Their 7 days have ended" className="mt-2 space-y-0.5 text-muted-foreground">
          {ended.map(person => <li key={person.id}>{personName(person)}: must set it up at their next start</li>)}
        </ul>
      )}
    </div>
  );
}

export function PolicyEditor({ scope, groupName }: { scope?: PolicyScope; groupName?: string }) {
  const { toast } = useToast();
  const client = useQueryClient();
  const [draft, setDraft] = useState<Partial<Record<RowKey, unknown>>>({});
  const [confirming, setConfirming] = useState(false);
  // A shorter chat retention saved in this visit, with the value before it: what Undo sets back.
  const [shortened, setShortened] = useState<{ earlier: unknown; days: number; at: number } | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [typed, setTyped] = useState('');
  // Asked for with the save that turns AI access on, and with the one that takes UniHub's notice off AI's messages.
  const [aiOrigin, setAiOrigin] = useState<string | null>(null);
  const [justified, setJustified] = useState(false);
  const query = useAdminPolicies(scope);
  // The reset row says so while UniHub has no mail server to send the links from.
  const serverMail = useQuery(serverMailQueryOptions).data;
  const group = !!scope;
  const requiresTwoFactor = draft['auth.two_factor'] === 'required';
  // Whom a newly required two-factor rule reaches, as the server counts it, asked when the save dialog opens.
  const preview = useTwoFactorPreview(scope, confirming && requiresTwoFactor);

  // The server's keys, plus the bin's minimum from its own field (greyed out where the server lacks it).
  const policies = query.data?.policies as Partial<Record<PolicyKey, AdminPolicy>> | undefined;
  const binMinimum = query.data?.bin_min_retention;
  const policyOf = (key: RowKey): AdminPolicy | undefined => key === BIN_MINIMUM_KEY
    ? (binMinimum ? binMinimum as unknown as AdminPolicy : BIN_MINIMUM_FALLBACK)
    : policies?.[key as PolicyKey];
  const changed = Object.keys(draft) as RowKey[];
  const current = (key: RowKey): unknown => (key in draft ? draft[key] : policyOf(key)?.value);
  const retention = policyOf(RETENTION_KEY);
  // A time shorter than the one in force deletes messages: its save shows the server's count and asks for a typed word.
  const shorter = shorterRetention(draft[RETENTION_KEY], retention?.value) ? draft[RETENTION_KEY] : undefined;
  const deletes = useRetentionPreview(scope, shorter, confirming && shorter !== undefined);
  const waits = useRetentionPreview(undefined, undefined, !!retention);
  const closeSave = () => { setConfirming(false); setTyped(''); setJustified(false); };
  const ai = !!policies?.['ai.access'];
  // The addresses to choose from are the server's own, the ones server mail's links are chosen from.
  const origins = serverMail?.origins ?? [];
  const turnsAiOn = draft['ai.access'] === 'on';
  const chosenOrigin = aiOrigin ?? (origins.length === 1 ? origins[0] : null);
  const unmarks = draft['ai.outgoing'] === 'unmarked';
  const mcpAddress = useQuery({ queryKey: mcpAddressQueryKey, queryFn: ({ signal }) => fetchMcpAddress(signal), enabled: !group && policies?.['ai.access']?.value === 'on' }).data;
  const logs = useQuery({ queryKey: logsQueryKeys.summary, queryFn: ({ signal }) => fetchLogsSummary(signal), enabled: !group && ai }).data;
  const change = (key: RowKey, value: unknown) => setDraft(previous => {
    const next = { ...previous };
    if (sameValue(value, policyOf(key)?.value)) delete next[key]; else next[key] = value;
    return next;
  });

  // The password is a variable of the request: useSecretMutation drops it as soon as the server answers.
  const save = useSecretMutation({
    mutationFn: ({ password, set }: { password: string; set: Partial<Record<RowKey, unknown>>; undo?: boolean; shortens?: typeof shortened; applied?: { keepDays?: number; done: () => void } }) => {
      // For a group, a row set back to Everyone's value gives the group's own rule up (`clear`); the rest are its values.
      const keys = Object.keys(set) as RowKey[];
      const cleared = group ? keys.filter(key => sameValue(set[key], policyOf(key)?.default)) : [];
      const { [BIN_MINIMUM_KEY]: binValue, ...values } = Object.fromEntries(keys.filter(key => !cleared.includes(key)).map(key => [key, set[key]])) as Partial<Record<RowKey, unknown>>;
      return saveAdminPolicies(values as Partial<PolicyValues>, password, binValue as BinMinimum | undefined, scope, cleared as PolicyKey[], {
        ...(set['ai.access'] === 'on' && chosenOrigin ? { ai_origin: chosenOrigin } : {}), ...(set['ai.outgoing'] === 'unmarked' && justified ? { ai_unmarked_justified: true as const } : {}),
      });
    },
    onSuccess: (answer, { set, undo, shortens, applied }) => {
      client.setQueryData(adminPoliciesQueryKeyFor(scope), answer);
      if ('ai.access' in set) void client.invalidateQueries({ queryKey: mcpAddressQueryKey });
      if ('logs.activity' in set) void client.invalidateQueries({ queryKey: logsQueryKeys.summary, exact: true });
      // The administrator set these rules and has seen them: no notice for them. Then what shows them follows: their own
      // greyed controls, people and groups, and the other scopes' pages (this scope's answer is already in place).
      const own = JSON.stringify(adminPoliciesQueryKeyFor(scope));
      void acknowledgePolicies(answer.revision).catch(() => undefined).finally(() => {
        void client.invalidateQueries({ queryKey: policiesQueryKey });
        void client.invalidateQueries({ queryKey: adminUsersQueryKey });
        void client.invalidateQueries({ queryKey: adminGroupsQueryKey });
        void client.invalidateQueries({ queryKey: adminPoliciesQueryKey, predicate: query => JSON.stringify(query.queryKey) !== own });
      });
      if (undo) {
        setUndoing(false);
        setShortened(null);
        return toast({ title: 'Undone', description: 'Nothing was deleted.' });
      }
      if (applied) {
        // The rows it set are as recommended now; other unsaved changes stay.
        setDraft(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => !(key in set))));
        applied.done();
        const said = () => toast({ title: 'EU recommended settings applied', description: 'Every value can still be changed here.' });
        if (!applied.keepDays) return said();
        // How long Activity entries are kept is a log setting of its own.
        return void saveLogSettings({ activity_retention_days: applied.keepDays as ActivityRetentionDays })
          .then(said, (error: Error) => toast({ title: 'Applied, except how long Activity entries are kept', description: error.message, variant: 'destructive' }))
          .finally(() => client.invalidateQueries({ queryKey: logsQueryKeys.summary, exact: true }));
      }
      setDraft({});
      closeSave();
      if (RETENTION_KEY in set) setShortened(shortens ?? null);
      toast({ title: 'Policies saved', description: shortens
        ? `Chat messages older than ${shortens.days} days are deleted from about ${formatDayTime(new Date(shortens.at + 24 * 60 * 60 * 1000).toISOString())}. Until then you can undo it here.`
        : 'Nothing was deleted; the rules apply from now on.' });
    },
    onError: (error: Error) => toast({ title: 'Could not save the policies', description: error.message, variant: 'destructive' }),
  });

  /** What greys a row out, if anything: the bin's minimum while deleting is allowed, or on a server without it. */
  const lockOf = (row: Row): string | undefined => {
    if (row.key !== BIN_MINIMUM_KEY) return undefined;
    if (!binMinimum) return BIN_MINIMUM_MISSING;
    // The draft decides as soon as the bin rule is changed here; the server's `applies` otherwise.
    const applies = 'bin.delete' in draft ? draft['bin.delete'] === 'forbidden' : binMinimum.applies;
    if (!applies) return 'Applies once "Users may empty the bin or delete for good" is not allowed.';
    return undefined;
  };

  if (query.isLoading) return <LoadingState label="Loading policies…" />;
  if (query.error || !policies) return <ErrorState title="Could not load the policies" error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />;

  return (
    <>
      <p className="mb-8 max-w-prose text-sm text-muted-foreground">
        {group
          ? <>Rules for the members of {groupName ?? 'this group'}, on top of the rules for everyone. A group can only make a rule stricter; for a person in several groups the strictest applies. {NEVER_DELETES}</>
          : <>Rules for everyone on this server. A rule greys out the control it concerns, with its reason, and the server refuses the action.
            {' '}{NEVER_DELETES} Administrators can always manage a person's accounts, exports and bin for them under People.</>}
      </p>
      {GROUPS.map(section => ({ ...section, rows: section.rows.filter(row => policyOf(row.key) && !(group && row.everyoneOnly)) })).filter(section => section.rows.length > 0).map(section => (
        <Fragment key={section.title}>
        <SettingsSection title={section.title} description={section.description}>
          {section.rows.map(row => {
            const policy = policyOf(row.key);
            if (!policy) return null;
            const value = current(row.key);
            const id = `policy-${row.key.replace(/\./g, '-')}`;
            const pending = row.key in draft;
            const lock = lockOf(row);
            const stricter = (policy.groups ?? []).filter(entry => !sameValue(entry.value, policy.value));
            // What the row says under its name: what the rule is, what the chosen value does, and how it stands beside the other scope.
            const lines = [
              [row.description, policy.effect && !sameValue(value, policy.default) ? policy.effect : null].filter(Boolean).join(' '),
              group ? `Everyone: ${valueLabel(policy.default, row.key)}.` : '',
              stricter.length ? `Stricter in ${stricter.map(entry => `${entry.name} (${valueLabel(entry.value, row.key)})`).join(', ')}.` : '',
            ].filter(Boolean);
            return (
              <Fragment key={row.key}>
              <SettingsRow label={<>{row.label}{pending && <span className="font-normal text-accent"> · changed</span>}</>} htmlFor={id} lock={lock}
                stack={row.key === 'app_lock.required'}
                description={lines.length || policy.conflict ? <>
                  {lines.map(line => <span key={line} className="block">{line}</span>)}
                  {policy.conflict && <span className="block text-warning">Some people are in groups that disagree here. For them, this value applies.</span>}
                  {row.key === 'auth.password_reset_email' && serverMail && !serverMail.settings && (
                    <span className="block text-warning">Needs server mail: <Link to="/admin/server-mail" className={cn(ROW_LINK, 'underline underline-offset-2')}>Server settings › Server mail</Link>.</span>
                  )}
                  {row.key === RETENTION_KEY && <RetentionPending pending={waits.data} saved={shortened} onUndo={() => setUndoing(true)} onApplied={() => setShortened(null)} />}
                  {row.key === 'ai.access' && value === 'on' && policies['logs.activity']?.value === 'off' && (
                    <span className="block text-warning">The Activity log is off. Turn it on under <Link to="/admin/logs" className={cn(ROW_LINK, 'underline underline-offset-2')}>Admin › Logs</Link>.</span>
                  )}
                  {row.key === 'ai.access' && !pending && mcpAddress && <span className="block [overflow-wrap:anywhere]">AI apps reach UniHub at <span className="font-mono text-xs">{mcpAddress}</span>.</span>}
                  {row.key === 'ai.outgoing' && value === 'unmarked' && <span className="block text-warning">AI disclosure may be legally required. Enable only if human sending, equivalent disclosure or a documented exception is assured.</span>}
                </> : undefined}>
                {row.key === 'app_lock.required'
                  ? <AppLockRequiredControl id={id} value={Array.isArray(value) ? value as AppLockArea[] : []} floor={group && Array.isArray(policy.default) ? policy.default as AppLockArea[] : []} onChange={next => change(row.key, next)} disabled={!!lock} />
                  : <PolicySelect id={id} rowKey={row.key} policy={policy} value={value} onChange={next => change(row.key, next)} disabled={!!lock} group={group} />}
              </SettingsRow>
              {row.key === 'ai.access' && turnsAiOn && <AiTurnOn origins={origins} origin={chosenOrigin} onOrigin={setAiOrigin} />}
              </Fragment>
            );
          })}
        </SettingsSection>
        {section.title === AI_GROUP && !group && (
          <EuRecommended policies={policies} retention={logs?.settings.activity_retention_days} label={labelOf} value={valueLabel} pending={save.isPending}
            onApply={(password, set: EuSet, keepDays, done) => save.mutate({ password, set, applied: { keepDays, done } })} />
        )}
        </Fragment>
      ))}
      {changed.length > 0 && (
        // The page already ends above the phone's bottom bar, 4 px short of it: the strip covers that gap as well.
        <div className="sticky -mx-4 bg-background px-4 pb-2 max-md:-bottom-1 md:bottom-0 md:-mx-6 md:px-6" role="region" aria-label="Unsaved changes">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-popover px-4 py-3 shadow-lg">
            <p className="text-sm">{changed.length === 1 ? '1 rule changed' : `${changed.length} rules changed`}</p>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setDraft({})} disabled={save.isPending}>Discard</Button>
              <Button onClick={() => setConfirming(true)} disabled={save.isPending}>Save changes…</Button>
            </div>
          </div>
        </div>
      )}
      <SettingsBlock>
        <p className="text-xs text-muted-foreground">Saved changes are recorded in the activity log with your name.</p>
      </SettingsBlock>
      <PasswordConfirmDialog open={confirming} onClose={closeSave} title={group ? `Save the changed rules of ${groupName ?? 'this group'}?` : 'Save the changed rules?'}
        description={`${changed.map(labelOf).join(', ')}. ${shorter === undefined ? 'Nothing is deleted; the' : 'The'} rules apply from now on, and the people they change for are told at their next start.`}
        className="max-h-[90dvh] overflow-y-auto" actionLabel="Save changes" destructive={shorter !== undefined} pending={save.isPending}
        confirmDisabled={(shorter !== undefined && (!deletes.isSuccess || !retentionWordTyped(typed))) || (turnsAiOn && !chosenOrigin) || (unmarks && !justified)}
        onConfirm={password => save.mutate({ password, set: draft, shortens: shorter === undefined ? null : { earlier: retention?.value, days: shorter, at: Date.now() } })}>
        {shorter !== undefined && <RetentionWarning days={shorter} preview={deletes} typed={typed} onTyped={setTyped} />}
        {turnsAiOn && <p className="rounded-field bg-muted px-3 py-2 text-sm [overflow-wrap:anywhere]">{chosenOrigin ? `AI apps will reach UniHub at ${chosenOrigin}/api/mcp.` : 'Choose the address AI apps reach UniHub at, under AI access, before you save.'}</p>}
        {unmarks && <UnmarkedJustification checked={justified} onChange={setJustified} />}
        {requiresTwoFactor && preview.data && <TwoFactorPreview without={preview.data.without} inGrace={preview.data.in_grace} />}
      </PasswordConfirmDialog>
      <PasswordConfirmDialog open={undoing} onClose={() => setUndoing(false)} title="Undo the shorter time?"
        description={'"Delete chat messages after" goes back to what it was before you saved. Nothing was deleted yet.'}
        actionLabel="Undo" pending={save.isPending} onConfirm={password => save.mutate({ password, set: { [RETENTION_KEY]: shortened?.earlier }, undo: true })} />
    </>
  );
}
