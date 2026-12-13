// db._view: the page data the main process prepares for the page on screen
// (src/view-query.cjs and src/view-context.cjs). Only the parts for the page being shown are present.

export interface ViewToken {
  epoch?: string;
  [key: string]: unknown;
}

/** Numbers for one car (src/car-figures.cjs figures()). */
export interface CarFigures {
  /** Timing results for the car (src/shared-history-read.cjs statistics), or null without accepted sessions. */
  timing: {
    races: number;
    bestLapMs: number | null;
    averageLapMs: number | null;
    validLaps: number;
    laps: number;
    distanceM: number | null;
    /** The SlotForge applications that recorded these races (src/shared-library-sources.cjs), Timing first. */
    applications?: string[];
  } | null;
  setups: number;
  documents: number;
  events: number;
  services: number;
  /** The most pressing service reminder; task and done come from the stored event (src/lap-reminders.cjs). */
  service: { task: unknown; done: unknown; due: string; laps: unknown } | null;
}

export interface View {
  token?: ViewToken;
  /** The request that produced this view; sent back with saves so the page is refreshed. */
  request?: Record<string, unknown>;
  /** An editor (form) view rather than a page. */
  editor?: boolean;
  /** Set when the collection is shown without the page query (older data or a remote library). */
  compatibility?: boolean;

  // The precise types of these parts are src/view-query.cjs ViewInfo (this file cannot import the main
  // process sources: the interface's projects read types/ without Node types).
  list?: unknown;
  stats?: Record<string, unknown>;
  groups?: unknown[];
  activeCars?: number;
  carCounts?: { collection: number; wishlist: number };
  timing?: unknown;
  viewerTiming?: unknown;
  history?: unknown;
  review?: { incoming: number; jobs: number; due: number; maintenance: number; club: number };
  /** The header's timing ticker, on every page (src/view-query.cjs ViewInfo.ticker). */
  ticker?: { cars: number; jobs: number; parts: number; due: number; shopping: number };
  /** Races recorded by another SlotForge application than Timing: source ID → session ID → application (Cars page; src/shared-library-sources.cjs). */
  sourceApplications?: Record<string, Record<string, string>>;
  resultInbox?: unknown;
  historyImports?: unknown;
  timingCollection?: unknown;
  usage?: string[];
  showroomChoices?: unknown;
  rebuild?: unknown;
  lanes?: unknown[];
  carMerges?: { proposals: unknown; history: unknown; total: number };
  shopping?: unknown;
  shoppingFinder?: unknown;
  shoppingRequirements?: unknown;
  /** A car page's figures (src/view-query.cjs puts them on _view directly). */
  carFigures?: CarFigures;
  /** Other page-specific parts. */
  [key: string]: unknown;
}

/** What the interface asks for (Known.queryView): a page and that page's options. */
export interface ViewRequest {
  page: string;
  /** The page's options (offsets, filters, tabs...), read and checked by src/view-query.cjs and src/view-context.cjs. */
  [key: string]: any; // any: untrusted IPC payload
}
