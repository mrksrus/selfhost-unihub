import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEventHandler, type MutableRefObject, type ReactNode, type TouchEventHandler } from 'react';
import {
  DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, pointerWithin, useDroppable, useSensor, useSensors,
  type Announcements, type CollisionDetection, type DragEndEvent, type DragMoveEvent, type Over, type UniqueIdentifier,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS, isKeyboardEvent } from '@dnd-kit/utilities';
import { useMediaQuery } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import type { HandleProps } from '@/components/ui/sortable-list';
import { t } from '@/i18n';

// Columns of cards a person moves between and within. With a mouse the whole
// card is picked up after 4 px; on a touch screen its ≡ handle after a 250 ms
// hold, or the whole card where it shows no handle (a swipe scrolls the
// page); with the keyboard, Space on the handle
// picks it up, the arrow keys move it, Space drops it and Escape cancels.
// The card under the pointer is a copy that keeps its content; its place
// stays outlined, and the column under it takes the accent ring. A drop in
// another column only says which column: where the card stands there is the
// owner's order, not the pointer's.

export interface BoardColumn<T> {
  id: string;
  /** The column's name, for its region and the announcements. */
  label: string;
  items: readonly T[];
  /** Shown in place of the name and count. */
  heading?: ReactNode;
  footer?: ReactNode;
  /** Shown in place of the cards while the column is empty. */
  empty?: ReactNode;
  /** The column keeps an order of its own (by name, say), so a card only joins it; with `places` no line shows. */
  unordered?: boolean;
}

/** Where on a card the moved one is held: above or below it, or on it. */
export type Band = 'before' | 'onto' | 'after';

/** A drop: into another column (`index` null; with `places`, where the line stood), or at a new place within its own. */
export interface BoardMove<T> { item: T; from: string; to: string; index: number | null }

/** What a card needs from the board: its ref and style, the mouse's grip on the whole card, the handle's props (null where it cannot be moved) and its drag state. */
export interface BoardCardDrag {
  setNodeRef?: (node: HTMLElement | null) => void;
  style?: CSSProperties;
  card: { onMouseDown?: MouseEventHandler<HTMLElement>; onTouchStart?: TouchEventHandler<HTMLElement> };
  handle: HandleProps | null;
  /** This is the card's outlined place while its copy is being moved. */
  dragging: boolean;
  /** This is the copy under the pointer. */
  overlay: boolean;
  /** With `places`: the moved card would go just above or below this one (the card draws the line) or onto it (the card draws the ring). */
  line?: Band;
}

interface Props<T> {
  columns: readonly BoardColumn<T>[];
  getId: (item: T) => string;
  getName: (item: T) => string;
  canDrag: (item: T) => boolean;
  /** False where the order within a column is not this person's to change: cards then move between columns only. */
  canSort?: boolean;
  onMove: (move: BoardMove<T>) => void;
  /** A card was picked up, as it stood then: by the time it is let go the columns may show it changed. */
  onPick?: (item: T) => void;
  /** Whether a card may go to another column; its own column always takes it. */
  canMoveTo?: (item: T, column: string) => boolean;
  /** A card let go over a DropTarget outside the columns. */
  onDrop?: (item: T, target: string) => void;
  /** Cards keep their places while one is moved, and a line shows where it would go, in another column too. */
  places?: boolean;
  /**
   * With `places` and a pointer: whether the moved card may be let go `onto` this card (its middle half), or `before` or
   * `after` it in a column that keeps an order of its own. Letting go there calls `onDropOn` instead of `onMove`.
   */
  canDropOn?: (item: T, on: T, band: Band) => boolean;
  onDropOn?: (item: T, on: T, band: Band) => void;
  /** On a touch screen a 250 ms hold grips the whole card, as the mouse does: for cards that show no handle there. */
  holdCard?: boolean;
  /** Rows of a page rather than cards: the mouse grips the handle only, and a pointer let go outside every column and target changes nothing. */
  rows?: boolean;
  /** Lays the drag area out where it is wider than the columns (a page with its sidebar): `column(id)` draws one column's cards; `active` is the card being moved. */
  layout?: (column: (id: string) => ReactNode, active: T | null) => ReactNode;
  children: (item: T, drag: BoardCardDrag) => ReactNode;
}

const COLUMN = 'column:';
const INSTRUCTIONS = { draggable: t('Press Space to pick up, the arrow keys to move, Space to drop, Escape to cancel.') };
const keepPlaces = () => null;
// A DropTarget's id and name; a card or column carries other data.
const targetOf = (over: Over | null) => over?.data.current?.target ? over.data.current as { target: string; label: string } : undefined;

