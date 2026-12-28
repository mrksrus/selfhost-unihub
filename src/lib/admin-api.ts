import { connectionRef } from '@/lib/ai-access-api';
import { api } from '@/lib/api';
import { ApiError, unwrap } from '@/lib/api-error';
import type {
  AddPersonRequest, AddPersonResponse, DeleteGroupRequest, EndDevicesResponse, GroupInput, GroupResponse, GroupsAdminResponse, GroupSummary, OwnerTransferRequest,
  PeopleResponse, Person, PersonDevicesResponse, Role, SetManagerRequest, SetupLinkRequest, SetupLinkResponse,
} from '../../api/src/contracts/organisation';
import type { AuditKind, NetworkLabelRef } from '../../api/src/contracts/security';
import { t, type Language } from '@/i18n';
export type { AuditKind } from '../../api/src/contracts/security';
export type {
  AddPersonRequest, AddPersonResponse, GroupSummary, Person, PersonGroup, PersonStatus, Role, SetupLink,
} from '../../api/src/contracts/organisation';

/** One row of Server › People (GET /api/admin/users). */
export type AdminUser = Person;
/** The roles an administrator can give; the owner is chosen only by transferring ownership. */
export type AssignableRole = Exclude<Role, 'owner'>;

export const adminUsersQueryKey = ['admin', 'users'] as const;

export async function fetchAdminUsers(signal?: AbortSignal) {
  return unwrap(await api.get<PeopleResponse>('/admin/users', { signal }))?.users ?? [];
}
// Deleting, deactivating, role, password and two-factor changes need the
// acting admin's own password.
export async function deleteAdminUser(userId: string, currentPassword: string) {
  unwrap(await api.delete(`/admin/users/${userId}`, { current_password: currentPassword }));
}
/** Making or removing an admin needs admins.manage (the owner); the owner's own role is refused (OWNER_PROTECTED). */
export async function setUserRole(userId: string, role: AssignableRole, currentPassword: string) {
  unwrap(await api.put(`/admin/users/${userId}/role`, { role, current_password: currentPassword }));
}
/** Activating needs no password; deactivating does. */
export async function setUserActive(userId: string, isActive: boolean, currentPassword?: string) {
  unwrap(await api.put(`/admin/users/${userId}/activate`, { is_active: isActive, ...(currentPassword ? { current_password: currentPassword } : {}) }));
}
export async function resetUserTwoFactor(userId: string, currentPassword: string) {
  unwrap(await api.post(`/admin/users/${userId}/2fa/reset`, { current_password: currentPassword }));
}
export async function setUserPassword(userId: string, newPassword: string, currentPassword: string) {
  unwrap(await api.put(`/admin/users/${userId}/password`, { new_password: newPassword, current_password: currentPassword }));
}

// ── People: Add person, setup links, owner, devices (0.30) ───────
const personPath = (userId: string, rest = '') => `/admin/users/${encodeURIComponent(userId)}${rest}`;

/**
 * Creates the account at once. Without `password` the answer carries a
 * setup link to copy (shown once); with it, the person signs in with that
 * password. Needs the administrator's password.
 */
export async function addPerson(input: Omit<AddPersonRequest, 'current_password'>, currentPassword: string): Promise<AddPersonResponse> {
  const answer = unwrap(await api.post<AddPersonResponse>('/admin/users', { ...input, current_password: currentPassword } satisfies AddPersonRequest));
  if (!answer?.user) throw new Error(t('The server did not answer with the new person.'));
  return { user: answer.user, setup_link: answer.setup_link ?? null, mail: answer.mail ?? null };
}
/** A new setup link for a person without a password; the earlier one stops working. `mail` also sends it to them, with a note. */
export async function createSetupLink(userId: string, currentPassword: string, mail: Pick<SetupLinkRequest, 'send_mail' | 'note'> = {}): Promise<SetupLinkResponse> {
  const answer = unwrap(await api.post<SetupLinkResponse>(personPath(userId, '/setup-link'), { ...mail, current_password: currentPassword } satisfies SetupLinkRequest));
  if (!answer?.setup_link) throw new Error(t('The server did not answer with a setup link.'));
  return { setup_link: answer.setup_link, mail: answer.mail ?? null };
}
export async function revokeSetupLink(userId: string) {
  unwrap(await api.delete(personPath(userId, '/setup-link')));
}
/** Hands ownership to an active administrator (the owner only); the former owner stays an admin. */
export async function transferOwnership(userId: string, currentPassword: string) {
  unwrap(await api.post('/admin/owner/transfer', { user_id: userId, current_password: currentPassword } satisfies OwnerTransferRequest));
}

