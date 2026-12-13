// The types of the shared car library's entry (index.cjs), as SlotForge Timing uses it. Written in Timing (its docs/typescript-plan.md, phase 1); owned by
// Paddock since library 1.1.0, which ships it beside index.cjs and lists it in MANIFEST.json. The source index.cts is checked against it
// (types/contract-checks.ts). A method's input and answer stay `any` until the library's CONTRACT.md is typed: they are the library's untrusted wire data.

/** what open() needs: who opens the library, and where things are (everything but the two functions goes to the library's worker, so it must be plain data) */
export interface OpenOptions {
  /** the app that opens it ('SlotForge Timing', 'SlotForge Paddock', 'SlotForge Grid') */
  application: string;
  /** a persistent id of this installation (1–100 letters, digits, _ or -) */
  installationId: string;
  /** the folder the shared library lives in (default: the user's local app data) */
  sharedRoot?: string;
  /** the app data folder of the user (where older app profiles are found) */
  appData?: string;
  /** the folders of older app profiles to adopt the data of */
  legacyProfiles?: string[];
  /** the key of the old Timing profile this installation came from */
  originKey?: string;
  /** makes a thumbnail of a picture (runs in the app's own worker, never in the library's) */
  thumbnailEncoder?: (source: unknown) => unknown;
  /** how far the first-start copy of the history is */
  onProgress?: (progress: unknown) => void;
}

type Call = (input?: any) => Promise<any>; // any: wire data; any: wire data

/** the open library: every method asks the library's worker and answers with what it gives */
export interface Handle {
  catalogueOverview: Call;
  status: Call;
  backup: Call;
  restore: Call;
  carSchema: Call;
  carIdentity: Call;
  mergeMappings: Call;
  mergeContributions: Call;
  timingSettings: Call;
  timingSettingsWrite: Call;
  catalogue: Call;
  carWrite: Call;
  customSchema: Call;
  customRead: Call;
  customDefinitionWrite: Call;
  serviceRead: Call;
  serviceWrite: Call;
  historyWrite: Call;
  historyRead: Call;
  timingRead: Call;
  originalHistory: Call;
  originalHistoryWrite: Call;
  changes: Call;
  receipt: Call;
  adoptCar: Call;
  adoptSession: Call;
  adoptionStatus: Call;
  origin: Call;
  extensionRead: Call;
  extensionWrite: Call;
  profile: Call;
  /** (1.2.1) which SlotForge applications recorded the races of each source: `{application?}` → `{version,databaseId,recoveryId,revision,rows:[{sourceId,application,sessions}]}` */
  sources: Call;
  /** the thumbnail of a car's picture */
  thumbnail: Call;
  /** one car, by id */
  car(id: string, options?: Record<string, unknown>): Promise<any>; // any: wire data
  /** what the library said when it opened */
  bootstrapInfo(): Promise<any>; // any: wire data
  /** closes the library (a second call waits for the first) */
  close(): Promise<void>;
}

/** opens the shared car library in a worker */
export declare function open(options: OpenOptions): Promise<Handle>;
/** the version of the library's entry */
export declare const version: string;
