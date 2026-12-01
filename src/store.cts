import type { MutateAction, MutatePayload, MutateResponse, MutateResult, PlanAction, CarData } from '../types/mutate.js';
import type {
  Collection,
  Car,
  CarEvent,
  Part,
  Installation,
  Assembly,
  Setup,
  Job,
  Document,
  BuildDraft,
  CarPackage,
  PackageCar,
  PublicCar,
  Submission,
  AssemblyHistoryEntry,
  ClubProposal
} from '../types/domain.js';
// @ts-check
const fs: typeof import('node:fs') = require('node:fs');
const clubModel: import('./club-model.cjs').ClubModelApi = require('./club-model.cjs');
const { randomUUID }: typeof import('node:crypto') = require('node:crypto');
const { isDeepStrictEqual }: typeof import('node:util') = require('node:util');
const membership: import('./car-membership.cjs').CarMembership = require('./car-membership.cjs');
const workshop: import('./workshop.cjs').WorkshopApi = require('./workshop.cjs');
const jobs: import('./jobs.cjs').JobsApi = require('./jobs.cjs');
const planning: import('./planning.cjs').PlanningApi = require('./planning.cjs');
const { readJSON }: import('./files.cjs').FilesApi = require('./files.cjs');
const collection: import('./collection.cjs').CollectionApi = require('./collection.cjs');
const catalogue: CatalogueScript = require('../renderer/catalogue.js');
const toolbox: import('./toolbox.cjs').ToolboxApi = require('./toolbox.cjs');
const preferences: import('./preferences.cjs').Preferences = require('./preferences.cjs');
const inventory: import('./inventory.cjs').InventoryApi = require('./inventory.cjs');
const build: import('./build.cjs').BuildApi = require('./build.cjs');
const timing: import('./timing-integration.cjs').TimingIntegrationApi = require('./timing-integration.cjs');
const catalogueImport: import('./catalogue-import.cjs').CatalogueImportApi = require('./catalogue-import.cjs');
const iconAppearance: IconCatalogueScript = require('../renderer/icon-catalogue.js');
const { validateDocument }: import('./documents.cjs').DocumentsApi = require('./documents.cjs');
const encoding: import('./json-encoding.cjs').JsonEncodingApi = require('./json-encoding.cjs');
const realHistory: import('./real-history.cjs').RealHistoryApi = require('./real-history.cjs');
const reviewModel: ReviewModelScript = require('../renderer/review-model.js');
const sqlite: import('./sqlite-storage.cjs').SqliteStorageApi = require('./sqlite-storage.cjs');
const transactions: import('./transaction.cjs').Transaction = require('./transaction.cjs');
const lazyAssets: import('./lazy-assets.cjs').LazyAssetsApi = require('./lazy-assets.cjs');
const validatedSizes = new WeakMap<object, number>(),
  validatedMetadataSizes = new WeakMap<object, number>(),
  valueSizes = new WeakMap<object, number>(),
  metadataValueSizes = new WeakMap<object, number>();

