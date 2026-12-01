// Types shared by the main-process service modules (src/*.cts), added while narrowing their explicit
// `any`s. Reached through import('../types/any-src-services.js').X or `import type`.
export {};

// --- car-merge ---

/** Merge bookkeeping (src/car-merge-model.cjs init()). */
export interface MergeMeta {
  version: number;
  revision: number;
}
/** The two frozen originals of an approved merge, by side ('main', 'retired'). */
export type MergeArchiveIds = { main: string; retired: string; [side: string]: string };
/** A stock choice for one installation: retain, transfer, return, or 'same' with the retained installation. */
export type InstallationChoice = { action: string; with?: string };
/** A merge review's selections (src/car-merge-model.cjs defaultChoices()). */
export type MergeChoices = {
  /** keep or take, by JSON car-field path */
  fields: Record<string, string>;
  /** keep or a candidate key, by settings row key (src/car-merge-settings.cjs rows()) */
  settings: Record<string, string>;
  photos: Record<string, boolean>;
  cover: string;
  /** by collection, then record id */
  records: Record<string, Record<string, boolean>>;
  history: Record<string, boolean>;
  installations: Record<string, InstallationChoice>;
  /** retain, transfer or return, by assembly id */
  assemblies: Record<string, string>;
  service: string;
};
/** A merge review (a mergeProposals record). */
export type MergeProposal = {
  id: string;
  mainCarId: string;
  retiredCarId: string;
  status: string;
  revision: number;
  recoveryId: string;
  author: string;
  created: string;
  updated: string;
  dependencyToken: string;
  choices: MergeChoices;
  approvedAt?: string;
  backup?: { path: string; digest: string };
  archives?: MergeArchiveIds;
};
/** An approved merge's identity edge (a mergeMappings record). */
export type MergeMapping = {
  id: string;
  retiredCarId: string;
  mainCarId: string;
  revision: number;
  date: string;
  archives: MergeArchiveIds;
};
/** Whether one history contribution follows a merge (a mergeInclusions record). */
export type MergeInclusion = {
  id: string;
  mergeId: string;
  /** JSON [sourceId, sessionId, participantId] */
  key: string;
  originalCarId: string;
  format: string;
  status: string;
  revision: number;
  late: boolean;
  evidenceHash: string;
};
/** The directory of a frozen archive (src/car-merge-archive.cjs freeze()). */
export type ArchiveNode = {
  chunk?: string;
  asset?: ArchiveNode;
  array?: ArchiveNode[];
  object?: [string, ArchiveNode][];
};
export type MergeArchive = {
  id: string;
  mergeId: string;
  side: string;
  created?: string;
  tree: ArchiveNode;
  digest: string;
};
export type MergeChunk = { id: string; archiveId: string; value: unknown; digest: string };
/** Where an effective Timing setting came from (src/car-merge-settings.cjs). */
export type CompanionProvenance = {
  kind: string;
  carId?: string;
  sourceId?: string;
  key?: string;
  revision?: number;
  origins?: { key: string; revision: number }[];
};
/** A car's effective Timing settings for one source (a mergeCompanions record). Field values are checked by validateFields(). */
export type MergeCompanion = {
  id: string;
  sourceId: string;
  carId: string;
  localCarId: string;
  revision: number;
  fields: Record<string, unknown>;
  provenance: Record<string, CompanionProvenance>;
  mergeId?: string;
};
/** The parts of a Timing session record that merging reads (timing.sessions). */
export type MergeParticipant = { id: string; carId?: string; kind?: string; laps: unknown[] };
export type MergeRace = { participants?: MergeParticipant[]; startedAt?: string; name?: string; date?: string };
export type MergeSessionRecord = {
  format?: string;
  sourceId?: string;
  sessionId?: string;
  state?: string;
  carIds?: string[];
  bundle?: { race?: MergeRace };
  payload?: MergeRace & { source?: { id: string }; sessionId?: string; state?: string };
};
/** A contribution's evidence: a session record, or an original-only session's origin and preserved original. */
export type MergeEvidence = MergeSessionRecord & { origin?: LibraryOrigin; extra?: EvidenceRow };
type MergeContributionBase = {
  key: string;
  sourceId: string;
  sessionId: string;
  participantId: string;
  carId: string;
  record: MergeEvidence;
  format: string;
  withdrawn: boolean;
  virtual: boolean;
};
/** One car's part in one historical session (src/car-merge-model.cjs contributions()). */
export type MergeContribution =
  | (MergeContributionBase & { participant: MergeParticipant; rawOnly?: undefined; lapCount?: undefined; startedAt?: undefined })
  | (MergeContributionBase & { participant: null; rawOnly: true; lapCount: number; startedAt?: string | null });
