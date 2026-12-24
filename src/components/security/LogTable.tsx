import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { formatDate } from '@/i18n/format';

/** When a log entry was made, to the second. */
export const logTime = (iso: string) => formatDate(new Date(iso), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });

/**
 * A log as a table: hairlines between its rows, the headings above the
 * columns on a wide window. On a phone each row is a block and each value
 * carries its heading.
 */
export function LogTable({ label, columns, rows, mono = false }: {
  label: string; columns: readonly string[];
  rows: { key: string; cells: ReactNode[] }[];
  /** Fixed-width lines (the app log). */
  mono?: boolean;
}) {
  return (
    <table aria-label={label} className={cn('w-full text-sm max-md:block', mono && 'font-mono text-xs')}>
      <thead className="max-md:sr-only">
        <tr>{columns.map(column => <th key={column} scope="col" className="px-3.5 py-2 text-left text-xs font-normal text-muted-foreground">{column}</th>)}</tr>
      </thead>
      <tbody className="max-md:block">
        {rows.map(row => (
          <tr key={row.key} className="border-t border-border align-top max-md:block max-md:px-3.5 max-md:py-2.5 max-md:first:border-t-0">
            {row.cells.map((cell, index) => (
              <td key={columns[index]} className={cn('min-w-0 break-words max-md:block md:px-3.5 md:py-2.5', index === 0 && 'md:whitespace-nowrap', index === 0 ? 'text-muted-foreground' : 'max-md:mt-0.5')}>
                {index > 1 && cell !== null && cell !== '' && <span className="text-muted-foreground md:hidden">{columns[index]}: </span>}
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
