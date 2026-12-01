'use strict';
import type { Assembly, Car, Job, Part, Supply } from '../types/domain.js';
import type { Store } from '../types/any-src-core.js';
import type { Planning, PlanningDb, PlanningRecords, PurchaseItem, ShoppingLine } from './planning.cjs';
// Share ledger/reference checks between checklist edits and scoped receipts.
// Stock additions have a separate workspace with their linked dependencies.
const planning: import('./planning.cjs').PlanningApi = require('./planning.cjs');
function supports(action: string, p: Record<string, unknown> = {}) {
  return (
    action === 'planning.list.save' ||
    (action === 'planning.shopping.edit' &&
      p.quantity === undefined &&
      p.checklistQuantity === undefined &&
      p.item === undefined) ||
    action === 'planning.receive' ||
    action === 'planning.shopping.add' ||
    [
      'planning.checklist.delete',
      'planning.checklist.restore',
      'planning.checklist.edit',
      'planning.checklist.done'
    ].includes(action)
  );
}
function context(store: Store, action: string, p: any) { // any: untrusted IPC payload
  const source = store.data,
    state = store.deferredState!,
    roots = new Map<string, { array: { record: string }[] }>(JSON.parse(state.manifest).object);
  const before: ShoppingScope = {
    schema: source.schema,
    id: source.id,
    revision: source.revision,
    catalogueRevision: source.catalogueRevision,
    planning: { shopping: source.planning.shopping }
  };
  for (const key of ['purchasingVersion', 'shoppingLists'] as const)
    if (source.planning[key] !== undefined) (before.planning as Record<string, unknown>)[key] = source.planning[key];
  const receiving = action === 'planning.receive' || (action === 'planning.checklist.done' && p.addStock);
  const receiptLine = before.planning.shopping.find(
    (l: ShoppingLine) => l.id === (action === 'planning.receive' ? p.shoppingId : p.id)
  );
  const receiptItem: PurchaseItem =
    receiptLine?.purchase?.item ||
    (receiptLine?.partId ? { kind: 'part', id: receiptLine.partId } : { kind: 'part', id: p.partId });
  const partIds = new Set<string>(),
    supplyIds = new Set<string>(),
    jobIds = new Set<string>();
  for (const line of before.planning.shopping) {
    if (line.partId) partIds.add(line.partId);
    if (line.purchase?.item.kind === 'supply') supplyIds.add(line.purchase.item.id!);
    if (line.jobId) jobIds.add(line.jobId);
  }
  if (action === 'planning.shopping.add') {
    const item = p.item || { kind: 'part', id: p.partId };
    (require('./purchasing.cjs') as import('./purchasing.cjs').PurchasingApi).validateItem(item);
    if (item.kind === 'part') partIds.add(item.id);
    if (item.kind === 'supply') supplyIds.add(item.id);
    if (p.jobId) jobIds.add(p.jobId);
  }
  if (receiving && receiptItem.id) {
    if (receiptItem.kind === 'part') partIds.add(receiptItem.id);
    if (receiptItem.kind === 'supply') supplyIds.add(receiptItem.id);
  }
  const dependencies: ShoppingDependencies = state.read((reader: Reader) => {
    // Unchanged ledger references need an existence check only. Read stock
    // quantities/tracking for the edited item, and job names for legacy upgrades.
    const records = (section: string, ids: Set<string>, full: Set<string | undefined> = ids) => {
      const existing = new Set<string>(roots.get(section)!.array.map((n: { record: string }) => n.record));
      return [...ids]
        .filter(id => existing.has(JSON.stringify([section, 'id:' + id])))
        .map(id =>
          full.has(id) ? reader.record(JSON.stringify([section, 'id:' + id]), { assetHandle: true }) : { id }
        );
    };
    const item = p.item || { kind: 'part', id: p.partId },
      line = before.planning.shopping.find((l: ShoppingLine) => l.id === p.id);
    const fullParts = new Set<string | undefined>(
      action === 'planning.shopping.add' && item.kind === 'part'
        ? [item.id]
        : action === 'planning.checklist.edit' && p.quantity !== undefined
          ? [line?.partId]
          : []
    );
    const fullSupplies = new Set<string | undefined>(action === 'planning.shopping.add' && item.kind === 'supply' ? [item.id] : []);
    if (receiving) {
      if (receiptItem.kind === 'part') fullParts.add(receiptItem.id);
      if (receiptItem.kind === 'supply') fullSupplies.add(receiptItem.id);
    }
    const fullJobs = new Set<string>(
      before.planning.shopping.filter((l: ShoppingLine) => !Object.hasOwn(l, 'purchase') && l.jobId).map((l: ShoppingLine) => l.jobId!)
    );
    if (action === 'planning.shopping.add' && p.jobId) fullJobs.add(p.jobId);
    const jobs = records('jobs', jobIds, fullJobs);
    return {
      parts: records('parts', partIds, fullParts),
      supplies: records('supplies', supplyIds, fullSupplies),
      jobs,
      cars: records('cars', new Set<string>(jobs.map(j => j.carId).filter(Boolean)))
    };
  });
  // Assembly-backed stock is not a purchaseable catalogue part.
  dependencies.assemblies = action === 'planning.shopping.add' ? source.assemblies : [];
  return { before, dependencies, receiptItem };
}
function prepare(store: Store, action: string, p: any) { // any: untrusted IPC payload
  if (action === 'planning.receive' || (action === 'planning.checklist.done' && p.addStock))
    return (require('./shopping-stock-write.cjs') as import('./shopping-stock-write.cjs').ShoppingStockWriteApi).prepare(store, action, p);
  const { before, dependencies } = context(store, action, p);
  const updated = (require('./record-draft.cjs') as import('./record-draft.cjs').RecordDraft).produce(before, (draft: ShoppingScope) =>
    planning.mutate({ ...dependencies, revision: draft.revision, planning: draft.planning } as PlanningDb, action, p)
  );
  planning.validate({ ...dependencies, planning: { ...updated.data.planning, jobs: [], shelves: [], focus: [] } } as PlanningRecords);
  const after = { ...updated.data, revision: before.revision + 1 };
  return (require('./scoped-write.cjs') as import('./scoped-write.cjs').ScopedWriteApi).prepare(store, before, after, updated.result);
}
const api = { supports, prepare, context };
module.exports = api;
export type ShoppingWriteApi = typeof api;
type Reader = InstanceType<import('./sqlite-query.cjs').SqliteQueryApi['Reader']>;
/** The planning fields a scoped shopping write reads and saves. */
export type ShoppingPlanning = Pick<Planning, 'shopping'> &
  Partial<Pick<Planning, 'purchasingVersion' | 'shoppingLists' | 'shoppingChecklistSources'>>;
/**
 * The records a scoped shopping write reads: full records where its action needs them, only the identity
 * (a car's `{ id }`) where existence is all that is checked.
 */
export type ShoppingDependencies = {
  parts: Part[];
  supplies: Supply[];
  jobs: Job[];
  cars: (Car | Pick<Car, 'id'>)[];
  assemblies?: Assembly[];
};
/** The collection subset a scoped shopping write starts from (stock receipts add parts and supplies). */
export type ShoppingScope = {
  schema: number;
  id: string;
  revision: number;
  catalogueRevision: number;
  planning: ShoppingPlanning;
  parts?: Part[];
  supplies?: Supply[];
};
