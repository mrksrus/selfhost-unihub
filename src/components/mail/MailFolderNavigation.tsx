import { useLayoutEffect, useRef, useState, type HTMLAttributes } from 'react';
import { ChevronDown, ChevronRight, FolderCog, Pin, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PanelGroup, PanelItem } from '@/components/layout/PageShell';
import { usePagePanel } from '@/components/layout/page-panel';
import { DropTarget, OuterDropTarget, SortableBoard, type BoardCardDrag, type BoardMove } from '@/components/ui/sortable-board';
import { DragHandle, type HandleProps } from '@/components/ui/sortable-list';
import { usePinFolders } from '@/hooks/use-mail-queries';
import { cn } from '@/lib/utils';
import type { MailFolderItem } from '@/components/mail/mail-page-model';

type Folder = Pick<MailFolderItem, 'id' | 'label' | 'icon' | 'pin'>;
type Props = {
  folders: Folder[]; systemIds: string[]; selectedFolder: string; accountLabel: string;
  unreadByFolder: Record<string, number>;
  onSelect: (id: string) => void; onManage: () => void;
  /** The folders a dragged message can be dropped on (inside a MailDragArea). */
  dropTargets?: string[];
  /** "More folders" is open (kept on the device by the page). */
  moreOpen: boolean; onMoreOpen: (open: boolean) => void;
  /** Folders can be pinned and put in order (not offline). */
  canPin: boolean;
};

// A filter field only helps once the list is long.
const FILTER_FROM = 12;
const PINNED = 'pinned', MORE = 'more';
const folderId = (folder: Folder) => folder.id;
const folderName = (folder: Folder) => folder.label;
const isPinned = (folder: Folder) => folder.pin != null && folder.pin.place !== null;
const NOTHING = <></>;

/**
 * Mail's folders: the system folders, the pinned folders in the person's order, then the rest under "More folders".
 * A folder of one's own is pinned by its pin or by dragging it above "More folders" (the mouse after 4 px, a finger
 * after a hold), and unpinned by its pin or by dragging it back; a pinned folder's handle takes the keyboard.
 */
