import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEventHandler, type MutableRefObject, type ReactNode } from 'react';
import {
  DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, pointerWithin, useDroppable, useSensor, useSensors,
  type Announcements, type CollisionDetection, type DragEndEvent, type UniqueIdentifier,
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
}

/** A drop: into another column (`index` null), or at a new place within its own. */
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
}

interface Props<T> {
  columns: readonly BoardColumn<T>[];
  getId: (item: T) => string;
  getName: (item: T) => string;
  canDrag: (item: T) => boolean;
  /** False where the order within a column is not this person's to change: cards then move between columns only. */
  canSort?: boolean;
  onMove: (move: BoardMove<T>) => void;
  children: (item: T, drag: BoardCardDrag) => ReactNode;
}

const COLUMN = 'column:';
const INSTRUCTIONS = { draggable: 'Press Space to pick up, the arrow keys to move, Space to drop, Escape to cancel.' };
const keepPlaces = () => null;
// The column or card under the pointer; the keyboard has no pointer and takes the nearest.
const collisions: CollisionDetection = args => { const under = pointerWithin(args); return under.length ? under : closestCenter(args); };

export function SortableBoard<T>({ columns, getId, getName, canDrag, canSort = true, onMove, children }: Props<T>) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [active, setActive] = useState<T | null>(null);
  const [over, setOver] = useState<string | null>(null);
  // A card dropped in another column with the keyboard is a new element there; its handle takes the focus the old one held.
  const dropped = useRef<UniqueIdentifier | null>(null);
  const columnOf = useCallback((id: UniqueIdentifier | undefined) => columns.find(column => COLUMN + column.id === id || column.items.some(item => getId(item) === id)), [columns, getId]);
  const itemOf = useCallback((id: UniqueIdentifier) => columns.flatMap(column => column.items).find(item => getId(item) === id), [columns, getId]);

  const announcements = useMemo<Announcements>(() => {
    const name = (id: UniqueIdentifier) => { const item = itemOf(id); return item ? getName(item) : 'Card'; };
    const place = (id: UniqueIdentifier, column: BoardColumn<T>) => `position ${column.items.findIndex(item => getId(item) === id) + 1} of ${column.items.length} in ${column.label}`;
    return {
      onDragStart: ({ active }) => `Picked up ${name(active.id)} in ${columnOf(active.id)?.label}.`,
      onDragOver: ({ active, over }) => {
        const from = columnOf(active.id), to = columnOf(over?.id);
        if (!to) return `${name(active.id)} is over no column.`;
        if (to !== from) return `${name(active.id)} is over ${to.label}.`;
        return canSort && over && over.id !== active.id && !String(over.id).startsWith(COLUMN) ? `${name(active.id)} is at ${place(over.id, to)}.` : undefined;
      },
      onDragEnd: ({ active, over }) => {
        const from = columnOf(active.id), to = columnOf(over?.id);
        if (!to || !from) return `${name(active.id)} stays in ${from?.label}.`;
        if (to !== from) return `${name(active.id)} moved to ${to.label}.`;
        return canSort && over && over.id !== active.id && !String(over.id).startsWith(COLUMN) ? `${name(active.id)} dropped at ${place(over.id, to)}.` : `${name(active.id)} stays in ${from.label}.`;
      },
      onDragCancel: ({ active }) => `Moving cancelled. ${name(active.id)} stays in ${columnOf(active.id)?.label}.`,
    };
  }, [columnOf, itemOf, getId, getName, canSort]);

  const end = ({ active, over, activatorEvent }: DragEndEvent) => {
    const item = itemOf(active.id), from = columnOf(active.id), to = columnOf(over?.id);
    setActive(null);
    setOver(null);
    if (!item || !from || !to || !over) return;
    dropped.current = to !== from && isKeyboardEvent(activatorEvent) ? active.id : null;
    if (to !== from) { onMove({ item, from: from.id, to: to.id, index: null }); return; }
    const index = to.items.findIndex(entry => getId(entry) === over.id);
    if (canSort && index !== -1 && over.id !== active.id) onMove({ item, from: from.id, to: to.id, index });
  };

  return (
    <DndContext sensors={sensors} collisionDetection={collisions} accessibility={{ announcements, screenReaderInstructions: INSTRUCTIONS }}
      onDragStart={({ active }) => setActive(itemOf(active.id) ?? null)} onDragOver={({ over }) => setOver(columnOf(over?.id)?.id ?? null)}
      onDragEnd={end} onDragCancel={() => { setActive(null); setOver(null); }}>
      {/* Side by side from 768 px, scrolling sideways inside the board when the columns do not fit; under each other on a phone. */}
      <div className="grid gap-5 md:grid-flow-col md:auto-cols-[minmax(18rem,24rem)] md:gap-4 md:overflow-x-auto md:pb-2">
        {columns.map(column => (
          <Column key={column.id} column={column} ids={column.items.map(getId)} over={over === column.id} sorts={canSort}>
            {column.items.map(item => (
              <Card key={getId(item)} id={getId(item)} draggable={canDrag(item)} reducedMotion={reducedMotion} dropped={dropped}>{drag => children(item, drag)}</Card>
            ))}
          </Column>
        ))}
      </div>
      <DragOverlay dropAnimation={reducedMotion ? null : undefined}>
        {/* A picture of the card: its real controls stay in the column, so a screen reader meets them once. */}
        {active && <ul aria-hidden="true">{children(active, { card: {}, handle: null, dragging: false, overlay: true })}</ul>}
      </DragOverlay>
    </DndContext>
  );
}

