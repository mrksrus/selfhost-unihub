import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEventHandler, type MutableRefObject, type ReactNode } from 'react';
import {
  DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, pointerWithin, useDroppable, useSensor, useSensors,
  type Announcements, type CollisionDetection, type DragEndEvent, type DragMoveEvent, type Over, type UniqueIdentifier,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS, isKeyboardEvent } from '@dnd-kit/utilities';
import { useMediaQuery } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import type { HandleProps } from '@/components/ui/sortable-list';

// Columns of cards a person moves between and within. With a mouse the whole
// card is picked up after 4 px; on a touch screen its ≡ handle after a 250 ms
// hold (a swipe scrolls the page); with the keyboard, Space on the handle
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
  /** With `places`: the column keeps an order of its own (by name, say), so a card only joins it and no line shows. */
  unordered?: boolean;
}

/** A drop: into another column (`index` null; with `places`, where the line stood), or at a new place within its own. */
export interface BoardMove<T> { item: T; from: string; to: string; index: number | null }

/** What a card needs from the board: its ref and style, the mouse's grip on the whole card, the handle's props (null where it cannot be moved) and its drag state. */
export interface BoardCardDrag {
  setNodeRef?: (node: HTMLElement | null) => void;
  style?: CSSProperties;
  card: { onMouseDown?: MouseEventHandler<HTMLElement> };
  handle: HandleProps | null;
  /** This is the card's outlined place while its copy is being moved. */
  dragging: boolean;
  /** This is the copy under the pointer. */
  overlay: boolean;
  /** With `places`: the moved card would go just above or below this one; the card draws the line. */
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
  /** Whether a card may go to another column; its own column always takes it. */
  canMoveTo?: (item: T, column: string) => boolean;
  /** A card let go over a DropTarget outside the columns. */
  onDrop?: (item: T, target: string) => void;
  /** Cards keep their places while one is moved, and a line shows where it would go, in another column too. */
  places?: boolean;
  /** Rows of a page rather than cards: the mouse grips the handle only, and a pointer let go outside every column and target changes nothing. */
  rows?: boolean;
  /** Lays the drag area out where it is wider than the columns (a page with its sidebar): `column(id)` draws one column's cards; `active` is the card being moved. */
  layout?: (column: (id: string) => ReactNode, active: T | null) => ReactNode;
  children: (item: T, drag: BoardCardDrag) => ReactNode;
}

const COLUMN = 'column:';
const INSTRUCTIONS = { draggable: 'Press Space to pick up, the arrow keys to move, Space to drop, Escape to cancel.' };
const keepPlaces = () => null;
// Where on a card the moved one is held: the card's outer quarters are "between" (above or below it), its middle half "onto" it.
// Nothing goes onto a card yet, so the middle counts to the nearer side.
const ONTO: boolean = false;
type Band = 'before' | 'onto' | 'after';
const bandOf = (part: number): Band => ONTO && part >= 0.25 && part < 0.75 ? 'onto' : part < 0.5 ? 'before' : 'after';
// A DropTarget's id and name; a card or column carries other data.
const targetOf = (over: Over | null) => over?.data.current?.target ? over.data.current as { target: string; label: string } : undefined;