export function SortableBoard<T>({ columns, getId, getName, canDrag, canSort = true, onMove, onPick, canMoveTo, onDrop, places = false, canDropOn, onDropOn, holdCard = false, rows = false, layout, children }: Props<T>) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [active, setActive] = useState<T | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [line, setLine] = useState<{ id: string; band: Band } | null>(null);
  // Where the pointer is, as the collision check last saw it; null with the keyboard.
  const pointer = useRef<{ x: number; y: number } | null>(null);
  // A card dropped in another column with the keyboard is a new element there; its handle takes the focus the old one held.
  const dropped = useRef<UniqueIdentifier | null>(null);
  const columnOf = useCallback((id: UniqueIdentifier | undefined) => columns.find(column => COLUMN + column.id === id || column.items.some(item => getId(item) === id)), [columns, getId]);
  const itemOf = useCallback((id: UniqueIdentifier) => columns.flatMap(column => column.items).find(item => getId(item) === id), [columns, getId]);
  // Only what the card may go to; the column or card under the pointer, else (the keyboard, which has no pointer and never reaches a target) the nearest.
  const collisions = useCallback<CollisionDetection>(args => {
    pointer.current = args.pointerCoordinates;
    const item = itemOf(args.active.id), from = columnOf(args.active.id);
    const allowed = args.droppableContainers.filter(entry => {
      if (entry.data.current?.target) return !!args.pointerCoordinates;
      const column = columnOf(entry.id);
      return !item || !column || column === from || (canMoveTo?.(item, column.id) ?? true);
    });
    // Cards before columns: the middle card of three is as near to the keyboard's place as the column around it, and the first of a tie wins.
    const scoped = { ...args, droppableContainers: [...allowed].sort((a, b) => Number(String(a.id).startsWith(COLUMN)) - Number(String(b.id).startsWith(COLUMN))) };
    const under = pointerWithin(scoped);
    return under.length || (rows && args.pointerCoordinates) ? under : closestCenter(scoped);
  }, [itemOf, columnOf, canMoveTo, rows]);

  // With `places`: the card the moved one is held at, the band of it and the place that gives the moved card in that column
  // (`on`: the card it would be let go on instead); null over no card and where nothing would change.
  const placeOf = useCallback(({ active, over }: Pick<DragMoveEvent, 'active' | 'over'>) => {
    const from = columnOf(active.id), to = columnOf(over?.id), item = itemOf(active.id);
    const on = over && over.id !== active.id ? to?.items.find(entry => getId(entry) === over.id) : undefined;
    if (!places || !over || !from || !to || !item || !on) return null;
    const ids = to.items.map(getId), was = ids.indexOf(String(active.id));
    // A card's outer quarters are "between" (above or below it), its middle half "onto" it where the card takes that; else the middle counts to the nearer side.
    const part = pointer.current && (pointer.current.y - over.rect.top) / over.rect.height;
    // The keyboard steps from card to card: past the cards below it, before the ones above.
    const side: Band = part !== null ? (part < 0.5 ? 'before' : 'after') : to === from && ids.indexOf(String(over.id)) > was ? 'after' : 'before';
    const band: Band = part !== null && part >= 0.25 && part < 0.75 && canDropOn?.(item, on, 'onto') ? 'onto' : side;
    // In a column that keeps its own order no place can be chosen: a card only goes on another, or joins the column.
    if (band === 'onto' || to.unordered) return band === 'onto' || (part !== null && canDropOn?.(item, on, band)) ? { id: String(over.id), band, on, index: null } : null;
    const index = ids.filter(id => id !== active.id).indexOf(String(over.id)) + (band === 'after' ? 1 : 0);
    return to === from && index === was ? null : { id: String(over.id), band, on: null, index };
  }, [places, columnOf, itemOf, getId, canDropOn]);

  // Outside `places` a column that keeps its own order takes no place within it.
  const sortsIn = useCallback((column: BoardColumn<T>) => canSort && (places || !column.unordered), [canSort, places]);

  const announcements = useMemo<Announcements>(() => {
    const name = (id: UniqueIdentifier) => { const item = itemOf(id); return item ? getName(item) : t('Card'); };
    const place = (id: UniqueIdentifier, column: BoardColumn<T>) => t('position {position} of {count} in {label}', { position: column.items.findIndex(item => getId(item) === id) + 1, count: column.items.length, label: column.label });
    return {
      onDragStart: ({ active }) => { const column = columnOf(active.id); return column ? t('Picked up {name}, {place}.', { name: name(active.id), place: place(active.id, column) }) : undefined; },
      onDragOver: ({ active, over }) => {
        const from = columnOf(active.id), to = columnOf(over?.id), target = targetOf(over), on = placeOf({ active, over })?.on;
        if (target) return t('{name} is over {label}.', { name: name(active.id), label: target.label });
        if (on) return t('{name} is at {other}.', { name: name(active.id), other: getName(on) });
        if (!to) return t('{name} is over no column.', { name: name(active.id) });
        if (to !== from) return t('{name} is over {label}.', { name: name(active.id), label: to.label });
        return sortsIn(to) && over && over.id !== active.id && !String(over.id).startsWith(COLUMN) ? t('{name} moved to {place}.', { name: name(active.id), place: place(over.id, to) }) : undefined;
      },
      onDragEnd: ({ active, over }) => {
        const from = columnOf(active.id), to = columnOf(over?.id), target = targetOf(over), held = placeOf({ active, over });
        if (target) return t('{name} dropped on {label}.', { name: name(active.id), label: target.label });
        if (held?.on) return held.band === 'onto' ? t('{name} dropped on {other}.', { name: name(active.id), other: getName(held.on) }) : t('{name} dropped beside {other}.', { name: name(active.id), other: getName(held.on) });
        if (!to || !from) return t('{name} stays in {label}.', { name: name(active.id), label: from?.label ?? '' });
        if (to !== from) return t('{name} moved to {label}.', { name: name(active.id), label: to.label });
        return sortsIn(to) && over && over.id !== active.id && !String(over.id).startsWith(COLUMN) ? t('{name} dropped at {place}.', { name: name(active.id), place: place(over.id, to) }) : t('{name} stays in {label}.', { name: name(active.id), label: from.label });
      },
      onDragCancel: ({ active }) => t('Moving cancelled. {name} stays in {label}.', { name: name(active.id), label: columnOf(active.id)?.label ?? '' }),
    };
  }, [columnOf, itemOf, placeOf, getId, getName, sortsIn]);

  // Asked on every move and when another card comes under the pointer, which the board learns one step after the move that brought it there.
  const showLine = (event: Pick<DragMoveEvent, 'active' | 'over'>) => {
    const place = placeOf(event);
    setLine(shown => shown?.id === place?.id && shown?.band === place?.band ? shown : place && { id: place.id, band: place.band });
  };

  const end = ({ active, over, activatorEvent }: DragEndEvent) => {
    const item = itemOf(active.id), from = columnOf(active.id), to = columnOf(over?.id);
    setActive(null);
    setOver(null);
    setLine(null);
    const target = targetOf(over);
    if (item && target) { onDrop?.(item, target.target); return; }
    if (!item || !from || !to || !over) return;
    dropped.current = to !== from && isKeyboardEvent(activatorEvent) ? active.id : null;
    if (places) {
      const place = placeOf({ active, over });
      if (place?.on) onDropOn?.(item, place.on, place.band);
      else if (to !== from || place) onMove({ item, from: from.id, to: to.id, index: place?.index ?? null });
      return;
    }
    if (to !== from) { onMove({ item, from: from.id, to: to.id, index: null }); return; }
    const index = to.items.findIndex(entry => getId(entry) === over.id);
    if (sortsIn(to) && index !== -1 && over.id !== active.id) onMove({ item, from: from.id, to: to.id, index });
  };

  const cards = (column: BoardColumn<T>) => (
    <Cards column={column} ids={column.items.map(getId)} over={over === column.id && (!places || (!!column.unordered && !line && !(active && column.items.includes(active))))} sorts={sortsIn(column) && !places} tight={places}>
      {column.items.map(item => (
        <Card key={getId(item)} id={getId(item)} draggable={canDrag(item)} grip={rows ? 'handle' : 'card'} hold={holdCard} reducedMotion={reducedMotion} dropped={dropped}>
          {drag => children(item, line?.id === getId(item) ? { ...drag, line: line.band } : drag)}
        </Card>
      ))}
    </Cards>
  );
  const column = (id: string) => { const found = columns.find(entry => entry.id === id); return found && cards(found); };

  return (
    <DndContext sensors={sensors} collisionDetection={collisions} accessibility={{ announcements, screenReaderInstructions: INSTRUCTIONS }}
      onDragStart={({ active }) => { const item = itemOf(active.id) ?? null; dropped.current = null; setActive(item); if (item) onPick?.(item); }} onDragOver={event => { setOver(columnOf(event.over?.id)?.id ?? null); if (places) showLine(event); }}
      onDragMove={places ? showLine : undefined} onDragEnd={end} onDragCancel={() => { setActive(null); setOver(null); setLine(null); }}>
      {layout ? layout(column, active) : (
        // Side by side from 768 px, scrolling sideways inside the board when the columns do not fit; under each other on a phone.
        <div className="grid gap-5 md:grid-flow-col md:auto-cols-[minmax(18rem,24rem)] md:gap-4 md:overflow-x-auto md:pb-2">
          {columns.map(entry => (
            <section key={entry.id} aria-label={entry.label} className="flex min-w-0 flex-col rounded-card bg-card p-2">
              <h2 className="flex min-h-9 items-center gap-2 px-2.5 pb-1 text-sm font-semibold">
                {entry.heading ?? <>{entry.label}<span className="text-xs font-normal tabular-nums text-muted-foreground">{entry.items.length}</span></>}
              </h2>
              {cards(entry)}
              {entry.footer}
            </section>
          ))}
        </div>
      )}
      <DragOverlay dropAnimation={reducedMotion ? null : undefined}>
        {/* A picture of the card: its real controls stay in the column, so a screen reader meets them once. */}
        {active && <ul aria-hidden="true">{children(active, { card: {}, handle: null, dragging: false, overlay: true })}</ul>}
      </DragOverlay>
    </DndContext>
  );
}

