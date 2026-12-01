'use strict';
// Read-only projections and write workspaces share one revision-bound reader.
// Never trust a previous preview when applying: rebuild it against that reader.
import type { Car, Collection, Part, Specifications, Supply } from '../types/domain.js';
import type { MutateAction, PlanAction } from '../types/mutate.js';
type Store = import('../types/any-src-core.js').Store;
type Reader = import('./sqlite-query.cjs').Reader;
type StoreApi = import('./store.cjs').StoreApi;
const collection: import('./collection.cjs').CollectionApi = require('./collection.cjs'),
  catalogue: import('./catalogue-import.cjs').CatalogueImportApi = require('./catalogue-import.cjs');
const common: (keyof Collection)[] = [
  'schema',
  'id',
  'revision',
  'catalogueRevision',
  'settings',
  'choices',
  'choiceAliases',
  'views',
  'customFields'
];
const meta = (): import('./collection.cjs').CollectionContext => ({
  textFields: (require('./store.cjs') as StoreApi).TEXT_FIELDS,
  techFields: (require('./store.cjs') as StoreApi).TECH_FIELDS
});
const commands = new Set<string>([
  'supply.delete',
  'car.bulk',
  'choice.rename',
  'catalogue.apply',
  'part.delete',
  'part.deleteMany'
]);
const plans = new Set<string>([
  'setup.options',
  'bulk.preview',
  'choice.preview',
  'catalogue.preview',
  'catalogue.selection',
  'part.delete',
  'part.deleteMany',
  'setup.preview',
  'build.preview',
  'car.delete',
  'choices.catalogue',
  'custom.usage'
]);
/** An empty collection with the open one's settings, to apply a write to before it is saved. */
function workspace(store: Store): Store {
  const s = new (require('./store.cjs') as StoreApi).Store();
  for (const k of common) (s.data as unknown as Record<string, unknown>)[k] = store.data[k];
  return s;
}
/** The record keys of a bucket ('cars', 'planning.shopping'), in collection order. */
function keys(store: Store, bucket: string): string[] {
  let n: ManifestNode | undefined = JSON.parse(store.deferredState!.manifest);
  for (const k of bucket.split('.')) n = new Map(n!.object).get(k);
  return (n?.array || []).map(x => x.record);
}
// Only requested scalar/array fields are projected; photographs and unrelated
// specifications are never decoded merely to find candidate records.
function projection<T extends object = Record<string, unknown>>(
  store: Store,
  r: Reader,
  bucket: string,
  paths: string[][]
): { key: string; value: T }[] {
  const rows = r.db
    .prepare(
      'SELECT f.record,f.path,f.json FROM records r JOIN record_fields f ON f.record=r.key WHERE r.bucket=? AND f.path IN(SELECT value FROM json_each(?))'
    )
    .all(JSON.stringify(bucket.split('.')), JSON.stringify(paths.map(p => JSON.stringify(p))));
  const byKey = new Map<string, Record<string, unknown>>();
  for (const row of rows) {
    let obj = byKey.get(row.record as string);
    if (!obj) byKey.set(row.record as string, (obj = {}));
    const path: string[] = JSON.parse(row.path as string);
    for (const k of path.slice(0, -1)) obj = (obj[k] ??= {}) as Record<string, unknown>;
    obj[path.at(-1)!] = JSON.parse(row.json as string);
  }
  return keys(store, bucket).map(key => ({ key, value: (byKey.get(key) || {}) as T }));
}
/** Puts a stored record into the workspace (once) and returns it, or undefined when it does not exist. */
function add(s: Store, r: Reader, bucket: 'cars' | 'parts' | 'supplies' | 'setups', id: string): WorkspaceRecord | undefined {
  const list = s.data[bucket] as WorkspaceRecord[];
  let item = list.find(x => x.id === id);
  if (!item) {
    item = r.record(JSON.stringify([bucket, 'id:' + id]), { assetHandle: true });
    if (item) list.push(item);
  }
  return item;
}
/**
 * The collection with only what the choice fields need: each car's choice fields (technical, custom and
 * factory values included) and the setups' and tests' tracks and drivers.
 */
