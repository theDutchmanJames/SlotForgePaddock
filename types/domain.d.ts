// The collection's data: what src/store.cjs keeps and saves (schema 11).
// Records the app owns are typed field by field; records it mostly passes through keep an index
// signature, so code that reads other fields still type-checks while those types are filled in.

import type {
  MergeMeta,
  MergeProposal,
  MergeMapping,
  MergeInclusion,
  MergeArchive,
  MergeChunk,
  MergeCompanion,
  LibraryOrigin,
  EvidenceRow
} from './any-src-core-records.js';

/** Text fields a car can have (src/store.cjs TEXT_FIELDS). All are free text, stored as strings. */
export type CarTextField =
  | 'name'
  | 'number'
  | 'maker'
  | 'reference'
  | 'marque'
  | 'model'
  | 'scale'
  | 'vehicleYear'
  | 'releaseYear'
  | 'livery'
  | 'colours'
  | 'raceNumber'
  | 'team'
  | 'drivers'
  | 'event'
  | 'edition'
  | 'serial'
  | 'origin'
  | 'owner'
  | 'ownership'
  | 'condition'
  | 'packaging'
  | 'completeness'
  | 'location'
  | 'availability'
  | 'acquired'
  | 'acquisitionMethod'
  | 'seller'
  | 'price'
  | 'currency'
  | 'costs'
  | 'valuation'
  | 'valuationDate'
  | 'valuationSource'
  | 'loanTo'
  | 'loanDate'
  | 'returnDate'
  | 'disposalDate'
  | 'disposalMethod'
  | 'salePrice'
  | 'category'
  | 'raceClass'
  | 'description'
  | 'privateNotes'
  | 'inspection';

/** Technical and factory specifications (src/store.cjs TECH_FIELDS), keyed by field name. */
export type Specifications = Partial<Record<string, string>>;

export interface Photo {
  id: string;
  name: string;
  /** A data URL, or a lazy-asset reference once stored. */
  data?: string;
  [key: string]: unknown;
}

/** The fields a car save may set (src/store.cjs carData), without the open index signature. */
export interface CarFields extends Partial<Record<CarTextField, string>> {
  usage: string[];
  tags: string[];
  technical: Specifications;
  factory: Specifications;
  /** Custom field values by custom field id. */
  custom: Record<string, string>;
  photos: Photo[];
  picture?: string;
  realHistory?: Record<string, unknown>;
  rebuild?: RebuildLinks;
  collectionStatus?: string;
  archived?: boolean;
  favourite?: boolean;
}

export interface Car extends CarFields {
  id: string;
  revision: number;
  /** ISO time stamps. */
  created: string;
  updated: string;
  name: string;
  /** Fields kept for other apps and older versions (rebuild links, club data and so on). */
  [key: string]: unknown;
}

/** A custom car field defined in the Library (src/custom-fields.cjs). */
export type CustomFieldType = 'text' | 'choice' | 'number' | 'date' | 'yesno' | 'notes';
export type CarSection =
  | 'Identity & ownership'
  | 'Technical & parts'
  | 'Real Car History'
  | 'Maintenance'
  | 'Performance';
export interface CustomField {
  id: string;
  label: string;
  type: CustomFieldType;
  /** The car section that shows it; empty or missing means Identity & ownership. */
  group?: CarSection | '';
  /** Raised on each edit; the shared library uses it to notice edits from another app. */
  revision?: number;
  options?: string[];
}

/** A journal entry on a car's timeline. */
export interface CarEvent {
  id: string;
  carId: string;
  type: string;
  title: string;
  /** ISO time stamp. */
  date: string;
  notes: string;
  /** Maintenance: when it was done and when it is next due (YYYY-MM-DD), or after how many laps. */
  performedDate?: string;
  nextDue?: string;
  nextDueLaps?: number;
  task?: string;
  [key: string]: unknown;
}