export const personDevicesQueryKey = (userId: string) => ['admin', 'users', userId, 'devices'] as const;

export async function fetchPersonDevices(userId: string, signal?: AbortSignal) {
  return unwrap(await api.get<PersonDevicesResponse>(personPath(userId, '/devices'), { signal }))?.devices ?? [];
}
/** Signs one of the person's devices out (or all of them without `deviceId`); no data is deleted. Returns how many. */
export async function endPersonDevices(userId: string, currentPassword: string, deviceId?: string) {
  const path = personPath(userId, deviceId ? `/devices/${encodeURIComponent(deviceId)}` : '/devices');
  return unwrap(await api.delete<EndDevicesResponse>(path, { current_password: currentPassword }))?.ended ?? 0;
}

// ── Groups (Server › Groups) ─────────────────────────────────────
export const adminGroupsQueryKey = ['admin', 'groups'] as const;

export async function fetchAdminGroups(signal?: AbortSignal) {
  return unwrap(await api.get<GroupsAdminResponse>('/admin/groups', { signal }))?.groups ?? [];
}
export async function createGroup(input: GroupInput) {
  const answer = unwrap(await api.post<{ group: GroupSummary }>('/admin/groups', input));
  if (!answer?.group) throw new Error(t('The server did not answer with the new group.'));
  return answer.group;
}
/** Deletes the group, its memberships and its policies (its members may get looser rules); nobody's data. */
export async function deleteGroup(groupId: string, currentPassword: string) {
  unwrap(await api.delete(`/admin/groups/${encodeURIComponent(groupId)}`, { current_password: currentPassword } satisfies DeleteGroupRequest));
}
/** Names or unnames a manager; a person not yet in the group becomes a member. Answers the group as now set. */
export async function setGroupManager(groupId: string, userId: string, manager: boolean) {
  return unwrap(await api.put<GroupResponse>(`/admin/groups/${encodeURIComponent(groupId)}/managers/${encodeURIComponent(userId)}`, { manager } satisfies SetManagerRequest));
}

export type SignupMode = 'open' | 'approval' | 'disabled';
export const signupModeQueryKey = ['admin', 'signup-mode'] as const;

/** Who can sign up, and whether a variable of the removed relay for calls is still set. */
export async function fetchSignupMode(signal?: AbortSignal): Promise<{ mode: SignupMode; callsRelayLeftover: boolean; shortKeys: string[] }> {
  const data = unwrap(await api.get<{ signup_mode: SignupMode; calls_relay_leftover?: boolean; short_keys?: string[] }>('/admin/settings/signup-mode', { signal }));
  return { mode: data?.signup_mode || 'disabled', callsRelayLeftover: !!data?.calls_relay_leftover, shortKeys: data?.short_keys ?? [] };
}
export const callsCheckQueryKey = ['admin', 'calls-check'] as const;
/** Whether a WebSocket from this browser reaches UniHub through the reverse proxy, as calls between networks need; null where that cannot be told. */
export async function checkCallsBetweenNetworks(): Promise<'working' | 'blocked' | null> {
  const opened = await new Promise<boolean>(resolve => {
    const socket = new WebSocket(new URL('/api/chat/calls/check', location.href).href.replace(/^http/, 'ws'));
    socket.onopen = () => { resolve(true); socket.close(); };
    socket.onclose = () => resolve(false);
  });
  if (opened) return 'working';
  // A refused socket tells nothing of why; only UniHub answers the same address without the upgrade with this code.
  return (await api.get('/chat/calls/check')).code === 'CHAT_CALL_MEDIA_UPGRADE' ? 'blocked' : null;
}
export async function saveSignupMode(mode: SignupMode) {
  unwrap(await api.put('/admin/settings/signup-mode', { signup_mode: mode }));
}

export const defaultLanguageQueryKey = ['admin', 'default-language'] as const;
/** The installation's default language (GET/PUT /api/admin/settings/language). */
export async function fetchDefaultLanguage(signal?: AbortSignal): Promise<Language> {
  return unwrap(await api.get<{ language: Language }>('/admin/settings/language', { signal }))!.language;
}
export async function saveDefaultLanguage(language: Language): Promise<Language> {
  return unwrap(await api.put<{ language: Language }>('/admin/settings/language', { language }))!.language;
}

