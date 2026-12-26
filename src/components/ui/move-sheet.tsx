import { useRef, type ComponentType } from 'react';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { t } from '@/i18n';

export interface MoveTarget {
  id: string;
  label: string;
  icon?: ComponentType<{ className?: string }>;
  /** A list's colour, as a dot where there is no icon. */
  color?: string;
  /** Where the item is now. */
  here?: boolean;
  /** Why this place cannot take the item; it stays in view, greyed. */
  reason?: string | null;
  /** How deep it stands under the places listed before it (a subfolder). */
  depth?: number;
}

/** From this many places on, the sheet has a search field. */
const SEARCH_FROM = 8;
const byName = (_value: string, search: string, keywords?: string[]) => keywords?.[0].toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0;

/**
 * "Move to" on a phone: a sheet from the bottom with the places an item can
 * go, one tap each. Where it is now and the places that refuse it stay
 * listed, greyed, with the reason. `moving` says what is being moved.
 */
export function MoveSheet({ open, onClose, moving, targets, find, onPick }: {
  open: boolean; onClose: () => void; moving: string; targets: MoveTarget[];
  /** The search field's words: "Find a folder". */
  find: string;
  onPick: (id: string) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  return (
    <Sheet open={open} onOpenChange={next => { if (!next) onClose(); }}>
      {/* Focus goes to the list, not the search field: the arrow keys work at once and a phone's keyboard stays down. */}
      <SheetContent side="bottom" onOpenAutoFocus={event => { event.preventDefault(); list.current?.focus(); }} className="max-h-[85dvh] overflow-y-auto p-0 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <SheetTitle className="px-5 pt-5">{t('Move to')}</SheetTitle>
        <SheetDescription className="truncate px-5 pb-3 pr-12">{moving}</SheetDescription>
        <Command ref={list} label={t('Move to')} filter={byName} className="h-auto bg-transparent outline-none">
          {targets.length >= SEARCH_FROM && <CommandInput placeholder={find} aria-label={find} />}
          <CommandList className="max-h-none p-2">
            <CommandEmpty>{t('Nothing by that name.')}</CommandEmpty>
            {targets.map(({ icon: Icon, ...target }) => (
              <CommandItem key={target.id} value={target.id} keywords={[target.label]} disabled={target.here || !!target.reason}
                onSelect={() => { onClose(); onPick(target.id); }} style={target.depth ? { paddingLeft: `${0.75 + target.depth * 1.5}rem` } : undefined} className="min-h-12 gap-3 px-3 text-base data-[disabled=true]:pointer-events-auto data-[selected=true]:bg-muted data-[selected=true]:text-foreground">
                {Icon ? <Icon className="h-5 w-5 shrink-0" /> : <span aria-hidden="true" className="mx-1 h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: target.color }} />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{target.label}</span>
                  {target.reason && <span className="block text-xs">{target.reason}</span>}
                </span>
                {target.here && <span className="shrink-0 text-xs">{t('It is here')}</span>}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </SheetContent>
    </Sheet>
  );
}