function choiceProjection(store: Store, r: Reader, db: Collection, field?: string): Collection {
  const fields = field ? [field] : collection.metadata(db, meta()).choices.map(f => f.key);
  const path = (k: string) =>
    k.startsWith('tech_') ? ['technical', k.slice(5)] : k.startsWith('custom_') ? ['custom', k.slice(7)] : [k];
  const paths = [
    ['id'],
    ...fields.map(path),
    ...fields.filter(k => k.startsWith('tech_')).map(k => ['factory', k.slice(5)])
  ];
  const cars = projection<Partial<Car> & { id: string }>(store, r, 'cars', paths).map(x => ({
    technical: {} as Specifications,
    custom: {} as Record<string, string>,
    factory: {} as Specifications,
    ...x.value
  }));
  const setups = fields.includes('track') ? projection<Setup>(store, r, 'setups', [['track']]).map(x => x.value) : [];
  const tests = fields.some(k => ['track', 'driver'].includes(k))
    ? projection<Test>(store, r, 'tests', [['track'], ['driver']]).map(x => x.value)
    : [];
  return { ...db, cars, setups, tests } as Collection;
}
function choiceWorkspace(store: Store, r: Reader, p: import('./collection.cjs').RenamePayload) {
  const s = workspace(store);
  if (!collection.metadata(s.data, meta()).choices.some(f => f.key === p.field)) throw Error('Unknown choice field.');
  const projected = choiceProjection(store, r, s.data, p.field),
    values = collection.valuesFor(projected, p.field);
  if (p.updateCars === true) {
    const sources = new Set<unknown>([
      p.from,
      ...(s.data.choiceAliases as import('./collection.cjs').ChoiceAlias[])
        .filter(a => a.field === p.field && a.to === p.from)
        .map(a => a.from)
    ]);
    const at = (c: Car) =>
      p.field.startsWith('tech_')
        ? c.technical[p.field.slice(5)]
        : p.field.startsWith('custom_')
          ? c.custom[p.field.slice(7)]
          : c[p.field];
    for (const c of projected.cars)
      if ((Array.isArray(at(c)) ? (at(c) as unknown[]) : [at(c)]).some(v => sources.has(v))) add(s, r, 'cars', c.id);
    if (p.field.startsWith('tech_'))
      return {
        s: (require('./car-detail-write.cjs') as import('./car-detail-write.cjs').CarDetailWriteApi).context(store, '@choice', {
          ids: s.data.cars.map(c => c.id),
          field: p.field.slice(5)
        }).store,
        values
      };
  }
  return { s, values };
}
function cataloguePreview(store: Store, r: Reader, s: Store, input: unknown) {
  const paths = ['id', 'name', 'maker', 'reference', 'quantity', 'location', 'archived']
    .map(k => [k])
    .concat(['name', 'manufacturer', 'reference'].map(k => ['catalogue', 'product', k]));
  const records = ['parts', 'supplies'].flatMap(b =>
    projection<Part | Supply>(store, r, b, paths).map(
      (x): import('./catalogue-import.cjs').StockRecord => ({ kind: b === 'parts' ? 'part' : 'supply', value: x.value })
    )
  );
  return catalogue.preview(s.data, input, {
    records,
    isUnchanged: (record: import('./catalogue-import.cjs').StockRecord, product: unknown) => {
      const full = add(s, r, record.kind === 'part' ? 'parts' : 'supplies', record.value.id);
      return (require('node:util') as typeof import('node:util')).isDeepStrictEqual(
        (full?.catalogue as { product?: unknown } | undefined)?.product,
        product
      );
    }
  });
}
const referenceLabels = [
  ['planning.shopping', 'shopping list or purchase history'],
  ['installations', 'car installation history'],
  ['assemblies', 'assemblies or assembly history'],
  ['setups', 'saved setups'],
  ['tests', 'performance records'],
  ['jobs', 'workshop jobs'],
  ['events', 'car history'],
  ['buildDrafts', 'saved build drafts'],
  ['parts', 'stock returned from this part']
];
/** p: the part.delete or part.deleteMany payload; ids are checked below, a single id when it is looked up. */
function deletion(store: Store, r: Reader, p: { id?: unknown; ids?: unknown }, many: boolean) {
  const ids = (many ? p.ids : [p.id]) as string[];
  if (
    many &&
    (!Array.isArray(ids) ||
      !ids.length ||
      ids.length > 200 ||
      ids.some(id => typeof id !== 'string') ||
      new Set(ids).size !== ids.length)
  )
    throw Error('Select between 1 and 200 unique parts.');
  const s = workspace(store),
    reasons = new Map(ids.map(id => [id, new Set<string>()]));
  // Find both top-level fields and references nested in historical snapshots.
  // This scans relevant metadata in SQL, not complete records/media in JS.
  for (const [bucket, label] of many
    ? [...referenceLabels.slice(1, -1), referenceLabels[0], referenceLabels.at(-1)!]
    : referenceLabels) {
    const rows = r.db
      .prepare(
        `SELECT DISTINCT r.identity, t.atom id FROM records r JOIN record_fields f ON f.record=r.key JOIN json_tree(f.json) t WHERE r.bucket=? AND t.type='text' AND t.atom IN(SELECT value FROM json_each(?)) AND (t.key IN('partId','sourcePartId') OR t.parent IS NULL AND json_extract(f.path,'$[#-1]') IN('partId','sourcePartId'))`
      )
      .all(JSON.stringify(bucket.split('.')), JSON.stringify(ids));
    for (const row of rows)
      if (bucket !== 'parts' || row.identity !== 'id:' + row.id) reasons.get(row.id as string)!.add(label);
  }
  const rows = ids.map(id => {
    const part = add(s, r, 'parts', id);
    if (!part) throw Error('Part not found.');
    return {
      id,
      name: part.name,
      quantity: part.quantity,
      reasons: [...(many && (part.quantity as number) > 0 ? ['owned stock'] : []), ...reasons.get(id)!]
    };
  });
  const model = many
    ? {
        revision: s.data.revision,
        eligible: rows.filter(x => !x.reasons.length),
        blocked: rows.filter(x => x.reasons.length)
      }
    : { ...rows[0], revision: s.data.revision };
  return { s, model };
}
function plan(store: Store, action: string, p: any) { // any: untrusted IPC payload, each preview checks its fields
  if (['setup.preview', 'build.preview', 'car.delete'].includes(action)) {
    const mapped = ({ 'setup.preview': 'setup.apply', 'build.preview': 'build.create', 'car.delete': 'car.delete' } as Record<string, string>)[
      action
    ];
    return (require('./physical-write.cjs') as import('./physical-write.cjs').PhysicalWriteApi)
      .context(store, mapped, p)
      .store.plan(action as PlanAction, p);
  }
  return store.deferredState!.read((r: Reader) => {
    if (action === 'setup.options') {
      const s = workspace(store);
      add(s, r, 'setups', p.id);
      for (const [bucket, fields] of [
        ['cars', ['id', 'name']],
        ['parts', ['id', 'name', 'quantity', 'tracking', 'reference', 'condition', 'location']],
        ['installations', ['id', 'carId', 'partId', 'quantity', 'field', 'position', 'removed', 'assemblyId']],
        ['assemblies', ['id', 'name', 'location', 'carId', 'dismantled', 'components']]
      ] as [string, string[]][])
        (s.data as unknown as Record<string, unknown>)[bucket] = projection(
          store,
          r,
          bucket,
          fields.map(k => [k])
        ).map(x => x.value);
      return (require('./workshop.cjs') as import('./workshop.cjs').WorkshopApi).setupOptions(s.data, p.id);
    }
    if (action.startsWith('part.delete')) return deletion(store, r, p, action === 'part.deleteMany').model;
    if (action === 'custom.usage') {
      // How many cars hold a value for each custom field, without loading the cars.
      const ids = store.data.customFields.map(f => f.id),
        counts: Record<string, number> = Object.fromEntries(ids.map(id => [id, 0]));
      if (ids.length)
        for (const row of r.db
          .prepare(
            "SELECT f.path,count(*) n FROM records r JOIN record_fields f ON f.record=r.key WHERE r.bucket='[\"cars\"]' AND f.path IN (SELECT value FROM json_each(?)) AND trim(COALESCE(json_extract(f.json,'$'),''))<>'' GROUP BY f.path"
          )
          .all(JSON.stringify(ids.map(id => JSON.stringify(['custom', id])))))
          counts[JSON.parse(row.path as string)[1]] = row.n as number;
      return { revision: store.data.revision, counts };
    }
    if (action === 'choices.catalogue') {
      const s = workspace(store);
      return collection.catalogue(choiceProjection(store, r, s.data), meta());
    }
    if (action === 'choice.preview') {
      const { s, values } = choiceWorkspace(store, r, p),
        draft = (require('./json-data.cjs') as import('./json-data.cjs').JsonData).cloneJSON(s.data),
        result = collection.renameChoice(draft, p, meta(), true, values);
      (require('./store.cjs') as StoreApi).validateDatabase(draft);
      return result;
    }
    const s = workspace(store);
    if (action === 'bulk.preview') {
      for (const id of p.ids || []) add(s, r, 'cars', id);
      return s.plan(action as PlanAction, p);
    }
    const model = cataloguePreview(store, r, s, p.input);
    return action === 'catalogue.selection' ? catalogue.selected(s.data, p, model) : model;
  });
}
function prepare(store: Store, action: string, p: any) { // any: untrusted IPC payload, each write checks its fields
  return store.deferredState!.read((r: Reader) => {
    let s: Store,
      model: PreparedModel | undefined,
      values: string[] | undefined;
    if (action === 'supply.delete') {
      s = workspace(store);
      add(s, r, 'supplies', p.id);
      const linked = r.db
        .prepare(
          `SELECT 1 FROM records r JOIN record_fields f ON f.record=r.key WHERE r.bucket='["planning","shopping"]' AND f.path='["purchase","item","id"]' AND f.json=? AND length(f.json)<=512 AND EXISTS(SELECT 1 FROM record_fields k WHERE k.record=r.key AND k.path='["purchase","item","kind"]' AND k.json='"supply"') LIMIT 1`
        )
        .get(JSON.stringify(p.id));
      if (linked) throw Error('This supply is linked to purchasing history. Archive it instead.');
    } else if (action.startsWith('part.delete')) {
      ({ s, model } = deletion(store, r, p, action === 'part.deleteMany'));
      if (action === 'part.deleteMany' && (model as ManyDeletion).blocked.length)
        throw Error('Some parts have stock or linked records. Review the selection again.');
      if (action === 'part.delete' && (model as OneDeletion).reasons.length)
        throw Error(
          'This part is linked to ' + (model as OneDeletion).reasons.join(', ') + '. Keep the record to preserve those references.'
        );
    } else if (action === 'choice.rename') ({ s, values } = choiceWorkspace(store, r, p));
    else {
      s = workspace(store);
      if (action === 'car.bulk') for (const id of p.ids || []) add(s, r, 'cars', id);
      else {
        model = cataloguePreview(store, r, s, p.input);
        for (const pick of p.selections || []) {
          const row = (model as CataloguePreview).rows[pick.index];
          if (pick.targetId && row?.product)
            add(s, r, row.product.kind === 'part' ? 'parts' : 'supplies', pick.targetId);
        }
      }
    }
    const before = s.data;
    let result: unknown;
    if (action === 'choice.rename')
      s.transact((db: Collection) => {
        result = collection.renameChoice(db, p, meta(), false, values);
        for (const row of (result as ReturnType<import('./collection.cjs').CollectionApi['renameChoice']>).rows)
          collection.rememberChoices(
            db,
            db.cars.find(c => c.id === row.id)!,
            meta()
          );
      });
    else if (action === 'catalogue.apply')
      s.transact((db: Collection) => {
        result = catalogue.apply(db, p, model as CataloguePreview);
      });
    else result = s.mutate(action as MutateAction, p, { snapshot: false }).result;
    return (require('./scoped-write.cjs') as import('./scoped-write.cjs').ScopedWriteApi).prepare(store, before, s.data, result);
  });
}
const api = { supports: (a: string) => commands.has(a), supportsPlan: (a: string) => plans.has(a), plan, prepare };
module.exports = api;
export type ReviewQueryApi = typeof api;
/** A record put into a workspace: a car, part, supply or setup, as stored. */
type WorkspaceRecord = { id: string; [key: string]: unknown };
type Setup = import('../types/domain.js').Setup;
type Test = import('../types/domain.js').Test;
/** A collection manifest node (deferredState.manifest): an object's entries, or a list's record keys. */
interface ManifestNode {
  object?: [string, ManifestNode][];
  array?: { record: string }[];
}
type OneDeletion = Extract<ReturnType<typeof deletion>['model'], { reasons: string[] }>;
type ManyDeletion = Extract<ReturnType<typeof deletion>['model'], { blocked: unknown[] }>;
type CataloguePreview = ReturnType<typeof cataloguePreview>;
type PreparedModel = ReturnType<typeof deletion>['model'] | CataloguePreview;
