// Types the interface scripts share (the renderer project only; renderer/tsconfig.json includes this
// file). Owned by the any-narrowing pass for the renderer. Snapshot and the page view types (RendererView)
// are in renderer/app.ts: they use types the interface scripts declare.

/** A car waiting in a received package: public fields only (any field may arrive, so they are read by name). */
type ReviewModelIncomingCar = import('./domain.js').PackageCar & { [key: string]: unknown };

// ---------------------------------------------------------------------------------------------------
// The shared helpers the model scripts publish (`root.Name = api`, or module.exports under Node). The
// scripts cannot export, so each helper's shape is written here; `root.Name = api` checks the script
// against it. Each helper's own types are prefixed with its name, as the scope is shared.

/** The interface scripts that require() each other under Node (renderer-require.d.ts). */
interface RendererModules {
  './domain.js': SlotforgeDomainApi;
  './catalogue.js': CatalogueModelApi;
  './timing-results-model.js': TimingResultsModelApi;
}

// renderer/domain.ts ---------------------------------------------------------------------------------
/** A maintenance record as the reminders read it (lapStatus is added by the main process when laps were counted). */
type SlotforgeDomainReminder = import('./domain.js').CarEvent & {
  task?: string;
  performedDate?: string;
  nextDue?: string;
  nextDueLaps?: number;
  lapStatus?: { driven: number; interval: number; reached: boolean };
};
interface SlotforgeDomainApi {
  isWishlist(car: { collectionStatus?: unknown } | null | undefined): boolean;
  activeCar(car: { archived?: unknown; collectionStatus?: unknown } | null | undefined): boolean;
  componentFields: string[];
  today(date?: Date): string;
  displayDate(value: string | null | undefined): string;
  reminders(events: readonly SlotforgeDomainReminder[], day?: string): SlotforgeDomainReminder[];
  reminderDue(e: SlotforgeDomainReminder, day?: string): boolean;
  reminderText(e: SlotforgeDomainReminder): string;
  gearRatio(pinion: unknown, gear: unknown): number | null;
  gearRatioText(pinion: unknown, gear: unknown): string;
}
declare var slotforgeDomain: SlotforgeDomainApi;

// renderer/build-model.ts ----------------------------------------------------------------------------
interface BuildModelSlot {
  id: string;
  label: string;
  field: string;
  quantity: number;
  types: string[];
}
interface BuildModelRow {
  key: string;
  partId: string;
  name: string;
  slot: string;
  position: string;
  quantity: number;
}
interface BuildModelBlank {
  name: string;
  maker: string;
  scale: string;
  notes: string;
  usage: string[];
  saveSetup: boolean;
  parts: BuildModelRow[];
  assemblies: { id: string; name: string; signature: string }[];
  gearing: { pinion: string; gear: string };
}
/** An assembly component, as the build model reads it. */
interface BuildModelComponent {
  partId: string;
  quantity: number;
  field?: string;
  position?: string;
}
/** A catalogue specification of a part (part.catalogue.specifications). */
interface BuildModelSpecification {
  name: string;
  value: unknown;
  unit: string;
}
interface BuildModelGearing {
  value: string;
  automatic: string;
  manual: boolean;
  partName: string;
}
interface BuildModelApi {
  slots: BuildModelSlot[];
  blank(): BuildModelBlank;
  signature(a: import('./domain.js').Assembly): string;
  toothCount(value: unknown): string;
  gearing(
    data: { parts: { slot: string; partId: string }[]; assemblies: { id: string }[]; gearing?: Record<string, string> },
    db: Pick<import('./domain.js').Collection, 'assemblies' | 'parts'>
  ): Record<string, BuildModelGearing>;
}
declare var BuildModel: BuildModelApi;