/** A car's rebuild links (src/rebuild.cjs validateCar). */
export interface RebuildLinks {
  from?: { id: string; name: string; date: string };
  to?: { id: string; name: string; date: string };
}

/** One published specification of a catalogue product: its name, value and unit as text. */
export type CatalogueSpecification = { name: string; value: string; unit: string };
/** An indicative catalogue price, as research results supply it (src/catalogue-pricing.cjs). */
export interface CataloguePrice {
  amount: number;
  currency: 'EUR' | 'USD' | 'GBP';
  status: 'published' | 'estimate';
  basis: 'pack' | 'piece' | 'item';
  explanation: string;
  sourceUrl: string;
  checkedDate: string;
}
/** A checked catalogue product (src/catalogue-import.cjs row()). */
export type CatalogueProduct = {
  kind: string;
  name: string;
  manufacturer: string;
  reference: string;
  category: string;
  partType: string;
  supplyKind: string;
  packSize: number | null;
  packUnit: string;
  packDescription: string;
  sourceUrl: string;
  checkedDate: string;
  reviewNotes: string;
  price?: CataloguePrice | null;
  specifications: CatalogueSpecification[];
};
/** The catalogue product a part or supply was created or last updated from (src/catalogue-import.cjs validateStored). */
export type StockCatalogue = { product: CatalogueProduct; importedAt: string };

/** A stock part or individually tracked component (src/store.cjs validatePart). */
export interface Part {
  id: string;
  name: string;
  category: string;
  partType?: string;
  tracking: 'quantity' | 'individual';
  quantity: number;
  condition: string;
  location: string;
  reference: string;
  notes: string;
  maker?: string;
  scale?: string;
  dimensions?: string;
  material?: string;
  compatibility?: string;
  picture?: string;
  pictureProvenance?: unknown;
  /** The part an individually tracked part was split from. */
  sourcePartId?: string;
  /** The catalogue product it was imported from (src/catalogue-import.cjs). */
  catalogue?: StockCatalogue;
  created: string;
  updated: string;
  [key: string]: unknown;
}

/** A part in a saved assembly (src/workshop.cjs). */
export interface AssemblyComponent {
  partId: string;
  quantity: number;
  field: string;
  position: string;
}
/** A component replacement (Assembly.history). */
export interface AssemblyHistoryEntry {
  date: string;
  before: AssemblyComponent[];
  after: AssemblyComponent[];
  removedName: string;
  installedName: string;
}
export interface Assembly {
  id: string;
  name: string;
  location: string;
  notes: string;
  components: AssemblyComponent[];
  /** The car it is fitted to, if any. */
  carId: string | null;
  created: string;
  updated: string;
  /** ISO time stamp once taken apart. */
  dismantled?: string;
  history?: AssemblyHistoryEntry[];
  picture?: string;
  [key: string]: unknown;
}

/** A part fitted to a car. */
export interface Installation {
  id: string;
  carId: string;
  partId: string;
  name?: string;
  quantity: number;
  /** The technical field it fills, or '' for none. */
  field: string;
  position: string;
  /** ISO time stamps; removed is null while fitted. */
  installed: string;
  removed: string | null;
  destination?: string;
  assemblyId?: string;
  [key: string]: unknown;
}

/** A part fitted when a setup was saved (Setup.installations); assembly members name their assembly. */
export interface SetupInstallation extends AssemblyComponent {
  name: string;
  assemblyId?: string;
  assemblyName?: string;
}
/** Where a suggested setup's values came from, and the car revision it was planned against (src/setup-suggestions.cjs planInfo). */
export type SetupPlan = { source: 'factory' | 'current'; carRevision: number };
export interface Setup {
  id: string;
  carId: string;
  name: string;
  date: string;
  track?: string;
  notes?: string;
  technical: Specifications;
  installations: SetupInstallation[];
  /** Set when the setup came from a suggestion (src/setup-suggestions.cjs). */
  plan?: SetupPlan;
  sourceId?: string;
  [key: string]: unknown;
}

