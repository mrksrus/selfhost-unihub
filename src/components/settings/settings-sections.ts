import { ArchiveRestore, Bell, BookUser, Bot, CalendarDays, CloudOff, FileDown, HardDriveDownload, LayoutGrid, ListFilter, Lock, Mail, MessageCircle, Palette, ScrollText, Server, Shield, ShieldAlert, ShieldCheck, Trash2, UserRound, Users, UsersRound } from 'lucide-react';
import { createContext } from 'react';
import type { ModuleId } from '@/lib/modules';
import type { Permission } from '@/lib/permissions';

export type SettingsSectionId = 'account' | 'security' | 'ai-access' | 'notifications' | 'appearance' | 'app-lock' | 'offline' | 'pages' | 'mail' | 'mail-rules' | 'chat' | 'calendar' | 'export' | 'bin' | 'delete';

export interface SettingsSection {
  id: SettingsSectionId; label: string; icon: typeof Bell; module?: ModuleId;
  /** What else the search finds the entry by. */
  words?: string;
  /** A second page of that entry: not listed, and the entry stays marked while it is open. */
  within?: SettingsSectionId;
}

/** The settings list as it is shown: the entries by what they are about. */
export const SETTINGS_GROUPS: { label: string; sections: SettingsSection[] }[] = [
  { label: 'You', sections: [
    { id: 'account', label: 'Profile', icon: UserRound, words: 'name email time zone phone job title department directory rules' },
    { id: 'security', label: 'Security and devices', icon: Shield, words: 'password two-factor 2fa authenticator recovery codes sign out sessions sign-ins activity log record' },
    // Listed while the administrator's rules let the person connect something, or a connection is left to revoke (useAiAccessShown).
    { id: 'ai-access', label: 'AI access', icon: Bot, words: 'assistant mcp connector connections claude revoke' },
    { id: 'notifications', label: 'Notifications', icon: Bell, words: 'push reminders alerts sound calls ring' },
  ] },
  { label: 'This device', sections: [
    { id: 'appearance', label: 'Appearance', icon: Palette, words: 'theme dark light look accent colour color oled contrast' },
    { id: 'app-lock', label: 'App lock', icon: Lock, words: 'pin fingerprint face biometric screenshots' },
    { id: 'offline', label: 'Offline reading', icon: CloudOff, words: 'install android iphone app web app home screen version update server widgets contacts' },
  ] },
  { label: 'Apps', sections: [
    { id: 'pages', label: 'Pages and modules', icon: LayoutGrid, words: 'start page navigation order hide background music today' },
    { id: 'mail', label: 'Mail and rules', icon: Mail, module: 'mail', words: 'signature template snooze reading format sender email addresses s/mime signing encryption certificate' },
    { id: 'mail-rules', label: 'Mail rules', icon: ListFilter, module: 'mail', within: 'mail' },
    { id: 'chat', label: 'Chat', icon: MessageCircle, module: 'chat', words: 'messages devices keys calls' },
    { id: 'calendar', label: 'Calendar and ToDo', icon: CalendarDays, module: 'calendar', words: 'week starts reminder tasks lists events default today opens come back' },
  ] },
  { label: 'Your data', sections: [
    { id: 'export', label: 'Export my data', icon: FileDown, words: 'backup download archive takeout eml vcf ics' },
    { id: 'bin', label: 'Bin', icon: ArchiveRestore, words: 'deleted trash restore keep' },
    { id: 'delete', label: 'Delete data', icon: Trash2, words: 'remove erase clear' },
  ] },
];
export const SETTINGS_SECTIONS = SETTINGS_GROUPS.flatMap(group => group.sections);

interface AdminPage { id: string; label: string; href: string; icon: typeof Bell; permission: Permission }

/** The Admin pages by what they manage, each open to whoever the server gave its permission (lib/permissions.ts can()). */
export const ADMIN_GROUPS: { label: string; pages: AdminPage[] }[] = [
  { label: 'People', pages: [
    { id: 'admin-users', label: 'People', href: '/admin/users', icon: Users, permission: 'users.read' },
    { id: 'admin-groups', label: 'Groups', href: '/admin/groups', icon: UsersRound, permission: 'users.read' },
    { id: 'admin-policies', label: 'Policies', href: '/admin/policies', icon: ShieldCheck, permission: 'server.settings' },
  ] },
  { label: 'Shared', pages: [
    { id: 'admin-address-books', label: 'Shared books', href: '/admin/address-books', icon: BookUser, permission: 'contacts.books.manage' },
    { id: 'admin-calendars', label: 'Calendars', href: '/admin/calendars', icon: CalendarDays, permission: 'calendars.manage' },
  ] },
  { label: 'Server', pages: [
    { id: 'admin-settings', label: 'Server settings', href: '/admin/settings', icon: Server, permission: 'server.settings' },
    { id: 'admin-backups', label: 'Backups', href: '/admin/backups', icon: HardDriveDownload, permission: 'server.settings' },
    { id: 'admin-security', label: 'Security', href: '/admin/security', icon: ShieldAlert, permission: 'audit.read' },
    { id: 'admin-logs', label: 'Logs', href: '/admin/logs', icon: ScrollText, permission: 'audit.read' },
  ] },
];
/** Every Admin page in the list's order; the first one a person may open is where "Admin" leads. */
export const SERVER_PAGES = ADMIN_GROUPS.flatMap(group => group.pages);
/** "Your groups", for a person who manages one. */
export const MY_GROUPS_PAGE = { id: 'groups', label: 'Your groups', href: '/groups', icon: UsersRound };

// Addresses from before the sections were grouped: ?tab=, and "General", whose first row (the start page) now stands under Pages and modules.
const FORMER: Record<string, SettingsSectionId> = { general: 'pages', modules: 'pages', data: 'export', backup: 'export', danger: 'delete' };

/** The section an address asks for; null when it names none, or one whose module is off. */
export function settingsSectionFrom(params: URLSearchParams, available: (id: SettingsSectionId) => boolean): SettingsSectionId | null {
  const requested = params.get('section') ?? params.get('tab') ?? '';
  const section = SETTINGS_SECTIONS.find(entry => entry.id === (FORMER[requested] ?? requested))?.id;
  return section && available(section) ? section : null;
}

export const settingsHref = (id: SettingsSectionId) => `/settings?section=${id}`;
/** Link state from the phone's list, or from a section, into the page under it: that page's Back then returns instead of adding a step. */
export const FROM_ABOVE = { fromAbove: true };

/** The open Settings or Admin page's title: a section that repeats it does not show its own. */
export const PageTitleContext = createContext('');
