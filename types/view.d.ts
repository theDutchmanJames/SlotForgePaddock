// db._view: the page data the main process prepares for the page on screen
// (src/view-query.cjs and src/view-context.cjs). Only the parts for the page being shown are present.

export interface ViewToken {
  epoch?: string;
  [key: string]: unknown;
}

/** Numbers for one car (src/car-figures.cjs figures()). */
export interface CarFigures {
  timing: Record<string, any> | null;
  setups: number;
  documents: number;
  events: number;
  services: number;
  service: Record<string, any> | null;
}

export interface View {
  token?: ViewToken;
  /** The request that produced this view; sent back with saves so the page is refreshed. */
  request?: Record<string, unknown>;
  /** An editor (form) view rather than a page. */
  editor?: boolean;
  /** Set when the collection is shown without the page query (older data or a remote library). */
  compatibility?: boolean;

  list?: any[];
  stats?: Record<string, any>;
  groups?: any[];
  activeCars?: any[];
  carCounts?: Record<string, number>;
  timing?: any;
  viewerTiming?: any;
  history?: any;
  review?: any;
  resultInbox?: any;
  historyImports?: any;
  timingCollection?: any;
  usage?: any;
  showroomChoices?: any;
  rebuild?: any;
  lanes?: any;
  carMerges?: any;
  shopping?: any;
  shoppingFinder?: any;
  shoppingRequirements?: any;
  info?: { carFigures?: CarFigures; [key: string]: any };
  /** Other page-specific parts, typed as their pages are converted. */
  [key: string]: any;
}

/** What the interface asks for (Known.queryView): a page and that page's options. */
export interface ViewRequest {
  page: string;
  [key: string]: any;
}