function Cards<T>({ column, ids, over, sorts, tight, children }: { column: BoardColumn<T>; ids: string[]; over: boolean; sorts: boolean; tight: boolean; children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id: COLUMN + column.id });
  return (
    <SortableContext items={ids} strategy={sorts ? verticalListSortingStrategy : keepPlaces}>
      <ul ref={setNodeRef} className={cn('flex-1 rounded-row', tight ? 'space-y-0.5' : 'space-y-2', over && (tight ? 'ring-2 ring-accent' : 'ring-2 ring-accent ring-offset-4 ring-offset-card'))}>
        {children}
        {!column.items.length && (column.empty ?? <li className="px-2.5 py-2 text-sm text-muted-foreground">{t('Nothing here')}</li>)}
      </ul>
    </SortableContext>
  );
}

/** A place outside the columns that takes a card, such as a list in the sidebar; `disabled` where the card being moved cannot go. */
export function DropTarget({ id, label, disabled, children }: { id: string; label: string; disabled: boolean; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `target:${id}`, disabled, data: { target: id, label } });
  return <div ref={setNodeRef} className={cn('rounded-[17px]', isOver && 'ring-2 ring-accent')}>{children}</div>;
}

/**
 * A DropTarget of the drag area around a board, for an element drawn inside the board (where a DropTarget would belong
 * to the board's own drags): `node` finds the element after each draw, and it carries `data-over` while something is over it.
 */