export type StorageSection = {
  key: string;
  label: string;
  bytes: number;
  files: number;
  tracked_bytes?: number;
  tracked_items?: number;
  ready_items?: number;
  /** Chat files only: those whose sender no longer has an account. */
  former_colleagues?: { bytes: number; files: number };
  path_exists: boolean;
  scan_error: string | null;
};

export type StorageUser = {
  user_id: string;
  email: string | null;
  full_name: string | null;
  is_active: boolean;
  orphaned: boolean;
  bytes: number;
  files: number;
  sections: Record<string, { bytes: number; files: number }>;
};

export type StorageOverview = {
  generated_at: string;
  totals: {
    users: number;
    active_users: number;
    mail_accounts: number;
    emails: number;
    contacts: number;
    calendar_events: number;
    bytes: number;
    files: number;
  };
  sections: StorageSection[];
  users: StorageUser[];
};

export const storageQueryKey = ['admin', 'storage'] as const;

export async function fetchStorageOverview(signal?: AbortSignal) {
  return unwrap(await api.get<{ storage: StorageOverview }>('/admin/storage', { signal }))?.storage || null;
}

/** One entry of the security events (GET /api/admin/audit). */
export interface AuditEntry {
  id: string;
  createdAt: string;
  action: string;
  actor: { id: string; email: string | null } | null;
  target: { id: string; email: string | null } | null;
  ipAddress: string | null;
  requestId: string | null;
  details: Record<string, string | number | boolean | null> | null;
  kind?: AuditKind;
  userAgent?: string | null;
  /** Where the request came from: a browser or the Android app; none for the server's own work. */
  source?: string | null;
  /** The network label the address falls under. */
  label?: NetworkLabelRef | null;
}

export interface AuditPage { entries: AuditEntry[]; cursor: string | null }
export interface AuditFilter { kind?: AuditKind; user?: string; source?: string }

export const auditLogQueryKey = ['admin', 'audit'] as const;

export async function fetchAuditLog(before: string | null, signal?: AbortSignal, filter: AuditFilter = {}): Promise<AuditPage> {
  const query = new URLSearchParams(Object.entries({ ...filter, before }).filter((pair): pair is [string, string] => !!pair[1])).toString();
  const page = unwrap(await api.get<AuditPage>(`/admin/audit${query ? `?${query}` : ''}`, { signal }));
  return { entries: page?.entries ?? [], cursor: page?.cursor ?? null };
}

