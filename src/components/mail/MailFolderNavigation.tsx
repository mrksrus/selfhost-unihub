import { useLayoutEffect, useRef, useState, type CSSProperties, type HTMLAttributes } from 'react';
import { ChevronDown, ChevronRight, FolderCog, Pin, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PanelGroup, PanelItem } from '@/components/layout/PageShell';
import { usePagePanel } from '@/components/layout/page-panel';
import { DropTarget, OuterDropTarget, SortableBoard, type Band, type BoardCardDrag, type BoardMove } from '@/components/ui/sortable-board';
import { DragHandle, type HandleProps } from '@/components/ui/sortable-list';
import { useQueryClient } from '@tanstack/react-query';
import { useMoveFolder, usePinFolders } from '@/hooks/use-mail-queries';
import { mailQueryKeys, type MailFolder } from '@/lib/mail-api';
import { cn } from '@/lib/utils';
import { folderDestinations, folderMenu, type MailFolderItem } from '@/components/mail/mail-page-model';
import { PendingDot } from '@/components/mail/MailPendingMark';
import { t } from '@/i18n';

type Folder = Pick<MailFolderItem, 'id' | 'label' | 'icon' | 'pin' | 'name' | 'parent' | 'container' | 'site' | 'moving'>;
type Props = {
  folders: Folder[]; systemIds: string[]; selectedFolder: string; accountLabel: string;
  unreadByFolder: Record<string, number>;
  onSelect: (id: string) => void; onManage: () => void;
  /** The folders a dragged message can be dropped on (inside a MailDragArea). */
  dropTargets?: string[];
  /** "More folders" is open (kept on the device by the page). */
  moreOpen: boolean; onMoreOpen: (open: boolean) => void;
  /** Folders can be pinned, put in order and moved (not offline). */
  canPin: boolean;
};

// A filter field only helps once the list is long.
const FILTER_FROM = 12;
const PINNED = 'pinned', MORE = 'more';
const folderId = (folder: Folder) => folder.id;
const folderName = (folder: Folder) => folder.label;
const ownName = (folder: Folder) => folder.name ?? folder.label;
const isPinned = (folder: Folder) => folder.pin != null && folder.pin.place !== null;
const NOTHING = <></>;
// The folders whose subfolders are folded away, kept on the device.
const FOLDED = 'unihub:mail:folded-folders';
const readFolded = (): string[] => { try { const ids = JSON.parse(localStorage.getItem(FOLDED) || '[]'); return Array.isArray(ids) ? ids : []; } catch { return []; } };

/**
 * Mail's folders: the system folders, the pinned folders in the person's order, then the rest under "More folders",
 * subfolders under their parent. A parent folds with its twist; a level that only holds folders is a row that only folds.
 * A folder of one's own is pinned by its pin or by dragging it above "More folders" (the mouse after 4 px, a finger
 * after a hold), and unpinned by its pin or by dragging it back; a pinned folder's handle takes the keyboard.
 * A folder on a mail server is moved there by dragging it: onto the middle of a folder of its account to stand inside it
 * (the row takes the ring), or under "More folders" to a line, which shows where letting go would give it the level of the
 * row it stands against. The list waits for the mail server: the folder keeps its place, marked, until that has answered.
 */