/** A track test (Performance). Figures are text as entered. */
export interface Test {
  id: string;
  carId: string;
  date: string;
  notes?: string;
  technical: Specifications;
  track?: string;
  lane?: string;
  driver?: string;
  voltage?: string;
  laps?: string;
  best?: string;
  average?: string;
  direction?: string;
  magnetStatus?: string;
  setupId?: string;
  jobId?: string;
  installations?: unknown;
  [key: string]: unknown;
}

/** The car's fitted state at one moment (src/jobs.cjs snapshot). */
export interface JobSnapshot {
  technical: Specifications;
  installations: (Installation & { name: string })[];
}
/** One entry in Job.log. */
export interface JobLogEntry {
  date: string;
  action: string;
  note: string;
  change?: { key: string; before: string; after: string };
  actual: JobSnapshot;
}
/** What every workshop job has (src/jobs.cjs). */
interface JobBase {
  id: string;
  category?: string;
  carId: string;
  name: string;
  notes?: string;
  status: 'active' | 'completed' | 'cancelled';
  /** The fitted state when the job was finished or cancelled. */
  actual?: JobSnapshot;
  log: JobLogEntry[];
  created: string;
  updated: string;
  finished?: string;
  shoppingRequirements?: boolean;
  [key: string]: unknown;
}
/** Free-form work on a car; it records the car's state when started. */
export interface GeneralJob extends JobBase {
  kind: 'general';
  baseline: JobSnapshot;
  setupId?: undefined;
  target?: undefined;
  accepted?: undefined;
}
/** Work towards a saved setup. Older jobs have no kind. */
export interface SetupJob extends JobBase {
  kind?: 'setup';
  setupId: string;
  /** The setup to reach (a copy). */
  target: Setup;
  /** Explicitly confirmed requirement rows: requirement key to the fitted rows' signature. */
  accepted: Record<string, string>;
  baseline?: undefined;
}
/** A workshop job (src/jobs.cjs); `kind` tells the two apart. */
export type Job = GeneralJob | SetupJob;

/** A supply's counts before or after an edit (Supply.history). */
export type SupplyCounts = {
  kind: string;
  quantity: number;
  remaining: number | null;
  minimum: number | null;
  unit: string;
};
/** A workshop tool or consumable (src/toolbox.cjs). */
export interface Supply {
  id: string;
  name: string;
  category: string;
  kind: string;
  quantity: number;
  remaining: number | null;
  minimum: number | null;
  unit: string;
  partType?: string;
  maker?: string;
  reference?: string;
  location?: string;
  condition?: string;
  notes?: string;
  picture?: string;
  pictureProvenance?: unknown;
  iconId?: string;
  iconColour?: string;
  /** The catalogue product it was imported from (src/catalogue-import.cjs). */
  catalogue?: StockCatalogue;
  archived: boolean;
  history: { date: string; before: SupplyCounts; after: SupplyCounts }[];
  created: string;
  updated: string;
  [key: string]: unknown;
}

/** A car document or, with guide set and no car, a general guide (src/documents.cjs, src/guides.cjs). */
export interface Document {
  id: string;
  carId: string | null;
  guide?: boolean;
  title: string;
  name: string;
  mime: string;
  size: number;
  category: string;
  /** ISO time stamps. */
  added: string;
  updated?: string;
  /** A data URL, or a lazy-asset reference once stored. */
  data?: string;
  picture?: string;
  [key: string]: unknown;
}

/** A saved Cars view (src/store.cjs validateDatabase). */
export interface SavedView {
  id: string;
  name: string;
  query: string;
  usage: string[];
  mode: 'gallery' | 'table';
  sort: string;
  sortDirection?: 'asc' | 'desc';
  matchAll: boolean;
  archived: boolean;
  collectionStatus?: string;
  columns: string[];
  [key: string]: unknown;
}