const ACTIONS: Record<string, string> = {
  'auth.signin': t('Signed in'),
  'auth.signin_failed': t('Failed sign-in'),
  'auth.password_changed': t('Changed their password'),
  'auth.two_factor_enabled': t('Turned on two-factor authentication'),
  'auth.two_factor_disabled': t('Turned off two-factor authentication'),
  'auth.recovery_codes_replaced': t('Created new recovery codes'),
  'auth.session_revoked': t('Signed out another device'),
  'auth.account_deleted': t('Deleted their account'),
  'admin.password_reset': t('Set a new password'),
  'admin.role_changed': t('Changed the role'),
  'admin.two_factor_reset': t('Reset two-factor authentication'),
  'admin.user_activated': t('Activated the account'),
  'admin.user_deactivated': t('Deactivated the account'),
  'admin.user_deleted': t('Deleted the account'),
  'admin.signup_mode_changed': t('Changed sign-up'),
  'admin.default_language_changed': t('Changed the default language'),
  'mail.account_disconnected': t('Disconnected a mail account'),
  'mail.account_purged': t('Removed a mail account and its mail from UniHub'),
  // 0.28: policies, the admin path for a person, the instance backup.
  'admin.policy_changed': t('Changed a policy'),
  'admin.mail_account_added': t('Added a mail account'),
  'admin.mail_account_changed': t('Changed a mail account'),
  'admin.mail_account_removed': t('Removed a mail account'),
  'admin.mail_account_reset': t('Deleted UniHub\'s copy of a mail account\'s mail'),
  'admin.calendar_account_added': t('Added a calendar account'),
  'admin.calendar_account_changed': t('Changed a calendar account'),
  'admin.calendar_account_removed': t('Removed a calendar account'),
  'admin.backup_deleted': t('Deleted a backup'),
  'admin.bin_emptied': t('Emptied the bin'),
  'admin.bin_item_deleted': t('Deleted an item from the bin for good'),
  'admin.data_cleared': t('Deleted data'),
  'admin.instance_backup_started': t('Started an instance backup'),
  'admin.instance_backup_settings_changed': t('Changed the backup settings'),
  'admin.instance_backup_downloaded': t('Downloaded a backup'),
  'admin.instance_backup_key_shown': t('Displayed the backup key'),
  'admin.instance_backup_key_replaced': t('Replaced the backup key'),
  'admin.instance_backup_restored': t('This server was restored from a backup'),
  'admin.instance_backup_legacy_removed': t('Removed the backups that hold chats under the old encryption'),
  'admin.personal_backups_removed': t('Removed the old personal backups'),
  'admin.export_deleted': t('Deleted an export'),
  'admin.microsoft_registration_changed': t('Changed the Microsoft 365 registration'),
  'admin.microsoft_registration_removed': t('Removed the Microsoft 365 registration'),
  'admin.google_registration_changed': t('Changed the Google registration'),
  'admin.google_registration_removed': t('Removed the Google registration'),
  'admin.server_mail_changed': t('Changed server mail'),
  'admin.server_mail_removed': t('Removed server mail'),
  'admin.invitation_mailed': t('Mailed a setup link'),
  // Asked on the sign-in page by someone not signed in: the entry names whose password, not who asked.
  'auth.password_reset_requested': t('Password reset by email requested for'),
  'auth.password_reset_completed': t('Reset their password by email'),
  'admin.smime_import': t('Installed S/MIME certificates'),
  'admin.smime_certificate_removed': t('Removed an S/MIME certificate'),
  'admin.smime_issuer_added': t('Trusted a certificate issuer'),
  'admin.smime_issuer_removed': t('Stopped trusting a certificate issuer'),
  'admin.smime_mail_servers_changed': t('Changed the S/MIME mail servers'),
  'mail.smime_certificate_installed': t('Installed an S/MIME certificate'),
  'mail.smime_certificate_removed': t('Removed an S/MIME certificate'),
  // 0.29: devices.
  'device.removed': t('Signed out another device'),
  // 0.30: people, groups, the owner.
  'admin.user_created': t('Added the person'),
  'admin.setup_link_created': t('Made a setup link'),
  'admin.setup_link_revoked': t('Revoked the setup link'),
  'auth.setup_completed': t('Set up their account'),
  'owner.transferred': t('Handed over ownership'),
  'admin.device_removed': t('Signed out a device'),
  'admin.devices_ended': t('Signed out every device'),
  'admin.group_created': t('Created a group'),
  'admin.group_deleted': t('Deleted a group'),
  'group.renamed': t('Renamed a group'),
  'group.member_added': t('Added to a group'),
  'group.member_removed': t('Removed from a group'),
  'admin.group_manager_set': t('Changed a group manager'),
  'admin.directory_changed': t('Corrected a directory entry'),
  // A calendar's change of owner.
  'calendar.handed_over': t('Handed over a calendar as a group manager'),
  'admin.calendar_handed_over': t('Handed over a calendar'),
  'admin.calendar_archived': t('Archived a calendar'),
  'admin.calendar_unarchived': t('Unarchived a calendar'),
  'admin.calendar_binned': t('Deleted a calendar to its owner\'s bin'),
  'admin.chat_retention_applied': t('Started deleting old chat messages without the 24 hours'),
  'chat.new_key': t('Started a new chat key'),
  'chat.key_upgraded': t('Strengthened their chat key'),
  'admin.address_book_restored': t('Restored a shared address book'),
  'admin.calendar_restored': t('Restored a calendar'),
  // Security and logs.
  'auth.two_factor_failed': t('Wrong two-factor code'),
  'auth.limit_hit': t('Too many sign-in attempts'),
  'request.csrf_refused': t('Refused a request without its page token'),
  'request.admin_refused': t('Refused an administrator-only request'),
  'auth.sign_in_reported': t('Reported a sign-in as not theirs'),
  'security.finding_reviewed': t('Reviewed a flagged item'),
  'security.findings_acknowledged': t('Acknowledged the flagged items'),
  'security.settings_changed': t('Changed the security checks'),
  'security.label_saved': t('Saved a network label'),
  'security.label_removed': t('Removed a network label'),
  'security.trusted_proxies_changed': t('Changed the trusted proxies'),
  'logs.level_changed': t('Changed the app log level'),
  'logs.settings_changed': t('Changed the log settings'),
  'logs.downloaded': t('Downloaded a day of the app log'),
  // AI access: the sentences with a reason or a name are in auditActionLabel.
  'ai.connection_made': t('Connected an AI app'),
  'ai.connection_changed': t('Changed what an AI connection may do'),
  'ai.connection_revoked': t('Revoked an AI connection'),
  'ai.connection_refused': t('An AI app was refused a connection'),
  'ai.token_used': t('An AI connection was used'),
};
// Why AI connections ended without anyone revoking them, and why one was refused at the Connect page.
const AI_ENDED: Record<string, string> = {
  role: t('AI administration connections ended: no longer an administrator'),
  two_factor_off: t('AI connections ended: two-factor authentication was turned off'),
  sessions_ended: t('AI connections ended with every sign-in'),
  code_reused: t('An AI connection ended: its sign-in code was used twice'),
  refresh_reused: t('An AI connection ended: an old key of it was used again'),
  client: t('An AI app ended its own connection'),
  limit_lowered: t('An AI connection ended: the administrator lowered the number of connections per person'),
  lifetime_lowered: t('An AI connection ended: the administrator shortened the longest connection'),
};
const AI_REFUSED: Record<string, string> = {
  off: t('An AI app was refused a connection: AI access is off for this person'),
  two_factor: t('An AI app was refused a connection: no two-factor authentication'),
  limit: t('An AI app was refused a connection: no connection is free'),
};
const ROLE_NAMES: Record<string, string> = { owner: t('owner'), admin: t('admin'), user: t('member') };