/** What reconcileRows() needs of a contribution. */
export type MergeContributionRef = Pick<MergeContributionBase, 'key' | 'carId' | 'format' | 'record'>;
/** A car's service baseline, as merging rebases it. */
export type ServiceBaseline = {
  lastServicedAt?: string;
  revision?: number;
  lifetimeBaseline?: number;
  observedLifetime?: number;
  sinceBaseline?: number;
  observedSince?: number;
  [key: string]: unknown;
};
/** A car with the fields merging reads and sets. */
export type MergeCar = import('./domain.js').Car & {
  service?: ServiceBaseline;
  merge?: { mergeId: string; mainCarId: string; archiveId: string };
  rebuild?: unknown;
  realHistory?: { photos?: import('./domain.js').Photo[]; [key: string]: unknown };
};
export type PlanningFocus = { carId: string; photoKey: string; [key: string]: unknown };
type MergeCollectionBase = import('./domain.js').Collection;
/** The collection as merging reads it; the merge collections exist once src/car-merge-model.cjs init() ran (reads before that guard them). */
export interface MergeDb extends MergeCollectionBase {
  cars: MergeCar[];
  club: { proposals?: { status?: string }[]; replica?: unknown; [key: string]: unknown } | null;
  planning: {
    jobs: { jobId?: string }[];
    shopping: { buildCarId?: string; jobId?: string }[];
    shelves: { carIds: string[] }[];
    focus: PlanningFocus[];
    [key: string]: unknown;
  };
  timing: {
    key: string | null;
    sessions: MergeSessionRecord[];
    audit?: { sourceId?: string; sessionId?: string }[];
    imports?: { status?: string }[];
  };
  buildDrafts: { data: { rebuild?: { carId?: string } }; [key: string]: unknown }[];
  submissions: { status?: string; [key: string]: unknown }[];
  mergeMeta: MergeMeta;
  mergeProposals: MergeProposal[];
  mergeMappings: MergeMapping[];
  mergeInclusions: MergeInclusion[];
  mergeArchives: MergeArchive[];
  mergeChunks: MergeChunk[];
  mergeCompanions: MergeCompanion[];
  libraryOrigins?: LibraryOrigin[];
  libraryExtras?: EvidenceRow[];
}
/** A car's merge identity (src/car-merge-query.cjs and src/car-merge-model.cjs resolve()). */
export interface MergeIdentity {
  version: number;
  databaseId: string;
  recoveryId: string;
  mergeRevision: number;
  requestedCarId: string;
  canonicalCarId: string;
  state: string;
  mergeIds: string[];
}
export interface MergeContributionStatus {
  originalCarId: string;
  canonicalCarId: string;
  status: string;
  mergeIds: string[];
}
/** The merge queries src/car-merge-query.cjs install() adds to a library read (reader.merges). */
export interface MergeIndex {
  identity(carId: string): MergeIdentity;
  contribution(
    sourceId: string,
    sessionId: string,
    participantId: string,
    originalCarId: string,
    format?: string
  ): MergeContributionStatus;
  active: boolean;
  revision: number;
  mappings(input?: { limit?: number; cursor?: string }): ReturnType<import('../src/car-merge-model.cjs').CarMergeModelApi['mappingPage']>;
  originalIds(target: string): string[];
}

// --- club and network ---

/** A path of keys into the collection (object keys and array indexes). */
export type DeltaPath = (string | number)[];
/** One step of a collection update (src/club-model.cjs delta(); applied by renderer/snapshot-patch). */
export interface DeltaChange {
  path: DeltaPath;
  value?: unknown;
  remove?: true;
  trim?: number;
  /** For a list of records with ids: the new order and the records that changed. */
  order?: string[];
  records?: { id: string; changes?: DeltaChange[]; value?: unknown }[];
}
/** What a connection's password allows on a sharing host (src/network.cjs access()). */
export interface HostAccess {
  browse: boolean;
  submit: boolean;
  timingResults: boolean;
  club?: boolean;
  localImport?: boolean;
  sharedCars?: boolean;
}
/** One line of a review's before-and-after comparison (src/club-model.cjs summary()). */
export interface ChangeRow {
  field: string;
  before: string;
  after: string;
}

// --- catalogue pictures ---