export default function MailFolderNavigation({ folders, systemIds, selectedFolder, accountLabel,
  unreadByFolder, onSelect, onManage, dropTargets = [], moreOpen, onMoreOpen, canPin }: Props) {
  const [search, setSearch] = useState('');
  const { nested } = usePagePanel();
  const pins = usePinFolders();
  const queryClient = useQueryClient();
  const mover = useMoveFolder();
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
  const open = moreOpen || !!query;
  const [folded, setFolded] = useState(readFolded);
  const fold = (id: string) => setFolded(ids => {
    const next = ids.includes(id) ? ids.filter(other => other !== id) : [...ids, id];
    try { localStorage.setItem(FOLDED, JSON.stringify(next)); } catch { /* Storage may be disabled. */ }
    return next;
  });
  // The rest as a tree: a folder stands under its parent while that one is listed here too; one whose parent is
  // pinned or a system folder stands at the top with its whole name. A search lists the folders it finds, flat.
  const tree = new Map(folderMenu(own.filter(folder => !isPinned(folder))).map(row => [row.folder.id, row]));
  const parents = new Set([...tree.values()].filter(row => row.depth).map(row => row.folder.parent!));
  const hidden = (folder: Folder): boolean => !!tree.get(folder.id)?.depth && (folded.includes(folder.parent!) || hidden(tree.get(folder.parent!)!.folder));
  const more = [...tree.values()].map(row => row.folder).filter(folder => query ? !folder.container && matches(folder) : !hidden(folder));
  const moreCount = [...tree.values()].filter(row => !row.folder.container && matches(row.folder)).length;

  // The folder's account keeps the pinned folders of that account, in the order now shown.
  const save = (folder: Folder, order: Folder[]) => {
    const account = folder.pin!.account;
    const refs = order.filter(entry => entry.pin!.account === account).map(entry => entry.pin!.ref);
    // What the account pins and this view lists under another account, or not at all, keeps its place.
    const listed = new Set(folders.filter(entry => entry.pin?.account === account).map(entry => entry.pin!.ref));
    const unlisted = (queryClient.getQueryData<MailFolder[]>(mailQueryKeys.folders) ?? []).filter(stored => stored.pins?.[account] !== undefined && !listed.has(`folder:${stored.id}`));
    for (const stored of unlisted.sort((a, b) => a.pins![account] - b.pins![account])) refs.splice(stored.pins![account], 0, `folder:${stored.id}`);
    pins.mutate({ account, refs });
  };
  const pinAt = (folder: Folder, index: number | null) => { const rest = pinned.filter(entry => entry.id !== folder.id); save(folder, [...rest.slice(0, index ?? rest.length), folder, ...rest.slice(index ?? rest.length)]); };
  const unpin = (folder: Folder) => save(folder, pinned.filter(entry => entry.id !== folder.id));
  const move = ({ item, to, index }: BoardMove<Folder>) => { if (to === PINNED) pinAt(item, index); else unpin(item); };
  // Where `folder` would stand when let go at `at`: inside it (`onto`), or beside it, on the level that row shows (null: the top level).
  // Undefined where that is its place already or not allowed: itself, its own subfolders, a system folder, another account's
  // folder, a row whose level the list does not show, and while a move of the account runs.
  const placeAt = (folder: Folder, at: Folder, band: Band): Folder | null | undefined => {
    const from = folder.site, to = at.site;
    if (!from || !to || own.some(other => other.moving && other.site?.account === from.account)) return undefined;
    const places = folderDestinations(own, folder);
    if (!places.includes(at)) return undefined;
    if (band === 'onto') return to.id === from.parent ? undefined : at;
    const row = tree.get(at.id);
    if (isPinned(folder) || !row || (!row.depth && to.parent) || to.parent === from.parent) return undefined;
    return to.parent ? places.find(other => other.site!.id === to.parent) : null;
  };
  const moveTo = (folder: Folder, at: Folder, band: Band) => {
    const into = placeAt(folder, at, band);
    if (into !== undefined) mover.mutate({ slug: folder.id, label: ownName(folder), parentId: into?.site!.id ?? null, parentLabel: into ? ownName(into) : undefined, back: { parentId: folder.site!.parent } });
  };

  const item = (folder: Folder, control?: JSX.Element, text = folder.label, indent?: string) => (
    <PanelItem key={folder.id} icon={folder.moving ? PendingDot : folder.icon} active={selectedFolder === folder.id} onSelect={() => onSelect(folder.id)} tall control={control} title={control && folder.label}
      count={folder.id !== 'all' ? unreadByFolder[folder.id] || 0 : 0} countLabel={count => t('{count} unread', { count })} indent={indent}>
      {text}{folder.moving && <span className="sr-only">{t(', waiting for the mail server')}</span>}
    </PanelItem>
  );
  const ownRow = (folder: Folder, drag: BoardCardDrag) => {
    const { onMouseDown, onTouchStart, ref, ...keys } = drag.handle ?? ({} as Partial<HandleProps>);
    const on = isPinned(folder);
    // Under "More folders" a row stands a level in for each folder above it. A twist takes the row's left edge; where the list has parents, a finger gets 40 px for it.
    const row = on || query ? undefined : tree.get(folder.id);
    const indent = row && parents.size ? `calc(var(--twist) + ${row.depth}rem)` : undefined;
    const isOpen = !folded.includes(folder.id);
    const edge = nested ? '1rem' : '0.875rem';
    const twist = row && parents.has(folder.id) && <span className="absolute inset-y-0 flex items-center justify-center" style={{ left: `${row.depth}rem`, width: `calc(${edge} + var(--twist))` }}>
      {isOpen ? <ChevronDown aria-hidden="true" className="h-3 w-3" /> : <ChevronRight aria-hidden="true" className="h-3 w-3" />}</span>;
    // Where a dragged folder would go: the ring on the row it would stand inside, or a line at the level it would take.
    const mark = cn(drag.line === 'onto' && 'ring-2 ring-accent',
      drag.line === 'before' && 'before:pointer-events-none before:absolute before:left-[calc(0.25rem+var(--level))] before:right-1 before:-top-0.5 before:h-0.5 before:rounded-full before:bg-accent',
      drag.line === 'after' && 'after:pointer-events-none after:absolute after:left-[calc(0.25rem+var(--level))] after:right-1 after:-bottom-0.5 after:h-0.5 after:rounded-full after:bg-accent');
    const style = { ...drag.style, '--level': `${row?.depth ?? 0}rem` } as CSSProperties;
    if (folder.container) return (
      <li key={folder.id} ref={drag.setNodeRef} style={style} className={cn('relative rounded-[17px] [--twist:0rem] touch:[--twist:1.75rem]', mark)}>
        <button type="button" aria-expanded={isOpen} onClick={() => fold(folder.id)} style={{ paddingLeft: `calc(${edge} + ${indent})` }}
          className="flex w-full min-w-0 items-center gap-2.5 rounded-[17px] py-2 pr-3.5 text-left text-sm text-muted-foreground touch:py-3.5 hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {twist}<folder.icon aria-hidden="true" className="h-4 w-4 shrink-0" /><span className="min-w-0 flex-1 truncate">{row?.text}</span>
        </button>
      </li>
    );
    return (
      <li key={folder.id} ref={drag.setNodeRef} style={style} data-folder={drag.overlay ? undefined : folder.id} title={folder.moving ? t('Waiting for the mail server') : undefined} {...{ onMouseDown, onTouchStart } as HTMLAttributes<HTMLElement>}
        // A long press is the grip of a finger, not a menu.
        onContextMenu={drag.handle ? event => { if ((event.nativeEvent as PointerEvent).pointerType === 'touch') event.preventDefault(); } : undefined}
        className={cn('relative rounded-[17px] [--twist:0rem] touch:[--twist:1.75rem] data-[over]:ring-2 data-[over]:ring-accent', drag.handle && 'touch-manipulation touch:select-none touch:[-webkit-touch-callout:none]',
          drag.dragging && 'outline-dashed outline-1 -outline-offset-1 outline-muted-foreground/60 [&>*]:invisible', // The copy is narrower than a row, so the line under it shows on both sides.
          drag.overlay && 'mx-5 cursor-grabbing bg-muted shadow-lg ring-1 ring-accent', mark)}>
        {item(folder, folder.pin && canPin ? (
          // A folder that has no handle keeps the focus on its pin once the keyboard has moved it under "More folders".
          <Button ref={on ? undefined : ref} variant="ghost" size="icon-xs" aria-pressed={on} aria-label={on ? t('Unpin {label}', { label: folder.label }) : t('Pin {label}', { label: folder.label })} title={on ? t('Unpin') : t('Pin')}
            onClick={() => on ? unpin(folder) : pinAt(folder, null)}
            className={on ? 'text-accent hover:text-accent' : 'text-muted-foreground opacity-0 transition-opacity focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-100'}>
            <Pin aria-hidden="true" className={cn(on && 'fill-current')} />
          </Button>
        ) : undefined, row?.text, indent)}
        {twist && !drag.overlay && <button type="button" aria-expanded={isOpen} aria-label={t('Subfolders of {label}', { label: folder.label })} onClick={() => fold(folder.id)}
          className="absolute inset-y-0 left-0 rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" style={{ width: `calc(${edge} + var(--twist) + ${row!.depth}rem)` }}>{twist}</button>}
        {/* The mouse and a finger grip the whole row, so the handle shows only under the keyboard's focus and takes no taps. */}
        {on && drag.handle && <DragHandle ref={ref} {...keys} label={t('Move {label}', { label: folder.label })}
          className="pointer-events-none absolute left-2.5 top-1/2 h-7 w-7 -translate-y-1/2 bg-muted opacity-0 focus-visible:pointer-events-auto focus-visible:opacity-100" />}
      </li>
    );
  };
  return <section className="flex min-h-0 flex-1 flex-col" aria-label={t('Mailbox folders')}>
    <div className={cn('flex items-center justify-between gap-2 pb-1 pr-3.5 pt-2', nested ? 'pl-4' : 'pl-5')}>
      <div className="min-w-0"><h2 className="text-xs font-medium text-muted-foreground">{t('Folders')}</h2>
        <p className="truncate text-xs text-muted-foreground/80" title={accountLabel}>{accountLabel}</p></div>
      <Button variant="ghost" size="icon-xs" className="shrink-0" onClick={onManage} aria-label={t('Manage folders')}><FolderCog aria-hidden="true" /></Button>
    </div>
    {folders.length >= FILTER_FROM && <div className="relative mx-3 mb-1 mt-1"><Search aria-hidden="true" className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
      <Input className="h-9 pl-8 touch:h-10" aria-label={t('Find a folder')} placeholder={t('Find a folder')} value={search} onChange={event => setSearch(event.target.value)} /></div>}
    <nav ref={list} aria-label={t('Mail folders')} className="min-h-0 flex-1 overflow-y-auto pb-3">
      <PanelGroup className="py-1">{builtins.map(folder => dropTargets.includes(folder.id)
        ? <DropTarget key={folder.id} id={folder.id} label={folder.label} disabled={false}>{item(folder)}</DropTarget> : item(folder))}</PanelGroup>
      {own.some(matches) && <PanelGroup className="py-1">
        {own.filter(folder => dropTargets.includes(folder.id)).map(folder => <OuterDropTarget key={folder.id} id={folder.id} label={folder.label} node={() => rows.current.get(folder.id)} />)}
        {/* A filtered list shows only some of the pinned folders, so nothing is put in order there. */}
        <SortableBoard rows places getId={folderId} getName={folderName} canDrag={folder => canPin && !query && !!folder.pin && !folder.moving} onMove={move}
          canDropOn={(folder, at, band) => placeAt(folder, at, band) !== undefined} onDropOn={moveTo}
          onDrop={folder => isPinned(folder) ? unpin(folder) : pinAt(folder, null)}
          columns={[{ id: PINNED, label: t('Pinned folders'), items: pinned.filter(matches), empty: NOTHING }, { id: MORE, label: t('More folders'), items: open ? more : [], empty: NOTHING, unordered: true }]}
          layout={(column, moved) => <>
            {column(PINNED)}
            {/* The fold is the line between the two: a folder let go on it crosses it. */}
            <DropTarget id={MORE} label={t('More folders')} disabled={!moved}>
              <button type="button" className="flex w-full items-center gap-2 rounded-full px-3.5 py-1.5 text-xs text-muted-foreground touch:min-h-11 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-expanded={open} onClick={() => onMoreOpen(!moreOpen)}>
                {open ? <ChevronDown aria-hidden="true" className="h-3 w-3" /> : <ChevronRight aria-hidden="true" className="h-3 w-3" />} {t('More folders ({moreCount})', { moreCount })}
              </button>
            </DropTarget>
            {column(MORE)}
          </>}>
          {ownRow}
        </SortableBoard>
      </PanelGroup>}
      {!folders.some(matches) && <p className="px-4 py-2 text-sm text-muted-foreground">{t('No matching folders.')}</p>}
    </nav>
  </section>;
}
