import type { ComponentType } from 'react';
import { isThisYear, isToday, isYesterday } from 'date-fns';
import {
  Inbox,
  Send,
  Trash2,
  Star,
  Archive,
  CheckCircle2,
  ShieldAlert,
  Bell,
  CircleHelp,
  Megaphone,
  FileText,
} from 'lucide-react';
import { DEFAULT_SYNC_WINDOW_DAYS, DEFAULT_TRASH_WINDOW_DAYS, type Email, type MailAccount, type MailContact, type MailFolder, type MailWindowDays } from '@/lib/mail-api';
import { t, tc } from '@/i18n';
import { formatPattern } from '@/i18n/format';

export interface AccountFormState {
  email_address: string;
  display_name: string;
  provider: string;
  username: string;
  password: string;
  imap_host: string;
  smtp_host: string;
  imap_port: number;
  smtp_port: number;
  sync_fetch_limit: string;
  sync_mode: 'download' | 'sync';
  sync_window_days: MailWindowDays;
  trash_window_days: MailWindowDays;
  delete_emails_on_server: boolean;
  try_calendar_sync: boolean;
  caldav_url: string;
}

export interface MailHostCertificate {
  subject?: Record<string, string> | null;
  issuer?: Record<string, string> | null;
  valid_from?: string | null;
  valid_to?: string | null;
  fingerprint256?: string | null;
  authorizationError?: string | null;
  authorized?: boolean;
  error?: string;
}

export interface MailHostAssessment {
  host: string;
  port: number | null;
  knownProvider: boolean;
  allowlisted: boolean;
  blocked: boolean;
  resolvedAddresses?: string[];
}

export interface MailHostTrustResult {
  blocked: boolean;
  requiresConfirmation: boolean;
  requiresInsecureTls: boolean;
  warnings: string[];
  assessments: {
    imap: MailHostAssessment;
    smtp: MailHostAssessment;
  };
  certificates: {
    imap?: MailHostCertificate;
    smtp?: MailHostCertificate;
  };
}

export type PendingHostTrust = {
  mode: 'add' | 'edit';
  accountId?: string;
  account: AccountFormState & { is_active?: boolean };
  trust: MailHostTrustResult;
};

export type MailHostTrustError = Error & {
  requiresHostTrustConfirmation?: boolean;
  mailHostTrust?: MailHostTrustResult;
};

/** A file of a message UniHub stores (a forward's): the server copies it, so the browser holds no content. */
export interface StoredFile { attachmentId: string; name: string; size: number; type: string; lastModified: number }

export interface ComposeAttachment {
  id: string;
  file: File | StoredFile;
}

export interface ComposeForm {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
}

export type ComposeMode = 'new' | 'reply' | 'forward';

export interface AddMailAccountResponse {
  syncInProgress?: boolean;
  message?: string;
  account?: { id: string };
  calendarSync?: {
    attempted: boolean;
    success?: boolean;
    code?: string;
    warning?: string;
    /** Number of calendars found on the server. */
    calendars?: number;
    server?: { url: string; source: string; label: string } | null;
    hint?: string | null;
  };
}

export interface MailPurgePreview {
  account_id: string;
  email_count: number;
  attachment_count: number;
  raw_count: number;
  unresolved_operations: number;
  calendar_accounts?: number;
  calendar_events?: number;
  blocked: boolean;
  reason?: string | null;
}

export interface ContactEmailSuggestion {
  key: string;
  name: string;
  email: string;
}

/** A folder entry as shown in navigation and move menus. */
export interface MailFolderItem {
  id: string;
  /** Its whole name: a subfolder's with the folders it stands in ("Clients › Acme"). */
  label: string;
  /** Its own name, shown where it stands under its parent. */
  name?: string;
  /** The folder it stands in, where that one is listed as a folder of one's own. */
  parent?: string | null;
  /** A level of the mail server that only holds folders: it folds, and nothing can be opened in or moved to it. */
  container?: boolean;
  icon: ComponentType<{ className?: string }>;
  legacy: boolean;
  accountId: string | null;
  /**
   * A folder of one's own under a mail account that can pin it: the account, the folder's reference in that account's
   * `pinned_folders`, and its place among the pinned folders shown (by account, then in the account's order); null while not pinned.
   */
  pin?: { account: string; ref: `folder:${string}`; place: number | null };
  /** Where it stands on its mail server (`folderSite`); none for a folder that no folder can be moved into. */
  site?: FolderSite;
  /** The Sync accounts whose mail server does not have this system folder: their messages cannot be moved to it. */
  missingOn?: string[];
  /** A move or rename of it waits for the mail server: it shows the mark and cannot be dragged. */
  moving?: boolean;
}