// renderer/collection-value-model.ts -------------------------------------------------------------------
/** The fields of a car that the value summary reads (fromCars). */
interface CollectionValueModelCar {
  price?: unknown;
  currency?: unknown;
  costs?: unknown;
  valuation?: unknown;
  acquired?: unknown;
  archived?: boolean;
  wishlist?: boolean;
}
interface CollectionValueModelYear {
  year: number;
  spent: number;
  cars: number;
}
interface CollectionValueModelCurrency {
  currency: string;
  value: number;
  valuedCars: number;
  spent: number;
  boughtCars: number;
  undatedCars: number;
  years: CollectionValueModelYear[];
}
interface CollectionValueModelCounts {
  active: number;
  valued: number;
  priceOnly: number;
  unknown: number;
  unreadable: number;
}
interface CollectionValueModelApi {
  amount(value: unknown): number | null;
  currencyCode(value: unknown): string;
  year(date: unknown, latest?: number): number | null;
  summarize(cars: Iterable<CollectionValueModelCar>): {
    currencies: CollectionValueModelCurrency[];
    counts: CollectionValueModelCounts;
  };
  fromCars(cars: readonly import('./domain.js').Car[] | null | undefined): CollectionValueModelCar[];
}
declare var CollectionValueModel: CollectionValueModelApi;

// renderer/factory-specs-model.ts --------------------------------------------------------------------
interface FactorySpecsModelRow {
  field: string;
  label: string;
  value: string;
  current: string;
  returns: { name: string; quantity: number; assembly: boolean }[];
  selected: boolean;
}
interface FactorySpecsModelApi {
  preview(
    car: import('./domain.js').Car,
    labels: Record<string, string>,
    installations?: import('./domain.js').Installation[],
    parts?: import('./domain.js').Part[]
  ): FactorySpecsModelRow[];
  patch(
    rows: FactorySpecsModelRow[],
    fields: string[]
  ): { data: { technical: Record<string, string> }; stockOverrides?: string[] };
}
declare var FactorySpecs: FactorySpecsModelApi;

// renderer/history-research-model.ts -----------------------------------------------------------------
interface HistoryResearchModelSource {
  title: string;
  url: string;
}
interface HistoryResearchModelEvidence {
  field: string;
  method: string;
  sourceUrls: string[];
  uncertainty: string;
}
interface HistoryResearchModelProposal extends HistoryResearchModelEvidence {
  value: string;
}
interface HistoryResearchModelPreview {
  proposals: HistoryResearchModelProposal[];
  sources: HistoryResearchModelSource[];
}
/** A car's real-car history (car.realHistory) as the research import changes it. */
interface HistoryResearchModelHistory {
  sources?: HistoryResearchModelSource[];
  evidence?: HistoryResearchModelEvidence[];
  [field: string]: unknown;
}
/** merge() always returns sources and evidence lists. */
type HistoryResearchModelMerged = HistoryResearchModelHistory & {
  sources: HistoryResearchModelSource[];
  evidence: HistoryResearchModelEvidence[];
};
interface HistoryResearchModelKit {
  format: string;
  version: number;
  language: string;
  target: { databaseId: string; carId: string };
  reference: Record<string, string>;
  instructions: string[];
  research: Record<string, { value: string; sourceUrls: string[]; uncertainty: string }>;
  sources: HistoryResearchModelSource[];
}
interface HistoryResearchModelApi {
  format: string;
  version: number;
  labels: Record<string, string>;
  instructions: string[];
  kit(database: { id: string }, car: import('./domain.js').Car): HistoryResearchModelKit;
  preview(input: unknown, target: { databaseId: string; carId: string }): HistoryResearchModelPreview;
  merge(
    history: HistoryResearchModelHistory | null | undefined,
    preview: HistoryResearchModelPreview,
    indices: number[]
  ): HistoryResearchModelMerged;
  evidence(input: unknown): HistoryResearchModelEvidence[];
  link(x: unknown): string;
  textHistory(history: Record<string, unknown> | null | undefined): Record<string, unknown>;
  editedEvidence(
    history: HistoryResearchModelHistory,
    values: Record<string, unknown>,
    sources: { url: string }[]
  ): HistoryResearchModelEvidence[];
}
declare var HistoryResearch: HistoryResearchModelApi;

