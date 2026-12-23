import { Fragment, useContext, useState, type MouseEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowLeft, AtSign, Cake, ChevronDown, Copy, Globe, Mail, MapPin, MessageCircle, MessageSquare, MoreHorizontal, Phone, Star, Users } from 'lucide-react';
import { contactDetailQueryOptions, contactName, type Address, type Contact, type KeptProperty, type LabelledValue } from '@/lib/contacts-api';
import { addressLines, contactRole, formatPartialDate, labelText, mapHref, safeHref, telHref } from '@/lib/contact-fields';
import { AuthContext } from '@/contexts/auth-context';
import { addressBooksApi, addressBooksQueryKeys } from '@/lib/address-books-api';
import { copyText } from '@/lib/platform';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { LoadingState } from '@/components/ui/page-states';
import { ROW_LINK } from '@/components/admin/person-words';
import { ContactAvatar } from '@/components/contacts/ContactAvatar';
import { CallButton } from '@/components/chat/CallButton';
import { useStartChat } from '@/components/chat/use-start-chat';
import { t } from '@/i18n';

interface Props {
  contact: Contact;
  /** Compose inside UniHub instead of following the mailto: link. */
  onEmail?: (address: string) => void;
  onBack: () => void;
  /** Absent where the person may not change the contact: a shared book they only read, the company directory. */
  onEdit?: () => void;
  onDelete?: () => void;
  /** Absent in a shared book: favorites are the person's own. */
  onToggleFavorite?: () => void;
  /** The shared book the contact is in. */
  book?: { id: string; name: string };
  /** A company entry's groups. */
  groups?: { id: string; name: string }[];
  /** Under the fields: where the contact comes from, or why it cannot be changed here. */
  note?: string;
  /** The colleague this contact is: their account's id, from the company directory. Offers Message while Chat is on. */
  colleagueId?: string;
  /** The shared books the person may edit, to copy their own contact into. */
  copyTo?: { books: { id: string; name: string }[]; onCopy: (bookId: string) => void };
}

function CopyButton({ value }: { value: string }) {
  const { toast } = useToast();
  const copy = async () => {
    const copied = await copyText(value);
    toast(copied ? { title: t('Copied') } : { title: t('Could not copy'), variant: 'destructive' });
  };
  return (
    <Button variant="ghost" size="icon-sm" className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
      aria-label={t('Copy {value}', { value })} onClick={() => void copy()}>
      <Copy aria-hidden="true" />
    </Button>
  );
}

/** One value with its label underneath; a link when it does one thing (write, call, open), text otherwise. Every row can be copied. */
function ValueRow({ href, icon, label, value, lines, onClick, trailing }: {
  href?: string | null; icon: ReactNode; label: string; value: string; lines?: string[]; onClick?: (event: MouseEvent<HTMLAnchorElement>) => void; trailing?: ReactNode;
}) {
  const body = (
    <>
      <span aria-hidden="true" className="mt-0.5 text-muted-foreground">{icon}</span>
      <span className="min-w-0 flex-1">
        {lines
          ? lines.map((line, index) => <span key={index} className={cn('block break-words text-sm', href && 'text-accent')}>{line}</span>)
          : <span className={cn('block break-words text-sm', href && 'text-accent')}>{value}</span>}
        {label && <span className="block text-xs text-muted-foreground">{label}</span>}
      </span>
    </>
  );
  const rowClass = 'flex min-w-0 flex-1 items-start gap-3 rounded-row px-2.5 py-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
  return (
    <li className="group flex items-center gap-1 rounded-row pr-1 hover:bg-foreground/5">
      {href ? <a href={href} onClick={onClick} className={rowClass} rel={href.startsWith('http') ? 'noopener noreferrer' : undefined} target={href.startsWith('http') ? '_blank' : undefined}>{body}</a>
        : <div className={rowClass}>{body}</div>}
      {trailing}
      <CopyButton value={value} />
    </li>
  );
}

/** The open contact beside its list: a card on a wide window, the page itself below that. */
export function ContactPane({ children }: { children: ReactNode }) {
  return <aside aria-label={t('Contact')} className="min-h-0 flex-1 overflow-y-auto pb-mobile-nav md:pb-0 lg:mb-3 lg:mr-3 lg:w-[27rem] lg:flex-none lg:rounded-card lg:bg-card">{children}</aside>;
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="mb-5">
      <h3 className="mb-1.5 px-2 text-xs font-medium text-muted-foreground">{title}</h3>
      <ul className="-mx-1 rounded-row bg-card p-1 lg:bg-muted">{children}</ul>
    </section>
  );
}

const withValues = <T extends LabelledValue>(list: T[]) => list.filter(entry => entry.value.trim());

