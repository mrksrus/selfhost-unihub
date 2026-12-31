import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSecretMutation } from '@/hooks/use-secret-mutation';
import { useAdminPolicies, useRetentionPreview, useTwoFactorPreview } from '@/hooks/use-organisation';
import { useToast } from '@/hooks/use-toast';
import { adminGroupsQueryKey, adminPoliciesQueryKey, adminPoliciesQueryKeyFor, adminUsersQueryKey, retentionWordTyped, saveAdminPolicies, shorterRetention, type AdminPolicy, type BinMinimum, type PolicyPreviewPerson, type PolicyScope } from '@/lib/admin-api';
import { acknowledgePolicies, policiesQueryKey, type PolicyKey, type PolicyValues } from '@/lib/policies-api';
import { fetchMcpAddress, mcpAddressQueryKey } from '@/lib/ai-access-api';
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
import { t, tc, tn } from '@/i18n';
import { rich } from '@/i18n/rich';
import { AiOutgoingChoice, AiTurnOn } from '@/components/organisation/AiAccessPolicies';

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
type RowKey = PolicyKey | typeof BIN_MINIMUM_KEY;
/** `everyoneOnly`: a rule of the installation, which a group's page does not list. */
type Row = { key: RowKey; label: string; description: string; everyoneOnly?: true };

