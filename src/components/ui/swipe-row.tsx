import { useRef, useState, type CSSProperties, type PointerEvent, type ReactNode, type SyntheticEvent } from 'react';
import type { LucideIcon } from 'lucide-react';
import { useMediaQuery } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';

/** What a swipe in one direction does to a row. */
export interface SwipeAction {
  /** The band's word for it: "Read", "Delete". */
  label: string;
  icon: LucideIcon;
  /** The band's colour once the swipe counts: accent for a change, destructive for a removal, plain for what only opens something. */
  tone: 'accent' | 'destructive' | 'plain';
  /** The row leaves in the swipe's direction before `run`, as a removed row does; otherwise it returns to its place. */
  leaves?: boolean;
  run: () => void;
}

/** A sideways move under this many px is still a tap. */
const START = 10;
/** A touch that starts this close to a screen edge is the system's back gesture, not a swipe. */
const EDGE = 24;
/** The part of the row's width a swipe must cover to act. Distance only, never speed: a flick cannot act. */
export const SWIPE_ARMED = 1 / 3;
const LEAVE_MS = 150;
const RETURN_MS = 180;
const TONES = { accent: 'bg-accent text-accent-foreground', destructive: 'bg-destructive text-destructive-foreground', plain: 'bg-foreground text-background' };

interface View { dx: number; side: 'left' | 'right'; armed: boolean; ms: number }
const REST: View = { dx: 0, side: 'left', armed: false, ms: 0 };

export interface Swipe {
  /** For the row's element, which needs `relative`: the finger's events. */
  row: {
    onPointerDown: (event: PointerEvent<HTMLElement>) => void; onPointerMove: (event: PointerEvent<HTMLElement>) => void;
    onPointerUp: (event: PointerEvent<HTMLElement>) => void; onPointerCancel: () => void;
    onClickCapture: (event: SyntheticEvent) => void; onContextMenuCapture: (event: SyntheticEvent) => void;
  };
  /** The band under the row, as the row's first child; nothing while the row rests. */
  band: ReactNode;
  /** For the element with the row's content, which follows the finger; it needs its own background while `moving`. */
  style: CSSProperties | undefined;
  moving: boolean;
}

/**
 * A row a finger swipes sideways. It follows the finger; from a third of its
 * width the band under it takes the action's colour and letting go acts at
 * once. Let go before, slid back, or taken over by the browser for scrolling
 * (the row's `touch-action: pan-y` leaves that decision to it), the row
 * returns and nothing happens. Touch only, and never from a screen edge.
 */
export function SwipeRow({ left, right, disabled = false, onArmed, children }: {
  /** What a swipe to the left and to the right does; a side without one does not move. */
  left?: SwipeAction; right?: SwipeAction; disabled?: boolean;
  /** Called once each time the row starts to count. */
  onArmed?: () => void;
  children: (swipe: Swipe) => ReactNode;
}) {
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [view, setView] = useState(REST);
  const touch = useRef<{ id: number; x: number; width: number; dx: number; armed: boolean } | null>(null);
  // A swipe is not a tap: once the row moved, its release clicks nothing and a long hold opens no menu.
  const swiped = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const rest = (ms: number) => {
    setView(shown => ({ ...shown, dx: 0, armed: false, ms }));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setView(REST), ms);
  };

  const row: Swipe['row'] = {
    onPointerDown: event => {
      swiped.current = false;
      if (disabled || event.pointerType !== 'touch' || !event.isPrimary || event.clientX < EDGE || event.clientX > window.innerWidth - EDGE) return;
      clearTimeout(timer.current);
      touch.current = { id: event.pointerId, x: event.clientX, width: event.currentTarget.getBoundingClientRect().width, dx: 0, armed: false };
    },
    onPointerMove: event => {
      const finger = touch.current;
      if (!finger || event.pointerId !== finger.id) return;
      const moved = event.clientX - finger.x;
      if (!swiped.current && Math.abs(moved) < START) return;
      swiped.current = true;
      const side = moved < 0 ? 'left' : 'right';
      const dx = (side === 'left' ? left : right) ? Math.max(-finger.width, Math.min(finger.width, moved)) : 0;
      const armed = Math.abs(dx) >= finger.width * SWIPE_ARMED;
      if (armed && !finger.armed) onArmed?.();
      Object.assign(finger, { dx, armed });
      setView({ dx, side, armed, ms: 0 });
    },
    onPointerUp: event => {
      const finger = touch.current;
      if (!finger || event.pointerId !== finger.id) return;
      // A busy WebView folds the last movements into the lift: where the finger lifts decides.
      row.onPointerMove(event);
      touch.current = null;
      if (!swiped.current) return;
      const action = finger.dx < 0 ? left : right;
      if (!finger.armed || !action) rest(reducedMotion ? 0 : RETURN_MS);
      else if (action.leaves && !reducedMotion) {
        setView(shown => ({ ...shown, dx: Math.sign(finger.dx) * finger.width, ms: LEAVE_MS }));
        // The list takes the row away; one that stays listed after all comes back.
        timer.current = setTimeout(() => { action.run(); timer.current = setTimeout(() => setView(REST), 2 * LEAVE_MS); }, LEAVE_MS);
      } else { rest(reducedMotion ? 0 : RETURN_MS); action.run(); }
    },
    onPointerCancel: () => { if (touch.current) { touch.current = null; rest(reducedMotion ? 0 : RETURN_MS); } },
    // Only the finger's own click: one made with the keyboard (detail 0) is never part of a swipe.
    onClickCapture: event => { if (swiped.current && (event.nativeEvent as MouseEvent).detail) { swiped.current = false; event.preventDefault(); event.stopPropagation(); } },
    onContextMenuCapture: event => { if (swiped.current) { event.preventDefault(); event.stopPropagation(); } },
  };

  const moving = view !== REST;
  const action = view.side === 'left' ? left : right;
  return <>{children({
    row, moving,
    style: moving ? { transform: `translateX(${view.dx}px)`, transition: view.ms ? `transform ${view.ms}ms ease-out` : 'none' /* i18n-skip: CSS */ } : undefined,
    band: moving && action && (
      // Nothing to tap and nothing a screen reader needs: the row keeps its own controls.
      <span aria-hidden="true" className={cn('absolute inset-0 flex items-center rounded-row', view.side === 'left' ? 'justify-end' : 'justify-start', view.armed ? TONES[action.tone] : 'bg-muted text-muted-foreground')}>
        <span className="flex w-24 flex-col items-center gap-1 text-xs font-medium">
          <action.icon className={cn('h-5 w-5', view.armed && 'scale-110')} />{action.label}
        </span>
      </span>
    ),
  })}</>;
}
