import { createContext, useContext, type RefObject } from 'react';

interface PanelState {
  /** The panel exists and opens as a sheet: on narrow windows, or while the sidebar is folded. */
  collapsible: boolean;
  /** The sheet is showing. */
  isOpen: boolean;
  open: () => void;
  /** Closes the sheet after a choice. Does nothing when the panel is in view. */
  close: () => void;
  /** The panel stands in the sidebar, under the pages. */
  nested: boolean;
  /** The page's column: where an action of the panel floats. */
  page: HTMLElement | null;
  /** The header's scope button (opens the sheet), for returning keyboard focus. */
  scopeRef: RefObject<HTMLButtonElement>;
}

export const PanelContext = createContext<PanelState>({
  collapsible: false, isOpen: false, open: () => {}, close: () => {}, nested: false, page: null, scopeRef: { current: null },
});

/** Lets panel items close the sheet after a choice, and the panel header place its action. */
export const usePagePanel = () => useContext(PanelContext);

/** The app's sidebar as a page sees it: the place under the pages for the open page's lists (none while folded), and the fold. */
export const SidebarContext = createContext<{ slot: HTMLElement | null; folded: boolean } | null>(null);