const GROUPS: { title: string; description?: string; rows: Row[] }[] = [
  {
    title: t('Sign-in'),
    rows: [
      { key: 'auth.two_factor', label: t('Two-factor authentication'), description: t('Applies to administrators too. A person without it is reminded at every start.') },
      { key: 'auth.password_min_length', label: t('Shortest password'), description: '' },
      { key: 'auth.password_reset_email', label: t('Resetting a forgotten password by email'), description: t('People ask with “Forgot password?” on the sign-in page and get a link at their sign-in address.') },
      { key: 'auth.session_max_days', label: t('Longest time signed in'), description: t('Counted from the sign-in, also while in use. Three weeks without use always end a sign-in.') },
    ],
  },
  {
    title: t('Modules and pages'),
    description: t('A module that is not allowed is off for people and leaves their navigation. Its data stays, and backups include it.'),
    rows: [
      { key: 'modules.mail', label: t('Mail'), description: '' },
      { key: 'modules.calendar', label: t('Calendar and ToDo'), description: '' },
      { key: 'modules.contacts', label: t('Contacts'), description: '' },
      { key: 'modules.recordings', label: t('Recordings and Music'), description: '' },
      { key: 'modules.chat', label: t('Chat'), description: '' },
      { key: 'pages.music', label: t('Music page'), description: t('The page alone, without turning Recordings off.') },
    ],
  },
  {
    title: t('Notifications'),
    rows: [
      { key: 'notifications.detail', label: t('Notifications show at most'), description: t('People may show less, never more. A reminder has no sender: it keeps its content unless nothing may show. A chat notification never shows a message\'s text: the server cannot read it.') },
    ],
  },
  {
    title: t('Chat'),
    description: t('What people may switch themselves under Settings › Chat, how long messages are kept, how large a file may be, whom members may add and whether people may call each other. Messages are always encrypted between the people of a chat; no rule changes that.'),
    rows: [
      { key: 'chat.presence', label: t('Presence'), description: t('Whether people who chat with each other see that the other has UniHub open.') },
      { key: 'chat.read_receipts', label: t('Read receipts'), description: t('Whether the sender sees that a message was read.') },
      { key: RETENTION_KEY, label: t('Delete chat messages after'), description: t('Their files too, for everyone in the chat. A chat follows the shortest time among its members.') },
      { key: 'chat.attachment_max_mb', label: t('Largest file in a chat'), description: t('Each file or voice message a person sends.') },
      { key: 'chat.reach', label: t('Who members may add to a group chat'), description: t('Administrators add anyone. A chat between two people is open to everyone either way.') },
      { key: 'chat.calls', label: t('Calls'), description: t('Voice calls between two people, from a chat or from Contacts.') },
    ],
  },
  {
    title: t('Calendar and ToDo'),
    rows: [
      { key: 'calendar.reach', label: t('Who members may share calendars and task lists with'), description: t('Tasks can be given to anyone who sees the list. Administrators share with anyone; members always share with their own groups.') },
    ],
  },
  {
    title: t('Contacts'),
    rows: [
      { key: 'contacts.directory', label: t('Company directory shows'), description: t('Whom a person sees under Contacts, Company, in the search, as a suggested recipient and in the phone\'s contacts. Administrators see everyone; a person in no group sees only themselves.') },
    ],
  },
  {
    title: t('Phone and offline'),
    rows: [
      { key: 'contacts.phone_sync', label: t('Contacts on the phone'), description: t('The Android and iPhone apps\' copy of UniHub contacts in the phone\'s own contacts.') },
      { key: 'offline.copies', label: t('Offline reading'), description: t('Mail, contacts and events kept on a device to read without a connection. A device that never comes back online keeps its copy.') },
    ],
  },
  {
    title: t('Mail accounts'),
    description: t('Existing accounts keep their mode; a rule applies when an account is added or changed.'),
    rows: [
      { key: 'mail.mode.new_accounts', label: t('New accounts use'), description: t('Preselected and locked in the account dialog when set.') },
      { key: 'mail.mode.download', label: t('Download mode'), description: t('UniHub keeps a copy and leaves the emails on the mail server as they are.') },
      { key: 'mail.mode.sync', label: t('Sync mode'), description: t('The mail server decides what people see.') },
      { key: 'mail.provider_delete', label: t('Deleting downloaded mail at the provider'), description: '' },
    ],
  },
  {
    title: t('Accounts'),
    rows: [
      { key: 'accounts.add', label: t('Adding mail and calendar accounts'), description: '' },
      { key: 'accounts.remove', label: t('Removing accounts'), description: t('Disconnecting a mail account, removing a calendar account, turning a linked calendar off.') },
      { key: 'accounts.reset', label: t('Deleting UniHub\'s copy of an account\'s mail'), description: t('The provider keeps its mail either way.') },
      { key: 'account.delete', label: t('Deleting one\'s own UniHub account'), description: '' },
    ],
  },
  {
    title: t('Bin and data'),
    rows: [
      { key: 'bin.delete', label: t('Users may empty the bin or delete for good'), description: t('While not allowed, people cannot delete anything from their bin, or from the Trash of a Download mail account, themselves. The automatic clean-up still runs: it keeps items at least the time below, or longer where a person keeps them longer.') },
      { key: BIN_MINIMUM_KEY, label: t('Deleted items are kept at least'), description: t('Applies while the rule above is not allowed. People may keep items longer, never shorter. With Until restored, nothing in a bin is deleted on its own.') },
      { key: 'data.export', label: t('Settings › Export my data'), description: t('Creating an export of one\'s own data. Exports already made can still be downloaded and deleted.') },
      { key: 'data.clear', label: t('Settings › Delete data'), description: t('Deleting every contact, event, mail account or recording at once. Never allowed while the bin rule forbids deleting.') },
    ],
  },
  {
    title: t('App lock'),
    description: t('Every device of a person, administrators included. The lock is the phone\'s own unlock in the Android and iPhone apps and a PIN kept in the browser on the web.'),
    rows: [
      { key: 'app_lock.required', label: t('App lock required'), description: t('What every device must lock before it can open it.') },
      { key: 'app_lock.max_background', label: t('Longest time in the background'), description: t('How long UniHub may stay unlocked while people use something else.') },
      { key: 'app_lock.screenshots', label: t('Screenshots in the apps'), description: t('Also screen recording and the picture in the recent apps.') },
    ],
  },
  {
    title: t('AI access'),
    description: t('Whether people may connect AI apps to their UniHub (over MCP), and the most such a connection may do. A person chooses less for a connection, never more. Chat is never reachable. AI access needs the Activity log on.'),
    rows: [
      { key: 'ai.access', label: t('AI access'), description: t('On, people connect an AI app with their password and two-factor authentication.'), everyoneOnly: true },
      { key: 'ai.level', label: t('Most a connection may do'), description: t('In every module; the four rows below can lower it for one module, never raise it. Read and write also lets a connection create, change, move and bin items, share calendars and task lists and give tasks to people.') },
      { key: 'ai.mail', label: t('Mail for AI'), description: '' },
      { key: 'ai.contacts', label: t('Contacts for AI'), description: '' },
      { key: 'ai.calendar', label: t('Calendar and ToDo for AI'), description: '' },
      { key: 'ai.recordings', label: t('Recordings for AI'), description: t('This includes audio. People may discuss private matters such as their health.') },
      { key: 'ai.outgoing', label: t('May AI assistants send mail and invitations?'), description: t('This rule covers all email and invitations to guests outside UniHub. Assistants still need write access. When you check and send a draft in UniHub, you are the sender. UniHub adds no notice, even if AI wrote it. If you ask the assistant to send it, the rule below applies.'), everyoneOnly: true },
      { key: 'ai.admin', label: t('Administrator AI access'), description: t('Lets administrators connect an AI app to the administration tools: people, groups, devices, security events and logs. Such a connection reaches nobody\'s mail, contacts, calendars or recordings.'), everyoneOnly: true },
      { key: 'ai.connection_max_days', label: t('Longest connection'), description: t('People choose up to this when they connect; then the connection ends by itself.'), everyoneOnly: true },
      { key: 'ai.connections_per_person', label: t('Connections per person'), description: '', everyoneOnly: true },
    ],
  },
];
// A rule set on another page (Security › Logs), which the security log names all the same.
const ELSEWHERE: Partial<Record<RowKey, string>> = { 'logs.activity': t('Activity log') };
const labelOf = (key: RowKey) => GROUPS.flatMap(group => group.rows).find(row => row.key === key)?.label ?? ELSEWHERE[key] ?? key;