/** A catalogue product that can receive a picture (src/catalogue-pictures-contract.cjs). */
export type PictureKind = 'part' | 'supply';
/** Intents, receipts and current-state checks also cover assembly photographs. */
export type PictureTargetKind = PictureKind | 'assembly';
export interface PictureIdentity {
  databaseId: string;
  recoveryId: string;
}
/** The open collection as catalogue-picture-requests withReader() reads it. */
export interface PictureActive extends PictureIdentity {
  revision: number;
}
/** One product row of a picture request or response file. */
export interface PictureRow {
  itemId: string;
  kind: PictureKind;
  name: string;
  manufacturer: string;
  reference: string;
  category: string;
  partType: string;
  productPageUrl: string;
  imageUrl: string;
  imagePageUrl: string;
  notes: string;
}
/** A picture request file (exported) or response file (returned; instructions may be omitted). */
export interface PictureRequest extends PictureIdentity {
  format: string;
  version: number;
  requestId: string;
  manufacturer: string;
  createdAt: string;
  instructions?: string;
  items: PictureRow[];
}
export interface PictureBaseline {
  revision: number;
  productHash: string | null;
  pictureHash: string | null;
}
export interface PictureTarget {
  itemId: string;
  kind: PictureKind;
  recordId: string;
  expected: PictureBaseline;
}
/** A saved picture request: the file plus the trusted local record for each row. */
export interface PictureJournal {
  version: number;
  request: PictureRequest;
  targets: PictureTarget[];
}
export interface PictureProvenance {
  requestId: string;
  itemId: string;
  imageUrl: string;
  imagePageUrl: string;
  downloadedAt: string;
  sourceBytesHash: string;
}
/** A picture-only command; `set` carries assetHash, replaceExisting and provenance. */
export interface PictureIntent extends PictureIdentity {
  version: number;
  operationId: string;
  kind: PictureTargetKind;
  recordId: string;
  expected: PictureBaseline;
  action: 'set' | 'remove';
  assetHash?: string;
  replaceExisting?: boolean;
  provenance?: PictureProvenance | null;
}
/** A target's current state, compared with an intent's baseline. */
export interface PictureCurrent extends PictureIdentity {
  kind: PictureTargetKind;
  recordId: string;
  revision: number;
  fieldFloor: number;
  pictureVersion: number;
  productHash: string | null;
  pictureHash: string | null;
}
export interface PictureReceipt extends PictureIdentity {
  version: number;
  operationId: string;
  requestHash: string;
  kind: PictureTargetKind;
  recordId: string;
  status: 'applied' | 'unchanged';
  pictureHash: string | null;
  revision: number;
  duplicate: boolean;
}
/** A file in the preview staging folder. */
export interface PictureStagedFile {
  name: string;
  size: number;
  hash: string;
  mime: string;
}
/** A recorded save of one picture (src/catalogue-picture-application.cjs). */
export interface PictureAttempt {
  intent: PictureIntent;
  mode: string;
  status: string;
  error: string;
  receipt?: PictureReceipt;
}
/** The answer of a receipt lookup or a save. */
export interface PictureAnswer {
  status: string;
  result?: PictureReceipt;
}
/** One row of a saved preview job (src/catalogue-picture-previews.cjs). */
export interface PictureJobRow {
  itemId: string;
  status: string;
  imageUrl: string;
  imagePageUrl: string;
  notes: string;
  selected: boolean;
  error?: string;
  attempt?: PictureAttempt;
  asset?: PictureStagedFile;
  thumbnail?: PictureStagedFile;
  currentThumbnail?: PictureStagedFile;
  assetHash?: string;
  currentHash?: string | null;
  currentPreviewNote?: string;
  downloadedAt?: string;
  savedAt?: number;
}
export interface PicturePause {
  code: string;
  message: string;
}
export interface PictureQueued {
  requestId: string;
  itemId: string;
}
/** A combined import of several files, kept on its lead job (src/catalogue-picture-batches.cjs). */
export interface PictureBatch {
  version: number;
  members: { id: string; name: string }[];
  queue: PictureQueued[];
  auto: boolean;
  pause: PicturePause | null;
  error: string;
  notices: string[];
}
/** A saved preview job: the response rows and their staged files. */
export interface PictureJob {
  version: number;
  requestId: string;
  rows: PictureJobRow[];
  cleanupFiles?: PictureStagedFile[];
  downloadPause?: PicturePause & { remaining: number };
  batch?: PictureBatch;
}
/** The catalogue queries that run in a worker (catalogue-picture-requests run()). */
export type PictureQueries = Pick<
  import('../src/catalogue-picture-requests.cjs').CataloguePictureRequestsApi,
  'browse' | 'select' | 'prepare' | 'inspect' | 'previewSource' | 'matchPictures'
>;

// --- main process, media, backups, workers ---