function KeptProperties({ id, count, bookId }: { id: string; count: number; bookId?: string }) {
  const [open, setOpen] = useState(false);
  const own = useQuery({ ...contactDetailQueryOptions(id), enabled: open && !bookId });
  const shared = useQuery({ queryKey: addressBooksQueryKeys.contact(bookId ?? '', id), queryFn: ({ signal }) => addressBooksApi.contact(bookId!, id, signal), enabled: open && !!bookId });
  const detail = bookId ? shared : own;
  const properties: KeptProperty[] = detail.data?.properties ?? [];
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="mb-5">
      <CollapsibleTrigger asChild>
        <button type="button" className="flex min-h-11 w-full items-center gap-2 rounded-row px-2 py-2 text-left text-sm text-muted-foreground hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <ChevronDown aria-hidden="true" className={cn('h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
          {t('Other details kept from imports ({count})', { count })}
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        {detail.isLoading ? <LoadingState compact label={t('Loading details…')} />
          : detail.error ? <p className="px-2 py-2 text-sm text-destructive">{t('Could not load them: {message}', { message: detail.error.message })}</p>
          : (
            <dl className="px-2 py-1 font-mono text-xs">
              {properties.map((property, index) => (
                <div key={index} className="grid grid-cols-[minmax(6rem,auto)_1fr] gap-x-3 py-1">
                  <dt className="truncate text-muted-foreground">{property.group ? `${property.group}.` : ''}{property.name}</dt>
                  <dd className="min-w-0 break-all">{property.value}</dd>
                </div>
              ))}
              {!properties.length && <p className="py-1 text-muted-foreground">{t('Nothing kept.')}</p>}
            </dl>
          )}
        <p className="px-2 pb-2 text-xs text-muted-foreground">{t('Read-only. They are written back when the contact is exported.')}</p>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function ContactDetail({ contact, onEmail, onBack, onEdit, onDelete, onToggleFavorite, book, groups, note, copyTo, colleagueId }: Props) {
  const name = contactName(contact);
  const message = useStartChat(colleagueId);
  const isOffline = !!useContext(AuthContext)?.isOffline;
  // The shared books that hold the same person; nothing is merged across them. The offline copy does not say.
  const alsoIn = useQuery({ ...contactDetailQueryOptions(contact.id), enabled: !book && !isOffline }).data?.also_in ?? [];
  const copyBooks = copyTo?.books ?? [];
  const nickname = withValues(contact.nicknames)[0]?.value.trim();
  const role = contactRole(contact);
  const phones = withValues(contact.phones);
  const emails = withValues(contact.emails);
  const addresses = contact.addresses.filter(address => addressLines(address).length);
  const urls = withValues(contact.urls);
  const impp = withValues(contact.impp);
  const related = withValues(contact.related);
  const dates = [contact.birthday && { label: t('Birthday'), value: formatPartialDate(contact.birthday) }, contact.anniversary && { label: t('Anniversary'), value: formatPartialDate(contact.anniversary) }]
    .filter((entry): entry is { label: string; value: string } => !!entry);
  const empty = !phones.length && !emails.length && !addresses.length && !urls.length && !impp.length && !related.length && !dates.length;

  return (
    <article aria-label={name} className="mx-auto w-full max-w-xl px-4 py-4 md:px-6">
      <div className="mb-4 flex items-center gap-1">
        <Button variant="ghost" size="sm" className="-ml-2 min-w-0 lg:hidden" onClick={onBack}><ArrowLeft aria-hidden="true" /><span className="truncate">{book?.name ?? t('Contacts')}</span></Button>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
          {onToggleFavorite && (
            <Button variant="ghost" size="icon" aria-pressed={contact.is_favorite} onClick={onToggleFavorite}
              aria-label={contact.is_favorite ? t('Remove from favorites') : t('Add to favorites')}>
              <Star aria-hidden="true" className={cn(contact.is_favorite && 'fill-current text-warning')} />
            </Button>
          )}
          {message && <Button variant="outline" size="sm" onClick={message}><MessageCircle aria-hidden="true" />{t('Message')}</Button>}
          <CallButton person={colleagueId ? { user_id: colleagueId, name } : undefined} />
          {onEdit && <Button variant="outline" size="sm" onClick={onEdit}>{t('Edit')}</Button>}
          {(onDelete || copyBooks.length > 0) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={t('More actions for {name}', { name })}><MoreHorizontal aria-hidden="true" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {copyBooks.map(target => <DropdownMenuItem key={target.id} onClick={() => copyTo!.onCopy(target.id)}>{t('Copy to {name}', { name: target.name })}</DropdownMenuItem>)}
                {onDelete && <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={onDelete}>{t('Delete contact')}</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      <div className="mb-6 flex items-center gap-4">
        <ContactAvatar contact={contact} size="detail" bookId={book?.id} />
        <div className="min-w-0">
          <h2 className="break-words text-xl font-semibold tracking-tight">
            {name}
            {nickname && <span className="font-normal text-muted-foreground"> “{nickname}”</span>}
          </h2>
          {role && <p className="text-sm text-muted-foreground">{role}</p>}
          {alsoIn.length > 0 && (
            <p className="mt-1 text-sm text-muted-foreground">
              {t('Also in')} {alsoIn.map((entry, index) => (
                <Fragment key={entry.book_id}>
                  {index > 0 && ', '}
                  <Link to={`/contacts?book=${encodeURIComponent(entry.book_id)}&search=${encodeURIComponent(name)}`} className={cn(ROW_LINK, 'underline underline-offset-2 hover:text-foreground')}>{entry.name}</Link>
                </Fragment>
              ))}
            </p>
          )}
          {contact.categories.length > 0 && (
            <ul aria-label={t('Categories')} className="mt-2 flex flex-wrap gap-1.5">
              {contact.categories.map(category => (
                <li key={category} className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{category}</li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {empty && <p className="mb-6 text-sm text-muted-foreground">{t('No email or phone number yet.')}</p>}

      {!!groups?.length && (
        <section aria-label={t('Groups')} className="mb-5 px-2">
          <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">{t('Groups')}</h3>
          <ul className="flex flex-wrap gap-1.5">
            {groups.map(group => <li key={group.id} className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{group.name}</li>)}
          </ul>
        </section>
      )}

      {phones.length > 0 && (
        <Group title={t('Phone')}>
          {phones.map((entry, index) => (
            <ValueRow key={entry.id ?? index} href={telHref(entry.value)} icon={<Phone className="h-4 w-4" />} value={entry.value}
              label={[labelText(entry), entry.preferred ? t('preferred') : ''].filter(Boolean).join(' · ')} />
          ))}
        </Group>
      )}
      {emails.length > 0 && (
        <Group title={t('Email')}>
          {emails.map((entry, index) => (
            <ValueRow key={entry.id ?? index} href={`mailto:${entry.value.trim()}`} icon={<Mail className="h-4 w-4" />} value={entry.value.trim()}
              label={[labelText(entry), entry.preferred ? t('preferred') : ''].filter(Boolean).join(' · ')}
              onClick={onEmail ? (event) => { event.preventDefault(); onEmail(entry.value.trim()); } : undefined} />
          ))}
        </Group>
      )}
      {addresses.length > 0 && (
        <Group title={t('Addresses')}>
          {addresses.map((address: Address, index) => (
            <ValueRow key={address.id ?? index} icon={<MapPin className="h-4 w-4" />} value={addressLines(address).join(', ')} lines={addressLines(address)} label={labelText(address)}
              trailing={<Button asChild variant="ghost" size="sm" className="shrink-0 text-muted-foreground"><a href={mapHref(address)}>{t('Map')}</a></Button>} />
          ))}
        </Group>
      )}
      {dates.length > 0 && (
        <Group title={t('Dates')}>
          {dates.map(entry => <ValueRow key={entry.label} icon={<Cake className="h-4 w-4" />} value={entry.value} label={entry.label} />)}
        </Group>
      )}
      {urls.length > 0 && (
        <Group title={t('Web')}>
          {urls.map((entry, index) => <ValueRow key={entry.id ?? index} href={safeHref(entry.value)} icon={<Globe className="h-4 w-4" />} value={entry.value.trim()} label={labelText(entry)} />)}
        </Group>
      )}
      {impp.length > 0 && (
        <Group title={t('Messaging')}>
          {impp.map((entry, index) => <ValueRow key={entry.id ?? index} href={safeHref(entry.value)} icon={<MessageSquare className="h-4 w-4" />} value={entry.value.trim()} label={labelText(entry)} />)}
        </Group>
      )}
      {related.length > 0 && (
        <Group title={t('Related people')}>
          {related.map((entry, index) => <ValueRow key={entry.id ?? index} icon={<Users className="h-4 w-4" />} value={entry.value.trim()} label={labelText(entry)} />)}
        </Group>
      )}
      {contact.nicknames.length > 1 && (
        <Group title={t('Also known as')}>
          {withValues(contact.nicknames).slice(1).map((entry, index) => <ValueRow key={entry.id ?? index} icon={<AtSign className="h-4 w-4" />} value={entry.value.trim()} label={labelText(entry)} />)}
        </Group>
      )}

      {contact.notes?.trim() && (
        <section aria-label={t('Notes')} className="mb-5 px-2">
          <h3 className="mb-1 text-xs font-medium text-muted-foreground">{t('Notes')}</h3>
          <p className="whitespace-pre-wrap break-words text-sm">{contact.notes}</p>
        </section>
      )}

      {contact.kept_properties > 0 && <KeptProperties id={contact.id} count={contact.kept_properties} bookId={book?.id} />}
      {note && <p className="px-2 text-xs text-muted-foreground">{note}</p>}
    </article>
  );
}