// renderer/history-view-model.ts ---------------------------------------------------------------------
/** A lap of a raced participant: history-v1 laps carry heat, driver and lane; Timing v1 laps name a stint. */
interface HistoryViewModelLap {
  number?: number | null;
  stintId?: string | null;
  heatId?: string | null;
  driverId?: string | null;
  lane?: number | string | null;
  durationMs?: number | null;
  endedAtMs?: number | null;
  valid?: boolean | null;
  pit?: boolean | null;
  personalRecordEligible?: boolean | null;
  trackRecordEligible?: boolean | null;
  recordEligible?: boolean | null;
  countsForDistance?: boolean | null;
  distanceM?: number | null;
  flags?: string[] | null;
  reason?: string | null;
}
interface HistoryViewModelParticipant {
  stints?: { id?: string; heatId?: string | null; driverId?: string | null; lane?: number | string | null }[];
  drivers: { id: string; name: string }[];
}
interface HistoryViewModelAmount {
  value: number | null;
  unit: string;
}
interface HistoryViewModelEffect {
  participantId?: string;
  amount?: number | null;
  kind?: string;
  reason?: string;
}
/** One classification row (history-v1 context.classification, or a Timing v1 standing turned into one). */
interface HistoryViewModelClassification {
  participantId: string;
  scope?: string;
  scopeId?: string | null;
  classId?: string | null;
  position?: number | null;
  status?: string;
  laps?: number | null;
  elapsedMs?: number | null;
  points?: number | null;
  score?: number | null;
  scoreUnit?: string;
  gap?: HistoryViewModelAmount | null;
  countedHeatIds?: string[];
  droppedHeatIds?: string[];
  incomplete?: boolean | null;
  estimated?: boolean | null;
  effects?: HistoryViewModelEffect[];
}
interface HistoryViewModelRace {
  heats: { id: string; name: string }[];
  participants: { id: string; displayName?: string }[];
}
interface HistoryViewModelContext {
  classes: { id: string; name: string }[];
  teams: { id: string; name: string }[];
  notes?: string;
  classification: HistoryViewModelClassification[];
  [key: string]: unknown;
}
/** The session body as received (Timing v1 payload, or a history-v1 bundle); checked by the main process. */
interface HistoryViewModelBundle {
  format?: string;
  race?: HistoryViewModelTimingRace;
  payload?: HistoryViewModelTimingRace;
  context?: HistoryViewModelContext;
  provenance?: HistoryViewModelProvenance;
}
interface HistoryViewModelTimingRace extends HistoryViewModelRace {
  notes?: string;
  standings?: (HistoryViewModelClassification & {
    classifiedLaps?: number | null;
    classifiedElapsedMs?: number | null;
  })[];
  adjustments?: HistoryViewModelEffect[];
  [key: string]: unknown;
}
interface HistoryViewModelProvenance {
  kind?: string;
  evidence: string;
  missing: string[];
  [key: string]: unknown;
}
interface HistoryViewModelApi {
  text(v: unknown): string;
  seconds(v: number | null | undefined): string;
  normalize(head: { body?: unknown; accepted?: { state?: string } }): {
    rich: boolean;
    race: HistoryViewModelTimingRace | null;
    context: HistoryViewModelContext;
    provenance: HistoryViewModelProvenance;
  };
  lap(l: HistoryViewModelLap, p: HistoryViewModelParticipant, race: HistoryViewModelRace, rich: boolean): string[];
  classification(
    race: HistoryViewModelRace,
    context: Pick<HistoryViewModelContext, 'classes' | 'classification'>
  ): { headers: string[]; rows: unknown[][] };
}
declare var HistoryViewModel: HistoryViewModelApi;

