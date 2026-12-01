'use strict';
// Command workspaces contain complete dependency groups, or an explicitly
// selected car for edits that cannot change another record's relationships.
// Omitted records are preserved in the committed directory, never deleted.
import type { Collection } from '../types/domain.js';
import type { MutateAction } from '../types/mutate.js';
type Store = import('../types/any-src-core.js').Store;
type ManifestNode = import('./sqlite-storage.cjs').ManifestNode;
type Prepared<R = unknown> = import('./transaction.cjs').Prepared<R>;
type PersistScope = import('./store.cjs').PersistScope;
type ScopedWriteScope = import('./store.cjs').ScopedWriteScope;
/** A command workspace: a sparse collection holding the identity fields and the record groups a command needs. */
type Workspace = Pick<Collection, 'schema' | 'id' | 'revision' | 'catalogueRevision'>;
/** An error with the HTTP details the Timing endpoint reports. */
type ApiError = Error & { apiCode?: string; httpStatus?: number };
const sqlite: import('./sqlite-storage.cjs').SqliteStorageApi = require('./sqlite-storage.cjs'),
  deferred: import('./deferred-store.cjs').DeferredStoreApi = require('./deferred-store.cjs');
const { cloneJSON }: import('./json-data.cjs').JsonData = require('./json-data.cjs');
const common = [
  'schema',
  'id',
  'revision',
  'catalogueRevision',
  'settings',
  'choices',
  'choiceAliases',
  'views',
  'customFields'
] as const;
const prepend = new Set<string>(['events', 'setups', 'tests', 'submissions']);
function context(store: Store, action: string, p: any = {}) { // any: untrusted IPC payload (Store.mutate checks it)
  const { Store, validateDatabase }: import('./store.cjs').StoreApi = require('./store.cjs'),
    s = new Store(),
    data = s.data,
    source = store.data,
    state = store.deferredState!;
  for (const key of common) data[key] = source[key] as never;
  const oneCar = (id: string) => state.read(r => r.record(JSON.stringify(['cars', 'id:' + id]), { assetHandle: true }));
  const simpleCar =
    ['car.purchase', 'car.favourite', 'car.archive', 'work.add'].includes(action) ||
    (action === 'car.save' &&
      p.id &&
      !Object.hasOwn(p.data || {}, 'picture') &&
      !Object.hasOwn(p.data || {}, 'photos') &&
      !Object.hasOwn(p.data || {}, 'technical'));
  if (action === 'car.delete') {
    for (const key of [
      'cars',
      'parts',
      'supplies',
      'assemblies',
      'installations',
      'setups',
      'tests',
      'jobs',
      'events',
      'documents',
      'planning',
      'buildDrafts'
    ] as const)
      data[key] = source[key] as never;
  } else if (simpleCar) {
    data.cars = [oneCar(action === 'work.add' ? p.carId : p.id)];
  } else if (action === 'part.appearance')
    data.parts = state.read(r =>
      [r.record(JSON.stringify(['parts', 'id:' + p.id]), { assetHandle: true })].filter(Boolean)
    );
  else if (['supply.save', 'supply.archive'].includes(action))
    data.supplies = p.id
      ? state.read(r => [r.record(JSON.stringify(['supplies', 'id:' + p.id]), { assetHandle: true })].filter(Boolean))
      : [];
  else if (['submission.add', 'submission.cancelLocal'].includes(action)) data.submissions = source.submissions;
  else if (
    [
      'settings.save',
      'view.save',
      'view.delete',
      'custom.add',
      'custom.edit',
      'custom.move',
      'choice.add',
      'columns.save'
    ].includes(action)
  ) {
    if (p.showroomFeaturedId) data.cars = [oneCar(p.showroomFeaturedId)];
  } else if (action === '@club') data.club = source.club;
  else if (action === '@history-import') {
    data.timing.key = source.timing.key;
    (data.timing as Collection['timing'] & { imports?: unknown[] }).imports = [];
  } else if (action === '@timing-key') {
    data.timing.key = source.timing.key;
    const sessions = new Map<string, ManifestNode>(
      new Map<string, ManifestNode>(JSON.parse(state.manifest).object).get('timing')!.object
    ).get('sessions')!.array!;
    if (sessions.length)
      throw Error(
        'Cannot create a Timing signing key for existing sessions. Use the dealership host or restore a verified backup.'
      );
  } else if (action === '@timing') {
    data.timing.key = source.timing.key;
    const roots = new Map<string, ManifestNode>(JSON.parse(state.manifest).object),
      sessions = new Map<string, ManifestNode>(roots.get('timing')!.object).get('sessions')!.array!;
    const key = JSON.stringify(['timing', 'sessions', 'session:' + JSON.stringify([p.source.id, p.sessionId])]);
    if (sessions.some(n => n.record === key))
      data.timing.sessions = [state.read(r => r.record(key, { assetHandle: true }))];
    else if (sessions.length >= 10000) {
      const e: ApiError = Error('Maximum 10,000 imported session identities in this database.');
      e.apiCode = 'CAPACITY_EXCEEDED';
      e.httpStatus = 507;
      throw e;
    }
    for (const id of new Set<string>((p.participants || []).map((x: { carId?: string }) => x.carId).filter(Boolean))) {
      if (roots.get('cars')!.array!.some(n => n.record === JSON.stringify(['cars', 'id:' + id])))
        data.cars.push(oneCar(id));
    }
  } else {
    // Workshop/stock/setup changes share invariants. Load the entire connected
    // stock group, including reservations and historic assembly references.
    for (const key of ['cars', 'parts', 'supplies', 'assemblies', 'installations', 'setups', 'jobs', 'planning'] as const)
      data[key] = source[key] as never;
    // History is append-only except when checking whether stock may be deleted.
    if (['part.delete', 'part.deleteMany'].includes(action)) {
      data.events = source.events;
      data.tests = source.tests;
      data.buildDrafts = source.buildDrafts;
    }
    if (action === 'choice.rename') data.tests = source.tests;
    if (action.startsWith('document.') || action.startsWith('guide.')) data.documents = source.documents;
    if (action === 'submission.review') data.submissions = source.submissions;
    if (action === 'catalogue.apply') data.supplies = source.supplies;
    if (
      (require('./shopping-requirements.cjs') as import('./shopping-requirements.cjs').ShoppingRequirementsApi).affects(
        action
      ) ||
      action.startsWith('planning.checklist.') ||
      action === 'planning.shopping.applyRequirements' ||
      action.startsWith('build.') ||
      action.startsWith('rebuild.') ||
      action.startsWith('job.') ||
      [
        'planning.receive',
        'planning.shopping.reconcile',
        'planning.order.place',
        'planning.order.cancel',
        'planning.delivery.receive',
        'planning.receipt.correct'
      ].includes(action)
    )
      data.buildDrafts = source.buildDrafts;
  }
  s.data = validateDatabase(data);
  return s;
}
function merge(full: ManifestNode, before: ManifestNode, after: ManifestNode, path: string[] = []): ManifestNode {
  if (JSON.stringify(before) === JSON.stringify(after)) return full;
  if (before.array && after.array && full.array) {
    const old = new Set<string | undefined>(before.array.map(x => x.record)),
      next = new Set<string | undefined>(after.array.map(x => x.record)),
      all = new Set<string | undefined>(full.array.map(x => x.record));
    const added = after.array.filter(x => !old.has(x.record));
    if (added.some(x => all.has(x.record))) throw Error('Duplicate collection record identity.');
    // A complete array owns its ordering (including index-keyed planning data).
    if (old.size === all.size && [...old].every(k => all.has(k))) return after;
    const kept = full.array.filter(x => !old.has(x.record) || next.has(x.record));
    return {
      array:
        prepend.has(path.at(-1)!) || (path.length === 1 && ['jobs', 'buildDrafts'].includes(path[0]))
          ? [...added, ...kept]
          : [...kept, ...added]
    };
  }
  if (before.object && after.object && full.object) {
    const b = new Map<string, ManifestNode>(before.object),
      a = new Map<string, ManifestNode>(after.object),
      f = new Map<string, ManifestNode>(full.object);
    const entries = full.object
      .filter(([k]) => !b.has(k) || a.has(k))
      .map(([k, v]): [string, ManifestNode] => [k, b.has(k) && a.has(k) ? merge(v, b.get(k)!, a.get(k)!, [...path, k]) : v]);
    for (const [k, v] of after.object) if (!f.has(k)) entries.push([k, v]);
    return { object: entries };
  }
  return after;
}
function prepare<R>(
  store: Store,
  before: Workspace,
  after: Workspace,
  result: R,
  recordKeys: Map<string, string> | null | undefined = null,
  afterRecordKeys = recordKeys
): Prepared<R> {
  if (before === after) return { noop: true, result };
  if (
    after.id !== store.data.id ||
    !Number.isSafeInteger(after.revision) ||
    after.revision !== store.data.revision + 1 ||
    !Number.isSafeInteger(after.catalogueRevision)
  )
    throw Error('Invalid scoped collection revision.');
  // Describe the workspace without serializing its unchanged record bodies.
  const prior = sqlite.packChanges(before, before, store.assetHashes),
    packed = sqlite.packChanges(before, after, store.assetHashes, prior.manifest);
  // Index-keyed job plans keep their original directory position in sparse edits.
  if (recordKeys) {
    const remap = (node: ManifestNode, map: Map<string, string>): void => {
      if (node.record) node.record = map.get(node.record) || node.record;
      else if (node.array) node.array.forEach(n => remap(n, map));
      else if (node.object) node.object.forEach(([, v]) => remap(v, map));
    };
    for (const pack of [prior, packed]) {
      const map = pack === prior ? recordKeys : afterRecordKeys || recordKeys;
      const tree: ManifestNode = JSON.parse(pack.manifest);
      remap(tree, map);
      pack.manifest = JSON.stringify(tree);
      for (const row of pack.records) {
        row.key = map.get(row.key) || row.key;
        const path: string[] = JSON.parse(row.key);
        row.bucket = JSON.stringify(path.slice(0, -1));
        row.identity = path.at(-1)!;
      }
      if (pack.removed) pack.removed = pack.removed.map(k => recordKeys.get(k) || k);
    }
  }
  if (recordKeys && afterRecordKeys !== recordKeys) {
    const entries = (node: ManifestNode): string[] =>
      node.record
        ? [node.record]
        : node.array
          ? node.array.flatMap(entries)
          : node.object
            ? node.object.flatMap(([, v]) => entries(v))
            : [];
    const next = new Set<string>(entries(JSON.parse(packed.manifest)));
    packed.removed = entries(JSON.parse(prior.manifest)).filter(k => !next.has(k));
  }
  packed.manifest = JSON.stringify(
    merge(JSON.parse(store.persistedManifest), JSON.parse(prior.manifest), JSON.parse(packed.manifest))
  );
  // A sparse context cannot itself enforce collection-wide count/size limits.
  const tree: ManifestNode = JSON.parse(packed.manifest),
    roots = new Map<string, ManifestNode>(tree.object);
  for (const [key, max] of [
    ['cars', 10000],
    ['parts', 50000],
    ['supplies', 10000]
  ] as const)
    if (roots.get(key)!.array!.length > max) throw Error('Database limit exceeded.');
  for (const [key, max] of [
    ['assemblies', 10000],
    ['jobs', 10000],
    ['buildDrafts', 100]
  ] as const)
    if (roots.get(key)!.array!.length > max) throw Error('Too many ' + key + ' records.');
  const planning = new Map<string, ManifestNode>(roots.get('planning')!.object);
  for (const [key, max] of [
    ['shopping', 10000],
    ['shoppingLists', 20000],
    ['shoppingChecklistSources', 20000]
  ] as const)
    if ((planning.get(key)?.array?.length || 0) > max) throw Error('Too many ' + key + ' records.');
  if (planning.get('jobs')!.array!.length > 10000) throw Error('Too many jobs records.');
  if (planning.get('focus')!.array!.length > 50000) throw Error('Too many focus records.');
  const seed = Object.fromEntries(
    (['schema', 'id', 'revision', 'catalogueRevision'] as const).map(k => [JSON.stringify([k]), after[k]])
  );
  const state = deferred.create(
    store.file!,
    packed.manifest,
    { ...store.deferredState!.token, revision: after.revision },
    seed
  )!;
  return {
    data: state.data,
    result,
    scope: { kind: 'scoped', packed, state, before, after, recordKeys, afterRecordKeys } as ScopedWriteScope
  };
}
function compact(store: Store, action: MutateAction, p: any) { // any: untrusted IPC payload
  if (action !== 'car.save' || !p?.id) return p;
  const car = store.deferredState!.read(r => r.record(JSON.stringify(['cars', 'id:' + p.id]), { assetHandle: true }));
  return (require('./club-model.cjs') as import('./club-model.cjs').ClubModelApi).compactPayload(
    { cars: [car] } as Pick<Collection, 'cars' | 'parts'>, // parts is read only for part.save
    action,
    p
  );
}
function command(store: Store, action: MutateAction, p: any): Prepared { // any: untrusted IPC payload
  if ((require('./review-query.cjs') as import('./review-query.cjs').ReviewQueryApi).supports(action))
    return (require('./review-query.cjs') as import('./review-query.cjs').ReviewQueryApi).prepare(store, action, p);
  if ((require('./physical-write.cjs') as import('./physical-write.cjs').PhysicalWriteApi).supports(action, p))
    return (require('./physical-write.cjs') as import('./physical-write.cjs').PhysicalWriteApi).prepare(store, action, p);
  if ((require('./car-detail-write.cjs') as import('./car-detail-write.cjs').CarDetailWriteApi).supports(action))
    return (require('./car-detail-write.cjs') as import('./car-detail-write.cjs').CarDetailWriteApi).prepare(
      store,
      action,
      p
    );
  if (action === 'catalogue.picture')
    return (require('./catalogue-picture-apply.cjs') as import('./catalogue-picture-apply.cjs').CataloguePictureApplyApi).prepare(
      store,
      p
    );
  if (action === 'assembly.photo')
    return (require('./assembly-photo.cjs') as import('./assembly-photo.cjs').AssemblyPhotoApi).prepare(store, p);
  if ((require('./routine-write.cjs') as import('./routine-write.cjs').RoutineWriteApi).supports(action))
    return (require('./routine-write.cjs') as import('./routine-write.cjs').RoutineWriteApi).prepare(store, action, p);
  if ((require('./shopping-write.cjs') as import('./shopping-write.cjs').ShoppingWriteApi).supports(action, p))
    return (require('./shopping-write.cjs') as import('./shopping-write.cjs').ShoppingWriteApi).prepare(store, action, p);
  p = compact(store, action, p);
  const s = context(store, action, p),
    before = s.data;
  const result = s.mutate(action, p, { snapshot: false }).result;
  return prepare(store, before, s.data, result);
}
function clubChange(
  store: Store,
  _proposalId: string,
  fn: (club: NonNullable<Collection['club']>) => unknown,
  baseScope: PersistScope | null | undefined
): Prepared<undefined> {
  const before = baseScope?.kind === 'scoped' ? baseScope.before : context(store, '@club').data;
  const base = baseScope?.kind === 'scoped' ? baseScope.after : before;
  const actual = store.data.club;
  const left = { ...before, club: actual },
    right = { ...base, club: cloneJSON(actual), revision: store.data.revision + 1 };
  fn(right.club!);
  (require('./club-model.cjs') as import('./club-model.cjs').ClubModelApi).validate(right);
  return prepare(
    store,
    left,
    right,
    undefined,
    (baseScope as ScopedWriteScope | null | undefined)?.recordKeys,
    (baseScope as ScopedWriteScope | null | undefined)?.afterRecordKeys
  );
}
function receiveTiming(store: Store, input: any, options: { guarded?: boolean }) { // any: wire data (Timing's request body)
  store.assertIdle();
  try {
    const s = context(store, '@timing', input),
      before = s.data,
      result = (require('./timing-integration.cjs') as import('./timing-integration.cjs').TimingIntegrationApi).receive(
        s,
        input,
        options
      );
    const prepared = prepare(store, before, s.data, result);
    return (require('./transaction.cjs') as import('./transaction.cjs').Transaction).run(store, () => prepared, {
      scoped: true
    });
  } catch (error) {
    if ((error as ApiError).apiCode) throw error;
    const limit = (error as ApiError & { code?: string }).code === 'COLLECTION_LIMIT',
      e: ApiError = Error(
        limit
          ? 'Database metadata exceeds its working limit. Archive unneeded records before retrying.'
          : 'Paddock could not save this session. Retry after checking host storage.'
      );
    e.apiCode = limit ? 'CAPACITY_EXCEEDED' : 'STORAGE_FAILED';
    e.httpStatus = limit ? 507 : 500;
    throw e;
  }
}
const api = { context, prepare, command, compact, clubChange, receiveTiming };
module.exports = api;
export type ScopedWriteApi = typeof api;
export type { Workspace };