export function OuterDropTarget({ id, label, node }: { id: string; label: string; node: () => HTMLElement | null | undefined }) {
  const { setNodeRef, isOver } = useDroppable({ id: `target:${id}`, data: { target: id, label } });
  useEffect(() => { const element = node() ?? null; setNodeRef(element); element?.toggleAttribute('data-over', isOver); });
  return null;
}

function Card({ id, draggable, grip, hold, reducedMotion, dropped, children }: { id: string; draggable: boolean; grip: 'card' | 'handle'; hold: boolean; reducedMotion: boolean; dropped: MutableRefObject<UniqueIdentifier | null>; children: (drag: BoardCardDrag) => ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled: { draggable: !draggable } });
  const handle = useRef<HTMLElement | null>(null);
  // Kept until the next drag: a refused move draws the card anew in its old column, and its handle takes the focus again.
  useEffect(() => {
    if (dropped.current === id && document.activeElement === document.body) handle.current?.focus();
  }, [id, dropped]);
  // The mouse grips the whole card (or only the handle, for rows); touch and the keyboard only the handle, which is a real button (dnd-kit's role goes). With `hold` a touch grips the card too.
  const { onMouseDown, ...onHandle } = listeners ?? {};
  const { role: _role, ...handleAttributes } = attributes;
  void _role;
  return <>{children({
    setNodeRef, dragging: isDragging, overlay: false,
    style: { transform: CSS.Transform.toString(transform), transition: reducedMotion ? undefined : transition },
    card: draggable && grip === 'card' ? { onMouseDown: onMouseDown as MouseEventHandler<HTMLElement>, ...(hold ? { onTouchStart: onHandle.onTouchStart as TouchEventHandler<HTMLElement> } : {}) } : {},
    handle: draggable ? { ref: node => { handle.current = node; setActivatorNodeRef(node); }, ...handleAttributes, ...(grip === 'card' ? onHandle : listeners) } : null,
  })}</>;
}