/** What src/lazy-assets.cjs metadata() measures of a stored attachment (a data URL or base64 text). */
export interface AssetMeta {
  /** SHA-256 of the stored text, hex. */
  hash: string;
  chars: number;
  encodedBytes: number;
  /** image/png, image/jpeg or image/webp for a photograph, else null. */
  mime: string | null;
  /** Decoded size. */
  bytes: number;
  width: number | null;
  height: number | null;
  photo: boolean;
  /** The base64 text is exactly what encoding the decoded bytes gives. */
  canonical: boolean;
  /** The first 16 decoded bytes, hex. */
  head: string;
}
/** An attachment kept in the collection file and read when needed (src/lazy-assets.cjs asset()). */
export interface LazyAsset {
  file: string;
  meta: AssetMeta;
  /** Collection file and hash: the key of its cached text. */
  key: string;
  read(): string;
}
type StoreClassInstance = InstanceType<import('../src/store.cjs').StoreApi['Store']>;
type PersistDb = Parameters<StoreClassInstance['persist']>[0];
type PersistScope = Parameters<StoreClassInstance['persist']>[1];
/** A Store instance (src/store.cjs), with the overrides below until store.cts states them itself. */
export type StoreInstance = Omit<StoreClassInstance, 'persist' | 'persistAsync'> & {
  // Override: drop once store.cts makes `scope` optional in persist() (callers save the whole collection).
  persist(db: PersistDb, scope?: PersistScope): ReturnType<StoreClassInstance['persist']>;
  // Override: drop once store.cts makes `scope` optional in persistAsync().
  persistAsync(db: PersistDb, scope?: PersistScope): ReturnType<StoreClassInstance['persistAsync']>;
  // Override: drop once store.cts declares resultInbox (set by src/main-process.cjs, read by view-query.cjs).
  resultInbox?: unknown;
};
type ReaderClass = import('../src/sqlite-query.cjs').SqliteQueryApi['Reader'];
/** src/sqlite-query.cjs, with the override below until sqlite-query.cts states it itself. */
export type SqliteQueryModule = Omit<import('../src/sqlite-query.cjs').SqliteQueryApi, 'Reader'> & {
  // Override: drop once sqlite-query.cts makes the Reader constructor's `expected` optional.
  Reader: new (
    file: ConstructorParameters<ReaderClass>[0],
    expected?: ConstructorParameters<ReaderClass>[1]
  ) => InstanceType<ReaderClass>;
};
/** Progress of a backup operation (src/portable-backup.cjs, reported through src/backup-jobs.cjs). */
export interface BackupProgress {
  phase: string;
  done: number;
  total: number;
}
/** Options of src/portable-backup.cjs exportBackup(), stageBackup() and verify(). */
export interface BackupOptions {
  /** True once the operation should stop. */
  cancel?: () => boolean;
  progress?: (value: BackupProgress) => void;
  /** Free space to assume instead of asking the drive (tests). */
  freeBytes?: number;
  /** Live database files the export must not overwrite. */
  protectedFiles?: string[];
  /** The collection's saved identity the export expects (JSON [id, revision]). */
  expectedIdentity?: string | null;
  /** The change epoch the export expects (refused after a restore). */
  expectedEpoch?: string;
  /** Export the revision before the last save. */
  previous?: boolean;
  /** Never replace an existing destination. */
  exclusive?: boolean;
  /** stageBackup(): false skips opening the staged collection to validate it. */
  validate?: boolean;
  /** stageBackup(): keep the validated collection on the result (its data property). */
  keepData?: boolean;
}
/** What src/backup-jobs.cjs run() takes besides the backup options. */
export interface BackupJobOptions extends BackupOptions {
  /** Prefixes every progress phase (for example "Automatic backup"). */
  label?: string;
}
/** A backup job's progress as src/backup-jobs.cjs reports it; null when it ended. */
export type BackupJobProgress = (BackupProgress & { id: string; cancelable: boolean }) | null;

// --- shared library and thumbnails ---

/** The open collection as the shared library's engine uses it (src/store.cjs Store). */
export type LibraryStore = InstanceType<import('../src/store.cjs').StoreApi['Store']>;
/** A read of the saved library (src/sqlite-query.cjs Reader), with the merge queries car-merge-query.cjs install() adds. */
export type LibraryReader = InstanceType<import('../src/sqlite-query.cjs').SqliteQueryApi['Reader']> & {
  merges: ReturnType<import('../src/car-merge-query.cjs').CarMergeQueryApi['install']>;
};
/** A shared-library method's input as another app sends it through the library's worker; checked where it is used. */
export type LibraryInput = Record<string, any>; // any: wire data
/**
 * An error with the fields the shared library reads and sets: Node's or the library's code (an error from elsewhere may
 * have none; it is only compared), SQLite's errcode, the worker's apiCode, the library's details.
 */