const days = (count: number) => tn('{count} day', '{count} days', count);
const minutes = (count: number) => tn('{count} minute', '{count} minutes', count);
const characters = (count: number) => t('{count} characters', { count });
const megabytes = (size: number) => t('{size} MB', { size });
// A long value takes a second line instead of being cut ("People in their own groups (default)" in German).
const VALUE_FIELD = 'h-auto min-h-10 w-full py-2 text-left touch:h-auto touch:min-h-11 sm:w-72 [&>span]:line-clamp-2';
const VALUE_LABELS: Record<string, string> = {
  allowed: t('Allowed'), forbidden: t('Not allowed'), user_choice: t('Their choice'), download: t('Download'), download_delete: t('Download and delete at the provider'),
  sync: t('Sync'), required: t('Required for new accounts'), always: t('Always'), available: t('Available'),
  '30': days(30), '90': days(90), forever: t('Until restored'),
};
const ON_OFF = { on: t('On'), off: t('Off') };
const AI_LEVEL_LABELS = { read_write: t('Read and write'), read: tc('level', 'Read'), off: t('Off') };
/** Labels a value has only under one key. */
const VALUE_LABELS_BY_KEY: Partial<Record<RowKey, Record<string, string>>> = {
  'app_lock.max_background': { none: t('No limit'), '900': minutes(15), '300': minutes(5), '60': minutes(1), '0': t('Every time it opens') },
  'app_lock.screenshots': { allowed: t('Allowed'), forbidden: t('Blocked') },
  'auth.two_factor': { optional: t('Optional'), required: t('Required') },
  'auth.password_min_length': { '12': characters(12), '14': characters(14), '16': characters(16), '20': characters(20) },
  'auth.session_max_days': { none: t('No limit'), '30': days(30), '14': days(14), '7': days(7), '1': days(1) },
  'notifications.detail': { full: t('Everything'), sender: t('The sender only'), none: t('No details') },
  'chat.presence': { on: t('Always on'), off: t('Always off') },
  'chat.read_receipts': { on: t('Always on'), off: t('Always off') },
  [RETENTION_KEY]: { null: t('Never') },
  'chat.attachment_max_mb': { '10': megabytes(10), '25': megabytes(25), '50': megabytes(50), '100': megabytes(100) },
  'chat.reach': { own_groups: t('People in their own groups'), organisation: t('Anyone in the organisation') },
  'calendar.reach': { own_groups: t('People in their own groups'), organisation: t('Anyone in the organisation') },
  'contacts.directory': { own_groups: t('Own groups'), organisation: t('Whole organisation') },
  'logs.activity': ON_OFF,
  'ai.access': ON_OFF,
  'ai.admin': ON_OFF,
  'ai.level': AI_LEVEL_LABELS,
  'ai.mail': AI_LEVEL_LABELS,
  'ai.contacts': AI_LEVEL_LABELS,
  'ai.calendar': AI_LEVEL_LABELS,
  'ai.recordings': AI_LEVEL_LABELS,
  'ai.connections_per_person': { '1': '1', '2': '2', '3': '3', '5': '5', '10': '10' },
  // The three answers as the rule's own row words them, for the security log.
  'ai.outgoing': { drafts: t('Let assistants save drafts but not send.'), notice: t('Let assistants send with UniHub\'s notice.'), unmarked: t('Let assistants send without UniHub adding a notice.') },
};
const NONE = 'none';
const valueKey = (value: unknown) => value === null ? NONE : String(value);
const valueLabel = (value: unknown, key?: RowKey): string => Array.isArray(value) ? requiredLabel(value as AppLockArea[])
  : (key && VALUE_LABELS_BY_KEY[key]?.[String(value)]) ?? (value === null ? t('No minimum') : typeof value === 'number' ? days(value) : VALUE_LABELS[String(value)] ?? String(value));