const ID = /^[a-zA-Z0-9_-]{1,100}$/;
const UNSAFE_IDS = new Set<string>([...Object.getOwnPropertyNames(Object.prototype), 'prototype']);
const TEXT_FIELDS = [
  'name',
  'number',
  'maker',
  'reference',
  'marque',
  'model',
  'scale',
  'vehicleYear',
  'releaseYear',
  'livery',
  'colours',
  'raceNumber',
  'team',
  'drivers',
  'event',
  'edition',
  'serial',
  'origin',
  'owner',
  'ownership',
  'condition',
  'packaging',
  'completeness',
  'location',
  'availability',
  'acquired',
  'acquisitionMethod',
  'seller',
  'price',
  'currency',
  'costs',
  'valuation',
  'valuationDate',
  'valuationSource',
  'loanTo',
  'loanDate',
  'returnDate',
  'disposalDate',
  'disposalMethod',
  'salePrice',
  'category',
  'raceClass',
  'description',
  'privateNotes',
  'inspection'
];
const TECH_FIELDS = [
  'body',
  'bodyMaterial',
  'bodySettings',
  'chassis',
  'wheelbase',
  'motor',
  'motorLayout',
  'pod',
  'podSettings',
  'ratedRpm',
  'ratedVoltage',
  'measuredRpm',
  'measuredVoltage',
  'measuredDate',
  'pinion',
  'gear',
  'gearType',
  'frontAxle',
  'rearAxle',
  'frontBearings',
  'rearBearings',
  'frontWheels',
  'rearWheels',
  'frontTyres',
  'rearTyres',
  'frontDiameter',
  'rearDiameter',
  'frontAxlePlay',
  'rearAxlePlay',
  'guide',
  'braids',
  'wiring',
  'lights',
  'digitalSystem',
  'chip',
  'magnets',
  'ballast',
  'suspension',
  'fasteners',
  'weight',
  'clearance',
  'frontWidth',
  'rearWidth',
  'technicalNotes'
];
const PUBLIC_FIELDS = [
  'name',
  'number',
  'maker',
  'reference',
  'marque',
  'model',
  'scale',
  'vehicleYear',
  'releaseYear',
  'livery',
  'colours',
  'raceNumber',
  'team',
  'drivers',
  'event',
  'edition',
  'origin',
  'category',
  'raceClass',
  'description'
];
TECH_FIELDS.push('pinionPart', 'gearPart');
TECH_FIELDS.push('motorTorque', 'torqueVoltage', 'torqueType', 'motorType');
const COMPONENT_FIELDS = [
  'body',
  'chassis',
  'motor',
  'pod',
  'pinionPart',
  'gearPart',
  'frontAxle',
  'rearAxle',
  'frontBearings',
  'rearBearings',
  'frontWheels',
  'rearWheels',
  'frontTyres',
  'rearTyres',
  'guide',
  'braids',
  'wiring',
  'lights',
  'chip',
  'magnets',
  'ballast',
  'suspension',
  'fasteners'
];
const TECH = new Set<string>(COMPONENT_FIELDS);
const collectionContext = { textFields: TEXT_FIELDS, techFields: TECH_FIELDS };
const { cloneJSON: clone, shallowJSON }: import('./json-data.cjs').JsonData = require('./json-data.cjs');
const now = () => new Date().toISOString();
function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function text(value: unknown, max = 20000): string {
  assert(typeof value === 'string' && value.length <= max, 'Invalid text or text too long.');
  return value;
}
function ident(value: unknown): string {
  assert(typeof value === 'string' && ID.test(value) && !UNSAFE_IDS.has(value), 'Invalid record identity.');
  return value;
}
function calendarDate(value: string, optional = true): string {
  text(value, 30);
  if (optional && !value) return value;
  assert(
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value,
    'Enter a valid calendar date.'
  );
  return value;
}
function unique(records: Iterable<{ id?: unknown }>, kind: string) {
  const seen = new Set<unknown>();
  for (const record of records) {
    object(record);
    ident(record.id);
    assert(!seen.has(record.id), 'Duplicate ' + kind + ' identity.');
    seen.add(record.id);
  }
  return seen;
}
function guardInstalled(db: Collection, car: Car, changes: Record<string, string | undefined>) {
  for (const i of db.installations.filter(i => i.carId === car.id && !i.removed && i.field)) {
    if (Object.hasOwn(changes, i.field))
      assert(
        changes[i.field] === car.technical[i.field] || changes[i.field] === db.parts.find(p => p.id === i.partId)!.name,
        'The ' + i.field + ' field has an installed component. Use the workshop to replace or remove it first.'
      );
  }
}
function strings(value: unknown): string[] {
  assert(Array.isArray(value) && value.length <= 100, 'Too many labels.');
  return [...new Set<string>(value.map((v: unknown) => text(v, 160).trim()).filter(Boolean))];
}
function object<T>(value: T): T & Record<string, unknown> {
  assert(value && typeof value === 'object' && !Array.isArray(value), 'Invalid record.');
  return value as T & Record<string, unknown>;
}
function cleanMap(value: unknown, fields: readonly string[]): Record<string, string> {
  const result: Record<string, string> = {};
  object(value);
  for (const k of fields) if (Object.hasOwn(value as object, k)) result[k] = text((value as Record<string, unknown>)[k]);
  return result;
}
function photo(value: unknown): string {
  text(value, 12 * 1024 * 1024);
  assert(encoding.isPhoto(value), 'Use a PNG, JPEG or WebP image.');
  return value as string;
}
function carData(input: any): CarData { // any: untrusted IPC payload
  object(input);
  const out: CarData = cleanMap(input, TEXT_FIELDS);
  if (Object.hasOwn(input, 'collectionStatus')) out.collectionStatus = membership.validate(input.collectionStatus);
  if (out.name !== undefined) text(out.name, 200);
  for (const k of ['usage', 'tags'] as const) if (Object.hasOwn(input, k)) out[k] = strings(input[k]);
  for (const k of ['technical', 'factory'] as const) if (Object.hasOwn(input, k)) out[k] = cleanMap(input[k], TECH_FIELDS);
  if (Object.hasOwn(input, 'realHistory')) out.realHistory = realHistory.clean(input.realHistory, photo, ident);
  if (Object.hasOwn(input, 'picture')) lazyAssets.copyPhoto(out, 'picture', input, photo);
  if (Object.hasOwn(input, 'photos')) {
    assert(Array.isArray(input.photos) && input.photos.length <= 40, 'Maximum 40 photos per car.');
    out.photos = input.photos.map((p: { id?: unknown; name?: unknown }) =>
      lazyAssets.copyPhoto({ id: ident(p.id), name: text(p.name, 200) }, 'data', p, photo)
    );
  }
  if (Object.hasOwn(input, 'custom')) {
    out.custom = {};
    const entries = Object.entries(object(input.custom));
    assert(entries.length <= 100, 'Maximum 100 custom values.');
    for (const [k, v] of entries) {
      ident(k);
      assert(!['__proto__', 'constructor', 'prototype'].includes(k), 'Invalid custom field.');
      out.custom[k] = text(v);
    }
  }
  for (const k of ['archived', 'favourite'] as const)
    if (Object.hasOwn(input, k)) {
      assert(typeof input[k] === 'boolean', 'Invalid flag.');
      out[k] = input[k];
    }
  return out;
}
function initial(): Collection {
  return {
    schema: 11,
    club: null,
    planning: planning.empty(),
    timing: { key: null, sessions: [] },
    buildDrafts: [],
    supplies: [],
    jobs: [],
    id: randomUUID(),
    revision: 0,
    catalogueRevision: 0,
    settings: { name: 'My collection', theme: 'dark', columns: [...collection.DEFAULT_COLUMNS] },
    cars: [],
    parts: [],
    assemblies: [],
    installations: [],
    setups: [],
    events: [],
    tests: [],
    submissions: [],
    choices: {},
    choiceAliases: [],
    documents: [],
    views: [],
    customFields: []
  };
}
function migrate(
  input: any, // any: parsed JSON, checked below
  { owned = false, previous = null }: { owned?: boolean; previous?: Collection | null } = {}
): Collection {
  const reuse = owned && input?.schema === 11 ? previous : null,
    db = owned ? object(input) : clone(object(input));
  if (db.schema === 1) {
    db.schema = 2;
    db.assemblies = [];
  }
  if (db.schema === 2) {
    db.schema = 3;
    db.choiceAliases = [];
    db.documents = [];
    object(db.settings).columns = [...collection.DEFAULT_COLUMNS];
    if (Array.isArray(db.views)) for (const view of db.views) view.columns = [...collection.DEFAULT_COLUMNS];
  }
  if (db.schema === 3) {
    db.schema = 4;
    db.jobs = [];
  }
  if (db.schema === 4) {
    db.schema = 5;
    db.supplies = [];
    if (Array.isArray(db.parts))
      for (const p of db.parts) {
        Object.assign(p, catalogue.classify(p.category, p.partType));
        for (const key of ['maker', 'scale', 'dimensions', 'material', 'compatibility', 'picture']) p[key] ??= '';
      }
  }
  if (db.schema === 5) db.schema = 6;
  if (db.schema === 6) db.schema = 7;
  if (db.schema === 7) {
    db.schema = 8;
    db.buildDrafts = [];
  }
  if (db.schema === 8) {
    db.schema = 9;
    db.timing ??= { key: null, sessions: [] };
  }
  if (db.schema === 9) {
    db.schema = 10;
    db.planning ??= planning.empty();
  }
  if (db.schema === 10) {
    db.schema = 11;
    db.club ??= null;
  }
  if (db.schema === 11 && !Object.hasOwn(db, 'catalogueRevision')) db.catalogueRevision = 0;
  if (Array.isArray(db.submissions))
    db.submissions = db.submissions.map((sub: Record<string, unknown>) => {
      object(sub);
      const pack = validatePackage(sub.package);
      return clubModel.sameOrderedData(pack, sub.package) ? sub : { ...sub, package: pack };
    });
  return validateDatabase(db, reuse);
}
function publicCar(car: Car): PublicCar {
  const result: PublicCar = {
    id: car.id,
    ...cleanMap(car, PUBLIC_FIELDS),
    technical: cleanMap(car.technical || {}, TECH_FIELDS),
    picture: '',
    usage: clone(car.usage || [])
  };
  if (lazyAssets.property(car, 'picture')) lazyAssets.copyProperty(result, 'picture', car);
  else result.picture = car.picture || '';
  return result;
}
// Compare exactly the visible catalogue (including its name and ordering), not
// car revision stamps or a hand-maintained list of mutation types. Some workshop
// actions change public specifications; others only add private history.
function publicCatalogue(db: Collection) {
  return { id: db.id, name: db.settings.name, cars: db.cars.filter(membership.active).map(publicCar) };
}
function advanceCatalogue(before: Collection, after: Collection) {
  const left = before.cars.filter(membership.active),
    right = after.cars.filter(membership.active);
  const changed =
    before.id !== after.id ||
    before.settings.name !== after.settings.name ||
    left.length !== right.length ||
    left.some((car, i) => car !== right[i] && !clubModel.sameOrderedData(publicCar(car), publicCar(right[i])));
  const revision = before.catalogueRevision + (changed ? 1 : 0);
  assert(Number.isSafeInteger(revision) && revision >= 0, 'Public catalogue revision limit reached.');
  after.catalogueRevision = revision;
}
function makePackage(
  db: Collection,
  ids: unknown,
  options: { allowWishlist?: boolean; photos?: boolean; setups?: boolean } = {}
) {
  assert(Array.isArray(ids) && ids.length > 0 && ids.length <= 1000, 'Select 1–1,000 cars.');
  assert(new Set<unknown>(ids).size === ids.length, 'Duplicate car selection.');
  const cars = ids.map((id: unknown) => {
    const c = db.cars.find(c => c.id === id);
    assert(c, 'Car no longer exists.');
    if (options.allowWishlist !== true) membership.physical(c);
    const result = publicCar(c);
    if (c.realHistory) {
      result.realHistory = clone(c.realHistory);
      if (!options.photos) delete result.realHistory.photos;
    }
    if (options.photos) result.photos = clone(c.photos || []);
    if (options.setups)
      result.sharedSetups = db.setups
        .filter(s => s.carId === id)
        .map(s => ({
          id: s.id,
          name: s.name,
          date: s.date,
          technical: clone(s.technical),
          notes: s.notes,
          track: s.track,
          ...(s.plan
            ? {
                plan: (require('./setup-suggestions.cjs') as SetupSuggestions).planInfo(s.plan)
              }
            : {})
        }));
    return result;
  });
  return validatePackage({
    format: 'slotforge-car-package',
    version: 1,
    packageId: randomUUID(),
    source: db.id,
    sender: db.settings.name,
    created: now(),
    cars
  });
}
function validatePackage(input: any): CarPackage { // any: imported file
  object(input);
  assert(
    input.format === 'slotforge-car-package' && input.version === 1,
    'This is not a supported SlotForge car package.'
  );
  assert(Array.isArray(input.cars) && input.cars.length > 0 && input.cars.length <= 1000, 'Invalid car count.');
  const seen = new Set<string>();
  const cars: PackageCar[] = input.cars.map((c: Record<string, unknown>) => {
    object(c);
    const id = ident(c.id);
    assert(!seen.has(id), 'Duplicate car identity in package.');
    seen.add(id);
    assert(
      c.collectionStatus === undefined || c.collectionStatus === 'collection',
      'Wishlist cars cannot be imported as owned car packages.'
    );
    const data: PackageCar = { id, ...cleanMap(c, PUBLIC_FIELDS) };
    assert(data.name?.trim(), 'A submitted car needs a name.');
    text(data.name, 200);
    if (Object.hasOwn(c, 'realHistory')) data.realHistory = realHistory.clean(
        c.realHistory as Parameters<typeof realHistory.clean>[0], // clean() checks it field by field
        photo,
        ident
      );
    if (Object.hasOwn(c, 'technical')) data.technical = cleanMap(c.technical, TECH_FIELDS);
    if (Object.hasOwn(c, 'picture')) lazyAssets.copyPhoto(data, 'picture', c, photo);
    if (Object.hasOwn(c, 'usage')) data.usage = strings(c.usage);
    if (Object.hasOwn(c, 'photos')) {
      data.photos = carData({ photos: c.photos }).photos;
      unique(data.photos!, 'photo');
    }
    if (Object.hasOwn(c, 'sharedSetups')) {
      assert(Array.isArray(c.sharedSetups) && c.sharedSetups.length <= 200, 'Too many setups.');
      data.sharedSetups = c.sharedSetups.map((s: Record<string, unknown>) => {
        assert(typeof s.name === 'string' && s.name.trim(), 'A shared setup needs a name.');
        return {
          id: ident(s.id),
          name: text(s.name, 200),
          date: text(s.date, 100),
          technical: cleanMap(s.technical, TECH_FIELDS),
          notes: text(s.notes || ''),
          track: text(s.track || '', 200),
          ...(s.plan !== undefined
            ? {
                plan: (require('./setup-suggestions.cjs') as SetupSuggestions).planInfo(s.plan)
              }
            : {})
        };
      });
      unique(data.sharedSetups, 'shared setup');
    }
    return data;
  });
  return {
    format: input.format,
    version: 1,
    packageId: ident(input.packageId),
    source: ident(input.source),
    sender: text(input.sender, 200),
    created: text(input.created, 100),
    cars
  };
}
function validatePart(p: any) { // any: parsed JSON, checked below
  text(p.name, 200);
  assert(p.name.trim(), 'Missing part name.');
  assert(['quantity', 'individual'].includes(p.tracking), 'Invalid part tracking.');
  assert(Number.isSafeInteger(p.quantity) && p.quantity >= 0, 'Invalid stock quantity.');
  if (p.tracking === 'individual') assert(p.quantity <= 1, 'Individual part quantity exceeds one.');
  for (const k of ['category', 'condition', 'location', 'reference', 'notes']) text(p[k]);
  for (const k of ['partType', 'maker', 'scale', 'dimensions', 'material', 'compatibility']) text(p[k] || '', 2000);
  if (Object.hasOwn(p, 'picture')) lazyAssets.copyPhoto({}, 'picture', p, photo);
  if (p.pictureProvenance !== undefined)
    (require('./catalogue-pictures-contract.cjs') as CataloguePicturesContract).validateProvenance(p.pictureProvenance);
  iconAppearance.validate(p);
}
function validateStock(db: Pick<Collection, 'parts' | 'supplies'>) {
  for (const p of db.parts) validatePart(p);
  (require('./toolbox.cjs') as Toolbox).validate(db, photo);
}
function validateDatabase(
  db: any, // any: parsed JSON or a draft, checked below
  previous: Collection | null = null
): Collection {
  if (!validatedSizes.has(previous as Collection)) previous = null;
  object(db);
  assert(db.schema === 11, 'Unsupported database version.');
  clubModel.validate(db);
  planning.validate(db);
  ident(db.id);
  build.validateDrafts(db);
  timing.validateStored(db, previous);
  assert(Number.isSafeInteger(db.revision) && db.revision >= 0, 'Invalid database revision.');
  assert(Number.isSafeInteger(db.catalogueRevision) && db.catalogueRevision >= 0, 'Invalid public catalogue revision.');
  for (const k of [
    'cars',
    'parts',
    'installations',
    'setups',
    'events',
    'tests',
    'submissions',
    'views',
    'customFields'
  ]) {
    assert(Array.isArray(db[k]), 'Invalid database: ' + k);
    unique(db[k], k);
  }
  assert(db.cars.length <= 10000 && db.parts.length <= 50000, 'Database limit exceeded.');
  object(db.settings);
  text(db.settings.name, 200);
  assert(db.settings.name.trim(), 'Missing database name.');
  preferences.validate(db.settings, collection.metadata(db, collectionContext).columns);
  object(db.choices);
  for (const values of Object.values(db.choices) as unknown[]) {
    assert(Array.isArray(values) && values.length <= 20000, 'Invalid saved choices.');
    values.forEach((v: unknown) => text(v));
  }
  for (const f of db.customFields) {
    text(f.label, 160);
    assert(f.label.trim(), 'Missing custom field label.');
    assert(['text', 'choice', 'number', 'date', 'yesno', 'notes'].includes(f.type), 'Invalid custom field type.');
    if (f.group !== undefined) text(f.group, 160);
  }
  for (const v of db.views) {
    if (v.collectionStatus !== undefined) membership.validate(v.collectionStatus);
    text(v.name, 160);
    text(v.query, 200);
    strings(v.usage);
    assert(
      ['gallery', 'table'].includes(v.mode) &&
        (require('../renderer/car-sort.js') as CarSortScript).valid(v.sort) &&
        (v.sortDirection === undefined || ['asc', 'desc'].includes(v.sortDirection)) &&
        typeof v.matchAll === 'boolean' &&
        typeof v.archived === 'boolean',
      'Invalid saved view.'
    );
  }
  const ids = new Set<string>(db.cars.map((c: Car) => c.id)),
    pids = new Set<string>(db.parts.map((p: Part) => p.id)),
    wishlistIds = new Set<string>(db.cars.filter(membership.isWishlist).map((c: Car) => c.id));
  const unchangedCars = new Set<Car>(previous?.cars || []),
    unchangedParts = new Set<Part>(previous?.parts || []);
  for (const c of db.cars) {
    if (unchangedCars.has(c)) continue;
    carData(c);
    if (c.rebuild) membership.physical(c);
    (require('./rebuild.cjs') as Rebuild).validateCar(c);
    assert(c.name?.trim(), 'Missing car name.');
    assert(Number.isSafeInteger(c.revision) && c.revision >= 1, 'Invalid car revision.');
    object(c.technical);
    strings(c.usage);
    strings(c.tags);
    object(c.factory);
    object(c.custom);
    assert(Array.isArray(c.photos), 'Invalid car photos.');
    unique(c.photos, 'photo');
  }
  for (const p of db.parts) if (!unchangedParts.has(p)) validatePart(p);
  const used = new Map<string, number>();
  for (const i of db.installations) {
    if (!i.removed) assert(!wishlistIds.has(i.carId), 'Wishlist cars cannot have installed parts.');
    assert(ids.has(i.carId) && pids.has(i.partId), 'Orphan installation.');
    assert(Number.isSafeInteger(i.quantity) && i.quantity > 0, 'Invalid installed quantity.');
    text(i.field, 100);
    assert(!i.field || TECH_FIELDS.includes(i.field), 'Invalid installation field.');
    text(i.position, 160);
    text(i.installed, 100);
    assert(i.removed === null || typeof i.removed === 'string', 'Invalid removal record.');
    if (i.name !== undefined) text(i.name, 200);
    if (!i.removed) used.set(i.partId, (used.get(i.partId) || 0) + i.quantity);
  }
  for (const p of db.parts) assert((used.get(p.id) || 0) <= p.quantity, 'Installed stock exceeds owned quantity.');
  workshop.validateWorkshop(db, TECH_FIELDS);
  for (const s of db.setups) {
    if (s.plan !== undefined)
      assert(
        s.plan &&
          ['factory', 'current'].includes(s.plan.source) &&
          Number.isSafeInteger(s.plan.carRevision) &&
          s.plan.carRevision > 0,
        'Invalid setup plan source.'
      );
    assert(ids.has(s.carId), 'Orphan setup.');
    text(s.name, 200);
    assert(s.name.trim(), 'Missing setup name.');
    text(s.date, 100);
    text(s.track || '', 200);
    text(s.notes || '');
    cleanMap(s.technical, TECH_FIELDS);
    assert(Array.isArray(s.installations), 'Invalid setup inventory.');
    const slots = new Set<string>();
    for (const i of s.installations) {
      assert(pids.has(i.partId), 'Missing setup component.');
      text(i.name, 200);
      assert(Number.isSafeInteger(i.quantity) && i.quantity > 0, 'Invalid setup quantity.');
      text(i.position, 160);
      text(i.field, 100);
      assert(!i.field || TECH_FIELDS.includes(i.field), 'Invalid setup component field.');
      if (i.field) {
        assert(!slots.has(i.field), 'Duplicate setup component position.');
        slots.add(i.field);
      }
      if (i.assemblyId) {
        ident(i.assemblyId);
        text(i.assemblyName, 200);
        assert(
          db.assemblies.some((a: Assembly) => a.id === i.assemblyId),
          'Missing saved assembly.'
        );
      }
    }
  }
  for (const e of db.events) {
    assert(ids.has(e.carId), 'Orphan history.');
    text(e.title, 500);
    text(e.type, 100);
    text(e.date, 100);
    text(e.notes || '');
    for (const k of ['performedDate', 'nextDue']) if (e[k] !== undefined) calendarDate(e[k]);
    if (e.nextDueLaps !== undefined)
      assert((require('./lap-reminders.cjs') as LapReminders).interval(e.nextDueLaps) === e.nextDueLaps, 'Invalid lap reminder.');
    if (e.task !== undefined) text(e.task, 200);
  }
  for (const t of db.tests) {
    assert(ids.has(t.carId), 'Orphan test.');
    if (t.direction !== undefined)
      assert(['Unknown', 'Clockwise', 'Anticlockwise'].includes(t.direction), 'Invalid track direction.');
    if (t.magnetStatus !== undefined)
      assert(['Unknown', 'With magnets', 'Without magnets'].includes(t.magnetStatus), 'Invalid magnet status.');
    cleanMap(t.technical, TECH_FIELDS);
    text(t.notes || '');
    text(t.date, 100);
    for (const k of ['track', 'lane', 'driver', 'voltage', 'laps', 'best', 'average']) text(t[k]);
    if (t.setupId)
      assert(
        db.setups.some((s: Setup) => s.id === t.setupId && s.carId === t.carId),
        'Invalid test setup.'
      );
    for (const k of ['voltage', 'laps', 'best', 'average'])
      if (t[k]) assert(Number.isFinite(Number(t[k])) && Number(t[k]) >= 0, 'Invalid test figure.');
    if (t.laps) assert(Number.isSafeInteger(Number(t.laps)), 'Invalid lap count.');
  }
  jobs.validate(db, TECH_FIELDS);
  for (const job of db.jobs)
    if (job.status === 'active') assert(!wishlistIds.has(job.carId), 'Wishlist cars cannot have active workshop jobs.');
  for (const t of db.tests) {
    if (t.installations !== undefined) jobs.validateSnapshot(db, t, TECH_FIELDS);
    if (t.jobId)
      assert(
        db.jobs.some((j: Job) => j.id === t.jobId && j.carId === t.carId),
        'Invalid test job.'
      );
  }
  collection.validateCollection(db, collectionContext);
  for (const a of db.assemblies) if (Object.hasOwn(a, 'picture')) lazyAssets.copyPhoto({}, 'picture', a, photo);
  toolbox.validate(db, photo);
  catalogueImport.validateStored(db);
  assert(Array.isArray(db.documents), 'Invalid document collection.');
  unique(db.documents, 'document');
  assert(db.documents.filter((d: Document) => d.guide).length <= 5000, 'Maximum 5,000 guides per collection.');
  const docCounts = new Map<string | null, number>();
  for (const d of db.documents) {
    assert(ids.has(d.carId) || (d.guide === true && d.carId === null), 'Orphan document.');
    (require('./guides.cjs') as Guides).validate(d, photo);
    validateDocument(d, true);
    text(d.title, 200);
    assert(d.title.trim(), 'Missing document title.');
    text(d.category, 160);
    text(d.added, 100);
    docCounts.set(d.carId, (docCounts.get(d.carId) || 0) + 1);
    assert(
      docCounts.get(d.carId)! <= (d.carId === null ? 5000 : 100),
      d.carId === null ? 'Maximum 5,000 general guides.' : 'Maximum 100 documents per car.'
    );
  }
  const packages = new Set<string>();
  for (const s of db.submissions) {
    const pack = validatePackage(s.package);
    (require('./local-library-model.cjs') as LocalLibraryModel).validate(s);
    (require('./car-file.cjs') as CarFile).wishlistIds(s);
    assert(!packages.has(pack.packageId), 'Duplicate submission package.');
    packages.add(pack.packageId);
    assert(['pending', 'reviewed'].includes(s.status), 'Invalid submission status.');
    object(s.outcomes);
    text(s.received, 100);
    for (const [id, outcome] of Object.entries(s.outcomes) as [string, { decision: string; date?: unknown; note?: unknown }][]) {
      assert(
        pack.cars.some(c => c.id === id),
        'Unknown review outcome.'
      );
      object(outcome);
      assert(['accept', 'reject'].includes(outcome.decision), 'Invalid review decision.');
      text(outcome.date, 100);
      text(outcome.note || '');
    }
    assert(
      (s.status === 'reviewed') === pack.cars.every(c => Object.hasOwn(s.outcomes, c.id)),
      'Review status and decisions disagree.'
    );
  }
  const size = encoding.byteLength(db, false, valueSizes, !!previous),
    metadataSize = encoding.byteLength(db, true, metadataValueSizes, !!previous);
  (require('./storage-resources.cjs') as StorageResources).checkCollectionSize(metadataSize);
  validatedSizes.set(db, size);
  validatedMetadataSizes.set(db, metadataSize);
  return db;
}
/**
 * An open collection. `File` is the type of its file: a store opened on a path (`new Store(path)`,
 * `Store.open(path)`) has a string; an in-memory store (`new Store()`, which never saves) has none.
 */