export type BannerLine = 'line1' | 'line2' | 'line3';
export type Banner = Record<BannerLine, string>;
export interface Settings {
  name: string;
  theme: 'dark' | 'light' | string;
  columns: string[];
  /** Overview cards per section (renderer/overview-layout.js). */
  overviewLayout?: Record<string, string[]>;
  showroomFeaturedId?: string;
  customColors?: Record<string, string>;
  /** The welcome banner's three lines (src/preferences.cjs). */
  banner?: Banner;
  /** Car brand logos (src/brand-logos.cjs), one per marque value. */
  brandLogos?: BrandLogo[];
  [key: string]: unknown;
}

/** A car brand's logo: shown on every car whose marque matches `value` (letter case and outer spaces ignored). */
export interface BrandLogo {
  value: string;
  /** PNG, JPEG or WebP data URL (a paddock-media: URL in the window). */
  picture: string;
  /** The same logo with its dark parts drawn light, for dark themes. Its own `picture` key, so the window
   * receives it as a paddock-media: URL like every photo. */
  dark?: { picture: string };
  /** clear: background removed; asis: the picture as uploaded; plate: see-through on a white disc. */
  background: 'clear' | 'asis' | 'plate';
  updated?: string;
}

/** A renamed choice value (Library > Choices). */
export interface ChoiceAlias {
  field: string;
  from: string;
  to: string;
}

/** A proposal from the club (Review > Club changes). */
export interface ClubProposal {
  id: string;
  status: string;
  action?: string;
  payload?: { id?: string; [key: string]: unknown };
  [key: string]: unknown;
}
/** Club membership and its pending proposals (src/club-model.cjs). */
export interface Club {
  id: string;
  proposals: ClubProposal[];
  [key: string]: unknown;
}

/** A setup shared in a car package. A local setup's notes and track may be missing; a received one always has them. */
export type SharedSetup = {
  id: string;
  name: string;
  date: string;
  technical: Specifications;
  notes?: string;
  track?: string;
  plan?: SetupPlan;
};
/** A car as other collections see it: public fields only (src/store.cjs publicCar, car packages). */
export type PublicCar = Partial<Record<CarTextField, string>> & {
  id?: string;
  technical?: Record<string, string>;
  picture?: string;
  usage?: string[];
  realHistory?: Record<string, unknown>;
  photos?: Photo[];
  sharedSetups?: SharedSetup[];
  collectionStatus?: string;
};
/** A car in a package: always has its id. */
export type PackageCar = PublicCar & { id: string };
/** A checked car package (src/store.cjs validatePackage). */
export type CarPackage = {
  format: 'slotforge-car-package';
  version: 1;
  packageId: string;
  source: string;
  sender: string;
  created: string;
  cars: PackageCar[];
};
/** The review decision for one car of a submission (src/store.cjs submission.review). */
export interface SubmissionOutcome {
  decision: string;
  date: string;
  note?: string;
  cancelled?: boolean;
  carRevision?: number | null;
  [key: string]: unknown;
}
/** One car of a transfer from Timing's local library. */
export interface LocalTransferItem {
  itemId: string;
  timingCarId: string;
  paddockCarId: string;
  action: string;
  expectedRevision?: number;
}
/** How a transfer from Timing's local library is recorded on its submission (src/local-library-model.cjs). */
export interface LocalTransfer {
  version: number;
  sourceId: string;
  transferId: string;
  hash: string;
  items: LocalTransferItem[];
}
/** A received car package and its review state (src/store.cjs). */
export interface Submission {
  id: string;
  package: CarPackage;
  received: string;
  status: 'pending' | 'reviewed' | string;
  outcomes: Record<string, SubmissionOutcome>;
  note?: string;
  wishlistImport?: { version: number; carIds: unknown[] };
  localTransfer?: LocalTransfer;
  [key: string]: unknown;
}