// renderer/icon-catalogue.ts -------------------------------------------------------------------------
interface IconCatalogueIcon {
  id: string;
  group: string;
  label: string;
}
/** A part or supply as the icon catalogue reads it. */
interface IconCatalogueItem {
  category?: string;
  partType?: string;
  iconId?: string;
}
interface IconCatalogueApi {
  groups: Record<string, string[]>;
  types: Record<string, string>;
  icons: IconCatalogueIcon[];
  colours: Record<string, string>;
  automatic(item: IconCatalogueItem): string;
  resolve(item: IconCatalogueItem): string;
  validate(item: { iconId?: unknown; iconColour?: unknown }): void;
  fields(
    data: { iconId?: unknown; iconColour?: unknown },
    previous?: { iconId?: unknown; iconColour?: unknown }
  ): { iconId: unknown; iconColour: unknown };
}
declare var slotforgeIcons: IconCatalogueApi;

// renderer/catalogue.ts ------------------------------------------------------------------------------
interface CatalogueModelApi {
  parts: Record<string, string[]>;
  supplies: Record<string, string[]>;
  classify(category: string, type?: string): { category: string; partType: string };
}
declare var slotforgeCatalogue: CatalogueModelApi;

// renderer/overview-layout.ts ------------------------------------------------------------------------
interface OverviewLayoutField {
  key: string;
  label: string;
}
/** The settings read() looks at (any settings object; the index keeps it from being a weak type). */
interface OverviewLayoutSettings {
  overviewLayout?: Record<string, string[]>;
  [key: string]: unknown;
}
interface OverviewLayoutApi {
  defaults: { details: string[]; configuration: string[] };
  fields(columns: readonly OverviewLayoutField[], section: string): OverviewLayoutField[];
  read(settings: OverviewLayoutSettings | null | undefined): Record<string, string[]>;
  validate(
    layout: Record<string, unknown> | null | undefined,
    columns: readonly OverviewLayoutField[]
  ): Record<string, unknown>;
  value(car: import('./domain.js').Car, key: string): unknown;
}
declare var OverviewLayout: OverviewLayoutApi;

// renderer/timing-results-model.ts -------------------------------------------------------------------
interface TimingResultsModelLap {
  endedAtMs: number;
  durationMs: number;
  valid: boolean;
  pit: boolean;
  recordEligible: boolean;
  countsForDistance: boolean;
  distanceM: number | null;
}
interface TimingResultsModelParticipant {
  id: string;
  kind: string;
  carId?: string | null;
  laps: TimingResultsModelLap[];
}
/** A Timing v1 session payload (src/timing-schema.cts), the fields the statistics read. */
interface TimingResultsModelSession {
  state: string;
  type: string;
  participants: TimingResultsModelParticipant[];
  standings: { participantId: string; position: number | null; status: string }[];
}
interface TimingResultsModelStatistics {
  validLaps: number;
  recordEligibleLaps: number;
  bestLapMs: number | null;
  averageLapMs: number | null;
  measuredTimeMs: number;
  distanceM: number;
  distanceComplete: boolean;
  wins: number;
}
interface TimingResultsModelAggregate extends TimingResultsModelStatistics {
  sessions: number;
}
interface TimingResultsModelSummary {
  participantId: string;
  carId: string | null | undefined;
  included: boolean;
  statistics: TimingResultsModelStatistics;
}
/** Callbacks the internal projection builder passes to reuse earlier work; never an API input. */
interface TimingResultsModelReuse<S extends TimingResultsModelSession = TimingResultsModelSession> {
  correctionFor?: (p: S['participants'][number], index: number, all: S['participants']) => boolean;
  summaryFor?: (session: S, p: S['participants'][number], safe: boolean) => TimingResultsModelSummary;
}
interface TimingResultsModelApi {
  statistics(
    session: TimingResultsModelSession,
    participant: TimingResultsModelParticipant,
    safe?: boolean
  ): TimingResultsModelStatistics;
  summaries(session: TimingResultsModelSession): TimingResultsModelSummary[];
  aggregate(records: readonly { format?: string; payload: TimingResultsModelSession }[], carId: string): TimingResultsModelAggregate;
  aggregateStatistics(rows: readonly TimingResultsModelStatistics[]): TimingResultsModelAggregate;
  analyze<S extends TimingResultsModelSession>(
    session: S,
    reuse?: TimingResultsModelReuse<S>
  ): { requiresCorrection: boolean; overlaps: boolean[]; summaries: TimingResultsModelSummary[] };
  requiresCorrection(session: TimingResultsModelSession): boolean;
  participantRequiresCorrection(p: TimingResultsModelParticipant): boolean;
  participantSummary(session: TimingResultsModelSession, p: TimingResultsModelParticipant, safe: boolean): TimingResultsModelSummary;
}
declare var TimingResultsModel: TimingResultsModelApi;