class Store<File extends string | null | undefined = string | null | undefined> {
  declare listeners: Set<() => void>;
  declare file: File;
  declare data: Collection;
  declare assetHashes: import('./string-cache.cjs').StringCache<string>;
  /** JSON [id, revision] the file must still hold before the next save; null before the first save. */
  declare expectedIdentity: string | null;
  declare deferredState: DeferredState | null | undefined;
  declare persistedFile: string | null | undefined;
  /** The saved collection's directory (a JSON tree descriptor, see src/sqlite-storage.cjs pack()). */
  declare persistedManifest: string;
  /** Saved record key -> the photo hashes it references. */
  declare persistedReferences: Map<string, string[]>;
  declare persistedAssets: Set<string>;
  declare persistedData: Collection;
  declare storageRecoveryFile: string | null | undefined;
  /** The running save; its value is not used (test helpers hold it with their own promise). */
  declare pendingWrite: Promise<unknown> | null | undefined;
  declare lastWrite: LastWrite | undefined;
  declare photoPreviewWrites: { revision: number; ids: string[] } | null | undefined;
  declare lastCommand: LastCommand | null | undefined;
  declare domainPending: number | undefined;
  declare domainPendingBytes: number | undefined;
  static async open(file: string) {
    const target = sqlite.sqlitePath(file);
    if (!target) return new Store(file, { deferred: true });
    const prepared: OpenPrepared = await (require('./collection-open.cjs') as CollectionOpen).prepare(target);
    const store = new Store(file, { deferred: true, prepared });
    if (prepared.recoveryFile) store.storageRecoveryFile = prepared.recoveryFile;
    return store;
  }
  constructor(
    file?: File,
    { deferred = false, prepared = null }: { deferred?: boolean; prepared?: OpenPrepared | null } = {}
  ) {
    this.listeners = new Set<() => void>();
    this.file = sqlite.sqlitePath(file) as File; // a path stays a path (.json becomes .sqlite)
    this.data = initial();
    this.assetHashes = new (require('./string-cache.cjs') as StringCacheApi).StringCache<string>();
    this.expectedIdentity = null;
    if (deferred && this.file && fs.existsSync(this.file)) {
      const state = (require('./deferred-store.cjs') as DeferredStore).open(this.file, !prepared?.ready);
      if (prepared?.ready && (!state || JSON.stringify(state.token) !== JSON.stringify(prepared.token)))
        throw Object.assign(Error('The collection changed while opening. Reopen Paddock.'), { code: 'QUERY_CHANGED' });
      if (state) {
        // Validate the settings and definitions used by every screen without
        // pretending that unloaded inventory, histories or sessions are empty.
        const header = initial();
        for (const key of [
          'id',
          'revision',
          'catalogueRevision',
          'settings',
          'choices',
          'customFields',
          'views',
          'choiceAliases'
        ] as const)
          (header as unknown as Record<string, unknown>)[key] = state.data[key];
        validateDatabase(header);
        this.deferredState = state;
        this.data = state.data;
        this.expectedIdentity = JSON.stringify([state.token.id, state.token.revision]);
        this.persistedFile = this.file;
        this.persistedManifest = state.manifest;
        this.persistedReferences = new Map<string, string[]>();
        this.persistedAssets = new Set<string>();
        this.persistedData = this.data;
        return;
      }
    }
    if (prepared?.ready)
      throw Object.assign(Error('The prepared collection is no longer available. Reopen Paddock.'), {
        code: 'QUERY_CHANGED'
      });
    let baseline: { references?: Map<string, string[]>; manifest?: string } | null = null;
    if (this.file && fs.existsSync(this.file)) {
      baseline = {};
      let data = sqlite.read(this.file, false, true, baseline),
        sameShape = data?.schema === 11 && Object.hasOwn(data, 'catalogueRevision');
      if (data) this.data = migrate(data, { owned: true });
      this.expectedIdentity = data ? JSON.stringify([data.id, data.revision]) : null;
      this.storageRecoveryFile = sqlite.upgrade(this.file, this.expectedIdentity);
      if (this.storageRecoveryFile) {
        baseline = {};
        data = sqlite.read(this.file, false, true, baseline);
        sameShape = data?.schema === 11 && Object.hasOwn(data, 'catalogueRevision');
        this.data = migrate(data, { owned: true });
      }
      if (!sameShape) baseline = null;
    } else if (this.file) {
      const legacy = sqlite.legacyPath(this.file);
      if (legacy && fs.existsSync(legacy)) {
        const data = migrate(readJSON(legacy)),
          staging = this.file + '.migration-' + randomUUID();
        try {
          sqlite.write(staging, sqlite.pack(data, this.assetHashes), null);
          assert(
            isDeepStrictEqual(migrate(sqlite.read(staging)), data),
            'SQLite migration verification failed. The original JSON has not been changed.'
          );
          // Publish the verified file without replacing a database another
          // process may have created since the initial existence check.
          try {
            fs.linkSync(staging, this.file);
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'EEXIST')
              throw Error('A SQLite database appeared during migration. Reopen Paddock.');
            throw Error(
              'Could not publish the verified SQLite database. The original JSON is unchanged. ' + (error as Error).message
            );
          }
          this.data = migrate(sqlite.read(this.file, false, true));
          this.expectedIdentity = JSON.stringify([data.id, data.revision]);
          this.assetHashes.clear();
        } finally {
          if (fs.existsSync(staging)) fs.unlinkSync(staging);
        }
      }
    }
    this.persistedFile = this.file;
    // Reuse the verified on-disk descriptor instead of serializing every record
    // again solely to remember its identity and media references. Old domain
    // migrations still build a new descriptor for their changed structure.
    if (baseline) {
      this.persistedReferences = baseline.references!;
      this.persistedManifest = baseline.manifest!;
    } else {
      const packed = sqlite.pack(this.data, this.assetHashes);
      this.persistedReferences = new Map<string, string[]>(
        packed.records
          .filter((row: PackedRecord) => row.refs.length)
          .map((row: PackedRecord): [string, string[]] => [row.key, row.refs])
      );
      this.persistedManifest = packed.manifest;
    }
    this.persistedAssets = new Set<string>([...this.persistedReferences.values()].flat());
    this.persistedData = this.data;
  }
  ensureLoaded() {
    const state = this.deferredState || (require('./deferred-store.cjs') as DeferredStore).state(this.data);
    if (!state) return;
    if (!state.complete) {
      state.materialize();
      migrate(state.data, { owned: true });
      state.validated();
    }
    if (this.deferredState) {
      this.persistedReferences = state.references();
      this.persistedAssets = new Set<string>([...this.persistedReferences.values()].flat());
      this.deferredState = null;
    }
  }
  async ensureLoadedAsync() {
    const state = this.deferredState || (require('./deferred-store.cjs') as DeferredStore).state(this.data);
    if (!state) return;
    if (!state.complete) {
      await state.materializeAsync();
      migrate(state.data, { owned: true });
      state.validated();
    }
    this.ensureLoaded();
  }
  snapshot() {
    this.ensureLoaded();
    return clone(this.data);
  }
  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit() {
    for (const fn of this.listeners)
      try {
        fn();
      } catch {}
  }
  assertIdle() {
    assert(!this.pendingWrite, 'The database is saving. Please try again when the save finishes.');
  }
  async whenIdle() {
    while (this.pendingWrite) await this.pendingWrite;
  }
  // Execute the callback in the same turn that observes an idle store. A
  // separate `await whenIdle()` leaves a gap for another writer to acquire it.
  async withIdle<R>(fn: () => R) {
    while (this.pendingWrite) await this.pendingWrite;
    return fn();
  }
  async exclusiveFileOperation<R>(fn: () => R) {
    while (this.pendingWrite) await this.pendingWrite;
    let release: () => void;
    this.pendingWrite = new Promise<void>(resolve => {
      release = resolve;
    });
    try {
      return await fn();
    } finally {
      this.pendingWrite = null;
      release!();
    }
  }
  async replaceReplica(data: unknown, state: import('./sqlite-storage.cjs').ReplicaState, guard?: (() => void) | null) {
    await transactions.runAsync(this, () => {
      guard?.();
      return { data: validateDatabase(data, this.data), scope: { kind: 'replica.sync', state, before: this.data } };
    });
  }
  replace(data: unknown) {
    transactions.run(this, () => ({ data: validateDatabase(data) }));
    return this.snapshot();
  }
  async replaceAsync(data: unknown) {
    await transactions.runAsync(this, () => ({ data: validateDatabase(data) }));
    return this.snapshot();
  }
  metadata() {
    return collection.metadata(this.data, collectionContext);
  }
  pendingClubReviews() {
    if (!this.deferredState)
      return this.data.club?.proposals.filter((p: { status?: string }) => p.status === 'pending').length || 0;
    return (require('./sqlite-query.cjs') as SqliteQuery).read(
      this,
      this.deferredState.token,
      (r: { db: import('node:sqlite').DatabaseSync }) =>
        (r.db
          .prepare(
            'SELECT count(*) n FROM records r JOIN record_fields f ON f.record=r.key WHERE r.bucket=? AND f.path=? AND f.json=?'
          )
          .get('["club","proposals"]', '["status"]', '"pending"') as { n: number }).n
    ).value;
  }
  storageUsage(connection: import('node:sqlite').DatabaseSync) {
    const size = this.deferredState?.measure(connection);
    return (require('./storage-resources.cjs') as StorageResources).usage(
      this.file!,
      connection,
      size?.logicalBytes ?? validatedSizes.get(this.data),
      size?.metadataBytes ?? validatedMetadataSizes.get(this.data)
    );
  }
  /** Answers a read-only question about the collection (channel sf:plan). */
  /** A preview, read-only (channel sf:plan). Its result type depends on the action (PlanResults). */
  plan<A extends PlanAction>(action: A, p?: Record<string, unknown>): PlanResults[A];
  plan(action: PlanAction, p: any = {}): unknown { // any: untrusted IPC payload, each preview checks its fields
    if (action === 'setup.suggest') return (require('./setup-suggestions.cjs') as SetupSuggestions).plan(this, p);
    if (this.deferredState && (require('./review-query.cjs') as ReviewQuery).supportsPlan(action))
      return (require('./review-query.cjs') as ReviewQuery).plan(this, action, p);
    if (action === 'assembly.photo') return (require('./assembly-photo.cjs') as AssemblyPhoto).plan(this, p.id);
    if (action === 'rebuild.draft') {
      const d = this.data.buildDrafts.find(
        (d: BuildDraft) =>
          d.data.rebuild?.carId === p.carId &&
          this.data.jobs.some(j => j.id === d.data.rebuild!.jobId && j.status === 'active')
      );
      return d ? { id: d.id } : null;
    }
    if (action === 'rebuild.context') return (require('./rebuild.cjs') as Rebuild).context(this.data, p.carId);
    if (action === 'build.draft') return clone(this.data.buildDrafts.find((d: BuildDraft) => d.id === p.id) || null);
    if (action === 'database.reset')
      return {
        databaseId: this.data.id,
        revision: this.data.revision,
        name: this.data.settings.name,
        counts: Object.fromEntries(
          (['cars', 'parts', 'assemblies', 'jobs', 'documents', 'setups', 'tests', 'supplies', 'submissions'] as const).map(k => [
            k,
            this.data[k].length
          ])
        ),
        sessions: this.data.timing.sessions.length
      };
    if (action === 'car.compare') return (require('./car-comparison.cjs') as CarComparison).compare(this, p.ids);
    if (action === 'car.delete') return (require('./car-removal.cjs') as CarRemovalApi).plan(this.data, p.id);
    if (action === 'catalogue.preview') return catalogueImport.preview(this.data, p.input);
    if (action === 'catalogue.selection') return catalogueImport.selected(this.data, p);
    if (action === 'build.preview') return build.plan(this.data, p);
    if (action === 'part.deleteMany') return inventory.deletions(this.data, p.ids);
    if (action === 'part.delete') return inventory.deletion(this.data, p.id);
    if (action === 'job.view') return jobs.model(this.data, p.id, TECH_FIELDS);
    if (action === 'choices.catalogue') return collection.catalogue(this.data, collectionContext);
    if (action === 'custom.usage') {
      const { usage } = (require('./custom-fields.cjs') as CustomFields);
      return {
        revision: this.data.revision,
        counts: Object.fromEntries(this.data.customFields.map(f => [f.id, usage(this.data.cars, f.id)]))
      };
    }
    if (action === 'setup.options') return workshop.setupOptions(this.data, p.id);
    if (['setup.preview', 'choice.preview', 'bulk.preview'].includes(action)) {
      const draft = this.snapshot(),
        result =
          action === 'setup.preview'
            ? workshop.applySetup(draft, p, true)
            : action === 'choice.preview'
              ? collection.renameChoice(draft, p, collectionContext, true)
              : collection.applyBulk(draft, p, true);
      validateDatabase(draft);
      return result;
    }
    throw new Error('Unknown preview.');
  }
  packCarChange(db: Collection, scope: CarEditScope) {
    const car = db.cars.find(c => c.id === scope.carId),
      event = db.events.find(e => e.id === scope.eventId);
    assert(car && event, 'Missing targeted transaction records.');
    const subset: CarChangeSubset = {
      id: db.id,
      revision: db.revision,
      catalogueRevision: db.catalogueRevision,
      cars: [car],
      events: [event],
      choices: db.choices
    };
    if (scope.focus) subset.planning = { focus: db.planning.focus };
    const packed = sqlite.pack(subset, this.assetHashes, false),
      manifest: ManifestObject = JSON.parse(this.persistedManifest),
      selected: ManifestObject = JSON.parse(packed.manifest),
      roots = new Map(manifest.object),
      updates = new Map(selected.object);
    const newEvent = (updates.get('events') as ManifestArray).array[0] as ManifestRecord;
    assert(
      !(roots.get('events') as ManifestArray).array.some(x => (x as ManifestRecord).record === newEvent.record),
      'Duplicate event identity.'
    );
    (roots.get('events') as ManifestArray).array.unshift(newEvent);
    packed.removed = [];
    if (scope.focus) {
      const planning = roots.get('planning') as ManifestObject,
        focus = planning.object.find(([key]) => key === 'focus')!,
        next = (updates.get('planning') as ManifestObject).object.find(([key]) => key === 'focus')![1] as ManifestArray;
      const kept = new Set<string>(next.array.map(x => (x as ManifestRecord).record));
      packed.removed = (focus[1] as ManifestArray).array
        .map(x => (x as ManifestRecord).record)
        .filter(key => !kept.has(key));
      focus[1] = next;
    }
    packed.manifest = JSON.stringify(manifest);
    packed.partial = true;
    return packed;
  }
  packClubChange(db: Collection, scope: ClubEditScope) {
    const packed = scope.car
        ? this.packCarChange(db, scope.car as CarEditScope)
        : sqlite.pack({ revision: db.revision }, this.assetHashes, false),
      proposal = db.club!.proposals.find((p: { id: string }) => p.id === scope.proposalId);
    assert(proposal, 'Missing review record.');
    const manifest: ManifestObject = JSON.parse(scope.car ? packed.manifest : this.persistedManifest),
      club = manifest.object.find(([key]) => key === 'club')![1] as ManifestObject,
      list = (club.object.find(([key]) => key === 'proposals')![1] as ManifestArray).array;
    const extra = sqlite.pack({ club: { proposals: [proposal] } }, this.assetHashes, false),
      descriptor = JSON.parse(extra.manifest).object[0][1].object[0][1].array[0] as ManifestRecord;
    if (!list.some(x => (x as ManifestRecord).record === descriptor.record)) list.unshift(descriptor);
    packed.records.push(...extra.records);
    packed.assets.push(...extra.assets);
    packed.externalAssets.push(...extra.externalAssets);
    packed.identity = JSON.stringify([db.id, db.revision]);
    packed.manifest = JSON.stringify(manifest);
    packed.partial = true;
    packed.removed ||= [];
    return packed;
  }
  preparePersistence(db: Collection, scope: PersistScope | undefined) {
    if (scope?.kind === 'scoped') {
      assert(
        this.deferredState && this.persistedData === this.data && this.file === this.persistedFile,
        'The scoped write no longer matches this collection.'
      );
      scope.packed.pinnedAssets = [
        ...lazyAssets.pins(this.file!),
        ...((Reflect.get(this, 'additionalPins') as string[]) || [])
      ];
      if (scope.receipt) scope.packed.commandReceipt = scope.receipt;
      return { packed: scope.packed, currentAssets: new Set<string>(), currentRefs: new Map<string, string[]>() };
    }
    this.ensureLoaded();
    this.file = sqlite.sqlitePath(this.file) as File;
    if (this.file !== this.persistedFile) {
      assert(!fs.existsSync(this.file!), 'Open the destination database before saving.');
      this.persistedFile = this.file;
      this.expectedIdentity = null;
      this.persistedAssets = new Set<string>();
    }
    const targeted = this.expectedIdentity !== null && this.persistedData === this.data,
      packed =
        targeted && scope?.kind === 'car.edit'
          ? this.packCarChange(db, scope)
          : targeted && scope?.kind === 'club.edit'
            ? this.packClubChange(db, scope)
            : targeted &&
                (['records.edit', 'replica.sync'] as (string | undefined)[]).includes(scope?.kind) &&
                (scope as RecordsScope).before === this.data
              ? sqlite.packChanges((scope as RecordsScope).before, db, this.assetHashes, this.persistedManifest)
              : sqlite.pack(db, this.assetHashes);
    if (scope?.kind === 'replica.sync') packed.replicaState = scope.state;
    if (scope?.kind === 'backup.restore') {
      packed.resetEpoch = true;
      packed.refreshAssets = true;
    }
    const currentRefs = packed.partial
      ? new Map<string, string[]>(this.persistedReferences)
      : new Map<string, string[]>();
    for (const row of packed.records) {
      if (row.refs.length) currentRefs.set(row.key, row.refs);
      else currentRefs.delete(row.key);
    }
    for (const key of packed.removed || []) currentRefs.delete(key);
    const currentAssets = new Set<string>([...currentRefs.values()].flat());
    if (!packed.refreshAssets) packed.assets = packed.assets.filter(([hash]) => !this.persistedAssets.has(hash));
    packed.pinnedAssets = [...lazyAssets.pins(this.file!), ...((Reflect.get(this, 'additionalPins') as string[]) || [])];
    return { packed, currentAssets, currentRefs };
  }
  trimAssetCache() {
    this.assetHashes.clear();
  }
  didPersist(
    db: Collection,
    currentAssets: Set<string>,
    stats: WriteStats,
    packed: Packed,
    currentRefs: Map<string, string[]>
  ) {
    lazyAssets.adopt(db, this.file!, packed, stats.assetMetadata || []);
    this.assetHashes.clear();
    const { assetMetadata, ...counts } = stats;
    this.expectedIdentity = JSON.stringify([db.id, db.revision]);
    this.persistedData = db;
    this.persistedAssets = currentAssets;
    this.persistedManifest = packed.manifest;
    this.persistedReferences = currentRefs;
    this.lastWrite = { ...counts, submittedRecords: packed.records.length };
    try {
      this.photoPreviewWrites = {
        revision: db.revision,
        ids: (require('./paddock-thumbnails.cjs') as PaddockThumbnails).photoWrites(packed)
      };
    } catch {
      this.photoPreviewWrites = null;
    }
    this.trimAssetCache();
  }
  finishPersistence(
    db: Collection,
    scope: PersistScope | undefined,
    currentAssets: Set<string>,
    stats: WriteStats,
    packed: Packed,
    currentRefs: Map<string, string[]>
  ) {
    if (scope?.kind !== 'scoped') return this.didPersist(db, currentAssets, stats, packed, currentRefs);
    this.deferredState = scope.state;
    this.expectedIdentity = packed.identity;
    this.persistedData = db;
    this.persistedManifest = packed.manifest;
    this.persistedReferences = currentRefs;
    this.persistedAssets = currentAssets;
    const { assetMetadata, ...counts } = stats;
    this.lastWrite = { ...counts, submittedRecords: packed.records.length };
    try {
      this.photoPreviewWrites = {
        revision: db.revision,
        ids: (require('./paddock-thumbnails.cjs') as PaddockThumbnails).photoWrites(packed)
      };
    } catch {
      this.photoPreviewWrites = null;
    }
    this.trimAssetCache();
  }
  persist(db: Collection, scope?: PersistScope) {
    if (!this.file) return;
    try {
      const { packed, currentAssets, currentRefs } = this.preparePersistence(db, scope);
      const stats = sqlite.write(this.file, packed, this.expectedIdentity);
      this.finishPersistence(db, scope, currentAssets, stats, packed, currentRefs);
    } catch (error) {
      this.trimAssetCache();
      throw error;
    }
  }
  async persistAsync(db: Collection, scope?: PersistScope) {
    if (!this.file) return;
    try {
      const { packed, currentAssets, currentRefs } = this.preparePersistence(db, scope);
      const stats = await sqlite.writeAsync(this.file, packed, this.expectedIdentity);
      this.finishPersistence(db, scope, currentAssets, stats, packed, currentRefs);
    } catch (error) {
      this.trimAssetCache();
      throw error;
    }
  }
  previousSnapshot() {
    return this.file && fs.existsSync(this.file) ? sqlite.read(this.file, true, true) : null;
  }
  protectedFiles() {
    return sqlite.protectedFiles(this.file);
  }
  async transactAsync<R>(fn: (db: Collection) => R) {
    return transactions.runAsync(this, before => this.prepareDraft(before, fn));
  }
  scopedTransact<R>(action: string, fn: (db: Collection) => R) {
    if (!this.deferredState) return this.transact(fn);
    return transactions.run(
      this,
      () => {
        const scoped = (require('./scoped-write.cjs') as ScopedWrite),
          s = scoped.context(this, action),
          before = s.data,
          result = s.transact(fn);
        return scoped.prepare(this, before, s.data, result);
      },
      { scoped: true }
    );
  }
  prepareDraft<R>(before: Collection, fn: (db: Collection) => R) {
    const prepared = (require('./record-draft.cjs') as RecordDraft).produce(before, draft => {
      const result = fn(draft);
      planning.pruneFocus(draft, before);
      draft.revision++;
      return result;
    });
    advanceCatalogue(before, prepared.data);
    validateDatabase(prepared.data, before);
    return { ...prepared, scope: { kind: 'records.edit' as const, before } };
  }
  prepareClubChange(
    before: Collection,
    proposalId: string,
    fn: (club: NonNullable<Collection['club']>) => unknown,
    base = before,
    carScope: PersistScope | null | undefined = null,
    full = false
  ): Prepared<undefined> {
    if (this.deferredState) return (require('./scoped-write.cjs') as ScopedWrite).clubChange(this, proposalId, fn, carScope);
    if (!validatedSizes.has(base)) {
      const draft = clone(base);
      fn(draft.club!);
      draft.revision = before.revision + 1;
      return { data: validateDatabase(draft) };
    }
    const draft = shallowJSON(base, { revision: before.revision + 1, club: clone(base.club) });
    fn(draft.club!);
    clubModel.validate(draft);
    assert(Number.isSafeInteger(draft.revision), 'Database revision limit reached.');
    const size =
      validatedSizes.get(base)! +
      encoding.byteLength(draft.club) -
      encoding.byteLength(base.club) +
      String(draft.revision).length -
      String(base.revision).length;
    const metadataSize =
      validatedMetadataSizes.get(base)! +
      encoding.metadataByteLength(draft.club) -
      encoding.metadataByteLength(base.club) +
      String(draft.revision).length -
      String(base.revision).length;
    (require('./storage-resources.cjs') as StorageResources).checkCollectionSize(metadataSize);
    validatedMetadataSizes.set(draft, metadataSize);
    validatedSizes.set(draft, size);
    return {
      data: draft,
      scope: full
        ? undefined
        : carScope?.kind === 'records.edit'
          ? { kind: 'records.edit' as const, before }
          : { kind: 'club.edit' as const, proposalId, car: carScope }
    };
  }
  async addClubProposal(record: ClubProposal) {
    return transactions.runAsync(
      this,
      before => this.prepareClubChange(before, record.id, club => club.proposals.unshift(record)),
      { scoped: !!this.deferredState }
    );
  }
  transact<R>(fn: (db: Collection) => R) {
    return transactions.run(this, before => {
      const prepared = this.prepareDraft(before, fn);
      this.lastCommand = { kind: 'records.edit', scope: prepared.scope };
      return prepared;
    });
  }
  async mutateAsync(
    action: MutateAction,
    p: any = {}, // any: untrusted IPC payload, checked by the command
    options: { commandId?: string; databaseId?: string; epoch?: string | null; snapshot?: boolean } = {}
  ) {
    if (action === 'assembly.photo' && !options.commandId && !this.deferredState) {
      await transactions.runAsync(
        this,
        () => {
          if (this.deferredState) return (require('./assembly-photo.cjs') as AssemblyPhoto).prepare(this, p);
          const { before, after } = (require('./assembly-photo.cjs') as AssemblyPhoto).updated(this, p);
          return before === after
            ? { noop: true }
            : this.prepareDraft(this.data, db => {
                db.assemblies[db.assemblies.findIndex(a => a.id === p.id)] = after;
              });
        },
        { scoped: true }
      );
      return {
        result: p.id,
        data: options.snapshot === false ? undefined : this.snapshot(),
        collection: this.metadata()
      };
    }
    if (options.commandId && this.file) {
      // Persist a new collection first so a rejected first command never leaves
      // the main process believing an already-created database is still absent.
      if (this.expectedIdentity === null)
        await transactions.runAsync(this, before =>
          this.expectedIdentity === null ? { data: before } : { noop: true as const }
        );
      const command = {
        id: options.commandId,
        action,
        payload: p,
        databaseId: options.databaseId || this.data.id,
        epoch: options.epoch || this.deferredState?.token.epoch || sqlite.syncState(this.file).epoch
      };
      let response;
      try {
        response = await (require('./domain-tasks.cjs') as DomainTasks).run(this, { kind: 'command', command });
      } catch (error) {
        // A failed retry may refer to an earlier committed command. Only a
        // readable, absent receipt proves rejection; transport errors do not.
        try {
          const saved = await (require('./domain-tasks.cjs') as DomainTasks).run(this, { kind: 'receipt', command });
          if (!saved) (error as Error & { definiteRejection?: boolean }).definiteRejection = true;
        } catch {
          /* Outcome remains unconfirmed; retain the pending identity. */
        }
        throw error;
      }
      try {
        return {
          result: response.result,
          duplicate: response.duplicate,
          commandId: command.id,
          data: options.snapshot === false ? undefined : this.snapshot(),
          collection: this.metadata()
        };
      } catch (error) {
        (error as NodeJS.ErrnoException).code = 'WRITE_UNCERTAIN';
        throw error;
      }
    }
    if (this.deferredState) {
      const result = await transactions.runAsync(
        this,
        () => {
          // A preceding queued caller may explicitly request a full snapshot.
          // Select the path when the lock is acquired, not when it was requested.
          if (this.deferredState) return (require('./scoped-write.cjs') as ScopedWrite).command(this, action, p);
          const simulation = new Store(),
            before = this.data;
          simulation.data = before;
          const response = simulation.mutate(action, p, { snapshot: false });
          return {
            data: simulation.data,
            result: response.result,
            noop: simulation.data === before,
            scope: simulation.lastCommand?.scope
          };
        },
        { scoped: true }
      );
      return { result, data: options.snapshot === false ? undefined : this.snapshot(), collection: this.metadata() };
    }
    let result: MutateResponse | undefined;
    await transactions.runAsync(this, before => {
      // Reuse the authoritative command dispatcher on an isolated state. Its
      // fallback drafts before editing; converted commands copy only dependencies.
      const simulation = new Store();
      simulation.data = before;
      result = simulation.mutate(action, p, { snapshot: false });
      return { data: simulation.data, noop: simulation.data === before, scope: simulation.lastCommand?.scope };
    });
    return {
      result: result!.result,
      data: options.snapshot === false ? undefined : this.snapshot(),
      collection: this.metadata()
    };
  }
  // Existing-car edits cannot change identities or other records' references.
  // Validate the complete affected car and the dependencies it can change.
  prepareCarEdit(before: Collection, p: any) { // any: untrusted IPC payload, checked below
    if (p.stockOverrides !== undefined || !validatedSizes.has(before)) return null;
    const index = before.cars.findIndex(c => c.id === p.id),
      old = before.cars[index];
    assert(old, 'Car not found.');
    assert(old.revision === p.revision, 'This car changed. Close the editor and reopen it before saving.');
    const input = Object.hasOwn(p.data, 'realHistory')
        ? { ...p.data, realHistory: realHistory.patch(old.realHistory, object(p.data.realHistory)) }
        : p.data,
      values = carData(input);
    membership.unchanged(old, values);
    if (values.technical) {
      guardInstalled(before, old, values.technical);
      values.technical = { ...old.technical, ...values.technical };
    }
    for (const key of ['factory', 'custom', 'realHistory'] as const)
      if (values[key]) (values as Record<string, unknown>)[key] = { ...old[key], ...values[key] };
    const car = clone(old);
    for (const key of Object.keys(values)) lazyAssets.copyProperty(car, key, values);
    assert(car.name.trim(), 'Enter a car name.');
    carData(car);
    unique(car.photos, 'photo');
    if (Object.keys(values).every(k => clubModel.sameMember(old, values, k))) return { noop: true, result: old.id };
    const stamp = now();
    car.revision++;
    assert(Number.isSafeInteger(car.revision), 'Invalid car revision.');
    car.updated = stamp;
    const event = {
      id: randomUUID(),
      carId: old.id,
      type: 'correction',
      title: 'Details updated',
      date: stamp,
      notes: ''
    };
    const draft = shallowJSON(before, {
      revision: before.revision + 1,
      cars: before.cars.slice(),
      events: [event, ...before.events],
      choices: { ...before.choices }
    });
    draft.cars[index] = car;
    collection.rememberChoices(draft, old, collectionContext);
    collection.rememberChoices(draft, car, collectionContext);
    for (const [key, values] of Object.entries(draft.choices))
      if (values !== before.choices[key]) {
        assert(values.length <= 20000, 'Invalid saved choices.');
        values.forEach(v => text(v));
      }
    if (Object.hasOwn(values, 'picture') || Object.hasOwn(values, 'photos')) {
      const photoAt = planning.photoData;
      draft.planning = {
        ...before.planning,
        focus: before.planning.focus.filter(
          (f: { carId?: string; photoKey: string }) =>
            f.carId !== old.id || (!!photoAt(car, f.photoKey) && photoAt(old, f.photoKey) === photoAt(car, f.photoKey))
        )
      };
    }
    draft.catalogueRevision =
      before.catalogueRevision +
      (membership.active(old) !== membership.active(car) ||
      (membership.active(old) && !clubModel.sameOrderedData(publicCar(old), publicCar(car)))
        ? 1
        : 0);
    assert(
      Number.isSafeInteger(draft.revision) && Number.isSafeInteger(draft.catalogueRevision),
      'Database revision limit reached.'
    );
    // Unchanged containers are shared internally. Snapshot/export boundaries
    // still return detached JSON. Account for exactly the changed JSON values.
    const size =
      validatedSizes.get(before)! +
      encoding.byteLength(car) -
      encoding.byteLength(old) +
      encoding.byteLength(event) +
      (before.events.length ? 1 : 0) +
      encoding.byteLength(draft.choices) -
      encoding.byteLength(before.choices) +
      String(draft.revision).length -
      String(before.revision).length +
      String(draft.catalogueRevision).length -
      String(before.catalogueRevision).length +
      (draft.planning === before.planning
        ? 0
        : encoding.byteLength(draft.planning.focus) - encoding.byteLength(before.planning.focus));
    const metadataSize =
      validatedMetadataSizes.get(before)! +
      encoding.metadataByteLength(car) -
      encoding.metadataByteLength(old) +
      encoding.metadataByteLength(event) +
      (before.events.length ? 1 : 0) +
      encoding.metadataByteLength(draft.choices) -
      encoding.metadataByteLength(before.choices) +
      String(draft.revision).length -
      String(before.revision).length +
      String(draft.catalogueRevision).length -
      String(before.catalogueRevision).length +
      (draft.planning === before.planning
        ? 0
        : encoding.metadataByteLength(draft.planning.focus) - encoding.metadataByteLength(before.planning.focus));
    (require('./storage-resources.cjs') as StorageResources).checkCollectionSize(metadataSize);
    validatedMetadataSizes.set(draft, metadataSize);
    validatedSizes.set(draft, size);
    return {
      data: draft,
      result: old.id,
      scope: {
        kind: 'car.edit' as const,
        carId: old.id,
        eventId: event.id,
        focus: draft.planning !== before.planning
      }
    };
  }
  /**
   * Applies one save action to the collection and saves it.
   */
  mutate<A extends MutateAction>(
    action: A,
    p?: MutatePayload<A>,
    options?: { snapshot?: boolean }
  ): MutateResponse<MutateResult<A>>;
  mutate(
    action: MutateAction,
    p: any = {}, // any: untrusted IPC payload, each command checks its fields
    options: { snapshot?: boolean } = {}
  ): MutateResponse {
    this.assertIdle();
    if (action === 'car.save' && p.stockOverrides !== undefined)
      assert(
        typeof p.id === 'string' && p.id && Array.isArray(p.stockOverrides),
        'Stock overrides require an existing car and a field selection.'
      );
    if (this.deferredState) {
      const prepared: Prepared = (require('./scoped-write.cjs') as ScopedWrite).command(this, action, p),
        result = transactions.run(this, () => prepared, { scoped: true });
      this.lastCommand = { kind: 'scoped', scope: prepared.scope };
      return { result, data: options.snapshot === false ? this.data : this.snapshot(), collection: this.metadata() };
    }
    if (action === 'assembly.photo') {
      const { before, after } = (require('./assembly-photo.cjs') as AssemblyPhoto).updated(this, p);
      if (before !== after)
        this.transact(db => {
          db.assemblies[db.assemblies.findIndex(a => a.id === p.id)] = after;
        });
      return {
        result: p.id,
        data: options.snapshot === false ? this.data : this.snapshot(),
        collection: this.metadata()
      };
    }
    this.ensureLoaded();
    object(p);
    this.lastCommand = null;
    let result: unknown;
    const response = () => ({
      result: (require('./record-draft.cjs') as RecordDraft).finish(result),
      data: options.snapshot === false ? this.data : this.snapshot(),
      collection: this.metadata()
    });
    if (action === 'car.save' && p.id) {
      object(p.data);
      p = clubModel.compactPayload(this.data, action, p);
    }
    if (action === 'car.save' && p.id) {
      this.assertIdle();
      const prepared = this.prepareCarEdit(this.data, p);
      if (prepared) {
        result = transactions.run(this, () => prepared);
        this.lastCommand = { kind: 'car.edit', carId: p.id, noop: !!prepared.noop, scope: prepared.scope };
        return response();
      }
    }
    if (action.startsWith('planning.')) {
      this.transact(db => {
        result = planning.mutate(db, action, p);
      });
      return response();
    }
    if (action === 'submission.add') {
      const pack = validatePackage(p.package);
      (require('./car-file.cjs') as CarFile).wishlistIds({
        ...p,
        package: pack
      });
      const existing: Submission | undefined = this.data.submissions.find(
        (s: Submission) => s.package.packageId === pack.packageId
      );
      if (existing) {
        assert(
          isDeepStrictEqual(existing.package, pack) && isDeepStrictEqual(existing.wishlistImport, p.wishlistImport),
          'This package identity was already used for different content. Export a new package for changed cars.'
        );
        return { result: 'duplicate', data: this.snapshot() };
      }
    }
    this.transact(db => {
      const getCar = (id: unknown) => {
        const c = db.cars.find(c => c.id === id);
        assert(c, 'Car not found.');
        return c;
      };
      const checkedCar = () => {
        const c = getCar(p.id);
        assert(c.revision === p.revision, 'This car changed. Close the editor and reopen it before saving.');
        return c;
      };
      const event = (carId: string, type: string, title: string, notes = '', extra: Record<string, unknown> = {}) =>
        db.events.unshift({ id: randomUUID(), carId, type, title, date: now(), notes, ...extra });
      const touch = (c: Car) => {
        c.revision++;
        c.updated = now();
      };
      const remember = (c: Car) => collection.rememberChoices(db, c, collectionContext);
      switch (action) {
        case 'catalogue.apply':
          result = catalogueImport.apply(db, p);
          break;
        case 'rebuild.start':
          result = (require('./rebuild.cjs') as Rebuild).start(db, p);
          break;
        case 'build.draft.save':
        case 'build.draft.delete':
        case 'build.create':
          result = build.mutate(db, action, p, remember);
          break;
        case 'car.delete':
          result = (require('./car-removal.cjs') as CarRemovalApi).remove(db, p);
          break;
        case 'part.delete':
          result = inventory.remove(db, p);
          break;
        case 'part.deleteMany':
          result = inventory.removeMany(db, p);
          break;
        case 'guide.add':
        case 'guide.edit':
        case 'guide.remove':
          result = (require('./guides.cjs') as Guides).mutate(db, action, p, {
            photo,
            event,
            touch
          });
          break;
        case 'part.appearance': {
          assert(p.revision === db.revision, 'The database changed. Reopen the icon picker.');
          const part = db.parts.find(x => x.id === p.id);
          assert(part, 'Part not found.');
          Object.assign(part, iconAppearance.fields(object(p.data), part), { updated: now() });
          result = part.id;
          break;
        }
        case 'supply.delete':
        case 'supply.save':
        case 'supply.archive':
          result = toolbox.mutate(db, action, p, photo);
          break;
        case 'choice.add':
        case 'choice.rename':
        case 'car.bulk':
        case 'columns.save': {
          if (action === 'car.bulk' && Array.isArray(p.ids)) for (const id of p.ids) remember(getCar(id));
          result = collection.mutateCollection(db, action, p, collectionContext);
          if ((result as BulkRows)?.rows) for (const row of (result as BulkRows)!.rows) remember(getCar(row.id));
          break;
        }
        case 'document.add': {
          const c = getCar(p.carId);
          assert(c.revision === p.revision, 'The car changed. Reopen the document action.');
          validateDocument(p.document);
          assert(typeof p.title === 'string' && p.title.trim(), 'Enter a document title.');
          const d = {
            id: randomUUID(),
            carId: c.id,
            name: p.document.name,
            mime: p.document.mime,
            size: p.document.size,
            data: p.document.data,
            title: text(p.title.trim(), 200),
            category: text(p.category || 'Document', 160),
            added: now()
          };
          db.documents.push(d);
          touch(c);
          event(c.id, 'document', 'Document attached', d.title);
          result = d.id;
          break;
        }
        case 'document.remove': {
          const d = db.documents.find(d => d.id === p.id);
          assert(d, 'Document not found.');
          const c = getCar(d.carId);
          assert(c.revision === p.revision, 'The car changed. Reopen the document action.');
          db.documents = db.documents.filter(d => d.id !== p.id);
          touch(c);
          event(c.id, 'document', 'Document removed', d.title);
          break;
        }
        case 'job.shopping':
        case 'job.edit':
        case 'job.note':
        case 'job.start':
        case 'job.fit':
        case 'job.remove':
        case 'job.setting':
        case 'job.complete':
        case 'job.cancel':
          result = jobs.mutate(db, action, p, TECH_FIELDS);
          break;
        case 'assembly.replace':
        case 'assembly.create':
        case 'assembly.install':
        case 'assembly.remove':
        case 'assembly.dismantle':
        case 'setup.apply':
          result = workshop.mutateWorkshop(db, action, p, COMPONENT_FIELDS);
          break;
        case 'car.save': {
          const current = p.id ? checkedCar() : null,
            input =
              current && Object.hasOwn(object(p.data), 'realHistory')
                ? { ...p.data, realHistory: realHistory.patch(current.realHistory, object(p.data.realHistory)) }
                : p.data,
            data = carData(input);
          if (current) {
            membership.unchanged(current, data);
            const c = current;
            remember(c);
            assert((data.name ?? c.name).trim(), 'Enter a car name.');
            if (p.stockOverrides !== undefined) {
              assert(
                Array.isArray(p.stockOverrides) &&
                  p.stockOverrides.every((f: unknown) => typeof f === 'string' && Object.hasOwn(data.technical || {}, f)),
                'Invalid stock override.'
              );
              assert(
                Object.keys(data).every(
                  k =>
                    k === 'technical' ||
                    k === 'factory' ||
                    Object.hasOwn((require('../renderer/slotcar-research-model.js') as SlotcarResearchScript).identity, k)
                ),
                'Stock overrides may only accompany product specifications.'
              );
              const conflicts = reviewModel.stockConflicts(db, c, data.technical);
              for (const i of conflicts)
                assert(
                  p.stockOverrides.includes(i.field),
                  'Select the stock-return override for ' + i.field + ' before importing.'
                );
              for (const i of conflicts) workshop.returnReviewedPart(db, i);
            }
            if (data.technical) {
              guardInstalled(db, c, data.technical);
              data.technical = { ...c.technical, ...data.technical };
            }
            if (data.factory) data.factory = { ...c.factory, ...data.factory };
            if (data.custom) data.custom = { ...c.custom, ...data.custom };
            if (data.realHistory) data.realHistory = { ...c.realHistory, ...data.realHistory };
            Object.assign(c, data);
            touch(c);
            remember(c);
            event(c.id, 'correction', 'Details updated');
            result = c.id;
          } else {
            assert(data.name?.trim(), 'Enter a car name.');
            const c = {
              id: randomUUID(),
              revision: 1,
              created: now(),
              updated: now(),
              usage: [],
              tags: [],
              technical: {},
              factory: {},
              photos: [],
              custom: {},
              ownership: membership.isWishlist(data) ? 'Wanted' : 'Owned',
              availability: 'Available',
              ...data
            } as Car;
            db.cars.push(c);
            remember(c);
            event(c.id, 'created', 'Car added');
            result = c.id;
          }
          break;
        }
        case 'car.purchase': {
          const c = checkedCar();
          assert(membership.isWishlist(c), 'This car is no longer on the Wishlist.');
          assert(!c.archived, 'Restore this Wishlist car from the archive before marking it purchased.');
          assert(p.confirmed === true, 'Confirm marking this car as purchased.');
          const details = object(p.details ?? {}),
            allowed = ['acquired', 'seller', 'price', 'currency'];
          assert(
            Object.keys(details).every(k => allowed.includes(k)),
            'Unsupported purchase detail.'
          );
          const data = cleanMap(details, allowed);
          if (data.acquired !== undefined) calendarDate(data.acquired);
          if (data.price !== undefined)
            assert(
              data.price === '' ||
                (/^\d+(?:[.,]\d+)?$/.test(data.price) && Number.isFinite(Number(data.price.replace(',', '.')))),
              'Enter a non-negative purchase price.'
            );
          Object.assign(c, data, { collectionStatus: 'collection', ownership: 'Owned' });
          touch(c);
          remember(c);
          event(
            c.id,
            'purchase',
            'Wishlist car purchased',
            'Moved from Wishlist to My Cars; original identity and history retained.',
            data.acquired ? { performedDate: data.acquired } : {}
          );
          result = c.id;
          break;
        }
        case 'car.favourite': {
          const c = checkedCar();
          assert(typeof p.value === 'boolean', 'Invalid favourite flag.');
          c.favourite = p.value;
          touch(c);
          result = c.id;
          break;
        }
        case 'car.duplicate': {
          const original = getCar(p.id);
          const data = publicCar(original);
          if (original.collectionStatus !== undefined) data.collectionStatus = original.collectionStatus;
          if (original.realHistory) data.realHistory = clone(original.realHistory);
          delete data.id;
          const c = {
            ...data,
            id: randomUUID(),
            name: original.name.slice(0, 193) + ' (copy)',
            number: '',
            revision: 1,
            created: now(),
            updated: now(),
            ownership: membership.isWishlist(original) ? 'Wanted' : 'Owned',
            availability: 'Available',
            photos: [],
            factory: clone(original.factory || {}),
            custom: {},
            tags: []
          } as Car;
          db.cars.push(c);
          event(c.id, 'created', 'Car duplicated', 'New physical identity; no history or ownership copied.');
          result = c.id;
          break;
        }
        case 'car.archive': {
          const c = checkedCar();
          assert(!(c.rebuild as { to?: string } | undefined)?.to, 'This original has been rebuilt. Continue with its successor car.');
          c.archived = !c.archived;
          touch(c);
          event(c.id, 'archive', c.archived ? 'Car archived' : 'Car restored');
          break;
        }
        case 'part.save': {
          if (p.revision !== undefined)
            assert(p.revision === db.revision, 'The database changed. Reopen the part editor.');
          const old = p.id ? db.parts.find(x => x.id === p.id) : null;
          assert(!p.id || old, 'Part not found.');
          if (old)
            assert(!workshop.assemblyForPart(db, old.id), 'Dismantle the assembly before editing its component stock.');
          const d = object(p.data);
          assert(
            typeof d.quantity === 'number' || (typeof d.quantity === 'string' && d.quantity.trim() !== ''),
            'Enter a quantity as a whole number.'
          );
          const quantity = Number(d.quantity);
          assert(
            Number.isSafeInteger(quantity) && quantity >= 0,
            'Quantity must be a non-negative whole number within the supported range.'
          );
          assert(d.name?.trim(), 'Enter a part name.');
          assert(['quantity', 'individual'].includes(d.tracking), 'Choose tracking method.');
          if (d.tracking === 'individual')
            assert(quantity === 0 || quantity === 1, 'An individual part has quantity 0 or 1.');
          const classification = catalogue.classify(
            text(d.category || old?.category || 'Other', 160),
            text(d.partType ?? old?.partType ?? '', 200)
          );
          const v = {
            ...classification,
            ...iconAppearance.fields(d, old || {}),
            name: text(d.name, 200),
            tracking: d.tracking,
            quantity,
            location: text(d.location || '', 200),
            condition: text(d.condition || 'New', 100),
            reference: text(d.reference || '', 200),
            notes: text(d.notes || ''),
            updated: now(),
            picture: photo(d.picture ?? old?.picture ?? '')
          };
          for (const key of ['maker', 'scale', 'dimensions', 'material', 'compatibility'])
            (v as Record<string, unknown>)[key] = text(d[key] ?? old?.[key] ?? '', 2000);
          if (old) {
            assert(
              (!db.installations.some(i => i.partId === old.id) &&
                !db.assemblies.some(a =>
                  [
                    ...a.components,
                    ...(a.history || []).flatMap((e: AssemblyHistoryEntry) => [
                      ...e.before,
                      ...e.after
                    ])
                  ].some(c => c.partId === old.id)
                )) ||
                v.tracking === old.tracking,
              'Cannot change tracking after a part has been used.'
            );
            if (v.name !== old.name) {
              for (const i of db.installations.filter(i => i.partId === old.id)) {
                i.name ??= old.name;
                if (!i.removed && i.field) {
                  const c = getCar(i.carId);
                  c.technical[i.field] = v.name;
                  touch(c);
                  event(c.id, 'correction', 'Installed part name corrected', old.name + ' → ' + v.name);
                }
              }
            }
            if (old.pictureProvenance && v.picture !== old.picture) delete old.pictureProvenance;
            Object.assign(old, v);
            result = old.id;
          } else {
            const part: Part = { id: randomUUID(), created: now(), ...v };
            db.parts.push(part);
            result = part.id;
          }
          break;
        }
        case 'part.install': {
          const c = getCar(p.carId),
            part = db.parts.find(x => x.id === p.partId);
          membership.physical(c);
          assert(part, 'Part not found.');
          const quantity = Number(p.quantity);
          assert(Number.isInteger(quantity) && quantity > 0, 'Enter a positive whole quantity.');
          const field = p.field || '';
          assert(!field || TECH.has(field), 'Invalid component field.');
          if (field)
            assert(
              !db.installations.some(i => i.carId === c.id && i.field === field && !i.removed),
              'Remove the existing tracked component in this position first.'
            );
          db.installations.push({
            id: randomUUID(),
            carId: c.id,
            partId: part.id,
            name: part.name,
            quantity,
            field,
            position: text(p.position || part.category, 160),
            installed: now(),
            removed: null
          });
          if (field) c.technical[field] = part.name;
          touch(c);
          event(
            c.id,
            'installation',
            'Installed ' + part.name,
            `${quantity} piece(s) · ${p.position || part.category}`
          );
          break;
        }
        case 'part.remove': {
          const i = db.installations.find(x => x.id === p.id);
          assert(i && !i.removed, 'Installation not found.');
          assert(!i.assemblyId, 'Remove the complete assembly or dismantle it first.');
          assert(['spares', 'discarded'].includes(p.destination), 'Choose spares or discarded.');
          const part = db.parts.find(x => x.id === i.partId)!,
            c = getCar(i.carId);
          i.removed = now();
          i.destination = p.destination;
          if (part.tracking === 'individual') {
            if (p.destination === 'discarded') part.quantity = 0;
            part.condition = p.destination === 'discarded' ? 'Discarded' : 'Used';
            part.location = p.destination === 'discarded' ? 'Discarded' : text(p.location || 'Used spares', 200);
            part.updated = now();
          } else {
            part.quantity -= i.quantity;
            if (p.destination === 'spares')
              db.parts.push({
                ...clone(part),
                id: randomUUID(),
                sourcePartId: part.sourcePartId || part.id,
                quantity: i.quantity,
                condition: 'Used',
                location: text(p.location || 'Used spares', 200),
                created: now(),
                updated: now()
              });
          }
          if (i.field) c.technical[i.field] = '';
          touch(c);
          event(
            c.id,
            'removal',
            'Removed ' + part.name,
            p.destination === 'spares' ? 'Returned to used spares' : 'Discarded'
          );
          break;
        }
        case 'setup.save': {
          const c = getCar(p.carId);
          assert(!(c.rebuild as { to?: string } | undefined)?.to, 'Save new setups on the rebuilt successor car.');
          if (p.carRevision !== undefined)
            assert(
              c.revision === p.carRevision,
              'The car changed. Reopen Add setup to capture its latest configuration.'
            );
          assert(p.name?.trim(), 'Enter a setup name.');
          const content =
            p.suggestion !== undefined
              ? (require('./setup-suggestions.cjs') as SetupSuggestions).save(db, c, p)
              : {
                  technical: clone(c.technical),
                  installations: db.installations
                    .filter(i => i.carId === c.id && !i.removed)
                    .map(i => ({
                      partId: i.partId,
                      quantity: i.quantity,
                      position: i.position,
                      field: i.field,
                      name: db.parts.find(p => p.id === i.partId)!.name,
                      ...(i.assemblyId
                        ? {
                            assemblyId: i.assemblyId,
                            assemblyName: db.assemblies.find(a => a.id === i.assemblyId)!.name
                          }
                        : {})
                    }))
                };
          const setup = {
            id: randomUUID(),
            carId: c.id,
            name: text(p.name, 200),
            date: now(),
            notes: text(p.notes || ''),
            track: text(p.track || '', 200),
            ...content
          };
          db.setups.unshift(setup);
          collection.rememberValue(db, 'track', p.track);
          event(c.id, 'setup', (p.suggestion ? 'Saved setup plan: ' : 'Saved ') + p.name);
          result = setup.id;
          break;
        }
        case 'work.add': {
          const c = getCar(p.carId);
          membership.physical(c);
          assert(!(c.rebuild as { to?: string } | undefined)?.to, 'Record new work on the rebuilt successor car.');
          assert(p.title?.trim(), 'Enter the work performed.');
          assert(['maintenance', 'modification'].includes(p.type), 'Invalid work type.');
          if (p.category !== undefined)
            assert(
              (require('../renderer/job-types.js') as JobTypesScript).valid(p.category) && p.category !== 'rebuild',
              'Choose a valid completed work category; start rebuilds in Workshop.'
            );
          const nextDueLaps = (require('./lap-reminders.cjs') as LapReminders).interval(p.nextDueLaps);
          const type =
            p.category === undefined
              ? nextDueLaps
                ? 'maintenance'
                : p.type
              : p.category === 'maintenance' || p.nextDue || nextDueLaps || p.task?.trim()
                ? 'maintenance'
                : 'modification';
          event(c.id, type, text(p.title, 200), text(p.notes || ''), {
            ...(p.category === undefined ? {} : { workCategory: p.category }),
            performedDate: calendarDate(p.performedDate || now().slice(0, 10), false),
            nextDue: calendarDate(p.nextDue || ''),
            ...(nextDueLaps && type === 'maintenance' ? { nextDueLaps } : {}),
            task: text(p.task?.trim() || p.title.trim(), 200)
          });
          break;
        }
        case 'test.add': {
          const c = getCar(p.carId);
          membership.physical(c);
          assert(!(c.rebuild as { to?: string } | undefined)?.to, 'Record new tests on the rebuilt successor car.');
          const setup = p.setupId ? db.setups.find(s => s.id === p.setupId && s.carId === c.id) : null;
          assert(!p.setupId || setup, 'Setup does not belong to this car.');
          const t = {
            id: randomUUID(),
            carId: c.id,
            date: now(),
            setupId: p.setupId || '',
            technical: clone(setup ? setup.technical : c.technical),
            installations: clone(setup ? setup.installations : jobs.snapshot(db, c.id).installations),
            configurationSource: setup ? 'saved' : 'current',
            ...(!setup && db.jobs.some(j => j.carId === c.id && j.status === 'active')
              ? { jobId: db.jobs.find(j => j.carId === c.id && j.status === 'active')!.id }
              : {}),
            track: text(p.track || '', 200),
            lane: text(p.lane || '', 50),
            driver: text(p.driver || '', 200),
            voltage: text(p.voltage || '', 30),
            direction: p.direction ?? 'Unknown',
            magnetStatus: p.magnetStatus ?? 'Unknown',
            laps: text(p.laps || '', 30),
            best: text(p.best || '', 30),
            average: text(p.average || '', 30),
            notes: text(p.notes || '')
          };
          for (const k of ['voltage', 'laps', 'best', 'average'] as const)
            if (t[k])
              assert(Number.isFinite(Number(t[k])) && Number(t[k]) >= 0, 'Test figures must be non-negative numbers.');
          if (t.laps) assert(Number.isInteger(Number(t.laps)), 'Lap count must be a whole number.');
          db.tests.unshift(t);
          collection.rememberValue(db, 'track', t.track);
          collection.rememberValue(db, 'driver', t.driver);
          event(c.id, 'test', 'Manual test recorded', t.track);
          break;
        }
        case 'settings.save': {
          if (p.revision !== undefined)
            assert(p.revision === db.revision, 'The database changed. Reopen preferences before saving.');
          if (p.name !== undefined) {
            assert(p.name.trim(), 'Enter a database name.');
            db.settings.name = text(p.name, 200);
          }
          if (p.showroomFeaturedId)
            assert(
              db.cars.some(c => c.id === p.showroomFeaturedId && membership.active(c)),
              'Choose a car in the active collection.'
            );
          preferences.save(db.settings, p, collection.metadata(db, collectionContext).columns);
          break;
        }
        case 'view.save': {
          assert(p.name?.trim(), 'Enter a view name.');
          db.views.push({
            id: randomUUID(),
            name: text(p.name, 160),
            collectionStatus: membership.validate(p.collectionStatus ?? 'collection'),
            query: text(p.query || '', 200),
            usage: strings(p.usage || []),
            matchAll: !!p.matchAll,
            mode: p.mode === 'table' ? 'table' : 'gallery',
            sort: (require('../renderer/car-sort.js') as CarSortScript).valid(p.sort) ? p.sort : 'name',
            sortDirection: (require('../renderer/car-sort.js') as CarSortScript).direction(p.sort, p.sortDirection),
            archived: !!p.archived,
            columns: clone(collection.validateColumns(db, p.columns || db.settings.columns, collectionContext))
          });
          break;
        }
        case 'view.delete':
          db.views = db.views.filter(v => v.id !== p.id);
          break;
        case 'custom.add':
        case 'custom.edit':
        case 'custom.move':
        case 'custom.delete':
          result = (require('./custom-fields.cjs') as CustomFields).mutate(db, action, p);
          break;
        case 'submission.add': {
          const bundle = validatePackage(p.package);
          const sub = {
            id: randomUUID(),
            package: bundle,
            received: now(),
            status: 'pending',
            outcomes: {},
            note: '',
            ...(p.wishlistImport ? { wishlistImport: clone(p.wishlistImport) } : {}),
            ...(p.localTransfer ? { localTransfer: clone(p.localTransfer) } : {})
          };
          (require('./local-library-model.cjs') as LocalLibraryModel).validate(sub);
          db.submissions.unshift(sub);
          result = sub.id;
          break;
        }
        case 'submission.cancelLocal': {
          const sub: Submission | undefined = db.submissions.find((s: Submission) => s.id === p.id);
          assert(sub?.localTransfer, 'Local transfer not found.');
          assert(
            Array.isArray(p.carIds) && p.carIds.every((id: unknown) => sub.package.cars.some(c => c.id === id)),
            'Invalid cancellation.'
          );
          for (const id of p.carIds)
            if (!sub.outcomes[id])
              sub.outcomes[id] = { decision: 'reject', cancelled: true, date: now(), note: 'Cancelled in Timing.' };
          if (sub.package.cars.every(c => sub.outcomes[c.id])) sub.status = 'reviewed';
          break;
        }
        case 'submission.review': {
          const sub: Submission | undefined = db.submissions.find((s: Submission) => s.id === p.id);
          assert(sub && sub.status === 'pending', 'Submission already reviewed.');
          const incoming = sub.package.cars.find(c => c.id === p.carId);
          assert(incoming && !sub.outcomes[incoming.id], 'Car already reviewed.');
          assert(['accept', 'reject'].includes(p.decision), 'Invalid decision.');
          if (p.decision === 'accept' && !(require('./local-library-model.cjs') as LocalLibraryModel).accept(db, sub, incoming)) {
            let c = db.cars.find(c => c.id === incoming.id);
            const incomingStatus = (require('./car-file.cjs') as CarFile).status(sub, incoming.id);
            if (c)
              assert(
                (c.collectionStatus || 'collection') === incomingStatus,
                'This car belongs to a different list. Imports cannot change My Cars/Wishlist membership; use Mark purchased for a Wishlist car.'
              );
            assert(
              (c?.revision || 0) === p.revision,
              'The club record changed. Refresh the comparison before accepting.'
            );
            const selected = reviewModel.selection(incoming, p.fields),
              fields = Object.keys(selected);
            if (!c) {
              assert(fields.includes('name'), 'A new car needs its name.');
              c = {
                id: incoming.id,
                revision: 0,
                created: now(),
                name: incoming.name,
                technical: {},
                factory: {},
                usage: [],
                tags: [],
                photos: [],
                custom: {},
                ...(incomingStatus === 'wishlist' ? { collectionStatus: 'wishlist' } : {}),
                ownership: incomingStatus === 'wishlist' ? 'Wanted' : 'Owned',
                availability: 'Available'
              } as Omit<Car, 'updated'> as Car; // touch() below stamps updated
              db.cars.push(c);
            }
            const overrides = p.stockOverrides ?? [];
            assert(
              Array.isArray(overrides) &&
                overrides.every((f: unknown) => typeof f === 'string' && Object.hasOwn(selected.technical || {}, f)),
              'Invalid stock override.'
            );
            const conflicts = reviewModel.stockConflicts(db, c, selected.technical);
            for (const i of conflicts)
              assert(
                overrides.includes(i.field),
                'The ' +
                  i.field +
                  ' field has an installed component. Select its stock-return override before accepting.'
              );
            for (const i of conflicts) workshop.returnReviewedPart(db, i);
            for (const f of fields)
              c[f] =
                f === 'technical'
                  ? { ...c.technical, ...clone(selected.technical) }
                  : f === 'realHistory'
                    ? { ...c.realHistory, ...clone(selected.realHistory) }
                    : clone(selected[f]);
            if (p.includeSetups)
              for (const s of incoming.sharedSetups || [])
                if (!db.setups.some(x => x.carId === c.id && x.sourceId === s.id))
                  db.setups.unshift({ ...clone(s), id: randomUUID(), carId: c.id, sourceId: s.id, installations: [] });
            touch(c);
            remember(c);
            event(c.id, 'sharing', 'Submission accepted', sub.package.sender);
          }
          sub.outcomes[incoming.id] = {
            decision: p.decision,
            date: now(),
            note: text(p.note || ''),
            ...(sub.localTransfer ? { carRevision: db.cars.find(c => c.id === incoming.id)?.revision ?? null } : {})
          };
          if (sub.package.cars.every(c => sub.outcomes[c.id])) sub.status = 'reviewed';
          break;
        }
        default:
          throw new Error('Unknown operation.');
      }
      if ((require('./shopping-requirements.cjs') as ShoppingRequirements).affects(action) || (action === 'car.save' && p.stockOverrides?.length))
        (require('./shopping-requirements.cjs') as ShoppingRequirements).refresh(db, now());
      const prior = new Map<string, number>(this.data.cars.map(c => [c.id, c.revision]));
      for (const c of db.cars) if (prior.get(c.id) !== c.revision) remember(c);
    });
    return response();
  }
  restore(input: unknown, revision: number) {
    transactions.run(this, before => {
      const data = migrate(input);
      assert(before.revision === revision, 'Database changed. Export again before restoring.');
      data.revision = before.revision + 1;
      if (data.id === before.id) {
        const previous = shallowJSON(before, {
          catalogueRevision: Math.max(before.catalogueRevision, data.catalogueRevision)
        });
        advanceCatalogue(previous, data);
      }
      return { data: validateDatabase(data) };
    });
    return this.snapshot();
  }
  async restoreAsync(input: unknown, revision: number, guard?: () => void) {
    await transactions.runAsync(this, before => {
      guard?.();
      const data = migrate(input);
      assert(before.revision === revision, 'Database changed. Reopen the restore dialog.');
      data.revision = before.revision + 1;
      if (data.id === before.id)
        advanceCatalogue(
          shallowJSON(before, { catalogueRevision: Math.max(before.catalogueRevision, data.catalogueRevision) }),
          data
        );
      return { data: validateDatabase(data), scope: { kind: 'backup.restore' as const } };
    });
    return this.data;
  }
}
type Packed = import('./sqlite-storage.cjs').Packed;
type Prepared<R = unknown> = import('./transaction.cjs').Prepared<R>;
/** One record row of a packed collection: its key and the photo hashes it references. */
type PackedRecord = { key: string; refs: string[] };
/** The collection directory a manifest holds (src/sqlite-storage.cjs pack()). */
type ManifestRecord = { record: string };
type ManifestArray = { array: ManifestNode[] };
type ManifestObject = { object: [string, ManifestNode][] };
type ManifestNode = ManifestRecord | ManifestArray | ManifestObject;
type DeferredState = NonNullable<ReturnType<import('./deferred-store.cjs').DeferredStoreApi['create']>>;
/** What the collection-open worker reports (src/collection-open.cjs prepare()). */
type OpenPrepared = { ready?: boolean; token?: unknown; recoveryFile?: string | null };
type WriteStats = ReturnType<import('./sqlite-storage.cjs').SqliteStorageApi['write']>;
/** Counts from the last save, without the photo metadata. */
export type LastWrite = Omit<WriteStats, 'assetMetadata'> & { submittedRecords: number };
/** An existing car's details changed (Store.prepareCarEdit): one car and one new history event. */
export type CarEditScope = { kind: 'car.edit'; carId: string; eventId: string; focus: boolean };
/** A sparse write prepared against a deferred collection (src/scoped-write.cjs prepare()). */
export type ScopedWriteScope = {
  kind: 'scoped';
  packed: Packed;
  state: DeferredState;
  before: Collection;
  after: Collection;
  recordKeys?: Map<string, string> | null;
  afterRecordKeys?: Map<string, string> | null;
  receipt?: Packed['commandReceipt'];
};
/** Scopes that name the collection the edit started from. */
type RecordsScope = Extract<PersistScope, { before: Collection }>;
/** A club review decision saved alone, or together with the car edit it accepts. */
export type ClubEditScope = { kind: 'club.edit'; proposalId: string; car: PersistScope | null | undefined };
/** What a transaction changed, so a save can write only that (Store.persist). */
export type PersistScope =
  | { kind: 'records.edit'; before: Collection }
  | CarEditScope
  | ClubEditScope
  | { kind: 'replica.sync'; state: import('./sqlite-storage.cjs').ReplicaState; before: Collection }
  | { kind: 'backup.restore' }
  | ScopedWriteScope;