/** A build plan's link to the car it rebuilds (src/rebuild.cjs). */
export type RebuildPlan = {
  carId: string;
  carRevision: number;
  jobId: string;
  reuse: string[];
  assemblies: string[];
  carrySpecifications: boolean;
  copyPhoto: boolean;
};
/** Motor and tyre figures for the performance estimate, by field name (renderer/performance-model.js). */
export type PerformanceInputs = Record<string, string>;
/** A stock part assigned to a build, optionally at a diagram position (`slot`, or '' for none). */
export type BuildPart = {
  key: string;
  partId: string;
  quantity: number;
  slot: string;
  position: string;
  name: string;
};
/** A stored assembly chosen for a build; `signature` is its components when chosen. */
export type BuildAssembly = {
  id: string;
  name: string;
  signature: string;
};
/** A build plan as the build editor saves it (src/build.cjs validateData). */
export type BuildData = {
  name: string;
  maker: string;
  scale: string;
  notes: string;
  usage: string[];
  saveSetup: boolean;
  rebuild?: RebuildPlan;
  gearing: { pinion: string; gear: string };
  performance: PerformanceInputs;
  performanceBaseline: PerformanceInputs | null;
  parts: BuildPart[];
  assemblies: BuildAssembly[];
};
/** A saved build draft. A rebuild's first draft has no performance figures yet. */
export type BuildDraft = {
  id: string;
  created: string;
  updated: string;
  data: Omit<BuildData, 'performance' | 'performanceBaseline'> &
    Partial<Pick<BuildData, 'performance' | 'performanceBaseline'>>;
};

// Collection.planning: shopping, workshop job plans, Showroom shelves and photo focus points (src/planning.cjs).
/** A purchase's stock identity: a catalogue part, a workshop supply, or free text not yet linked. */
export type PurchaseItem = {
  kind: 'part' | 'supply' | 'free';
  /** Set for part and supply; never for free text. */
  id?: string;
  /** Free text only. */
  name?: string;
  maker?: string;
  reference?: string;
};
/** A unit price in minor units (cents) and a three-letter currency code. */
export type Price = { minor: number; currency: string };
export type PurchaseReceipt = {
  id: string;
  quantity: number;
  /** How much of the receipt came out of the outstanding order. */
  fromOrdered: number;
  /** ISO time stamp. */
  receivedAt: string;
  supplier?: string;
  price?: Price;
};
export type OrderEvent = {
  id: string;
  type: 'ordered' | 'cancelled';
  quantity: number;
  date: string;
  supplier: string;
  price?: Price;
};
export type ReceiptCorrection = {
  id: string;
  receiptId: string;
  quantity: number;
  fromOrdered: number;
  restoredOrdered: number;
  reason: string;
  date: string;
};
export type RequirementState = 'active' | 'satisfied' | 'removed' | 'completed' | 'cancelled';
/** The build or workshop plan that generated a purchase's quantity. */
export type PurchaseRequirement = {
  kind: 'build' | 'job';
  id: string;
  needed: number;
  state: RequirementState;
};
export type ShoppingChecklistState = {
  version: 1;
  quantity: number;
  done: boolean;
  deleted: boolean;
  manualQuantity?: boolean;
};
/** Purchasing v1 metadata (src/purchasing.cjs); absent on a legacy line until its next upgrade. */
export type Purchase = {
  version: 1;
  item: PurchaseItem;
  /** The free-text description a linked item replaced. */
  originalItem?: PurchaseItem;
  listId: string;
  ordered: number;
  legacyReceived: number;
  receipts: PurchaseReceipt[];
  price?: Price;
  requirement?: PurchaseRequirement;
  checklist?: ShoppingChecklistState;
  orderBaseline?: number;
  orderLog?: OrderEvent[];
  receiptCorrections?: ReceiptCorrection[];
};
export type ShoppingLine = {
  id: string;
  /** Empty for supply and free-text purchases. */
  partId: string;
  /** Empty when not bought for a workshop job. */
  jobId: string | null;
  buildId?: string;
  buildName?: string;
  buildCarId?: string;
  quantity: number;
  received: number;
  notes: string;
  supplier: string;
  /** YYYY-MM-DD or empty. */
  date: string;
  url?: string;
  created: string;
  updated: string;
  purchase?: Purchase;
};
export type ShoppingListSource = { kind: 'general' | 'job' | 'build' | 'manual'; id?: string };
export type ShoppingList = { id: string; name: string; source: ShoppingListSource };
/** A build or job whose requirements have been generated into the checklist. */
export type ChecklistSource = { kind: 'build' | 'job'; id: string };
export type JobStep = { id: string; text: string; done: boolean };
export type JobPhoto = { id: string; stage: 'Before' | 'After'; name: string; data: string };
export type JobPlan = {
  jobId: string;
  priority: 'Low' | 'Normal' | 'High';
  /** YYYY-MM-DD or empty. */
  targetDate: string;
  waiting: boolean;
  checklist: JobStep[];
  photos: JobPhoto[];
};
/** A Showroom group. */
export type Shelf = { id: string; name: string; carIds: string[] };
/** A photograph's focus point, in percent. */
export type Focus = { carId: string; photoKey: string; x: number; y: number };
/** Collection.planning. */
export type Planning = {
  shopping: ShoppingLine[];
  jobs: JobPlan[];
  shelves: Shelf[];
  focus: Focus[];
  /** Set by the first purchasing write (src/purchasing.cjs upgrade). */
  purchasingVersion?: 1;
  shoppingLists?: ShoppingList[];
  shoppingChecklistSources?: ChecklistSource[];
};