const requiredLabel = (areas: readonly AppLockArea[]) => areas.includes('app') ? t('Whole app') : areas.length ? areas.map(area => AREA_LABELS[area as keyof typeof AREA_LABELS]).join(', ') : t('Not required');
/** A rule and a value of it as this page names them, for the security log; what the page does not know stays as stored. */
export const policyWords = (key: string, value: unknown) => ({
  key: labelOf(key as RowKey),
  // The log keeps the app lock's areas, a list, as its items joined by commas.
  value: valueLabel(key === 'app_lock.required' && typeof value === 'string' ? value.split(',') : value, key as RowKey),
});
/** Equal values, lists included (the app lock's required areas are a list). */
const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The minimum retention row of a server without the field: shown, greyed, with the reason. */
const BIN_MINIMUM_FALLBACK: AdminPolicy<never> = { value: 'forever' as never, source: 'default', default: 'forever' as never, values: ['30', '90', 'forever'] as never[], effect: null };
const BIN_MINIMUM_MISSING = t('This server does not offer a minimum yet: items stay in the bin until they are restored.');

/** The select for one policy: the default marked (for a group, Everyone's value), the effect of the chosen value under it. */
function PolicySelect({ id, rowKey, policy, value, onChange, disabled, group }: { id: string; rowKey?: RowKey; policy: AdminPolicy; value: unknown; onChange: (next: unknown) => void; disabled?: boolean; group: boolean }) {
  const byKey = new Map(policy.values.map(entry => [valueKey(entry), entry]));
  return (
    <Select value={valueKey(value)} onValueChange={key => onChange(byKey.get(key) ?? null)} disabled={disabled}>
      <SelectTrigger id={id} className={VALUE_FIELD}><SelectValue /></SelectTrigger>
      <SelectContent>
        {policy.values.map(entry => (
          <SelectItem key={valueKey(entry)} value={valueKey(entry)}>{!sameValue(entry, policy.default) ? valueLabel(entry, rowKey) : group ? t('{label} (as everyone)', { label: valueLabel(entry, rowKey) }) : t('{label} (default)', { label: valueLabel(entry, rowKey) })}</SelectItem>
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
        <SelectTrigger id={id} className={VALUE_FIELD}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="none" disabled={least !== 'none'}>{t('Not required (default)')}</SelectItem>
          <SelectItem value="app">{t('Whole app')}</SelectItem>
          <SelectItem value="modules">{t('Chosen modules')}</SelectItem>
        </SelectContent>
      </Select>
      {shown === 'modules' && (
        <ul aria-label={t('Required modules')} className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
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
        {without === 0 ? t('Everyone this covers has two-factor authentication.')
          : tn('{count} person this covers has no two-factor authentication.', '{count} people this covers have no two-factor authentication.', without)}
      </p>
      {fresh > 0 && (
        <p className="mt-1 text-muted-foreground">
          {fresh === without ? t('They get 7 days from now to set it up, with a reminder at every start. After that they can only set it up or sign out.')
            : tn('{count} of them gets 7 days from now to set it up, with a reminder at every start. After that they can only set it up or sign out.', '{count} of them get 7 days from now to set it up, with a reminder at every start. After that they can only set it up or sign out.', fresh)}
        </p>
      )}
      {counting.length > 0 && (
        <ul aria-label={t('Already in their 7 days')} className="mt-2 space-y-0.5 text-muted-foreground">
          {counting.map(person => <li key={person.id}>{t('{name}: until {day}, from an earlier rule', { name: personName(person), day: formatDay(person.grace_ends_at) })}</li>)}
        </ul>
      )}
      {ended.length > 0 && (
        <ul aria-label={t('Their 7 days have ended')} className="mt-2 space-y-0.5 text-muted-foreground">
          {ended.map(person => <li key={person.id}>{t('{name}: must set it up at their next start', { name: personName(person) })}</li>)}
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
  // Asked for with the save that turns AI access on.
  const [aiOrigin, setAiOrigin] = useState<string | null>(null);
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
  const closeSave = () => { setConfirming(false); setTyped(''); };
  // The addresses to choose from are the server's own, the ones server mail's links are chosen from.
  const origins = serverMail?.origins ?? [];
  const turnsAiOn = draft['ai.access'] === 'on';
  const chosenOrigin = aiOrigin ?? (origins.length === 1 ? origins[0] : null);
  // That rule's name is a question: the save dialog then lists the changed rules instead of joining their names into a sentence.
  const listsRules = 'ai.outgoing' in draft;
  // A changed rule with its new value: a rule's name alone can be the start of a phrase ("Delete chat messages after").
  const changedRule = (key: RowKey) => t('{rule}: {value}', { rule: labelOf(key), value: valueLabel(draft[key], key) });
  const mcpAddress = useQuery({ queryKey: mcpAddressQueryKey, queryFn: ({ signal }) => fetchMcpAddress(signal), enabled: !group && policies?.['ai.access']?.value === 'on' }).data;
  const change = (key: RowKey, value: unknown) => setDraft(previous => {
    const next = { ...previous };
    if (sameValue(value, policyOf(key)?.value)) delete next[key]; else next[key] = value;
    return next;
  });

  // The password is a variable of the request: useSecretMutation drops it as soon as the server answers.
  const save = useSecretMutation({
    mutationFn: ({ password, set }: { password: string; set: Partial<Record<RowKey, unknown>>; undo?: boolean; shortens?: typeof shortened }) => {
      // For a group, a row set back to Everyone's value gives the group's own rule up (`clear`); the rest are its values.
      const keys = Object.keys(set) as RowKey[];
      const cleared = group ? keys.filter(key => sameValue(set[key], policyOf(key)?.default)) : [];
      const { [BIN_MINIMUM_KEY]: binValue, ...values } = Object.fromEntries(keys.filter(key => !cleared.includes(key)).map(key => [key, set[key]])) as Partial<Record<RowKey, unknown>>;
      return saveAdminPolicies(values as Partial<PolicyValues>, password, binValue as BinMinimum | undefined, scope, cleared as PolicyKey[], {
        ...(set['ai.access'] === 'on' && chosenOrigin ? { ai_origin: chosenOrigin } : {}),
      });
    },
    onSuccess: (answer, { set, undo, shortens }) => {
      client.setQueryData(adminPoliciesQueryKeyFor(scope), answer);
      if ('ai.access' in set) void client.invalidateQueries({ queryKey: mcpAddressQueryKey });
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
        return toast({ title: t('Undone'), description: t('Nothing was deleted.') });
      }
      setDraft({});
      closeSave();
      if (RETENTION_KEY in set) setShortened(shortens ?? null);
      toast({ title: t('Policies saved'), description: shortens
        ? t('Chat messages older than {days} days are deleted from about {when}. Until then you can undo it here.', { days: shortens.days, when: formatDayTime(new Date(shortens.at + 24 * 60 * 60 * 1000).toISOString()) })
        : t('Nothing was deleted; the rules apply from now on.') });
    },
    onError: (error: Error) => toast({ title: t('Could not save the policies'), description: error.message, variant: 'destructive' }),
  });

  /** What greys a row out, if anything: the bin's minimum while deleting is allowed, or on a server without it. */
  const lockOf = (row: Row): string | undefined => {
    if (row.key !== BIN_MINIMUM_KEY) return undefined;
    if (!binMinimum) return BIN_MINIMUM_MISSING;
    // The draft decides as soon as the bin rule is changed here; the server's `applies` otherwise.
    const applies = 'bin.delete' in draft ? draft['bin.delete'] === 'forbidden' : binMinimum.applies;
    if (!applies) return t('Applies once "Users may empty the bin or delete for good" is not allowed.');
    return undefined;
  };

  if (query.isLoading) return <LoadingState label={t('Loading policies…')} />;
  if (!policies) return <ErrorState title={t('Could not load the policies')} error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />;

  return (
    <>
      <p className="mb-8 max-w-prose text-sm text-muted-foreground">
        {!group ? t('Rules for everyone on this server. A rule greys out the control it concerns, with its reason, and the server refuses the action. Changing a rule never deletes data, except a shorter time under "Delete chat messages after", which says what it deletes before you save. Administrators can always manage a person\'s accounts, exports and bin for them under People.')
          : groupName ? t('Rules for the members of {groupName}, on top of the rules for everyone. A group can only make a rule stricter; for a person in several groups the strictest applies. Changing a rule never deletes data, except a shorter time under "Delete chat messages after", which says what it deletes before you save.', { groupName })
          : t('Rules for the members of this group, on top of the rules for everyone. A group can only make a rule stricter; for a person in several groups the strictest applies. Changing a rule never deletes data, except a shorter time under "Delete chat messages after", which says what it deletes before you save.')}
      </p>
      {GROUPS.map(section => ({ ...section, rows: section.rows.filter(row => policyOf(row.key) && !(group && row.everyoneOnly)) })).filter(section => section.rows.length > 0).map(section => (
        <SettingsSection key={section.title} title={section.title} description={section.description}>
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
              group ? t('Everyone: {value}.', { value: valueLabel(policy.default, row.key) }) : '',
              stricter.length ? t('Stricter in {groups}.', { groups: stricter.map(entry => `${entry.name} (${valueLabel(entry.value, row.key)})`).join(', ') }) : '',
            ].filter(Boolean);
            return (
              <Fragment key={row.key}>
              <SettingsRow label={<>{row.label}{pending && <span className="font-normal text-accent"> {t('· changed')}</span>}</>} htmlFor={row.key === 'ai.outgoing' ? undefined : id} lock={lock}
                stack={row.key === 'app_lock.required' || row.key === 'ai.outgoing'}
                description={lines.length || policy.conflict ? <>
                  {lines.map(line => <span key={line} className="block">{line}</span>)}
                  {policy.conflict && <span className="block text-warning">{t('Some people are in groups that disagree here. For them, this value applies.')}</span>}
                  {row.key === 'auth.password_reset_email' && serverMail && !serverMail.settings && (
                    <span className="block text-warning">{rich('Needs server mail: <a>Server settings › Server mail</a>.', { a: text => <Link to="/admin/server-mail" className={cn(ROW_LINK, 'underline underline-offset-2')}>{text}</Link> })}</span>
                  )}
                  {row.key === RETENTION_KEY && <RetentionPending pending={waits.data} saved={shortened} onUndo={() => setUndoing(true)} onApplied={() => setShortened(null)} />}
                  {row.key === 'ai.access' && value === 'on' && policies['logs.activity']?.value === 'off' && (
                    <span className="block text-warning">{rich('The Activity log is off. Turn it on under <a>Admin › Logs</a>.', { a: text => <Link to="/admin/logs" className={cn(ROW_LINK, 'underline underline-offset-2')}>{text}</Link> })}</span>
                  )}
                  {row.key === 'ai.access' && !pending && mcpAddress && <span className="block [overflow-wrap:anywhere]">{rich('AI apps reach UniHub at <code>{address}</code>.', { code: text => <span className="font-mono text-xs">{text}</span> }, { address: mcpAddress })}</span>}
                </> : undefined}>
                {row.key === 'app_lock.required'
                  ? <AppLockRequiredControl id={id} value={Array.isArray(value) ? value as AppLockArea[] : []} floor={group && Array.isArray(policy.default) ? policy.default as AppLockArea[] : []} onChange={next => change(row.key, next)} disabled={!!lock} />
                  : row.key === 'ai.outgoing' ? <AiOutgoingChoice id={id} value={value} onChange={next => change(row.key, next)} />
                  : <PolicySelect id={id} rowKey={row.key} policy={policy} value={value} onChange={next => change(row.key, next)} disabled={!!lock} group={group} />}
              </SettingsRow>
              {row.key === 'ai.access' && turnsAiOn && <AiTurnOn origins={origins} origin={chosenOrigin} onOrigin={setAiOrigin} />}
              </Fragment>
            );
          })}
        </SettingsSection>
      ))}
      {changed.length > 0 && (
        // The page already ends above the phone's bottom bar, 4 px short of it: the strip covers that gap as well.
        <div className="sticky -mx-4 bg-background px-4 pb-2 max-md:-bottom-1 md:bottom-0 md:-mx-6 md:px-6" role="region" aria-label={t('Unsaved changes')}>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-popover px-4 py-3 shadow-lg">
            <p className="text-sm">{tn('{count} rule changed', '{count} rules changed', changed.length)}</p>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setDraft({})} disabled={save.isPending}>{t('Discard')}</Button>
              <Button onClick={() => setConfirming(true)} disabled={save.isPending}>{t('Save changes…')}</Button>
            </div>
          </div>
        </div>
      )}
      <SettingsBlock>
        <p className="text-xs text-muted-foreground">{t('Saved changes are recorded in the security log with your name.')}</p>
      </SettingsBlock>
      <PasswordConfirmDialog open={confirming} onClose={closeSave} title={!group ? t('Save the changed rules?') : groupName ? t('Save the changed rules of {groupName}?', { groupName }) : t('Save the changed rules of this group?')}
        description={listsRules ? t('Review all the changes before saving. The rules take effect when you save. UniHub tells affected people the next time they open it.')
          : shorter === undefined
          ? t('{rules}. Nothing is deleted; the rules apply from now on, and the people they change for are told at their next start.', { rules: changed.map(changedRule).join('; ') })
          : t('{rules}. The rules apply from now on, and the people they change for are told at their next start.', { rules: changed.map(changedRule).join('; ') })}
        actionLabel={t('Save changes')} destructive={shorter !== undefined} pending={save.isPending}
        confirmDisabled={(shorter !== undefined && (!deletes.isSuccess || !retentionWordTyped(typed))) || (turnsAiOn && !chosenOrigin)}
        onConfirm={password => save.mutate({ password, set: draft, shortens: shorter === undefined ? null : { earlier: retention?.value, days: shorter, at: Date.now() } })}>
        {listsRules && <ul aria-label={t('Changed rules')} className="list-disc space-y-1 rounded-field bg-muted py-2 pl-8 pr-3 text-sm">{changed.map(key => <li key={key}>{changedRule(key)}</li>)}</ul>}
        {shorter !== undefined && <RetentionWarning days={shorter} preview={deletes} typed={typed} onTyped={setTyped} />}
        {turnsAiOn && <p className="rounded-field bg-muted px-3 py-2 text-sm [overflow-wrap:anywhere]">{chosenOrigin ? t('AI apps will reach UniHub at {chosenOrigin}/api/mcp.', { chosenOrigin }) : t('Choose the address AI apps reach UniHub at, under AI access, before you save.')}</p>}
        {requiresTwoFactor && preview.data && <TwoFactorPreview without={preview.data.without} inGrace={preview.data.in_grace} />}
      </PasswordConfirmDialog>
      <PasswordConfirmDialog open={undoing} onClose={() => setUndoing(false)} title={t('Undo the shorter time?')}
        description={t('"Delete chat messages after" goes back to what it was before you saved. Nothing was deleted yet.')}
        actionLabel={t('Undo')} pending={save.isPending} onConfirm={password => save.mutate({ password, set: { [RETENTION_KEY]: shortened?.earlier }, undo: true })} />
    </>
  );
}