export default function MailFolderNavigation({ folders, systemIds, selectedFolder, accountLabel,
  unreadByFolder, onSelect, onManage, dropTargets = [], moreOpen, onMoreOpen, canPin }: Props) {
  const [search, setSearch] = useState('');
  const { nested } = usePagePanel();
  const pins = usePinFolders();
  // The rows of one's own folders as drawn, for the message drags of the area around this list.
  const list = useRef<HTMLElement>(null);
  const rows = useRef(new Map<string, HTMLElement>());
  useLayoutEffect(() => { rows.current = new Map(Array.from(list.current?.querySelectorAll<HTMLElement>('li[data-folder]') ?? [], row => [row.dataset.folder!, row])); });
  const query = search.trim().toLocaleLowerCase();
  const matches = (folder: Folder) => !query || folder.label.toLocaleLowerCase().includes(query);
  const isSystem = (folder: Folder) => folder.id === 'all' || folder.id === 'snoozed' || systemIds.includes(folder.id);
  const builtins = folders.filter(folder => isSystem(folder) && matches(folder));
  const own = folders.filter(folder => !isSystem(folder));
  const pinned = own.filter(isPinned).sort((a, b) => a.pin!.place! - b.pin!.place!);
  const more = own.filter(folder => !isPinned(folder));
  const open = moreOpen || !!query;

  // The folder's account keeps the pinned folders of that account, in the order now shown.
  const save = (folder: Folder, order: Folder[]) => pins.mutate({ account: folder.pin!.account, refs: order.filter(entry => entry.pin!.account === folder.pin!.account).map(entry => entry.pin!.ref) });
  const pinAt = (folder: Folder, index: number | null) => { const rest = pinned.filter(entry => entry.id !== folder.id); save(folder, [...rest.slice(0, index ?? rest.length), folder, ...rest.slice(index ?? rest.length)]); };
  const unpin = (folder: Folder) => save(folder, pinned.filter(entry => entry.id !== folder.id));
  const move = ({ item, to, index }: BoardMove<Folder>) => { if (to === PINNED) pinAt(item, index); else unpin(item); };

  const item = (folder: Folder, control?: JSX.Element) => (
    <PanelItem key={folder.id} icon={folder.icon} active={selectedFolder === folder.id} onSelect={() => onSelect(folder.id)} tall control={control} title={control && folder.label}
      count={folder.id !== 'all' ? unreadByFolder[folder.id] || 0 : 0} countLabel="unread">
      {folder.label}
    </PanelItem>
  );
  const ownRow = (folder: Folder, drag: BoardCardDrag) => {
    const { onMouseDown, onTouchStart, ref, ...keys } = drag.handle ?? ({} as Partial<HandleProps>);
    const on = isPinned(folder);
    return (
      <li key={folder.id} ref={drag.setNodeRef} style={drag.style} data-folder={drag.overlay ? undefined : folder.id} {...{ onMouseDown, onTouchStart } as HTMLAttributes<HTMLElement>}
        // A long press is the grip of a finger, not a menu.
        onContextMenu={drag.handle ? event => { if ((event.nativeEvent as PointerEvent).pointerType === 'touch') event.preventDefault(); } : undefined}
        className={cn('relative rounded-[17px] data-[over]:ring-2 data-[over]:ring-accent', drag.handle && 'touch-manipulation touch:select-none touch:[-webkit-touch-callout:none]',
          drag.dragging && 'outline-dashed outline-1 -outline-offset-1 outline-muted-foreground/60 [&>*]:invisible', // The copy is narrower than a row, so the line under it shows on both sides.
          drag.overlay && 'mx-5 cursor-grabbing bg-muted shadow-lg ring-1 ring-accent',
          drag.line === 'before' && 'before:pointer-events-none before:absolute before:inset-x-1 before:-top-0.5 before:h-0.5 before:rounded-full before:bg-accent',
          drag.line === 'after' && 'after:pointer-events-none after:absolute after:inset-x-1 after:-bottom-0.5 after:h-0.5 after:rounded-full after:bg-accent')}>
        {item(folder, folder.pin && canPin ? (
          // A folder that has no handle keeps the focus on its pin once the keyboard has moved it under "More folders".
          <Button ref={on ? undefined : ref} variant="ghost" size="icon-xs" aria-pressed={on} aria-label={`${on ? 'Unpin' : 'Pin'} ${folder.label}`} title={on ? 'Unpin' : 'Pin'}
            onClick={() => on ? unpin(folder) : pinAt(folder, null)}
            className={on ? 'text-accent hover:text-accent' : 'text-muted-foreground opacity-0 transition-opacity focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-100'}>
            <Pin aria-hidden="true" className={cn(on && 'fill-current')} />
          </Button>
        ) : undefined)}
        {/* The mouse and a finger grip the whole row, so the handle shows only under the keyboard's focus and takes no taps. */}
        {on && drag.handle && <DragHandle ref={ref} {...keys} label={`Move ${folder.label}`}
          className="pointer-events-none absolute left-2.5 top-1/2 h-7 w-7 -translate-y-1/2 bg-muted opacity-0 focus-visible:pointer-events-auto focus-visible:opacity-100" />}
      </li>
    );
  };
  return <section className="flex min-h-0 flex-1 flex-col" aria-label="Mailbox folders">
    <div className={cn('flex items-center justify-between gap-2 pb-1 pr-3.5 pt-2', nested ? 'pl-4' : 'pl-5')}>
      <div className="min-w-0"><h2 className="text-xs font-medium text-muted-foreground">Folders</h2>
        <p className="truncate text-xs text-muted-foreground/80" title={accountLabel}>{accountLabel}</p></div>
      <Button variant="ghost" size="icon-xs" className="shrink-0" onClick={onManage} aria-label="Manage folders"><FolderCog aria-hidden="true" /></Button>
    </div>
    {folders.length >= FILTER_FROM && <div className="relative mx-3 mb-1 mt-1"><Search aria-hidden="true" className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
      <Input className="h-9 pl-8 touch:h-10" aria-label="Find a folder" placeholder="Find a folder" value={search} onChange={event => setSearch(event.target.value)} /></div>}
    <nav ref={list} aria-label="Mail folders" className="min-h-0 flex-1 overflow-y-auto pb-3">
      <PanelGroup className="py-1">{builtins.map(folder => dropTargets.includes(folder.id)
        ? <DropTarget key={folder.id} id={folder.id} label={folder.label} disabled={false}>{item(folder)}</DropTarget> : item(folder))}</PanelGroup>
      {own.some(matches) && <PanelGroup className="py-1">
        {own.filter(folder => dropTargets.includes(folder.id)).map(folder => <OuterDropTarget key={folder.id} id={folder.id} label={folder.label} node={() => rows.current.get(folder.id)} />)}
        {/* A filtered list shows only some of the pinned folders, so nothing is put in order there. */}
        <SortableBoard rows places getId={folderId} getName={folderName} canDrag={folder => canPin && !query && !!folder.pin} onMove={move}
          onDrop={folder => isPinned(folder) ? unpin(folder) : pinAt(folder, null)}
          columns={[{ id: PINNED, label: 'Pinned folders', items: pinned.filter(matches), empty: NOTHING }, { id: MORE, label: 'More folders', items: open ? more.filter(matches) : [], empty: NOTHING, unordered: true }]}
          layout={(column, moved) => <>
            {column(PINNED)}
            {/* The fold is the line between the two: a folder let go on it crosses it. */}
            <DropTarget id={MORE} label="More folders" disabled={!moved}>
              <button type="button" className="flex w-full items-center gap-2 rounded-full px-3.5 py-1.5 text-xs text-muted-foreground touch:min-h-11 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-expanded={open} onClick={() => onMoreOpen(!moreOpen)}>
                {open ? <ChevronDown aria-hidden="true" className="h-3 w-3" /> : <ChevronRight aria-hidden="true" className="h-3 w-3" />} More folders ({more.filter(matches).length})
              </button>
            </DropTarget>
            {column(MORE)}
          </>}>
          {ownRow}
        </SortableBoard>
      </PanelGroup>}
      {!folders.some(matches) && <p className="px-4 py-2 text-sm text-muted-foreground">No matching folders.</p>}
    </nav>
  </section>;
}