// renderer/pace-model.ts -----------------------------------------------------------------------------
interface PaceModelLap extends TimingResultsModelLap {
  id: string;
  number: number;
  stintId: string;
}
interface PaceModelParticipant extends TimingResultsModelParticipant {
  laps: PaceModelLap[];
  stints: { id: string; driverId: string; lane: number | string; heatId: string }[];
  drivers: { id: string; name: string }[];
  configuration?: { technical: Record<string, unknown>; components: unknown[]; revision: string } | null;
}
interface PaceModelSession extends TimingResultsModelSession {
  participants: PaceModelParticipant[];
  source: { id: string; name: string };
  sessionId: string;
  name: string;
  startedAt: string;
  track: { id: string; name: string };
  heats: { id: string; name: string }[];
}
interface PaceModelBestLap {
  id: string;
  number: number;
  durationMs: number;
  endedAtMs: number;
}
interface PaceModelMeasurement {
  best: number | null;
  bestLap: PaceModelBestLap | null;
  median: number | null;
  sustained5: number | null;
  sustained10: number | null;
  validLaps: number;
  totalLaps: number;
  eligibleLaps: number;
}
type PaceModelMetric = 'best' | 'median' | 'sustained5' | 'sustained10';
/** A run: one stint of a Timing session, or one manual test. */
interface PaceModelRun {
  id: string;
  carId: string;
  kind: 'timing' | 'manual';
  session: string;
  date: string;
  trackKey: string;
  track: string;
  driver: string;
  lane: string;
  heat: string;
  direction: string;
  voltage: string;
  magnetStatus: string;
  technical: Record<string, unknown> | undefined;
  configuration: string;
  best: number | null;
  median: number | null;
  sustained5: number | null;
  sustained10: number | null;
  validLaps: number | null;
  totalLaps: number;
  eligibleLaps: number | null;
  /** Timing runs only. */
  bestLap?: PaceModelBestLap | null;
  sourceName?: string;
  sourceId?: string;
  trackId?: string;
  sessionId?: string;
  components?: unknown[];
  recordKey?: string;
  /** Manual runs only. */
  testId?: string;
}
interface PaceModelLaneRecord extends PaceModelRun {
  recordedAt: string;
}
interface PaceModelApi {
  median(values: readonly number[]): number | null;
  measured(laps: readonly PaceModelLap[], recordsOnly?: boolean): PaceModelMeasurement;
  runs(db: Pick<import('./domain.js').Collection, 'timing' | 'tests'>, carId?: string | null, recordsOnly?: boolean): PaceModelRun[];
  sessionRuns(
    s: PaceModelSession,
    carId: string | null | undefined,
    recordsOnly?: boolean,
    safe?: boolean,
    cachedMeasurements?: Map<string, Map<string, PaceModelMeasurement>>
  ): PaceModelRun[];
  compatible(
    reference: PaceModelRun,
    candidate: PaceModelRun,
    options?: { sameLane?: boolean; sameDriver?: boolean }
  ): boolean;
  compare(
    all: readonly PaceModelRun[],
    cars: readonly import('./domain.js').Car[],
    referenceId: string,
    options?: { metric?: PaceModelMetric; tolerance?: number; sameLane?: boolean; sameDriver?: boolean }
  ): {
    reference: PaceModelRun | undefined;
    rows: { run: PaceModelRun; car: import('./domain.js').Car; deltaMs: number }[];
    unavailable: boolean;
  };
  laneRecords(db: Pick<import('./domain.js').Collection, 'cars' | 'timing' | 'tests'>, carId: string): PaceModelLaneRecord[];
  laneRecordsFromRuns(all: Iterable<PaceModelRun>): PaceModelLaneRecord[];
}
declare var PaceModel: PaceModelApi;