export type LibraryError = Error & {
  code: string;
  errcode?: number;
  apiCode?: string;
  details?: unknown;
  unchanged?: boolean;
  rollbackError?: string;
};
/** library.json: where the shared library's file is, and which collection it holds (src/shared-library-location.cjs). */
export interface LibraryRegistration {
  version: number;
  file: string;
  databaseId: string;
}
/** replacement.json: a restore's or reset's claim on the library while its file is replaced (src/shared-library-location.cjs). */
export interface ReplacementTicket {
  version: number;
  file: string;
  previousId: string;
  pid: number;
  nonce: string;
  lockHeld?: boolean;
}
/** An old Timing profile found for adoption (src/timing-legacy/index.cjs describe()). */
export interface LegacyProfile {
  originKey: string;
  profile: string;
  backend: string;
  file: string;
  [key: string]: unknown;
}
/** The library worker's options: the library's OpenOptions without its two functions, plus what the worker adds. */
export interface LibraryOptions {
  application: string;
  installationId: string;
  sharedRoot?: string;
  appData?: string;
  legacyProfiles?: (string | LegacyProfile)[];
  originKey?: string;
  /** the Paddock collection to adopt when no library exists yet */
  legacyPaddockPath?: string | null;
  /** the library's folder, where shared thumbnails are kept */
  thumbnailRoot?: string;
  /** the collection the open handle holds (a restore checks it) */
  openedDatabaseId?: string;
}
/** A preserved original (a libraryExtras record): gzip JSON evidence, whole or in chunks (src/shared-library-evidence.cjs). */
export interface EvidenceRow {
  id: string;
  namespace: string;
  sourceId: string;
  originalId: string;
  revision: number;
  hash: string;
  baseHash?: string;
  encoding: string;
  data?: string;
  chunks?: { data: unknown }[];
  overrides?: Record<string, unknown>;
}
/** One lap of a Timing original, as preserved (only the fields the library reads are named). */
export interface RawLap {
  carId?: unknown;
  sessionId?: unknown;
  virtual?: unknown;
  virtualRival?: unknown;
  [key: string]: unknown;
}
/** A Timing original as preserved (rawOriginal): a session's has its session record and laps; a car's only its fields. */
export interface RawOriginal {
  session?: { startedAt?: unknown; date?: unknown; setupName?: unknown; name?: unknown; [key: string]: unknown } | null;
  laps?: RawLap[];
  [key: string]: unknown;
}
/** Where an adopted original came from and what it became (a libraryOrigins record, src/shared-library-engine.cjs). */
export interface LibraryOrigin {
  id: string;
  sourceId: string;
  originalId: string;
  entity: string;
  sourceHash: string;
  carId?: string;
  sessionId?: string;
  carIds?: string[];
  name?: string;
  lapCount?: number;
  projectionStatus?: string;
  projectionVersion?: number;
  state?: string;
  startedAt?: string | null;
  carLapCounts?: Record<string, number>;
  existing?: boolean;
  databaseId?: string;
  recoveryId?: string;
  accepted?: { revision: number; contentHash: string; state: string };
  [key: string]: unknown;
}
/** A slice of the collection before or after a scoped write: its buckets, plus the library's own (libraryOrigins, libraryExtras…). */
export type CollectionScope = import('./domain.js').Collection & { [bucket: string]: unknown };
/** What a prepared shared-library write answers (the car it saved, and the like). */
export interface PreparedResult {
  car?: { id: string; [key: string]: unknown };
  [key: string]: unknown;
}
/** A prepared scoped write (src/scoped-write.cjs prepare()): the collection slice before and after, and the answer. */
export interface ScopedChange {
  noop?: false;
  scope: { before: CollectionScope; after: CollectionScope };
  result: PreparedResult;
}
/** A prepared write, or noop: nothing changes and only the answer is given. */
export type PreparedWrite = ScopedChange | { noop: true; result: PreparedResult };

// --- history and telemetry ---

/** An error thrown by the history code: timing-integration.cjs fault() fields, Node's code, and the current revision. */
export type HistoryFault = Error & { code?: string; apiCode?: string; httpStatus?: number; details?: { current: unknown } };
/** The parts of a collection that the history validators read (the whole collection, or a scoped workspace). */
export interface HistoryCollection {
  id: string;
  revision?: number;
  club?: { replica?: unknown } | null;
  timing: {
    key: string | null;
    sessions: SessionRecord[];
    audit?: HistoryAuditRow[];
    imports?: HistoryImportRow[];
  };
}
/** The local web server (src/network.cjs Network) as the history and telemetry routes use it. */
export type HistoryNetwork = InstanceType<import('../src/network.cjs').NetworkApi['Network']>;
/** Which network features a request's password opens (Network access()); missing means not allowed. */
export interface HistoryAccess {
  browse?: boolean;
  timingResults?: boolean;
  localImport?: boolean;
  sharedCars?: boolean;
  submit?: boolean;
  club?: boolean;
}
/** An accepted session's revision (src/shared-history-schema.cjs accepted). */
export interface HistoryAccepted {
  revision: number;
  contentHash: string;
  state: string;
}
/** The application that sent a shared-history operation or historical import. */
export interface HistoryEditor {
  installationId: string;
  application: string;
  name: string;
}
export interface HistoryIdentity {
  id: string;
  name: string;
}
/** A captured configuration in history-v1: the signed Timing configuration of the car's current build. */
export type RaceConfiguration = TimingConfiguration & { kind: 'current' };
/** A configuration described from historical evidence (src/history-import-schema.cjs); it names no car. */
export interface HistoricalConfiguration {
  kind: 'historical';
  carId?: undefined;
  technical: Record<string, string>;
  recordedAt: string | null;
  evidence: string;
}

