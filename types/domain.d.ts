// The collection's data: what src/store.cjs keeps and saves (schema 11).
// Records the app owns are typed field by field; records it mostly passes through keep an index
// signature, so code that reads other fields still type-checks while those types are filled in.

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
  [key: string]: unknown;
}

/** Records not yet typed field by field. */
export interface Part {
  id: string;
  name?: string;
  category?: string;
  partType?: string;
  [key: string]: any;
}
export interface Assembly {
  id: string;
  [key: string]: any;
}
export interface Installation {
  id: string;
  [key: string]: any;
}
export interface Setup {
  id: string;
  carId?: string;
  [key: string]: any;
}
export interface Test {
  id: string;
  carId?: string;
  [key: string]: any;
}
export interface Job {
  id: string;
  status?: string;
  kind?: string;
  [key: string]: any;
}
export interface Supply {
  id: string;
  [key: string]: any;
}
export interface Document {
  id: string;
  [key: string]: any;
}
export interface SavedView {
  id: string;
  columns: string[];
  [key: string]: any;
}

export interface Settings {
  name: string;
  theme: 'dark' | 'light' | string;
  columns: string[];
  [key: string]: any;
}

/** The whole collection as src/store.cjs initial() creates it. */
export interface Collection {
  schema: number;
  id: string;
  revision: number;
  catalogueRevision: number;
  settings: Settings;
  club: Record<string, any> | null;
  planning: import('../src/planning.cjs').Planning;
  timing: { key: string | null; sessions: any[] };
  buildDrafts: any[];
  supplies: Supply[];
  jobs: Job[];
  cars: Car[];
  parts: Part[];
  assemblies: Assembly[];
  installations: Installation[];
  setups: Setup[];
  events: CarEvent[];
  tests: Test[];
  submissions: any[];
  choices: Record<string, string[]>;
  choiceAliases: any[];
  documents: Document[];
  views: SavedView[];
  customFields: CustomField[];
}