// renderer/performance-model.ts ----------------------------------------------------------------------
/** The rated figures performance inputs can hold (PerformanceModel.numbers). */
type PerformanceModelNumber = 'ratedRpm' | 'ratedVoltage' | 'motorTorque' | 'torqueVoltage' | 'rearDiameter';
type PerformanceModelResult = Record<PerformanceModelNumber, number | null> & {
  ratio: number | null;
  axleRpm: number | null;
  rollout: number | null;
  speedKmh: number | null;
  torqueNm: number | null;
  axleTorque: number | null;
  forceN: number | null;
  curveReady: boolean;
  reasons: string[];
  peakPowerW: number | null;
  peakMotorRpm: number | null;
  torqueType: string;
};
interface PerformanceModelPoint {
  rpm: number;
  torqueGfCm: number;
  powerW: number;
  axleRpm: number | null;
  forceN: number | null;
  speedKmh: number | null;
}
interface PerformanceModelApi {
  /** Label and largest allowed value per rated figure. */
  numbers: Record<string, [label: string, max: number]>;
  choices: Record<string, string[]>;
  keys: string[];
  blank(): Record<string, string>;
  positive(value: unknown, max?: number): number | null;
  clean(input: Record<string, unknown> | null | undefined): Record<string, string>;
  baseline(input: Record<string, unknown> | null | undefined): Record<string, string> | null;
  calculate(input?: Record<string, unknown>): PerformanceModelResult;
  point(input: Record<string, unknown> | undefined, percent: number): PerformanceModelPoint | null;
}
declare var PerformanceModel: PerformanceModelApi;

// renderer/review-model.ts ---------------------------------------------------------------------------
/** A club proposal's payload, the fields that name what it changes (untrusted; every field may be missing). */
interface ReviewModelProposalPayload {
  intent?: { kind?: string; recordId?: string };
  id?: string;
  ids?: string[];
  carId?: string;
  setupId?: string;
  jobId?: string;
  partId?: string;
  name?: string;
  title?: string;
  data?: { name?: string };
}
interface ReviewModelProposalContext {
  carId: string;
  name: string;
  picture: string;
  detail: string;
  renamedTo: string;
}
interface ReviewModelIncomingField {
  key: string;
  field: string;
  before: unknown;
  after: unknown;
}
interface ReviewModelApi {
  summary(
    db: import('./domain.js').Collection,
    day?: string
  ): {
    incoming: ReviewModelIncomingCar[];
    jobs: import('./domain.js').Job[];
    maintenance: SlotforgeDomainReminder[];
    due: SlotforgeDomainReminder[];
    upcoming: SlotforgeDomainReminder[];
    attention: number;
    day: string;
  };
  incomingFields(
    incoming: ReviewModelIncomingCar,
    existing: import('./domain.js').Car | null | undefined
  ): ReviewModelIncomingField[];
  selection(
    incoming: ReviewModelIncomingCar,
    fields?: string[] | null
  ): { technical?: import('./domain.js').Specifications; [key: string]: unknown };
  stockConflicts(
    db: Pick<import('./domain.js').Collection, 'installations' | 'parts'>,
    car: import('./domain.js').Car | null | undefined,
    technical?: Record<string, unknown>
  ): import('./domain.js').Installation[];
  proposalContext(
    db: import('./domain.js').Collection,
    proposal: { action?: string; payload?: ReviewModelProposalPayload }
  ): ReviewModelProposalContext;
}
declare var ReviewModel: ReviewModelApi;