/** The whole collection as src/store.cjs initial() creates it. */
export interface Collection {
  schema: number;
  id: string;
  revision: number;
  catalogueRevision: number;
  settings: Settings;
  club: Club | null;
  planning: Planning;
  /** Timing's sessions (src/timing-integration.cjs checks them). */
  /**
   * Timing. Each list holds one record type of types/any-src-core-records.d.ts (sessions: SessionRecord,
   * audit: HistoryAuditRow, imports: HistoryImportRow). They are typed as plain records here because modules
   * that read only some fields (types/any-src-services.d.ts MergeDb, src/shared-library-key.cjs) declare their own
   * views of them, and test doubles hold partial sessions.
   */
  timing: {
    key: string | null;
    sessions: Record<string, unknown>[];
    /** Accepted revisions, kept once a session is revised (src/shared-history.cjs). */
    audit?: object[];
    /** Historical import items awaiting or after review (src/history-imports.cjs). */
    imports?: object[];
  };
  buildDrafts: BuildDraft[];
  supplies: Supply[];
  jobs: Job[];
  cars: Car[];
  parts: Part[];
  assemblies: Assembly[];
  installations: Installation[];
  setups: Setup[];
  events: CarEvent[];
  tests: Test[];
  submissions: Submission[];
  choices: Record<string, string[]>;
  choiceAliases: ChoiceAlias[];
  documents: Document[];
  views: SavedView[];
  customFields: CustomField[];
  // Records other modules keep in the collection (types/any-src-core-records.d.ts).
  /** Car merges (src/car-merge-model.cjs init() adds them). */
  mergeMeta?: MergeMeta;
  mergeProposals?: MergeProposal[];
  mergeMappings?: MergeMapping[];
  mergeInclusions?: MergeInclusion[];
  mergeArchives?: MergeArchive[];
  mergeChunks?: MergeChunk[];
  mergeCompanions?: MergeCompanion[];
  /** Raw history kept for the shared car library (src/shared-library-raw-history.cjs). */
  libraryOrigins?: LibraryOrigin[];
  libraryExtras?: EvidenceRow[];
  /** Set while a shared-library restore is written (src/shared-library-restore.cjs). */
  libraryRestore?: unknown;
}