/** What happened, in words; the person acting and the account it concerns are shown beside it. */
/** `policyWords` names a rule and its value as Admin › Policies does; without it they read as stored. */
export function auditActionLabel(entry: Pick<AuditEntry, 'action' | 'details'>, policyWords: (key: string, value: unknown) => { key: string; value: string } = (key, value) => ({ key, value: String(value) })) {
  const label = ACTIONS[entry.action] ?? entry.action;
  if (entry.action === 'admin.role_changed' && entry.details?.role) return t('Changed the role to {role}', { role: ROLE_NAMES[String(entry.details.role)] ?? String(entry.details.role) });
  if (entry.action === 'admin.signup_mode_changed' && entry.details?.mode) return t('Changed sign-up to {mode}', { mode: String(entry.details.mode) });
  if (entry.action === 'admin.default_language_changed' && entry.details?.to) return t('Changed the default language to {language}', { language: entry.details.to === 'de' ? 'Deutsch' : 'English' }); // i18n-skip: a language's own name
  if (entry.action === 'admin.policy_changed' && entry.details?.key) {
    const { key, value } = policyWords(String(entry.details.key), entry.details.to);
    const group = !!entry.details.target && entry.details.target !== 'installation';
    // No new value: the rule is gone and Everyone's, or the default, applies again.
    if (entry.details.to == null) return group ? t('Removed a policy for a group: {key}', { key }) : t('Removed a policy: {key}', { key });
    return group ? t('Changed a policy for a group: {key} to {value}', { key, value }) : t('Changed a policy: {key} to {value}', { key, value });
  }
  // A connection is named as the connection lists and the logs' origin name it.
  const connection = typeof entry.details?.connection === 'string' ? connectionRef(entry.details.connection) : null;
  if (entry.action === 'ai.connection_made' && entry.details?.client && connection) {
    const client = String(entry.details.client);
    return entry.details.kind === 'admin' ? t('Connected the AI app {client} to the administration tools as connection {connection}', { client, connection }) : t('Connected the AI app {client} as connection {connection}', { client, connection });
  }
  if (entry.action === 'ai.connection_changed' && connection) return t('Changed what the AI connection {connection} may do', { connection });
  if (entry.action === 'ai.connection_revoked') return AI_ENDED[String(entry.details?.reason)] ?? (connection ? t('Revoked the AI connection {connection}', { connection }) : label);
  if (entry.action === 'ai.connection_refused') return AI_REFUSED[String(entry.details?.reason)] ?? label;
  // Who deletes their own account leaves the calendars they share to the organisation.
  if (entry.action === 'calendar.handed_over' && entry.details?.to === 'organisation') return t('Left a shared calendar to the organisation');
  if (entry.action === 'admin.data_cleared' && entry.details?.module) return `${label}: ${entry.details.module}`;
  if (entry.action === 'admin.invitation_mailed' && entry.details?.sent === false) return t('Could not mail a setup link');
  return label;
}

// ── Policies (Server settings → Policies) ─────────────────────────
import type {
  AdminBinMinimumRetention, AdminGroupPoliciesUpdateRequest, AdminPoliciesResponse, AdminPoliciesUpdateRequest, BinMinimumRetention, PolicyPreviewRequest, PolicyPreviewResponse, PolicyValues,
} from '../../api/src/contracts/policies';
export type { AdminPolicy, AdminPolicyGroup, AdminPoliciesResponse, PolicyPreviewPerson } from '../../api/src/contracts/policies';