// renderer/save-retry.ts -----------------------------------------------------------------------------
interface SaveRetryRunner {
  /** Sends a save once per identical intent, under one remembered operation id until it is answered. */
  run<I, T>(input: I, send: (value: I, id: string) => T | PromiseLike<T>): Promise<T>;
}
interface SaveRetryApi {
  create(options: {
    storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;
    crypto: Pick<Crypto, 'subtle' | 'randomUUID'>;
  }): SaveRetryRunner;
  canonical(value: unknown): string;
}
declare var SaveRetry: SaveRetryApi;

// renderer/setup-comparison.ts -----------------------------------------------------------------------
/** A setup, or a public car package's setup (which omits inventory). */
interface SetupComparisonSide {
  technical?: Record<string, string | undefined>;
  installations?: {
    partId: string;
    field?: string;
    position?: string;
    assemblyId?: string;
    name?: string;
    quantity: number;
  }[];
  sourceId?: string;
}
interface SetupComparisonApi {
  compare(
    a: SetupComparisonSide,
    b: SetupComparisonSide
  ): {
    technical: { key: string; before: string; after: string; changed: boolean }[];
    parts: {
      key: string;
      name: string;
      beforeName: string;
      afterName: string;
      position: string;
      before: number;
      after: number;
      changed: boolean;
    }[];
    inventoryKnown: boolean;
    changes: number;
  };
}
declare var SetupComparison: SetupComparisonApi;

// renderer/shared-pace-model.ts ----------------------------------------------------------------------
/** A captured configuration of a raced participant. */
interface SharedPaceModelConfiguration {
  technical?: Record<string, unknown>;
  components?: { position?: string; name?: string; quantity?: number | null }[] | null;
}
/** One side of a recorded pace comparison. */
interface SharedPaceModelSide {
  sourceId: string;
  sessionId: string;
  participantId: string;
  track: { id?: string | null; lanes: { lane: number; lengthM: number | null }[] };
  configuration?: unknown;
  provenance: { kind?: string };
  metrics: {
    unknownLaneLaps: number;
    lanes: number[];
    unknownDriverLaps: number;
    driverIds: string[];
    validLaps: number;
  };
}
interface SharedPaceModelApi {
  text(v: unknown): string;
  differences(
    left: SharedPaceModelConfiguration | null | undefined,
    right: SharedPaceModelConfiguration | null | undefined
  ): { key: string; left: string; right: string; status: string }[];
  warnings(a: SharedPaceModelSide, b: SharedPaceModelSide): string[];
}
declare var SharedPaceModel: SharedPaceModelApi;

// renderer/showroom-domain.ts ------------------------------------------------------------------------
/** A car as the Showroom reads it: a full car, or a car row of a page view (hasPhoto). */
interface ShowroomModelCar {
  id: string;
  name?: unknown;
  number?: unknown;
  maker?: unknown;
  marque?: unknown;
  model?: unknown;
  reference?: unknown;
  tags?: string[];
  usage?: string[];
  updated?: unknown;
  archived?: unknown;
  collectionStatus?: unknown;
  favourite?: unknown;
  picture?: string;
  hasPhoto?: boolean;
  photos?: { data?: string; name?: string }[];
}
/** What photos() reads: a car, a car row, or a stand-in without photographs. */
interface ShowroomModelPhotoSource {
  picture?: string;
  photos?: { data?: string; name?: string }[];
  [key: string]: unknown;
}
interface ShowroomModelFilters {
  query?: string;
  favourites?: boolean;
  usage?: string;
  sort?: string;
}
/** Saved cover or presentation options (settings; checked by options()). */
interface ShowroomModelOptionsInput {
  mode?: string;
  carId?: unknown;
  source?: string;
  groupId?: unknown;
  labels?: unknown;
  photosOnly?: unknown;
  shuffle?: unknown;
  seconds?: unknown;
  layout?: unknown;
}
interface ShowroomModelOptions {
  mode: string;
  carId: string;
  source: string;
  groupId: string;
  labels: string[];
  photosOnly: boolean;
  shuffle: boolean;
  seconds: number;
  layout: 'photo' | 'history';
}
interface ShowroomModelGroup {
  id: string;
  carIds?: string[];
}
interface ShowroomModelApi {
  cars<T extends ShowroomModelCar>(data: { cars: readonly T[] }, filters?: ShowroomModelFilters): T[];
  photos(car: ShowroomModelCar | ShowroomModelPhotoSource): { data: string; name: string }[];
  featured<T extends ShowroomModelCar>(list: readonly T[], id: string): T | null;
  options(value?: ShowroomModelOptionsInput | null): ShowroomModelOptions;
  candidates<T extends ShowroomModelCar>(
    all: readonly T[],
    groups: readonly ShowroomModelGroup[],
    value?: ShowroomModelOptionsInput | null
  ): T[];
  ordered<T>(list: readonly T[], shuffle: unknown, seed?: number): T[];
  cover<T extends ShowroomModelCar>(
    all: readonly T[],
    groups: readonly ShowroomModelGroup[],
    value?: ShowroomModelOptionsInput | null,
    choice?: { id?: string; avoid?: string; seed?: number }
  ): T | null;
}
declare var ShowroomModel: ShowroomModelApi;

