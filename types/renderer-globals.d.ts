// Globals the interface gets from outside its own scripts. Globals the scripts declare themselves
// (db, page, render, loadView and so on) are already visible to each other: the renderer project
// checks all scripts as one shared scope, as index.html loads them.

interface Window {
  /** The bridge to the main process (src/preload.cjs). */
  slotforge: import('./ipc.js').SlotforgeBridge;
}

/** Defined only when the tests load an interface file in Node; `typeof module === 'object'` checks it. */
declare var module: { exports: any } | undefined;

// Shared helpers the interface scripts publish on the window (`root.Name = api` when not loaded as a
// module). Loose for now; typed precisely in the strict phase.
declare var BuildModel: any;
declare var CollectionValueModel: any;
declare var FactorySpecs: any;
declare var HistoryResearch: any;
declare var HistoryViewModel: any;
declare var OverviewLayout: any;
declare var PaceModel: any;
declare var PerformanceModel: any;
declare var ReviewModel: any;
declare var SaveRetry: any;
declare var SetupComparison: any;
declare var SharedPaceModel: any;
declare var ShowroomModel: any;
declare var SlotcarResearch: any;
declare var TechGroups: any;
declare var Theme: any;
declare var TimingResultsModel: any;
declare var slotforgeCatalogue: any;
declare var slotforgeDomain: any;
declare var slotforgeIcons: any;
declare var slotforgeSnapshot: any;

// Interim, for the conversion only: the scripts read form fields, data attributes and event targets
// without narrowing the element type first. The strict phase removes these and narrows each use.
interface Element {
  [key: string]: any;
}
interface EventTarget {
  [key: string]: any;
}