export const adminPoliciesQueryKey = ['admin', 'policies'] as const;

/**
 * Whose policies a page edits: Everyone (the installation's, undefined) or
 * one group's. A group's rows have the same shape; it can only make a rule
 * stricter than Everyone's, and the server refuses a looser value.
 */
export type PolicyScope = { groupId: string } | undefined;

/** Everyone's key is the prefix of every group's, so invalidating it refreshes them all. */
export const adminPoliciesQueryKeyFor = (scope?: PolicyScope) =>
  scope ? [...adminPoliciesQueryKey, 'group', scope.groupId] as const : adminPoliciesQueryKey;
const policiesPath = (scope?: PolicyScope) => scope ? `/admin/groups/${encodeURIComponent(scope.groupId)}/policies` : '/admin/policies';

/**
 * The bin's minimum retention while bin.delete is forbidden: 30 or 90
 * days, or until restored (the default). The server resolves it as the floor
 * of each person's bin_retention setting; it is its own field of the
 * administrator's routes (bin_min_retention). A server without it leaves
 * the choice greyed out.
 */
export type BinMinimum = BinMinimumRetention;
export type AdminBinMinimum = AdminBinMinimumRetention;
export type AdminPoliciesAnswer = AdminPoliciesResponse;

/** The keys a group's save gives back to Everyone ('bin.min_retention' for the bin's minimum). */
export type PolicyClear = NonNullable<AdminGroupPoliciesUpdateRequest['clear']>;

export const policyPreviewQueryKey = (scope?: PolicyScope) => [...adminPoliciesQueryKeyFor(scope), 'preview'] as const;

/**
 * Before saving auth.two_factor = required for Everyone or a group: how many
 * people it covers lack 2FA, and who of them is already in a grace with its
 * end. Reads only.
 */
export async function previewTwoFactorPolicy(scope?: PolicyScope, signal?: AbortSignal): Promise<PolicyPreviewResponse['two_factor']> {
  const answer = unwrap(await api.post<PolicyPreviewResponse>('/admin/policies/preview', { group_id: scope?.groupId ?? null } satisfies PolicyPreviewRequest, { signal }));
  if (!answer?.two_factor) throw new Error(t('The server did not answer with the preview.'));
  return { without: answer.two_factor.without ?? 0, in_grace: answer.two_factor.in_grace ?? [] };
}

export async function fetchAdminPolicies(signal?: AbortSignal, scope?: PolicyScope): Promise<AdminPoliciesAnswer> {
  const answer = unwrap(await api.get<AdminPoliciesAnswer>(policiesPath(scope), { signal }));
  if (!answer?.policies) throw new Error(t('The server did not answer with its policies.'));
  return answer;
}

/**
 * Saves the changed values only, with the administrator's password; the
 * answer is every policy of that scope as now set. `binMinimum` travels as
 * its own field (AdminPoliciesUpdateRequest.bin_min_retention) when it changed.
 */
export async function saveAdminPolicies(values: Partial<PolicyValues>, currentPassword: string, binMinimum?: BinMinimum, scope?: PolicyScope, clear: PolicyClear = [],
  ai: Pick<AdminPoliciesUpdateRequest, 'ai_origin'> = {}): Promise<AdminPoliciesAnswer> {
  // `clear` (a group's page only): the keys whose own rule the group gives up, so Everyone's value holds again.
  const body: AdminPoliciesUpdateRequest | AdminGroupPoliciesUpdateRequest = {
    values, current_password: currentPassword, ...(binMinimum ? { bin_min_retention: binMinimum } : {}), ...(scope && clear.length ? { clear } : {}), ...ai,
  };
  const answer = unwrap(await api.put<AdminPoliciesAnswer>(policiesPath(scope), body));
  if (!answer?.policies) throw new Error(t('The server did not answer with its policies.'));
  return answer;
}

// ── Chat retention (Server settings → Policies) ───────────────────
import type { ChatEncryptionResponse, ChatRetentionApplyNowRequest, ChatRetentionApplyNowResponse, ChatRetentionPreviewResponse } from '../../api/src/contracts/chat';
export type RetentionPreview = ChatRetentionPreviewResponse;