/**
 * A folder's place on its mail account's server: its id there (what a move names as the folder to go into), the id of
 * the folder or level it stands in (null at the top), and whether it can itself be moved and renamed.
 */
export interface FolderSite { account: string; id: string; parent: string | null; movable: boolean }

/** None for a system folder, one under Gmail's own level, one of several accounts and one only UniHub has; a level that only holds folders takes folders and is not moved. */
export function folderSite(folder: MailFolder): FolderSite | undefined {
  const account = folder.mail_account_id, copies = folder.server_copies ?? [], level = folder.selectable === false;
  if (folder.is_system || !account || /^\[(Gmail|Google Mail)\]/i.test(folder.display_name)) return undefined;
  if (!level && (copies.length !== 1 || copies[0].account_id !== account)) return undefined;
  return { account, id: folder.id, parent: folder.parent_id ?? null, movable: !level && !folder.special_use };
}

/** The folders and levels `folder` could be moved into: those of its account, without itself and its own subfolders. */
export function folderDestinations<T extends { site?: FolderSite }>(folders: readonly T[], folder: { site?: FolderSite }): T[] {
  const from = folder.site;
  if (!from?.movable) return [];
  const sites = new Map(folders.flatMap(other => (other.site ? [[other.site.id, other.site] as const] : [])));
  const under = (site: FolderSite | undefined): boolean => !!site && (site.id === from.id || under(site.parent ? sites.get(site.parent) : undefined));
  return folders.filter(other => other.site?.account === from.account && !under(other.site));
}

export type FolderMode = string;

/** A folder's name: UniHub's own word for one of its system folders, otherwise the name the mail server or the person gave it. */
export const folderName = (folder: MailFolder) => (folder.is_system && systemFolders.find(entry => entry.id === folder.slug)?.label) || (folder.name ?? folder.display_name);

/**
 * Folders in the order of a tree: the system folders, then each folder of one's own followed by its subfolders.
 * `parent` is the folder it is listed under (one of `folders` that is no system folder), `depth` how many stand above it; `path` names it with every
 * folder it stands in, looked up among `all`.
 */
export function orderMailFolders(folders: MailFolder[], all: MailFolder[] = folders) {
  type Row = { folder: MailFolder; parent: MailFolder | null; depth: number; name: string; path: string };
  const byId = new Map(all.map(folder => [folder.id, folder]));
  const above = (folder: MailFolder) => (folder.parent_id ? byId.get(folder.parent_id) : undefined);
  const name = folderName;
  const path = (folder: MailFolder): string => { const parent = above(folder); return parent ? `${path(parent)} › ${name(folder)}` : name(folder); };
  const listed = new Set(folders);
  const listedUnder = (folder: MailFolder) => { const parent = above(folder); return parent && !parent.is_system && listed.has(parent) ? parent : null; };
  // Children grouped once, so a large mailbox's tree is not rebuilt by filtering every folder per level.
  const children = new Map<MailFolder | null, MailFolder[]>();
  for (const folder of folders) if (!folder.is_system) { const parent = listedUnder(folder); children.set(parent, [...(children.get(parent) ?? []), folder]); }
  const under = (parent: MailFolder | null, depth: number): Row[] => (children.get(parent) ?? [])
    .flatMap(folder => [{ folder, parent, depth, name: name(folder), path: path(folder) }, ...under(folder, depth + 1)]);
  return [...folders.filter(folder => folder.is_system).map((folder): Row => ({ folder, parent: null, depth: 0, name: name(folder), path: name(folder) })), ...under(null, 0)];
}

/**
 * Folders as a menu or list shows them: how deep each stands under the folders listed with it, and its words there
 * (its own name under its parent, its whole name without one). A level that only holds folders stays while one of them is listed.
 */
