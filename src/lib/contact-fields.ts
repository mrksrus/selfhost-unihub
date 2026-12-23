// The contact model as the pages show it: label names per kind, how a value,
// an address or a partial date reads, and which values become links. Pure
// functions over the contract types; nothing here talks to the server.
import type {
  Address, AddressLabel, Contact, EmailLabel, ImppLabel, LabelledValue, NicknameLabel, PartialDate, PhoneLabel, RelatedLabel, UrlLabel,
} from '../../api/src/contracts/contacts';
import { t, tc } from '@/i18n';

/** The kinds the editor and the detail show as labelled lists (addresses have their own rows). */
export type ListKind = 'emails' | 'phones' | 'urls' | 'impp' | 'related' | 'nicknames';

interface KindText { singular: string; plural: string; add: string; placeholder: string; inputType: 'email' | 'tel' | 'url' | 'text' }

export const LIST_KINDS: Record<ListKind, KindText> = {
  phones: { singular: t('Phone'), plural: t('Phone numbers'), add: t('Add another phone number'), placeholder: '+1 555 0100', inputType: 'tel' },
  emails: { singular: t('Email'), plural: t('Email addresses'), add: t('Add another email'), placeholder: 'name@example.com', inputType: 'email' },
  urls: { singular: t('Website'), plural: t('Websites'), add: t('Add another website'), placeholder: 'https://example.com', inputType: 'url' },
  impp: { singular: t('Messaging'), plural: t('Messaging'), add: t('Add another messaging address'), placeholder: 'xmpp:name@example.com', inputType: 'text' },
  related: { singular: t('Related person'), plural: t('Related people'), add: t('Add another related person'), placeholder: t('Name'), inputType: 'text' },
  nicknames: { singular: t('Nickname'), plural: t('Nicknames'), add: t('Add another nickname'), placeholder: t('Nickname'), inputType: 'text' },
};

/** The label choices per kind, in menu order. '' is "no label" (values from before 0.26 have none). */
export const LABELS: { [K in ListKind | 'addresses']: readonly string[] } = {
  phones: ['mobile', 'home', 'work', 'main', 'work_mobile', 'home_fax', 'work_fax', 'other_fax', 'pager', 'work_pager', 'callback', 'car', 'company_main', 'isdn', 'radio', 'telex', 'tty_tdd', 'assistant', 'mms', 'other', 'custom'],
  emails: ['home', 'work', 'mobile', 'other', 'custom'],
  addresses: ['home', 'work', 'other', 'custom'],
  urls: ['homepage', 'blog', 'profile', 'home', 'work', 'ftp', 'other', 'custom'],
  impp: ['home', 'work', 'other', 'custom'],
  related: ['spouse', 'partner', 'domestic_partner', 'child', 'parent', 'mother', 'father', 'sibling', 'sister', 'brother', 'relative', 'kin', 'friend', 'colleague', 'co_worker', 'manager', 'assistant', 'agent', 'referred_by', 'emergency', 'contact', 'acquaintance', 'met', 'co_resident', 'neighbor', 'muse', 'crush', 'date', 'sweetheart', 'me', 'other', 'custom'],
  nicknames: ['short_name', 'other_name', 'maiden_name', 'initials', 'custom'],
};

const LABEL_TEXT: Record<string, string> = {
  '': '', home: t('Home'), work: t('Work'), mobile: t('Mobile'), main: tc('label', 'Main'), other: t('Other'), custom: t('Custom'),
  home_fax: t('Home fax'), work_fax: t('Work fax'), other_fax: t('Fax'), pager: t('Pager'), work_mobile: t('Work mobile'), work_pager: t('Work pager'),
  callback: t('Callback'), car: t('Car'), company_main: t('Company main'), isdn: 'ISDN', radio: t('Radio'), telex: t('Telex'), tty_tdd: 'TTY/TDD',
  assistant: t('Assistant'), mms: 'MMS',
  homepage: t('Homepage'), blog: t('Blog'), profile: t('Profile'), ftp: 'FTP',
  brother: t('Brother'), child: t('Child'), domestic_partner: t('Domestic partner'), father: t('Father'), friend: t('Friend'), manager: tc('relation', 'Manager'), mother: t('Mother'),
  parent: t('Parent'), partner: t('Partner'), referred_by: t('Referred by'), relative: t('Relative'), sister: t('Sister'), spouse: t('Spouse'), contact: tc('relation', 'Contact'),
  acquaintance: t('Acquaintance'), met: t('Met'), co_worker: t('Co-worker'), colleague: t('Colleague'), co_resident: t('Lives with'), neighbor: t('Neighbour'),
  sibling: t('Sibling'), kin: t('Kin'), muse: t('Muse'), crush: t('Crush'), date: tc('relation', 'Date'), sweetheart: t('Sweetheart'), me: t('Me'), agent: t('Agent'), emergency: t('Emergency contact'),
  other_name: t('Other name'), maiden_name: t('Maiden name'), short_name: t('Short name'), initials: t('Initials'),
};

/** How a label reads: "Work", a custom text, or the kind's name when the value has no label. */
export function labelText(value: Pick<LabelledValue, 'label' | 'custom_label'>, fallback = '') {
  if (value.label === 'custom') return (value.custom_label || '').trim() || t('Custom');
  return LABEL_TEXT[value.label] || value.label || fallback;
}