export const chatEncryptionQueryKey = ['admin', 'chat-encryption'] as const;
/** How far the change to post-quantum chat encryption has come: counts and names, never content. */
export async function fetchChatEncryption(signal?: AbortSignal): Promise<ChatEncryptionResponse> {
  const answer = unwrap(await api.get<ChatEncryptionResponse>('/admin/chat/encryption', { signal }));
  if (typeof answer?.accounts !== 'number') throw new Error(t('The server did not answer with the state of the chat encryption.'));
  return answer;
}

/** Under the policies' key, so a saved rule asks again. The chats that wait (no `days`) are the same for every scope. */
export const retentionPreviewQueryKey = (days?: number, scope?: PolicyScope) => [...adminPoliciesQueryKey, 'chat-retention', days ?? null, (days && scope?.groupId) || null] as const;

/**
 * What saving chat.retention_days = `days` for Everyone or a group would
 * delete once its 24 hours are over. Without `days` only `waiting` and
 * `waiting_from` say something: the chats that wait to start deleting.
 */
export async function fetchRetentionPreview(days?: number, scope?: PolicyScope, signal?: AbortSignal): Promise<RetentionPreview> {
  const query = days ? `?${new URLSearchParams({ days: String(days), ...(scope ? { group_id: scope.groupId } : {}) })}` : '';
  const answer = unwrap(await api.get<RetentionPreview>(`/admin/chat/retention-preview${query}`, { signal }));
  if (typeof answer?.waiting !== 'number') throw new Error(t('The server did not answer with the count.'));
  return answer;
}

/** Whether `next` deletes sooner than `now`; null keeps every message. */
export const shorterRetention = (next: unknown, now: unknown): next is number => typeof next === 'number' && (now === null || (typeof now === 'number' && next < now));
/** Typed before a shorter time is saved. The server checks only the password: the word is the dialog's own safeguard. */
export const RETENTION_WORD = 'DELETE';
export const retentionWordTyped = (typed: string) => typed.trim().toUpperCase() === RETENTION_WORD;

/** The owner starts deleting in every waiting chat now (403 OWNER_REQUIRED for an administrator). */
export async function applyRetentionNow(currentPassword: string) {
  return unwrap(await api.post<ChatRetentionApplyNowResponse>('/admin/chat/retention/apply-now', { current_password: currentPassword } satisfies ChatRetentionApplyNowRequest));
}

// ── A person's accounts and bin (the admin path, F13) ───
// Every change carries the administrator's own password; the activity log
// records it. The routes call the same services as the person's own.
import type {
  AdminAccountResponse, AdminBinEmptyRequest, AdminCalendarAccount, AdminCalendarAccountCreateRequest, AdminCalendarAccountUpdateRequest,
  AdminClearModule, AdminDeleteResponse, AdminMailAccount, AdminMailAccountCreateRequest, AdminMailAccountUpdateRequest,
  AdminUserAccountsResponse,
} from '../../api/src/contracts/admin-accounts';
import type { BinDeleteResponse, BinListResponse, BinModule } from '../../api/src/contracts/bin';
import type { MailHostTrustResult } from '@/components/mail/mail-page-model';
export type {
  AdminCalendarAccount, AdminCalendarAccountCreateRequest, AdminCalendarAccountUpdateRequest, AdminClearModule, AdminMailAccount,
  AdminMailAccountCreateRequest, AdminMailAccountUpdateRequest, AdminUserAccountsResponse,
} from '../../api/src/contracts/admin-accounts';

export const adminUserQueryKeys = {
  accounts: (userId: string) => ['admin', 'users', userId, 'accounts'] as const,
  exports: (userId: string) => ['admin', 'users', userId, 'exports'] as const,
  bin: (userId: string) => ['admin', 'users', userId, 'bin'] as const,
};

/**
 * The person's mail server could not be verified: the server answers 409
 * with the certificates to review (as for the person's own add), and the
 * administrator may trust them with accept_host_trust and the fingerprints.
 */
export class AdminHostTrustError extends ApiError {
  constructor(response: Parameters<typeof unwrap>[0], readonly trust: MailHostTrustResult) {
    super(response);
    this.name = 'AdminHostTrustError';
  }
}
const unwrapAccount = <T>(response: Parameters<typeof unwrap>[0] & { data?: T; requiresHostTrustConfirmation?: unknown; mailHostTrust?: unknown }) => {
  if (response.error && response.status === 409 && response.requiresHostTrustConfirmation && response.mailHostTrust) throw new AdminHostTrustError(response, response.mailHostTrust as MailHostTrustResult);
  return unwrap(response);
};