/** The last command Store.mutate ran. */
export type LastCommand = { kind: string; scope?: PersistScope; carId?: string; noop?: boolean };
/** The interface scripts this module requires have no module types; these are the parts it uses. */
type CatalogueScript = { classify(category: string, type?: string): { category: string; partType: string } };
type IconCatalogueScript = {
  validate(item: object): void;
  fields(data: Record<string, unknown>, previous?: Record<string, unknown>): { iconId: string; iconColour: string };
};
type ReviewModelScript = {
  selection(
    incoming: object,
    fields: unknown
  ): { technical?: Record<string, string>; realHistory?: Record<string, unknown>; [key: string]: unknown };
  stockConflicts(db: Collection, car: Car | undefined, technical?: Record<string, unknown>): Installation[];
};
type CarSortScript = { valid(key: unknown): boolean; direction(key: unknown, value?: unknown): 'asc' | 'desc' };
type JobTypesScript = { valid(value: unknown): boolean };
type SlotcarResearchScript = { identity: Record<string, unknown> };
// Modules required lazily (load order or cycles).
/** What Store.plan() answers for each preview. */
export interface PlanResults {
  'assembly.photo': ReturnType<AssemblyPhoto['plan']>;
  'build.draft': BuildDraft | null;
  'build.preview': ReturnType<import('./build.cjs').BuildApi['plan']>;
  'bulk.preview': ReturnType<import('./collection.cjs').CollectionApi['applyBulk']>;
  'car.compare': ReturnType<CarComparison['compare']>;
  'car.delete': ReturnType<CarRemovalApi['plan']>;
  'catalogue.preview': ReturnType<import('./catalogue-import.cjs').CatalogueImportApi['preview']>;
  'catalogue.selection': ReturnType<import('./catalogue-import.cjs').CatalogueImportApi['selected']>;
  'choice.preview': ReturnType<import('./collection.cjs').CollectionApi['renameChoice']>;
  'choices.catalogue': ReturnType<import('./collection.cjs').CollectionApi['catalogue']>;
  'custom.usage': { revision: number; counts: Record<string, number> };
  'database.reset': { databaseId: string; revision: number; name: string; counts: Record<string, number>; sessions: number };
  'job.view': import('./jobs.cjs').GeneralJobModel | import('./jobs.cjs').SetupJobModel;
  'part.delete': ReturnType<import('./inventory.cjs').InventoryApi['deletion']>;
  'part.deleteMany': ReturnType<import('./inventory.cjs').InventoryApi['deletions']>;
  'rebuild.context': ReturnType<Rebuild['context']>;
  'rebuild.draft': { id: string } | null;
  'setup.options': ReturnType<import('./workshop.cjs').WorkshopApi['setupOptions']>;
  'setup.preview': ReturnType<import('./workshop.cjs').WorkshopApi['applySetup']>;
  'setup.suggest': ReturnType<SetupSuggestions['plan']>;
}
type AssemblyPhoto = import('./assembly-photo.cjs').AssemblyPhotoApi;
type CarComparison = import('./car-comparison.cjs').CarComparisonApi;
type CarFile = import('./car-file.cjs').CarFileApi;
type CarRemovalApi = import('./car-removal.cjs').CarRemoval;
type CataloguePicturesContract = import('./catalogue-pictures-contract.cjs').CataloguePicturesContractApi;
/**
 * src/collection-open.cjs: prepare() answers with its worker's reply, which types recoveryFile as unknown;
 * the worker sends a file path or nothing (src/collection-open-worker.cjs).
 */
