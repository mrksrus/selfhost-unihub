import { useState, type MouseEventHandler, type ReactNode } from 'react';
import { DndContext, DragOverlay, MouseSensor, pointerWithin, useDraggable, useSensor, useSensors, type Announcements, type DragEndEvent, type Modifier } from '@dnd-kit/core';
import { tn } from '@/i18n';

// Messages are dragged onto a folder in the sidebar with the mouse only:
// touch and the keyboard tick the rows and use Move, so a row gets no drag
// attributes and a screen reader hears nothing of this. The drag's (silent)
// live region stands beside the page, so an open dialog hides the page as a whole.
const SILENT: Announcements = { onDragStart: () => undefined, onDragOver: () => undefined, onDragEnd: () => undefined, onDragCancel: () => undefined };
// The pill stands just below and right of the pointer, wherever on the row the drag started.
const atPointer: Modifier = ({ activatorEvent, activeNodeRect, transform }) => activatorEvent instanceof MouseEvent && activeNodeRect
  ? { ...transform, x: transform.x + activatorEvent.clientX - activeNodeRect.left + 12, y: transform.y + activatorEvent.clientY - activeNodeRect.top + 12 }
  : transform;

/**
 * The drag area of Mail around its page and sidebar. A ticked row carries
 * every ticked message, any other row itself; a drop on a folder (a
 * DropTarget) hands the ids and the folder to `onDrop`.
 */
export function MailDragArea({ selectedIds, subjectOf, onDrop, children }: {
  selectedIds: string[]; subjectOf: (id: string) => string; onDrop: (emailIds: string[], folder: string, label: string) => void; children: ReactNode;
}) {
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 4 } }));
  const [dragged, setDragged] = useState<string[] | null>(null);
  const idsFor = (id: string) => selectedIds.includes(id) ? selectedIds : [id];
  const end = ({ active, over }: DragEndEvent) => {
    setDragged(null);
    // A folder's DropTarget carries its id and name.
    const target = over?.data.current as { target: string; label: string } | undefined;
    if (target?.target) onDrop(idsFor(String(active.id)), target.target, target.label);
  };
  return (
    <DndContext sensors={sensors} collisionDetection={pointerWithin} accessibility={{ announcements: SILENT, screenReaderInstructions: { draggable: '' }, container: document.body }}
      onDragStart={({ active }) => setDragged(idsFor(String(active.id)))} onDragEnd={end} onDragCancel={() => setDragged(null)}>
      {children}
      <DragOverlay modifiers={[atPointer]} dropAnimation={null}>
        {dragged && <div aria-hidden="true" className="w-max max-w-64 truncate rounded-full bg-accent px-3 py-1.5 text-sm font-medium text-accent-foreground shadow-lg">
          {dragged.length === 1 ? subjectOf(dragged[0]) : tn('{count} message', '{count} messages', dragged.length)}
        </div>}
      </DragOverlay>
    </DndContext>
  );
}

/** The mouse's grip on a message row: only its ref and mouse-down, no attributes. */
export function MailRowGrip({ id, disabled, children }: { id: string; disabled: boolean; children: (grip: { ref: (node: HTMLElement | null) => void; onMouseDown?: MouseEventHandler }) => ReactNode }) {
  const { setNodeRef, listeners } = useDraggable({ id, disabled });
  return <>{children({ ref: setNodeRef, onMouseDown: listeners?.onMouseDown as MouseEventHandler | undefined })}</>;
}