// history-v1: richer and historical results (src/history-import-schema.cjs). Unknown values are null.
export interface HistoryInterval {
  startedAtMs: number | null;
  endedAtMs: number | null;
}
export interface HistoryHeat extends HistoryInterval {
  id: string;
  name: string;
}
export interface HistoryStint extends HistoryInterval {
  id: string;
  heatId: string;
  driverId: string;
  lane: number;
}
export interface HistoryLap {
  id: string;
  originLapId: string | null;
  stintId: string | null;
  heatId: string | null;
  driverId: string | null;
  lane: number | null;
  number: number;
  durationMs: number | null;
  endedAtMs: number | null;
  valid: boolean | null;
  pit: boolean | null;
  personalRecordEligible: boolean | null;
  trackRecordEligible: boolean | null;
  countsForDistance: boolean;
  distanceM: number | null;
  flags: string[];
  reason: string;
}
export interface HistoryParticipant {
  id: string;
  kind: string;
  carId: string | null;
  configuration: RaceConfiguration | HistoricalConfiguration | null;
  displayName: string;
  teamId: string | null;
  drivers: HistoryIdentity[];
  stints: HistoryStint[];
  laps: HistoryLap[];
}
export interface HistoryRace {
  name: string;
  type: string;
  startedAt: string | null;
  endedAt: string | null;
  track: { id: string | null; name: string; lanes: { lane: number; lengthM: number | null }[] };
  heats: HistoryHeat[];
  participants: HistoryParticipant[];
}
export interface HistoryClassification {
  participantId: string;
  scope: string;
  scopeId: string | null;
  classId: string | null;
  position: number | null;
  status: string;
  score: number | null;
  scoreUnit: string | null;
  countedHeatIds: string[];
  droppedHeatIds: string[];
  [field: string]: unknown;
}
export interface HistoryContext {
  savedAt: string | null;
  teams: HistoryIdentity[];
  classes: HistoryIdentity[];
  classification: HistoryClassification[];
  scoringSnapshot: null;
  [field: string]: unknown;
}
export interface HistoryProvenance {
  kind: string;
  evidence: string;
  missing: string[];
}
export interface HistoryBundle {
  format: 'history-v1';
  provenance: HistoryProvenance;
  race: HistoryRace;
  context: HistoryContext;
}

interface HistoryOperationBase {
  version: number;
  databaseId: string;
  recoveryId: string;
  operationId: string;
  editor: HistoryEditor;
  sourceId: string;
  sessionId: string;
  reason: string;
  expected: HistoryAccepted | null;
}
/** A shared-history write that creates or replaces a session (src/shared-history-schema.cjs operation). */
export interface HistoryWrite extends HistoryOperationBase {
  action: 'create' | 'replace';
  bundle: { format: 'timing-v1'; payload: TimingActive } | HistoryBundle;
  withdrawalReason?: undefined;
}
export interface HistoryWithdraw extends HistoryOperationBase {
  action: 'withdraw';
  withdrawalReason: string;
  bundle?: undefined;
}
export type HistoryOperation = HistoryWrite | HistoryWithdraw;
/** An operation the rich path (rich-history.cjs) prepares: any bundle it has is history-v1. */
export type RichOperation = (HistoryWrite & { bundle: HistoryBundle }) | HistoryWithdraw;
/** What shared-history.cjs execute() hands to command-receipts.cjs and from there to the prepare function. */
export interface HistoryCommand<O extends HistoryOperation = HistoryOperation> {
  id: string;
  action: string;
  databaseId: string;
  epoch: string;
  payload: O;
}
export interface HistoryGuard {
  version: number;
  adoptedAt: string;
  adoptedRevision: number;
}
/** Where a withdrawn session was and what it was called, kept from its last active revision. */
export interface HistoryLastActive {
  startedAt: string | null;
  trackId: string | null;
  trackName: string;
  savedAt?: string;
}
/** The identity part of a stored history-v1 session. */
export interface RichPayload {
  databaseId: string;
  source: { id: string };
  sessionId: string;
  revision: number;
  state: string;
  reason: string;
}
/** A stored history-v1 session (collection timing.sessions; checked by rich-history.cjs validateRecord()). */
export interface RichRecord {
  format: 'history-v1';
  payload: RichPayload;
  bundle: HistoryBundle | null;
  provenanceKind: string;
  contentHash: string;
  receivedAt: string;
  warnings: unknown[];
  carIds: string[];
  history: (HistoryAccepted & { receivedAt: string })[];
  lastName: string;
  lastActive: HistoryLastActive;
  guard: HistoryGuard;
  nativeTiming?: number;
}
/** A stored session of either format (collection timing.sessions). */
export type SessionRecord = TimingRecord | RichRecord;
/** The editor attribution kept with an accepted revision. */
export interface HistoryAttribution {
  version: number;
  databaseId: string;
  recoveryId: string;
  operationId: string;
  editor: HistoryEditor;
  requestHash: string;
  reason: string;
}
interface HistoryAuditBase {
  id: string;
  sourceId: string;
  sessionId: string;
  revision: number;
  contentHash: string;
  acceptedAt: string;
  operation: HistoryAttribution | null;
}
/** One immutable accepted timing-v1 revision (collection timing.audit). */
export interface TimingAuditRow extends HistoryAuditBase {
  format?: undefined;
  payload: TimingPayload;
}
/** One immutable accepted history-v1 revision: the whole stored record. */
export interface RichAuditRow extends HistoryAuditBase {
  format: 'history-v1';
  record: RichRecord;
}
export type HistoryAuditRow = TimingAuditRow | RichAuditRow;