// renderer/slotcar-research-model.ts -----------------------------------------------------------------
interface SlotcarResearchModelProposal {
  field: string;
  value: string;
  sourceUrls: string[];
  uncertainty: string;
}
interface SlotcarResearchModelPreview {
  identification: {
    status: string;
    maker: string;
    reference: string;
    scale: string;
    sourceUrls: string[];
    uncertainty: string;
  };
  proposals: SlotcarResearchModelProposal[];
  sources: { title: string; url: string }[];
}
/** The car.save data a research import makes: identity fields, factory (always) and technical. */
interface SlotcarResearchModelPatch {
  factory: Record<string, string>;
  technical?: Record<string, string>;
  [field: string]: unknown;
}
interface SlotcarResearchModelKit {
  format: string;
  version: number;
  language: string;
  target: { databaseId: string; carId: string };
  reference: Record<string, string>;
  instructions: string[];
  identification: { status: string; maker: string; reference: string; scale: string; uncertainty: string };
  research: Record<string, { value: string; uncertainty: string }>;
}
interface SlotcarResearchModelApi {
  format: string;
  version: number;
  labels: Record<string, string>;
  identity: Record<string, string>;
  factoryFields: Record<string, string>;
  instructions: string[];
  kit(database: { id: string }, car: import('./domain.js').Car): SlotcarResearchModelKit;
  preview(
    input: unknown,
    target: { databaseId: string; carId: string },
    car: import('./domain.js').Car
  ): SlotcarResearchModelPreview;
  patch(
    car: import('./domain.js').Car,
    result: SlotcarResearchModelPreview,
    indices: number[],
    currentIndices?: number[]
  ): SlotcarResearchModelPatch;
}
declare var SlotcarResearch: SlotcarResearchModelApi;

// renderer/snapshot-patch.ts -------------------------------------------------------------------------
interface SnapshotPatchApi {
  /** A copy of db with the club's changes applied (changes are checked; untrusted). */
  apply<T>(db: T, changes: unknown): T;
}
declare var slotforgeSnapshot: SnapshotPatchApi;

// renderer/tech-groups.ts ----------------------------------------------------------------------------
/** Technical field groups: group name → [field, label] pairs. */
type TechGroupsApi = Record<string, [field: string, label: string][]>;
declare var TechGroups: TechGroupsApi;

// renderer/theme.ts ----------------------------------------------------------------------------------
/** The settings customOf() looks at (any settings object). */
interface ThemeModelSettings {
  customColors?: Record<string, unknown>;
  [key: string]: unknown;
}
interface ThemeModelApi {
  THEMES: [key: string, name: string][];
  COLORS: [key: string, name: string, where: string][];
  DEFAULT: Record<string, string>;
  hex6(v: unknown): string;
  customOf(settings: ThemeModelSettings | null | undefined): Record<string, string>;
  ratio(a: string, b: string): number;
  onAccent(accent: string): string;
  isLight(h: unknown): boolean;
  problems(colors: Record<string, string>): string[];
}
declare var Theme: ThemeModelApi;