export function folderMenu<T extends Pick<MailFolderItem, 'id' | 'label' | 'name' | 'parent' | 'container'>>(folders: T[]) {
  const listed = folders.filter(folder => !folder.container || folders.some(other => other.parent === folder.id));
  const byId = new Map(listed.map(folder => [folder.id, folder]));
  const depth = (folder: T): number => (folder.parent && byId.has(folder.parent) ? depth(byId.get(folder.parent)!) + 1 : 0);
  return listed.map(folder => ({ folder, depth: depth(folder), text: depth(folder) ? folder.name ?? folder.label : folder.label }));
}

export const mailProviders = [
  { value: 'google', label: t('Gmail (sign in with Google)'), imapHost: 'imap.gmail.com', smtpHost: 'smtp.gmail.com', imapPort: 993, smtpPort: 587 },
  { value: 'gmail', label: t('Gmail (app password)'), imapHost: 'imap.gmail.com', smtpHost: 'smtp.gmail.com', imapPort: 993, smtpPort: 587 },
  // i18n-skip: a product name
  { value: 'yahoo', label: 'Yahoo Mail', imapHost: 'imap.mail.yahoo.com', smtpHost: 'smtp.mail.yahoo.com', imapPort: 993, smtpPort: 587 },
  // i18n-skip: a product name
  { value: 'icloud', label: 'iCloud Mail', imapHost: 'imap.mail.me.com', smtpHost: 'smtp.mail.me.com', imapPort: 993, smtpPort: 587 },
  { value: 'microsoft', label: t('Microsoft 365 (sign in with Microsoft)'), imapHost: 'outlook.office365.com', smtpHost: 'smtp.office365.com', imapPort: 993, smtpPort: 587 },
  { value: 'outlook', label: t('Outlook / Office 365 (password)'), imapHost: 'outlook.office365.com', smtpHost: 'smtp.office365.com', imapPort: 993, smtpPort: 587 },
  { value: 'exchange', label: t('Exchange (on-premises)'), imapHost: '', smtpHost: '', imapPort: 993, smtpPort: 587 },
  { value: 'custom', label: t('Other (Custom IMAP/SMTP)'), imapHost: '', smtpHost: '', imapPort: 993, smtpPort: 587 },
];

/**
 * Providers whose calendars need OAuth or a server-side setup for CalDAV. UniHub can still show them read-only
 * through the calendar's published or secret iCal address.
 */
export const calendarSubscriptionHints: Record<string, string> = {
  gmail: t('Google calendars take no password. Add the mailbox with “Gmail (sign in with Google)” to sync them, or see one read-only: paste its secret iCal address from Google Calendar → Settings → your calendar → Integrate calendar.'),
  outlook: t('Outlook and Office 365 have no CalDAV. To see a calendar read-only, publish it in Outlook on the web (Settings → Calendar → Shared calendars) and paste the ICS link.'),
};
/** The calendars of a mailbox on a company's own Exchange sync through its Exchange address, with the mail login. */
export const EXCHANGE_CALENDAR_HINT = t('Uses the same name and password as the mailbox, sent only to this address. An event with other people is shown, and changed in Outlook.');
export const EXCHANGE_SUBSCRIPTION_HINT = t('If the server does not allow this, a calendar published in Outlook on the web can still be added read-only, as a subscription on the Calendar page.');
export const EXCHANGE_EXPERIMENTAL = t('Exchange calendars are experimental: built from Microsoft\'s documentation and not yet tested against a real Exchange server.');
/** The example under the Exchange address: the mail server's name the person typed, never filled in. */
export const exchangeAddressExample = (host?: string | null) => `https://${host?.trim() || 'mail.example.com'}/EWS/Exchange.asmx`;

export const systemFolders = [
  { id: 'inbox', label: t('Inbox'), icon: Inbox },
  { id: 'sent', label: t('Sent'), icon: Send },
  { id: 'drafts', label: t('Drafts'), icon: FileText },
  { id: 'starred', label: t('Starred'), icon: Star },
  { id: 'archive', label: tc('folder', 'Archive'), icon: Archive },
  { id: 'trash', label: t('Trash'), icon: Trash2 },
  { id: 'important', label: t('Important'), icon: CheckCircle2 },
  { id: 'marketing', label: t('Marketing'), icon: Megaphone },
  { id: 'scam', label: t('Scam'), icon: ShieldAlert },
  { id: 'unknown', label: t('Unknown'), icon: CircleHelp },
  { id: 'twofactor_notifications', label: t('2FA / Notifications'), icon: Bell },
];