/** A historical import batch (src/history-import-schema.cjs request). */
export interface HistoryImportItem {
  itemId: string;
  sourceId: string;
  sessionId: string;
  originHash: string;
  bundle: HistoryBundle;
}
export interface HistoryImportRequest {
  version: number;
  databaseId: string;
  recoveryId: string;
  operationId: string;
  editor: HistoryEditor;
  items: HistoryImportItem[];
}
/** What history-imports.cjs semantics() reports about an item. */
export interface HistoryImportSummary {
  name: string;
  track: string;
  startedAt: string | null;
  participants: number;
  laps: number;
  carIds: string[];
  cars: string[];
  missing: string[];
}
/** One stored historical import item awaiting or after review (collection timing.imports). */
export interface HistoryImportRow {
  id: string;
  batchId: string;
  requestHash: string;
  itemHash: string;
  batch: Omit<HistoryImportRequest, 'items'>;
  itemId: string;
  sourceId: string;
  sessionId: string;
  item: HistoryImportItem;
  summary: HistoryImportSummary;
  status: string;
  message: string;
  accepted: HistoryAccepted | null;
  receivedAt: string;
  decidedAt: string | null;
  decisionNote: string;
  ordinal: number;
  batchSize: number;
}
/** An import row as listings read it: every field but the evidence and its hash. */
export type HistoryImportListed = Omit<HistoryImportRow, 'item' | 'itemHash'>;
/** A historical review request from the Review page (main process sf:history-import). */
export interface HistoryReviewInput {
  action: string;
  id: string;
  databaseId: string;
  recoveryId: string;
  requestHash: string;
  note?: string;
  offset?: number;
  participantId?: string;
}

// --- timing, scalable, portal, local library, misc ---

