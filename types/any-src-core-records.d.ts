// Records other modules keep in the collection (types/domain.d.ts Collection): Timing and history-v1
// sessions with their audit and import rows, car merges, and the shared library's origins and preserved
// originals. Moved here from types/any-src-services.d.ts, which imports the main-process sources, so
// that domain.d.ts can use them: the interface's projects read domain.d.ts and have no Node types.
// This file must not import from src/. types/any-src-services.d.ts can re-export these.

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
/** An accepted session's revision (src/shared-history-schema.cjs accepted). A type, so that a SQLite row can be cast to it. */
export type HistoryAccepted = {
  revision: number;
  contentHash: string;
  state: string;
};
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
/**
 * A stored history-v1 session (collection timing.sessions; checked by rich-history.cjs validateRecord()). A type, not an
 * interface, so that it fits domain.d.ts Collection's timing.sessions (Record<string, unknown>[]).
 */
export type RichRecord = {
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
};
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
/**
 * A received session as kept in collection.timing.sessions (src/timing-integration.cjs receive()).
 * A type alias, not an interface, so it fits domain.d.ts's `Record<string, unknown>` session slots.
 */
export type TimingRecord = {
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
};
