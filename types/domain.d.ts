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
  club: Record<string, any> | null;
  planning: Planning;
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