/** A JSON Schema node as src/timing-schema.cjs builds and validates them (only the keywords used). */
export interface JsonSchema {
  $schema?: string;
  $id?: string;
  title?: string;
  $ref?: string;
  $defs?: Record<string, JsonSchema>;
  anyOf?: JsonSchema[];
  const?: unknown;
  enum?: unknown[];
  type?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: JsonSchema;
  minItems?: number;
  maxItems?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  format?: string;
  minimum?: number;
  maximum?: number;
}
/** What object() makes: the named properties keep their exact schemas, and more can be added later. */
export interface ObjectSchema<P extends Record<string, JsonSchema> = Record<string, JsonSchema>> extends JsonSchema {
  type: string;
  properties: P & Record<string, JsonSchema>;
  required: string[];
  additionalProperties: boolean;
}
/** Timing integration v1 (src/timing-schema.cjs): one measured lap. */
export interface TimingLap {
  id: string;
  stintId: string;
  number: number;
  durationMs: number;
  endedAtMs: number;
  valid: boolean;
  pit: boolean;
  recordEligible: boolean;
  countsForDistance: boolean;
  distanceM: number | null;
  reason: string;
}
export interface TimingStint {
  id: string;
  heatId: string;
  driverId: string;
  lane: number;
  startedAtMs: number;
  endedAtMs: number;
}
export interface TimingHeat {
  id: string;
  name: string;
  startedAtMs: number;
  endedAtMs: number;
}
export interface TimingComponent {
  partId: string;
  name: string;
  quantity: number;
  field: string;
  position: string;
  assemblyId: string | null;
}
/** A car's configuration as Paddock captured and signed it for Timing. */
export interface TimingConfiguration {
  databaseId: string;
  carId: string;
  kind: string;
  configurationId: string;
  revision: string;
  carRevision: number;
  capturedAt: string;
  technical: Record<string, string>;
  components: TimingComponent[];
  signature: string;
}
/** Statistics derived from a participant's laps (renderer/timing-results-model.js statistics()). */
export interface TimingStatistics {
  validLaps: number;
  recordEligibleLaps: number;
  bestLapMs: number | null;
  averageLapMs: number | null;
  measuredTimeMs: number;
  distanceM: number;
  distanceComplete: boolean;
  wins: number;
}
export interface TimingParticipant {
  id: string;
  kind: 'physical' | 'virtual';
  carId: string | null;
  configuration: TimingConfiguration | null;
  displayName: string;
  drivers: { id: string; name: string }[];
  stints: TimingStint[];
  laps: TimingLap[];
  summary?: TimingStatistics;
}
export interface TimingStanding {
  participantId: string;
  position: number | null;
  status: 'finished' | 'dnf' | 'dns' | 'disqualified';
  classifiedLaps: number;
  classifiedElapsedMs: number;
  points: number;
}
export interface TimingAdjustment {
  participantId: string;
  kind: 'time' | 'laps' | 'points' | 'other';
  amount: number;
  reason: string;
}
interface TimingEnvelope {
  integrationVersion: 1;
  databaseId: string;
  source: { id: string; name: string; application: string };
  sessionId: string;
  revision: number;
}
/** A session Timing sends: its results ('active') or its withdrawal. */
export interface TimingActive extends TimingEnvelope {
  state: 'active';
  name: string;
  type: 'practice' | 'qualifying' | 'race' | 'endurance';
  startedAt: string;
  endedAt: string;
  track: { id: string; name: string; lanes: { lane: number; lengthM: number | null }[] };
  heats: TimingHeat[];
  participants: TimingParticipant[];
  standings: TimingStanding[];
  adjustments: TimingAdjustment[];
  notes: string;
}
export interface TimingWithdrawal extends TimingEnvelope {
  state: 'withdrawn';
  reason: string;
}
export type TimingPayload = TimingActive | TimingWithdrawal;
export interface TimingWarning {
  code: string;
  carId: string;
}
/** A received session as kept in collection.timing.sessions (src/timing-integration.cjs receive()). */
export interface TimingRecord {
  payload: TimingPayload;
  contentHash: string;
  receivedAt: string;
  warnings: TimingWarning[];
  carIds: string[];
  history: { revision: number; state: string; contentHash: string; receivedAt: string }[];
  lastName: string;
  lastActive?: { startedAt: string; trackId: string; trackName: string };
  guard?: { adoptedRevision: number; [key: string]: unknown };
  /** 'history-v1' for a shared-history session (src/rich-history.cjs); missing for Timing v1. */
  format?: string;
}
/** An error carrying the API code and HTTP status the local APIs answer with. */
export type ApiFault = Error & { apiCode?: string; httpStatus?: number; details?: unknown; code?: string };
/** One participant's receipt summary (renderer/timing-results-model.js participantSummary()). */
export interface TimingSummary {
  participantId: string;
  carId: string | null;
  included: boolean;
  statistics: TimingStatistics;
}
export interface TimingAnalysis {
  requiresCorrection: boolean;
  /** Per participant; a reused calculation may lack its stored answer (undefined: no overlap). */
  overlaps: (boolean | undefined)[];
  summaries: TimingSummary[];
}
/** renderer/timing-results-model.js as Node code requires it (an interface script without exported types). */
export interface TimingResultsModel {
  statistics(session: TimingPayload, participant: TimingParticipant, safe?: boolean): TimingStatistics;
  summaries(session: TimingPayload): TimingSummary[];
  aggregate(records: TimingRecord[], carId: string): TimingStatistics & { sessions: number };
  aggregateStatistics(rows: TimingStatistics[]): TimingStatistics & { sessions: number };
  analyze(
    session: TimingPayload,
    reuse?: {
      correctionFor?(p: TimingParticipant): boolean | undefined;
      summaryFor?(session: TimingPayload, p: TimingParticipant, safe: boolean): TimingSummary;
    }
  ): TimingAnalysis;
  requiresCorrection(session: TimingPayload): boolean;
  participantRequiresCorrection(p: TimingParticipant): boolean;
  participantSummary(session: TimingPayload, p: TimingParticipant, safe: boolean): TimingSummary;
}
/** A car with the rebuild link src/rebuild.cjs keeps on it. */
export type RebuiltCar = import('./domain.js').Car & { rebuild?: { to?: string; from?: string } };
/** The collection a Paddock Portal session was opened for (src/portal-store.cjs identity()). */
export interface PortalExpected {
  databaseId: string;
  recoveryId: string;
}
/** How a local API route answers (src/network.cjs send()): a status and a JSON body. */
export type HttpSend = (status: number, value: unknown) => void;
/** One car of a local-library transfer (src/local-library-api.cjs receive()). */
export interface LocalTransferItem {
  itemId: string;
  timingCarId: string;
  paddockCarId: string;
  action: string;
  expectedRevision?: number;
}
/** How a transfer from Timing's local library is recorded on its submission. */
export interface LocalTransfer {
  version: number;
  sourceId: string;
  transferId: string;
  hash: string;
  items: LocalTransferItem[];
}
/** The review decision for one car of a submission (src/store.cjs submission.review). */
export interface SubmissionOutcome {
  decision: string;
  date: string;
  note?: string;
  cancelled?: boolean;
  carRevision?: number | null;
}
/** A received car package awaiting or after review (collection.submissions). */
export interface Submission {
  id: string;
  status: string;
  package: {
    packageId: string;
    sender?: string;
    cars: { id: string; name?: string; [field: string]: unknown }[];
    [key: string]: unknown;
  };
  outcomes: Record<string, SubmissionOutcome | undefined>;
  localTransfer?: LocalTransfer;
  [key: string]: unknown;
}