export const ALL_ACCOUNTS = 'all';
export const LEGACY_ACCOUNT = 'legacy';
export const ALL_MAIL: FolderMode = 'all';
/** The virtual view of snoozed messages (`folder=snoozed`); they keep their real folders. */
export const SNOOZED: FolderMode = 'snoozed';
/** The id of a message's row in the list, where the focus returns when its reader closes. */
export const mailRowId = (emailId: string) => `mail-row-${emailId}`;
/** A message snoozed until a time still ahead. */
export const isSnoozed = (email: Pick<Email, 'snoozed_until'>, now = Date.now()) => !!email.snoozed_until && Date.parse(email.snoozed_until) > now;
/** Came back from a snooze within the last day and is still unread: the list marks it. */
export const isBackFromSnooze = (email: Pick<Email, 'snooze_returned_at' | 'is_read' | 'snoozed_until'>, now = Date.now()) =>
  !email.is_read && !!email.snooze_returned_at && now - Date.parse(email.snooze_returned_at) < 24 * 60 * 60 * 1000 && !isSnoozed(email, now);
export const bulkKey = (kind: string, payload: object) => `${kind}:${JSON.stringify(kind === 'delete' ? (payload as { emailIds: string[] }).emailIds : payload)}`;

export const initialAccountForm: AccountFormState = {
  email_address: '',
  display_name: '',
  provider: '',
  username: '',
  password: '',
  imap_host: '',
  smtp_host: '',
  imap_port: 993,
  smtp_port: 587,
  sync_fetch_limit: 'all',
  sync_mode: 'download',
  sync_window_days: DEFAULT_SYNC_WINDOW_DAYS,
  trash_window_days: DEFAULT_TRASH_WINDOW_DAYS,
  delete_emails_on_server: false,
  try_calendar_sync: true,
  caldav_url: '',
};

export const getContactDisplayName = (contact: MailContact) => {
  const name = (contact.display_name || '').trim();
  return name.includes('@') ? '' : name;
};

export const formatRecipient = (suggestion: ContactEmailSuggestion) =>
  suggestion.name ? `${suggestion.name} <${suggestion.email}>` : suggestion.email;

export const getActiveRecipientSearchTerm = (value: string) => {
  const parts = value.split(',');
  return (parts[parts.length - 1] || '').trim().toLowerCase();
};

export const deriveContactNameFromEmail = (email: Email) => {
  const cleanedName = (email.from_name || '').replace(/^["']|["']$/g, '').trim();
  const localPart = email.from_address.split('@')[0]?.replace(/[._-]+/g, ' ').trim();
  const source = cleanedName || localPart || email.from_address;
  const parts = source.split(/\s+/).filter(Boolean);

  return {
    given: parts[0] || email.from_address,
    family: parts.slice(1).join(' ') || null,
  };
};

export const getServerDeleteStatus = (account: MailAccount) => {
  if (!account.delete_emails_on_server) return null;
  const counts = account.server_delete_counts;
  if (account.server_delete_running) return t('Server delete running');
  if (account.server_delete_grace_until) {
    const graceUntil = new Date(account.server_delete_grace_until);
    if (Number.isFinite(graceUntil.getTime()) && graceUntil.getTime() > Date.now()) {
      return t('Server delete queued until {when}', { when: formatPattern(graceUntil, 'MMM d, HH:mm') });
    }
  }
  if ((counts?.failed || 0) > 0) return t('{count} server delete failed', { count: counts?.failed || 0 });
  if ((counts?.pending || 0) > 0) return t('{count} server deletes pending', { count: counts?.pending || 0 });
  return t('Server delete enabled');
};


export const flagPendingLabel = (email: Pick<Email, 'read_sync_pending' | 'star_sync_pending'>) =>
  email.read_sync_pending && email.star_sync_pending ? t('Read and star changes waiting for the server')
    : email.read_sync_pending ? t('Read change waiting for the server') : t('Star change waiting for the server');

/** Today: time. This year: day and month. Older: with the year. */
export function formatListDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  if (isToday(date)) return formatPattern(date, 'HH:mm');
  if (isYesterday(date)) return t('Yesterday');
  return formatPattern(date, isThisYear(date) ? 'd MMM' : 'd MMM yyyy');
}