const userPath = (userId: string, rest: string) => `/admin/users/${encodeURIComponent(userId)}${rest}`;
const withPassword = <T extends object>(body: T, currentPassword: string) => ({ ...body, current_password: currentPassword });
const deleted = (answer: AdminDeleteResponse | undefined) => answer?.deleted ?? 0;

export async function fetchAdminUserAccounts(userId: string, signal?: AbortSignal): Promise<AdminUserAccountsResponse> {
  const answer = unwrap(await api.get<AdminUserAccountsResponse>(userPath(userId, '/accounts'), { signal }));
  return { user_id: userId, mail_accounts: answer?.mail_accounts ?? [], calendar_accounts: answer?.calendar_accounts ?? [], managed_books: answer?.managed_books ?? [], shared_calendars: answer?.shared_calendars ?? [] };
}
export async function addAdminMailAccount(userId: string, account: Omit<AdminMailAccountCreateRequest, 'current_password'>, currentPassword: string) {
  return unwrapAccount(await api.post<AdminAccountResponse<AdminMailAccount>>(userPath(userId, '/mail-accounts'), withPassword(account, currentPassword)))?.account;
}
export async function updateAdminMailAccount(userId: string, accountId: string, change: Omit<AdminMailAccountUpdateRequest, 'current_password'>, currentPassword: string) {
  return unwrapAccount(await api.put<AdminAccountResponse<AdminMailAccount>>(userPath(userId, `/mail-accounts/${encodeURIComponent(accountId)}`), withPassword(change, currentPassword)))?.account;
}
/** Disconnects the account; `purge` also deletes UniHub's copy of its mail (the provider keeps it). */
export async function removeAdminMailAccount(userId: string, accountId: string, currentPassword: string, purge = false) {
  return deleted(unwrap(await api.delete<AdminDeleteResponse>(userPath(userId, `/mail-accounts/${encodeURIComponent(accountId)}${purge ? '?purge=true' : ''}`), { current_password: currentPassword })));
}
export async function addAdminCalendarAccount(userId: string, account: Omit<AdminCalendarAccountCreateRequest, 'current_password'>, currentPassword: string) {
  return unwrap(await api.post<AdminAccountResponse<AdminCalendarAccount>>(userPath(userId, '/calendar-accounts'), withPassword(account, currentPassword)))?.account;
}
export async function updateAdminCalendarAccount(userId: string, accountId: string, change: Omit<AdminCalendarAccountUpdateRequest, 'current_password'>, currentPassword: string) {
  return unwrap(await api.put<AdminAccountResponse<AdminCalendarAccount>>(userPath(userId, `/calendar-accounts/${encodeURIComponent(accountId)}`), withPassword(change, currentPassword)))?.account;
}
export async function removeAdminCalendarAccount(userId: string, accountId: string, currentPassword: string) {
  return deleted(unwrap(await api.delete<AdminDeleteResponse>(userPath(userId, `/calendar-accounts/${encodeURIComponent(accountId)}`), { current_password: currentPassword })));
}
/** The person's bin as they see it (GET /api/admin/users/:id/bin). */
export async function fetchAdminUserBin(userId: string, before?: string | null, signal?: AbortSignal): Promise<BinListResponse> {
  const answer = unwrap(await api.get<BinListResponse>(userPath(userId, `/bin${before ? `?before=${encodeURIComponent(before)}` : ''}`), { signal }));
  return { items: answer?.items ?? [], retention: answer?.retention ?? '30', next_cursor: answer?.next_cursor ?? null };
}
/** Deletes one item of the person's bin for good. */
export async function deleteAdminUserBinItem(userId: string, itemId: string, currentPassword: string) {
  return unwrap(await api.delete<BinDeleteResponse>(userPath(userId, `/bin/${encodeURIComponent(itemId)}`), { current_password: currentPassword }))?.deleted ?? 0;
}
export async function emptyAdminUserBin(userId: string, currentPassword: string, module?: BinModule) {
  return deleted(unwrap(await api.post<AdminDeleteResponse>(userPath(userId, '/bin/empty'), withPassword(module ? { module } : {}, currentPassword) satisfies AdminBinEmptyRequest)));
}
/** Settings → Delete data for that person: every item of one module. */
export async function clearAdminUserModule(userId: string, module: AdminClearModule, currentPassword: string) {
  return deleted(unwrap(await api.post<AdminDeleteResponse>(userPath(userId, `/clear/${module}`), { current_password: currentPassword })));
}
