import type { MouseEvent } from 'react';
import { Check, Star } from 'lucide-react';
import { contactName, type Contact } from '@/lib/contacts-api';
import { primaryDetail } from '@/lib/contact-fields';
import { contactLetter } from '@/lib/contact-views';
import { cn } from '@/lib/utils';
import { ContactAvatar } from '@/components/contacts/ContactAvatar';
import { t } from '@/i18n';

interface RowProps {
  contact: Contact;
  active: boolean;
  selected: boolean;
  onOpen: (event: MouseEvent) => void;
  /** Absent in a shared book: its contacts are not selected or starred. */
  onToggleSelect?: () => void;
  onToggleFavorite?: () => void;
  bookId?: string;
}

export function ContactRow({ contact, active, selected, onOpen, onToggleSelect, onToggleFavorite, bookId }: RowProps) {
  const name = contactName(contact);
  // Without a company, the job title and department say who this is (a company directory entry).
  const work = contact.organization.name || [contact.job_title, contact.organization.department].map(part => (part || '').trim()).filter(Boolean).join(', ');
  const secondary = [work, primaryDetail(contact)].map(part => (part || '').trim()).filter(Boolean).join(' · ');
  return (
    <li className={cn('group flex items-center gap-3 rounded-row px-2 transition-colors', selected || active ? 'bg-accent-soft' : 'hover:bg-muted/50')}>
      {/* The avatar is the selection toggle, so rows stay one tap to open; with a mouse, Ctrl/Cmd+click and Shift+click on the row select too. */}
      {onToggleSelect ? (
        <button type="button" onClick={onToggleSelect} aria-pressed={selected} aria-label={t('Select {name}', { name })}
          className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
          {selected
            ? <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-accent-foreground touch:h-10 touch:w-10"><Check className="h-4 w-4" /></span>
            : <ContactAvatar contact={contact} className="group-hover:bg-background" />}
        </button>
      ) : <ContactAvatar contact={contact} bookId={bookId} className="group-hover:bg-background" />}
      <button type="button" onClick={onOpen} onMouseDown={event => { if (event.shiftKey) event.preventDefault(); }} aria-current={active ? 'true' : undefined}
        className="min-w-0 flex-1 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <span className="block truncate text-sm font-medium">{name}</span>
        {secondary && <span className="block truncate text-xs text-muted-foreground">{secondary}</span>}
      </button>
      {onToggleFavorite && (
        <button type="button" onClick={onToggleFavorite} aria-pressed={contact.is_favorite}
          aria-label={contact.is_favorite ? t('Remove {name} from favorites', { name }) : t('Add {name} to favorites', { name })}
          className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full touch:h-10 touch:w-10 transition-opacity focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            contact.is_favorite ? 'text-warning' : 'text-muted-foreground opacity-0 hover:text-foreground group-hover:opacity-100')}>
          <Star aria-hidden="true" className={cn('h-4 w-4 touch:h-[18px] touch:w-[18px]', contact.is_favorite && 'fill-current')} />
        </button>
      )}
    </li>
  );
}

interface ListProps {
  contacts: Contact[];
  activeId: string | null;
  selectedIds?: Set<string>;
  onOpen: (contact: Contact, event: MouseEvent) => void;
  onToggleSelect?: (contact: Contact) => void;
  onToggleFavorite?: (contact: Contact) => void;
  bookId?: string;
}

const NONE = new Set<string>();

/** Contacts as rows under letter headings. */
export function ContactList({ contacts, activeId, selectedIds = NONE, onOpen, onToggleSelect, onToggleFavorite, bookId }: ListProps) {
  const sections: { key: string; contacts: Contact[] }[] = [];
  for (const contact of contacts) {
    const key = contactLetter(contact);
    const last = sections[sections.length - 1];
    if (last?.key === key) last.contacts.push(contact);
    else sections.push({ key, contacts: [contact] });
  }

  return (
    <div className="space-y-3">
      {sections.map(section => (
        <section key={section.key} aria-label={section.key}>
          <h2 className="px-3 pb-1 text-xs font-medium text-muted-foreground">{section.key}</h2>
          <ul>
            {section.contacts.map(contact => (
              <ContactRow key={contact.id} contact={contact} active={contact.id === activeId} selected={selectedIds.has(contact.id)} bookId={bookId}
                onOpen={event => onOpen(contact, event)} onToggleSelect={onToggleSelect && (() => onToggleSelect(contact))} onToggleFavorite={onToggleFavorite && (() => onToggleFavorite(contact))} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
