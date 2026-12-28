import { useId, type ReactNode, type Ref } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { accountWho, type SmimeAccountRow } from '@/lib/smime-api';
import { cn } from '@/lib/utils';
import { t, tc } from '@/i18n';

/** One mail account of the table, with what the page says about it. */
export interface AccountLine extends SmimeAccountRow {
  key: string;
  /** Under the person's name, such as the file the row came from. */
  under?: ReactNode;
  /** A line of its own under the row, such as who issued the certificate. */
  note?: ReactNode;
  /** Under the login or the mail server: why it stands out, in words. */
  loginNote?: string;
  serverNote?: string;
  /** The last column: the result, or until when the certificate is valid. */
  state: ReactNode;
  /** Nothing can be chosen for this row (any more): it has no checkbox. */
  fixed?: boolean;
  /** The row's name for its checkbox and the confirm dialog, when the person and address alone are not unique. */
  who?: string;
}

const COLUMNS = 'block lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,1.2fr)] lg:gap-x-4';
// As wide as a checkbox, so the column headings stand above their columns.
const BOX = 'w-4 shrink-0 touch:w-5';

/** An address or a host name that wraps after a dot or the @ before it breaks inside a word. */
const soft = (text: string) => (text.match(/[^.@]*[.@]|[^.@]+/g) ?? []).flatMap((part, index) => index ? [<wbr key={index} />, part] : [part]);

// Spans throughout: a row that can be chosen is a label, which holds no blocks.
function Cell({ label, value, note }: { label: string; value: string | null; note?: string }) {
  return (
    <span className="block min-w-0 break-words">
      {/* The headings above the columns say it on a wide window; on a phone each value carries its own. */}
      <span className="text-muted-foreground lg:sr-only">{label}: </span>{value ? soft(value) : tc('no value', 'None')}
      {note && <span className="block text-warning">{note}</span>}
    </span>
  );
}

/**
 * Mail accounts to choose from, for one action on all the chosen: person, login, Email Address and mail server side
 * by side (stacked on a phone), a checkbox per row and "Select all" for the rows shown. The selection is the
 * caller's: rows it holds that are not shown are counted, never dropped.
 */
export function SmimeAccountTable({ label, stateHeading, lines, selected, onSelect, action, statusRef }: {
  label: string; stateHeading: string; lines: AccountLine[]; selected: ReadonlySet<string>; onSelect: (next: Set<string>) => void;
  /** The selection count, which takes focus once the action is done. */
  statusRef?: Ref<HTMLParagraphElement>;
  /** The one button that acts on the selection. */
  action: ReactNode;
}) {
  const id = useId();
  const open = lines.filter(line => !line.fixed).map(line => line.key);
  const chosen = open.filter(key => selected.has(key)).length;
  const elsewhere = selected.size - chosen;
  const set = (keys: string[], on: boolean) => {
    const next = new Set(selected);
    for (const key of keys) { if (on) next.add(key); else next.delete(key); }
    onSelect(next);
  };
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3.5 py-3">
        <div className="flex items-center gap-3">
          <Checkbox id={`${id}-all`} disabled={open.length === 0} checked={chosen === 0 ? false : chosen === open.length ? true : 'indeterminate'} onCheckedChange={() => set(open, chosen < open.length)} />
          <label htmlFor={`${id}-all`} className="text-sm font-medium">{t('Select all')}</label>
        </div>
        <p ref={statusRef} tabIndex={-1} role="status" className="text-sm text-muted-foreground">{elsewhere > 0 ? t('{chosen} of {count} selected, and {elsewhere} more that this filter does not show', { chosen, count: open.length, elsewhere }) : t('{chosen} of {count} selected', { chosen, count: open.length })}</p>
        <div className="ml-auto">{action}</div>
      </div>
      <div aria-hidden="true" className="hidden gap-3 px-3.5 py-2 text-sm text-muted-foreground lg:flex">
        <span className={BOX} />
        <div className={cn('flex-1', COLUMNS)}><span>{t('Person')}</span><span>{t('Login')}</span><span>{t('Email Address')}</span><span>{t('Mail server')}</span><span>{stateHeading}</span></div>
      </div>
      <ul aria-label={label} className="px-3.5">
        {lines.map(line => {
          const cells = (
            <>
              <span className="block min-w-0 break-words">
                <span className={line.full_name ? 'font-medium' : 'text-muted-foreground'}>{line.full_name || t('No name')}</span>
                {line.under && <span className="block text-xs text-muted-foreground">{line.under}</span>}
              </span>
              <Cell label={t('Login')} value={line.username} note={line.loginNote} />
              <Cell label={t('Email Address')} value={line.email_address} />
              <Cell label={t('Mail server')} value={line.imap_host} note={line.serverNote} />
              <span className="block min-w-0 break-words">{line.state}</span>
              {line.note && <span className="block min-w-0 break-words text-xs text-muted-foreground lg:col-span-full lg:mt-1">{line.note}</span>}
            </>
          );
          const row = cn('min-w-0 flex-1 space-y-0.5 text-sm lg:space-y-0', COLUMNS);
          return (
            <li key={line.key} className="flex items-start gap-3 py-3">
              {line.fixed ? <><span className={BOX} /><div className={row}>{cells}</div></> : <>
                <Checkbox id={`${id}-${line.key}`} className="mt-0.5" aria-label={line.who ?? accountWho(line)} checked={selected.has(line.key)} onCheckedChange={on => set([line.key], on === true)} />
                <label htmlFor={`${id}-${line.key}`} className={cn(row, 'cursor-pointer')}>{cells}</label>
              </>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
