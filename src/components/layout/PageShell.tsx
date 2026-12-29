import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { PanelContext, SidebarContext, usePagePanel } from '@/components/layout/page-panel';
import { Link } from 'react-router-dom';
import { ChevronDown, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { emitAppEvent } from '@/lib/app-events';
import { NARROW_QUERY, PHONE_QUERY, useMediaQuery } from '@/hooks/use-mobile';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { t } from '@/i18n';

// The frame every page uses. Global navigation (sidebar or bottom bar) belongs
// to the app layout; everything here belongs to the page:
//
//   wide:    the panel stands in the sidebar under the pages; [header / body]
//   narrow:  [header with scope button][body], the panel opens as a sheet
//
// A page with scope (mail accounts and folders, task lists) passes it as
// `panel`. New features add their own panel instead of a second sidebar inside
// the page. While the sidebar is folded the panel opens as a sheet, as on
// narrow windows.

interface PageShellProps {
  /** Scope for this page: lists, accounts, folders, sections. */
  panel?: ReactNode;
  /** Accessible name of the panel, e.g. "Accounts and folders". */
  panelLabel?: string;
  /** The panel is a column of its own beside the sidebar, which keeps showing the pages (Settings, Admin). */
  panelBeside?: boolean;
  children: ReactNode;
}

export function PageShell({ panel, panelLabel = t('Page navigation'), panelBeside = false, children }: PageShellProps) {
  const narrow = useMediaQuery(NARROW_QUERY);
  const phone = useMediaQuery(PHONE_QUERY);
  const sidebar = useContext(SidebarContext);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [page, setPage] = useState<HTMLElement | null>(null);
  // A page rendered without the app's sidebar keeps its panel beside it too.
  const beside = panelBeside || !sidebar;
  const collapsible = !!panel && (narrow || (!beside && sidebar.folded));
  const nested = !!panel && !collapsible && !beside;
  const open = useCallback(() => setSheetOpen(true), []);
  const close = useCallback(() => setSheetOpen(false), []);
  const scopeRef = useRef<HTMLButtonElement>(null);
  // The sheet has no trigger of its own: return focus to the scope button that opened it.
  const restoreFocus = useCallback((event: Event) => {
    event.preventDefault();
    scopeRef.current?.focus();
  }, []);
  const state = useMemo(() => ({ collapsible, isOpen: collapsible && sheetOpen, open, close, nested, page, scopeRef }),
    [collapsible, sheetOpen, open, close, nested, page]);

  return (
    <PanelContext.Provider value={state}>
      <div className="flex h-full min-h-0 w-full">
        {panel && !collapsible && beside && (
          <aside aria-label={panelLabel} className="flex min-h-0 w-72 shrink-0 flex-col py-2 pl-2">
            {panel}
          </aside>
        )}
        {nested && sidebar.slot && createPortal(<aside aria-label={panelLabel} className="flex flex-col">{panel}</aside>, sidebar.slot)}
        {collapsible && (
          <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
            <SheetContent side={phone ? 'bottom' : 'left'} aria-label={panelLabel} onCloseAutoFocus={restoreFocus}
              className={cn('flex flex-col gap-0 p-0', phone ? 'max-h-[85dvh] pb-[env(safe-area-inset-bottom,0px)]' : 'w-[85vw] max-w-xs pt-[env(safe-area-inset-top,0px)]')}>
              <SheetTitle className="sr-only">{panelLabel}</SheetTitle>
              <SheetDescription className="sr-only">{t('Choose what this page shows.')}</SheetDescription>
              {panel}
            </SheetContent>
          </Sheet>
        )}
        <div ref={setPage} className="group/page relative flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
      </div>
    </PanelContext.Provider>
  );
}

interface PageHeaderProps {
  title: ReactNode;
  /**
   * Where the page is looking ("All accounts", "Overdue"). While the panel is
   * a sheet it becomes the button that opens it.
   */
  scope?: ReactNode;
  /** Buttons on the right. Keep to the page's own actions. */
  actions?: ReactNode;
  /** From 768 px the actions go under the title where both do not fit in one row, instead of cutting the title and the scope. */
  wrapActions?: boolean;
  /** A second row: filters, search, tabs. */
  children?: ReactNode;
  /** A link back (e.g. from a reader), shown before the title; the header is then one compact row. */
  back?: ReactNode;
  /** Hide the global search button on phones (when the page has its own search first). */
  hideSearch?: boolean;
  /** The page shows something that is not the asked-for view yet (a month's grid before its events); a line along the header's lower edge says so. Not for a refresh behind a view's own data. */
  updating?: boolean;
  className?: string;
}

// An ordinary answer comes sooner than this and shows nothing, so a page does not flicker on every move.
const UPDATING_AFTER_MS = 300;

function useLasting(on: boolean, ms: number) {
  const [lasting, setLasting] = useState(false);
  useEffect(() => {
    if (!on) { setLasting(false); return; }
    const timer = setTimeout(() => setLasting(true), ms);
    return () => clearTimeout(timer);
  }, [on, ms]);
  return on && lasting;
}

/** The page's large title with its scope under it; on phones it is the top bar. */
export function PageHeader({ title, scope, actions, wrapActions = false, children, back, hideSearch = false, updating = false, className }: PageHeaderProps) {
  const panel = usePagePanel();
  const showUpdating = useLasting(updating, UPDATING_AFTER_MS);
  return (
    <header className={cn('relative shrink-0 bg-background', className)}>
      <div className={cn('flex min-w-0 gap-2 px-4 md:px-6', wrapActions && 'md:flex-wrap', back ? 'h-14 items-center' : 'items-start pb-1 pt-3 md:pt-5')}>
        {back}
        <div className={cn('flex min-w-0', back ? 'items-center gap-2' : 'flex-col items-start gap-1')}>
          {/* Beside Back the pill gives way first: the title is a short area name there. */}
          <h1 className={cn('max-w-full truncate tracking-tight', back ? 'text-lg font-semibold' : 'text-[26px] font-bold leading-8', back && scope && 'shrink-0')}>{title}</h1>
          {scope && (panel.collapsible ? (
            <button ref={panel.scopeRef} type="button" onClick={panel.open} aria-haspopup="dialog" aria-expanded={panel.isOpen}
              className="inline-flex h-8 min-w-0 max-w-full shrink items-center gap-1 rounded-full bg-muted px-3 touch:h-10 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="truncate">{scope}</span>
              <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            </button>
          ) : <span className="max-w-full truncate text-sm text-muted-foreground">{scope}</span>)}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {!hideSearch && (
            <Button variant="ghost" size="icon" className="md:hidden" aria-label={t('Search')}
              onClick={() => emitAppEvent('unihub:open-search')}>
              <Search aria-hidden="true" />
            </Button>
          )}
          {actions}
        </div>
      </div>
      {children}
      {/* Over the header's lower edge, so nothing moves when it comes and goes; a still line where motion is reduced. */}
      {showUpdating && (
        <div role="status" className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden">
          <span className="sr-only">{t('Updating…')}</span>
          <span aria-hidden="true" className="block h-full w-2/5 rounded-full bg-accent motion-safe:animate-updating motion-reduce:w-full" />
        </div>
      )}
    </header>
  );
}

const widths = {
  /** Text and forms: settings, a single list. */
  reading: 'max-w-3xl',
  /** Lists with columns, dashboards. */
  wide: 'max-w-6xl',
  full: 'max-w-none',
} as const;

/** The scrolling area below the header; `relative`, so what is placed absolutely in it scrolls with it. Leaves room for the phone bottom bar and, under its last row, for a floating action. */
export function PageBody({ children, width = 'wide', className, padded = true }: {
  children: ReactNode; width?: keyof typeof widths; className?: string; padded?: boolean;
}) {
  return (
    <div className="relative min-h-0 flex-1 overflow-y-auto pb-mobile-nav md:pb-0">
      <div className={cn('w-full group-has-[[data-floating-action]]/page:pb-24', widths[width], padded && 'px-4 py-5 md:px-6 md:py-6', className)}>{children}</div>
    </div>
  );
}

/**
 * The page's one main action (Compose, New task). It stands at the bottom
 * right of the nearest positioned column, above the bottom bar on phones and
 * above an open notice there (--notice-height, set by the Toaster).
 * Leave it out where a text is being written.
 */
export function FloatingAction({ children }: { children: ReactNode }) {
  return (
    <div data-floating-action className="pointer-events-none absolute bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px)+var(--notice-height,0px))] right-4 z-30 transition-[bottom] md:bottom-6 md:right-6 [&>*]:pointer-events-auto [&>:is(a,button)]:h-14 [&>:is(a,button)]:min-w-14 [&>:is(a,button)]:rounded-[20px] [&>:is(a,button)]:px-[18px] [&>:is(a,button)]:text-[15px] [&>:is(a,button)]:font-semibold [&>:is(a,button)]:shadow-lg [&>:is(a,button)_svg]:size-5">
      {children}
    </div>
  );
}

/** An action that belongs to the panel, floating over the page's column. */
function PageAction({ children }: { children: ReactNode }) {
  const { page } = usePagePanel();
  return page ? createPortal(<FloatingAction>{children}</FloatingAction>, page) : null;
}

/** The panel's main action while the panel is a sheet: it floats over the page, as the panel header's does while the panel is in the sidebar. */
export function NarrowOnly({ children }: { children: ReactNode }) {
  return usePagePanel().collapsible ? <PageAction>{children}</PageAction> : null;
}

/**
 * The top row of a context panel: its name and one main action. In the sidebar
 * the open page's entry is the name, and the action floats over the page.
 * Leaves room for the sheet's close button.
 */
export function PanelHeader({ title, action }: { title: ReactNode; action?: ReactNode }) {
  const panel = usePagePanel();
  if (panel.nested) return action ? <PageAction>{action}</PageAction> : null;
  return (
    <div className={cn('flex h-14 shrink-0 items-center gap-2 px-4', panel.collapsible && 'pr-12')}>
      <h2 className="min-w-0 flex-1 truncate text-xl font-bold tracking-tight">{title}</h2>
      {action}
    </div>
  );
}

/** A group of panel entries with an optional small heading. */
export function PanelGroup({ label, action, children, className }: { label?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  const { nested } = usePagePanel();
  return (
    <div className={cn(nested ? 'py-1' : 'px-2 py-1.5', className)}>
      {(label || action) && (
        <div className={cn('flex min-h-7 items-center justify-between gap-2 pb-1 pr-3.5', nested ? 'pl-4' : 'pl-3.5')}>
          {label && <h2 className="text-xs font-medium text-muted-foreground">{label}</h2>}
          {action}
        </div>
      )}
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

type IconType = ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;

interface PanelItemProps {
  children: ReactNode;
  active?: boolean;
  icon?: IconType;
  /** A small colored dot instead of an icon (calendar colors). */
  color?: string;
  count?: number | null;
  /** Count shown in the warning color (overdue). */
  countTone?: 'default' | 'warning';
  /** The count in words for a screen reader, with its noun in the right number. */
  countLabel?: (count: number) => string;
  /** Second line, e.g. the address under an account name. */
  description?: ReactNode;
  href?: string;
  onSelect?: () => void;
  /** Extra controls shown on hover or focus (edit, remove). */
  trailing?: ReactNode;
  /** A control in a place of its own left of the count (a pin); the count keeps its column, so neither moves. */
  control?: ReactNode;
  /** A slightly higher row: 36 px, 48 px on a touch screen. */
  tall?: boolean;
  title?: string;
  /** A CSS length added to the row's left padding: a level of a tree, room for its twist. */
  indent?: string;
}

/** One entry in a context panel: a folder, a list, a section. */
export function PanelItem({ children, active = false, icon: Icon, color, count, countTone = 'default', countLabel, description, href, onSelect, trailing, control, tall = false, title, indent }: PanelItemProps) {
  const panel = usePagePanel();
  const className = cn(
    'flex w-full min-w-0 items-center gap-2.5 rounded-[17px] px-3.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    tall ? 'py-2 touch:py-3.5' : 'py-[7px] touch:py-3',
    // In the sidebar the icons line up with the pages' icons.
    panel.nested && 'pl-4',
    active ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
  );
  const content = <>
    {Icon && <Icon aria-hidden="true" className={cn('h-4 w-4 shrink-0', active && 'text-accent')} />}
    {color && <span aria-hidden="true" className="mx-1 h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />}
    <span className="min-w-0 flex-1">
      <span className="block truncate">{children}</span>
      {description && ' '}
      {description && <span className={cn('block text-xs text-muted-foreground', typeof description === 'string' && 'truncate')}>{description}</span>}
    </span>

    {control && <span aria-hidden="true" className="-mx-1 w-7 shrink-0 touch:w-9" />}
    {count ? <>
      <span aria-hidden="true" className={cn('shrink-0 text-xs tabular-nums', control && 'min-w-5 text-right', countTone === 'warning' ? 'text-warning' : active ? 'text-accent' : 'text-muted-foreground')}>{count}</span>
      {countLabel && <span className="sr-only">, {countLabel(count ?? 0)}</span>}
    </> : control ? <span aria-hidden="true" className="w-5 shrink-0" /> : null}
  </>;
  const select = () => { onSelect?.(); panel.close(); };
  const style = indent ? { paddingLeft: `calc(${panel.nested ? '1rem' : '0.875rem'} + ${indent})` } : undefined;
  const item = href
    ? <Link to={href} className={className} style={style} aria-current={active ? 'page' : undefined} title={title} onClick={select}>{content}</Link>
    : <button type="button" className={className} style={style} aria-current={active ? 'page' : undefined} title={title} onClick={select}>{content}</button>;

  if (!trailing && !control) return item;
  return (
    <div className="group relative">
      {item}
      {control && <div className="absolute right-10 top-1/2 flex -translate-y-1/2">{control}</div>}
      {trailing && <div className="absolute right-1 top-1/2 flex -translate-y-1/2 gap-0.5 touch:gap-2 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
        {trailing}
      </div>}
    </div>
  );
}