function Column<T>({ column, ids, over, sorts, children }: { column: BoardColumn<T>; ids: string[]; over: boolean; sorts: boolean; children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id: COLUMN + column.id });
  return (
    <section aria-label={column.label} className="flex min-w-0 flex-col rounded-card bg-card p-2">
      <h2 className="flex min-h-9 items-center gap-2 px-2.5 pb-1 text-sm font-semibold">
        {column.heading ?? <>{column.label}<span className="text-xs font-normal tabular-nums text-muted-foreground">{column.items.length}</span></>}
      </h2>
      <SortableContext items={ids} strategy={sorts ? verticalListSortingStrategy : keepPlaces}>
        <ul ref={setNodeRef} className={cn('flex-1 space-y-2 rounded-row', over && 'ring-2 ring-accent ring-offset-4 ring-offset-card')}>
          {children}
          {!column.items.length && <li className="px-2.5 py-2 text-sm text-muted-foreground">Nothing here</li>}
        </ul>
      </SortableContext>
      {column.footer}
    </section>
  );
}

function Card({ id, draggable, reducedMotion, dropped, children }: { id: string; draggable: boolean; reducedMotion: boolean; dropped: MutableRefObject<UniqueIdentifier | null>; children: (drag: BoardCardDrag) => ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled: { draggable: !draggable } });
  const handle = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (dropped.current !== id) return;
    dropped.current = null;
    if (document.activeElement === document.body) handle.current?.focus();
  }, [id, dropped]);
  // The mouse grips the whole card; touch and the keyboard only the handle, which is a real button (dnd-kit's role goes).
  const { onMouseDown, ...onHandle } = listeners ?? {};
  const { role: _role, ...handleAttributes } = attributes;
  void _role;
  return <>{children({
    setNodeRef, dragging: isDragging, overlay: false,
    style: { transform: CSS.Transform.toString(transform), transition: reducedMotion ? undefined : transition },
    card: draggable ? { onMouseDown: onMouseDown as MouseEventHandler<HTMLElement> } : {},
    handle: draggable ? { ref: node => { handle.current = node; setActivatorNodeRef(node); }, ...handleAttributes, ...onHandle } : null,
  })}</>;
}