export function SortableBoard<T>({ columns, getId, getName, canDrag, canSort = true, onMove, canMoveTo, onDrop, places = false, rows = false, layout, children }: Props<T>) {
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

  const announcements = useMemo<Announcements>(() => {
    const name = (id: UniqueIdentifier) => { const item = itemOf(id); return item ? getName(item) : 'Card'; };
    const place = (id: UniqueIdentifier, column: BoardColumn<T>) => `position ${column.items.findIndex(item => getId(item) === id) + 1} of ${column.items.length} in ${column.label}`;
    return {
      onDragStart: ({ active }) => { const column = columnOf(active.id); return column ? `Picked up ${name(active.id)}, ${place(active.id, column)}.` : undefined; },
      onDragOver: ({ active, over }) => {
        const from = columnOf(active.id), to = columnOf(over?.id), target = targetOf(over);
        if (target) return `${name(active.id)} is over ${target.label}.`;
        if (!to) return `${name(active.id)} is over no column.`;
        if (to !== from) return `${name(active.id)} is over ${to.label}.`;
        return canSort && over && over.id !== active.id && !String(over.id).startsWith(COLUMN) ? `${name(active.id)} moved to ${place(over.id, to)}.` : undefined;
      },
      onDragEnd: ({ active, over }) => {
        const from = columnOf(active.id), to = columnOf(over?.id), target = targetOf(over);
        if (target) return `${name(active.id)} dropped on ${target.label}.`;
        if (!to || !from) return `${name(active.id)} stays in ${from?.label}.`;
        if (to !== from) return `${name(active.id)} moved to ${to.label}.`;
        return canSort && over && over.id !== active.id && !String(over.id).startsWith(COLUMN) ? `${name(active.id)} dropped at ${place(over.id, to)}.` : `${name(active.id)} stays in ${from.label}.`;
      },
      onDragCancel: ({ active }) => `Moving cancelled. ${name(active.id)} stays in ${columnOf(active.id)?.label}.`,
    };
  }, [columnOf, itemOf, getId, getName, canSort]);

  // With `places`: the card the moved one is held at, the side of it and the place that gives the moved card in that column;
  // null over no card, where nothing would change, and in a column that keeps its own order.
  const placeOf = ({ active, over }: Pick<DragMoveEvent, 'active' | 'over'>) => {
    const from = columnOf(active.id), to = columnOf(over?.id);
    if (!places || !over || !from || !to || to.unordered || over.id === active.id || !to.items.some(item => getId(item) === over.id)) return null;
    const ids = to.items.map(getId), was = ids.indexOf(String(active.id));
    // The keyboard steps from card to card: past the cards below it, before the ones above.
    const band = pointer.current ? bandOf((pointer.current.y - over.rect.top) / over.rect.height) : to === from && ids.indexOf(String(over.id)) > was ? 'after' : 'before';
    const index = ids.filter(id => id !== active.id).indexOf(String(over.id)) + (band === 'after' ? 1 : 0);
    return to === from && index === was ? null : { id: String(over.id), band, index };
  };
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
      if (to !== from || place) onMove({ item, from: from.id, to: to.id, index: place?.index ?? null });
      return;
    }
    if (to !== from) { onMove({ item, from: from.id, to: to.id, index: null }); return; }
    const index = to.items.findIndex(entry => getId(entry) === over.id);
    if (canSort && index !== -1 && over.id !== active.id) onMove({ item, from: from.id, to: to.id, index });
  };

  const cards = (column: BoardColumn<T>) => (
    <Cards column={column} ids={column.items.map(getId)} over={over === column.id && (!places || !!column.unordered)} sorts={canSort && !places} tight={places}>
      {column.items.map(item => (
        <Card key={getId(item)} id={getId(item)} draggable={canDrag(item)} grip={rows ? 'handle' : 'card'} reducedMotion={reducedMotion} dropped={dropped}>
          {drag => children(item, line?.id === getId(item) ? { ...drag, line: line.band } : drag)}
        </Card>
      ))}
    </Cards>
  );
  const column = (id: string) => { const found = columns.find(entry => entry.id === id); return found && cards(found); };

  return (
    <DndContext sensors={sensors} collisionDetection={collisions} accessibility={{ announcements, screenReaderInstructions: INSTRUCTIONS }}
      onDragStart={({ active }) => { dropped.current = null; setActive(itemOf(active.id) ?? null); }} onDragOver={({ over }) => setOver(columnOf(over?.id)?.id ?? null)}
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
        {!column.items.length && (column.empty ?? <li className="px-2.5 py-2 text-sm text-muted-foreground">Nothing here</li>)}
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

function Card({ id, draggable, grip, reducedMotion, dropped, children }: { id: string; draggable: boolean; grip: 'card' | 'handle'; reducedMotion: boolean; dropped: MutableRefObject<UniqueIdentifier | null>; children: (drag: BoardCardDrag) => ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled: { draggable: !draggable } });
  const handle = useRef<HTMLElement | null>(null);
  // Kept until the next drag: a refused move draws the card anew in its old column, and its handle takes the focus again.
  useEffect(() => {
    if (dropped.current === id && document.activeElement === document.body) handle.current?.focus();
  }, [id, dropped]);
  // The mouse grips the whole card (or only the handle, for rows); touch and the keyboard only the handle, which is a real button (dnd-kit's role goes).
  const { onMouseDown, ...onHandle } = listeners ?? {};
  const { role: _role, ...handleAttributes } = attributes;
  void _role;
  return <>{children({
    setNodeRef, dragging: isDragging, overlay: false,
    style: { transform: CSS.Transform.toString(transform), transition: reducedMotion ? undefined : transition },
    card: draggable && grip === 'card' ? { onMouseDown: onMouseDown as MouseEventHandler<HTMLElement> } : {},
    handle: draggable ? { ref: node => { handle.current = node; setActivatorNodeRef(node); }, ...handleAttributes, ...(grip === 'card' ? onHandle : listeners) } : null,
  })}</>;
}