export type AnyLabel = EmailLabel | PhoneLabel | AddressLabel | UrlLabel | ImppLabel | RelatedLabel | NicknameLabel;

export const contactName = (contact: Pick<Contact, 'display_name'>) => contact.display_name.trim() || t('No name');

export function contactInitials(contact: Pick<Contact, 'display_name' | 'name' | 'emails' | 'phones'>) {
  const first = (text: string | null | undefined) => (text || '').trim().charAt(0);
  const parts = first(contact.name.given) + first(contact.name.family);
  if (parts) return parts.toUpperCase();
  const words = contact.display_name.trim().split(/\s+/).filter(Boolean);
  if (words.length && !words[0].includes('@') && !/^[+\d]/.test(words[0])) return (first(words[0]) + (words.length > 1 ? first(words[words.length - 1]) : '')).toUpperCase();
  if (contact.emails.length) return contact.emails[0].value.trim().charAt(0).toUpperCase() || '?';
  return contact.phones.length ? '#' : '?';
}

/** The value a list shows first: the preferred one, else the first. */
export function preferredValue<T extends LabelledValue>(list: T[]): T | undefined {
  return list.find(entry => entry.preferred && entry.value.trim()) ?? list.find(entry => entry.value.trim());
}

/** Phone, email or nothing: the row subtitle and the merge summaries. */
export function primaryDetail(contact: Pick<Contact, 'emails' | 'phones'>) {
  return preferredValue(contact.phones)?.value.trim() || preferredValue(contact.emails)?.value.trim() || '';
}

export const contactRole = (contact: Pick<Contact, 'job_title' | 'organization'>) =>
  [contact.job_title, contact.organization.department, contact.organization.name].map(part => (part || '').trim()).filter(Boolean).join(', ');

const MONTHS = [t('January'), t('February'), t('March'), t('April'), t('May'), t('June'), t('July'), t('August'), t('September'), t('October'), t('November'), t('December')];

/** "14 March 1990" or "14 March" when the year is unknown. */
export function formatPartialDate(date: PartialDate | null | undefined) {
  if (!date) return '';
  const month = MONTHS[date.month - 1] || String(date.month);
  return date.year ? t('{day} {month} {year}', { day: date.day, month, year: date.year }) : t('{day} {month}', { day: date.day, month });
}

/** A stored date as the server sends it in a duplicate group (`YYYY-MM-DD` or `--MM-DD`), as text; other text as it is. */
export function formatDateText(value: string) {
  const match = /^(\d{4}|-)-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return value;
  return formatPartialDate({ year: match[1] === '-' ? null : Number(match[1]), month: Number(match[2]), day: Number(match[3]) });
}

/** The wire form of a partial date: `YYYY-MM-DD` or `--MM-DD`. */
export function partialDateInput(date: PartialDate | null) {
  if (!date) return null;
  const two = (value: number) => String(value).padStart(2, '0');
  return `${date.year ? String(date.year).padStart(4, '0') : '-'}-${two(date.month)}-${two(date.day)}`;
}

/** The address as lines for display, from its parts (the server's `value` is the same text in one line). */
export function addressLines(address: Address) {
  const street = [address.po_box && t('PO Box {po_box}', { po_box: address.po_box }), address.extended, address.street].map(part => (part || '').trim()).filter(Boolean);
  const town = [address.postal_code, address.locality].map(part => (part || '').trim()).filter(Boolean).join(' ');
  return [...street, town, (address.region || '').trim(), (address.country || '').trim()].filter(Boolean);
}

const LINK_SCHEMES = /^(https?|mailto|tel|sip|xmpp):/i;

/** A web or messaging value becomes a link only with a scheme the browser can hand on safely; everything else stays text. */
export function safeHref(value: string) {
  const text = value.trim();
  if (LINK_SCHEMES.test(text)) return text;
  if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(text)) return `https://${text}`;
  return null;
}

export const telHref = (number: string) => `tel:${number.replace(/[\s().-]/g, '')}`;

/** The link that opens a map search for an address, without sending anything until it is followed. */
export const mapHref = (address: Address) => `geo:0,0?q=${encodeURIComponent(addressLines(address).join(', '))}`;

/** Names of the single-value fields a merge or import may have to choose between. */
export const SINGLE_FIELD_TEXT = {
  name: t('Name'), display_name: t('Display name'), organization: t('Organisation'), department: t('Department'), job_title: t('Job title'),
  birthday: t('Birthday'), anniversary: t('Anniversary'), photo: t('Photo'),
} as const;

/** Why two contacts look alike, as a sentence. */
export function reasonText(reason: { kind: string; detail: string }) {
  switch (reason.kind) {
    case 'uid': return t('Same contact identity');
    case 'email': return t('Same email {detail}', { detail: reason.detail });
    case 'phone': return t('Same number {detail}', { detail: reason.detail });
    case 'name': return t('Same name {detail}', { detail: reason.detail }).trim();
    case 'name_order': return t('Same name, order swapped');
    case 'name_subset': return t('Name contained in the other ({detail})', { detail: reason.detail });
    case 'initial': return t('Initial matches ({detail})', { detail: reason.detail });
    case 'organization': return t('Same organisation {detail}', { detail: reason.detail }).trim();
    default: return reason.detail;
  }
}
