import { useRef } from 'react';
import { Circle } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import type { Item } from '@/components/todo/board-item';
import { t } from '@/i18n';

/**
 * "Give a free item" on a person's card ("Take a free item" on one's own):
 * the items nobody has, by project. A click gives one and the list stays
 * open, so each further item is one click. A popover by the line that opened
 * it (`anchor`, null while closed) with a mouse, a bottom sheet on a phone;
 * focus returns to that line.
 */
export function FreeItems({ anchor, to, items, onGive, onClose }: {
  anchor: HTMLElement | null;
  /** Whose card it was opened from; null on the person's own. */
  to: string | null;
  items: readonly Item[];
  onGive: (item: Item) => void;
  onClose: () => void;
}) {
  const phone = useIsMobile();
  const opener = useRef(anchor);
  if (anchor) opener.current = anchor;
  const back = (event: Event) => { event.preventDefault(); opener.current?.focus(); };
  const title = to ? t('Give {to} a free item', { to }) : t('Take a free item');
  const groups = new Map<string, Item[]>();
  for (const item of items) {
    const name = item.subtask ? item.task.title : t('Single tasks');
    groups.set(name, [...groups.get(name) ?? [], item]);
  }
  const list = (
    // Each gift shows its notice above the list, and Escape would close only that: the list takes the key itself.
    <Command label={title} onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
      <CommandInput placeholder={t('Find a free item')} />
      <CommandList>
        <CommandEmpty>{items.length ? t('No free item by that name.') : t('Nothing is free.')}</CommandEmpty>
        {[...groups].map(([name, found]) => (
          <CommandGroup key={name} heading={name}>
            {found.map(item => (
              <CommandItem key={item.id} value={item.id} keywords={[item.title, name]} onSelect={() => onGive(item)} className="gap-2.5">
                <Circle aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 break-words">{item.title}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </Command>
  );
  if (phone) return (
    <Sheet open={!!anchor} onOpenChange={open => { if (!open) onClose(); }}>
      {/* Focus goes to the sheet, not its search field: on a phone the keyboard would cover the items. */}
      <SheetContent side="bottom" tabIndex={-1} onOpenAutoFocus={event => { event.preventDefault(); (event.currentTarget as HTMLElement).focus(); }} onCloseAutoFocus={back} className="max-h-[80dvh] overflow-y-auto p-0 pb-[env(safe-area-inset-bottom)] outline-none">
        <SheetTitle className="px-4 pb-3 pt-4 text-base">{title}</SheetTitle>
        <SheetDescription className="sr-only">{t('Each item you choose is given at once; the list stays open.')}</SheetDescription>
        {list}
      </SheetContent>
    </Sheet>
  );
  return (
    <Popover open={!!anchor} onOpenChange={open => { if (!open) onClose(); }} modal>
      <PopoverAnchor virtualRef={opener} />
      <PopoverContent align="start" aria-label={title} onCloseAutoFocus={back} className="w-80 p-0">{list}</PopoverContent>
    </Popover>
  );
}