type CollectionOpen = { prepare(file: string): Promise<OpenPrepared> };
type CustomFields = import('./custom-fields.cjs').CustomFieldsApi;
type DeferredStore = import('./deferred-store.cjs').DeferredStoreApi;
type DomainTasks = import('./domain-tasks.cjs').DomainTasksApi;
type Guides = import('./guides.cjs').GuidesApi;
type LapReminders = import('./lap-reminders.cjs').LapRemindersApi;
type LocalLibraryModel = import('./local-library-model.cjs').LocalLibraryModelApi;
type PaddockThumbnails = import('./paddock-thumbnails.cjs').PaddockThumbnailsApi;
type Rebuild = import('./rebuild.cjs').RebuildApi;
type RecordDraft = import('./record-draft.cjs').RecordDraft;
type ReviewQuery = import('./review-query.cjs').ReviewQueryApi;
type ScopedWrite = import('./scoped-write.cjs').ScopedWriteApi;
type SetupSuggestions = import('./setup-suggestions.cjs').SetupSuggestionsApi;
type ShoppingRequirements = import('./shopping-requirements.cjs').ShoppingRequirementsApi;
type SqliteQuery = import('./sqlite-query.cjs').SqliteQueryApi;
type StorageResources = import('./storage-resources.cjs').StorageResources;
type StringCacheApi = import('./string-cache.cjs').StringCacheApi;
type Toolbox = import('./toolbox.cjs').ToolboxApi;
/** A setup as a car package shares it; a checked car package; a received package and its review state. */
export type { SharedSetup, CarPackage, Submission } from '../types/domain.js';
/** What a car edit writes (Store.packCarChange): the changed car, its new event and their collection fields. */
type CarChangeSubset = Pick<Collection, 'id' | 'revision' | 'catalogueRevision' | 'choices'> & {
  cars: Car[];
  events: CarEvent[];
  planning?: { focus: unknown };
};
/** The rows a bulk car edit changed (src/collection.cjs applyBulk()). */
type BulkRows = { rows: { id: string }[] } | undefined;
/** A car in a package (always has its id); a car as other collections see it (publicCar, car packages). */
export type { PackageCar, PublicCar } from '../types/domain.js';
const api = {
  Store,
  validateStock,
  initial,
  migrate,
  validateDatabase,
  validatePackage,
  makePackage,
  publicCar,
  publicCatalogue,
  PUBLIC_FIELDS,
  TECH_FIELDS,
  COMPONENT_FIELDS,
  TEXT_FIELDS
};
module.exports = api;
export type StoreApi = typeof api;
