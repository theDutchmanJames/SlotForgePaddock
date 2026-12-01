'use strict';
import type { Job } from '../types/domain.js';
import type { PlanningDb, ShoppingLine, ShoppingList } from './planning.cjs';
const purchasing: import('./purchasing.cjs').PurchasingApi = require('./purchasing.cjs');
// Compact descriptors only: page filters never materialise catalogue photographs.
function project(db: PlanningDb, filters: ShoppingFilters = {}, reader: Reader | null = null) {
  const state: import('./purchasing.cjs').PurchasingState = {
    purchasingVersion: db.planning.purchasingVersion,
    shopping: db.planning.shopping.map((s: ShoppingLine) => ({ ...s })),
    shoppingLists: db.planning.shoppingLists?.map((l: ShoppingList) => ({ ...l }))
  };
  if (db.planning.shoppingLists === undefined) delete state.shoppingLists;
  purchasing.upgrade({
    get jobs() {
      return db.jobs;
    },
    get cars() {
      return db.cars;
    },
    planning: state
  });
  const stock = (bucket: 'cars' | 'parts' | 'supplies', ids: readonly unknown[]): Descriptor[] => (reader ? descriptors(reader, bucket, ids) : db[bucket]);
  // A job's list (a rebuild's, for instance) is always named "Car · Job" and cannot be renamed by hand,
  // so the name is taken from the car and job as they are now: renaming either shows at once.
  const jobLists = (state.shoppingLists || []).filter((l: ShoppingList) => l.source?.kind === 'job' && l.source.id);
  if (jobLists.length) {
    const ids = jobLists.map((l: ShoppingList) => l.source.id),
      jobs = new Map<string, Descriptor>(
        (reader ? descriptors(reader, 'jobs', ids, ['name', 'carId']) : db.jobs.filter((j: Job) => ids.includes(j.id))).map(
          (j: Descriptor) => [j.id, j]
        )
      ),
      cars = new Map<string, Descriptor>(stock('cars', [...jobs.values()].map(j => j.carId).filter(Boolean)).map((c: Descriptor) => [c.id, c]));
    for (const list of jobLists) {
      const job = jobs.get(list.source.id!);
      if (job) list.name = [cars.get(job.carId!)?.name, job.name].filter(Boolean).join(' · ').slice(0, 200) || list.name;
    }
  }
  const parts = new Map<string, Descriptor>(
      stock('parts', state.shopping.map((l: ShoppingLine) => l.partId).filter(Boolean)).map((p: Descriptor) => [p.id, p])
    ),
    supplies = new Map<string, Descriptor>(
      stock(
        'supplies',
        state.shopping.filter((l: ShoppingLine) => l.purchase?.item.kind === 'supply').map((l: ShoppingLine) => l.purchase!.item.id)
      ).map((p: Descriptor) => [p.id, p])
    );
  const C: import('./shopping-checklist.cjs').ShoppingChecklistApi = require('./shopping-checklist.cjs');
  const rows = state.shopping
    .filter((l: ShoppingLine) => !C.deleted(l))
    .map((line: ShoppingLine) => {
      const item = line.purchase!.item,
        stock = item.kind === 'part' ? parts.get(item.id!) : item.kind === 'supply' ? supplies.get(item.id!) : item;
      return {
        line,
        name: stock?.name || 'Unavailable item',
        maker: stock?.maker || '',
        reference: stock?.reference || '',
        source: line.jobId ? 'job' : line.buildId ? 'build' : 'general',
        ...purchasing.counts(line)
      };
    });
  type Row = (typeof rows)[number];
  const unique = (values: string[]) =>
    [...new Map<string, string>(values.filter(Boolean).map((v: string) => [v.toLowerCase(), v])).values()].sort((a, b) =>
      a.localeCompare(b)
    );
  const makers = unique(rows.map((r: Row) => r.maker)),
    suppliers = unique(rows.map((r: Row) => r.line.supplier));
  const base = rows.filter(
    (r: Row) =>
      (!filters.listId || r.line.purchase!.listId === filters.listId) &&
      (!filters.maker || r.maker.toLowerCase() === filters.maker.toLowerCase()) &&
      (!filters.supplier || r.line.supplier.toLowerCase() === filters.supplier.toLowerCase()) &&
      (!filters.source || r.source === filters.source) &&
      [r.name, r.maker, r.reference, r.line.notes, r.line.supplier, r.line.buildName]
        .join(' ')
        .toLowerCase()
        .includes((filters.query || '').toLowerCase())
  );
  const matches = (r: Row, status: string) =>
    status === 'all'
      ? true
      : status === 'done'
        ? C.done(r.line)
        : status === 'open'
          ? !C.done(r.line)
          : status === 'received'
            ? r.received === r.line.quantity
            : status === 'ordered'
              ? r.ordered > 0
              : status === 'toBuy'
                ? r.toBuy > 0
                : r.line.received < r.line.quantity;
  const counts = Object.fromEntries(
    ['outstanding', 'toBuy', 'ordered', 'received'].map(s => [s, base.filter((r: Row) => matches(r, s)).length])
  );
  let visible = base.filter((r: Row) => matches(r, filters.status || 'outstanding')).map((r: Row) => r.line);
  if (filters.groupBySupplier)
    visible.sort(
      (a: ShoppingLine, b: ShoppingLine) => a.supplier.toLowerCase().localeCompare(b.supplier.toLowerCase()) || a.id.localeCompare(b.id)
    );
  if (filters.status === 'all') {
    const order = new Map<string, number>(state.shopping.map((l: ShoppingLine, i: number) => [l.id, i]));
    visible.sort(
      (a: ShoppingLine, b: ShoppingLine) =>
        Number(C.done(a)) - Number(C.done(b)) ||
        String(b.created).localeCompare(String(a.created)) ||
        order.get(b.id)! - order.get(a.id)!
    );
  }
  const listCounts = Object.fromEntries(
    ['', ...state.shoppingLists!.map((l: ShoppingList) => l.id)].map(id => [
      id,
      rows.filter((r: Row) => (!id || r.line.purchase!.listId === id) && !C.done(r.line)).length
    ])
  );
  return {
    totals: (require('./purchase-orders.cjs') as import('./purchase-orders.cjs').PurchaseOrdersApi).totals(visible),
    allLines: state.shopping,
    lines: visible,
    lists: state.shoppingLists,
    makers,
    suppliers,
    counts,
    listCounts
  };
}
// Read only searchable text and classification. Pictures and detailed product
// metadata are loaded only for the displayed matches, through Reader.one().
function descriptors(
  reader: Reader,
  bucket: string,
  ids: readonly unknown[] | null = null,
  fields = ['name', 'maker', 'reference', 'category', 'partType', 'archived']
): Descriptor[] {
  if (ids && !ids.length) return [];
  const paths = fields.map(k => JSON.stringify([k]));
  return (reader.db
    .prepare(
      `SELECT r.identity,json_group_object(json_extract(f.path,'$[0]'),json(f.json)) fields FROM records r JOIN record_fields f ON f.record=r.key WHERE r.bucket=? AND f.path IN (SELECT value FROM json_each(?)) ${ids ? 'AND r.key IN (SELECT value FROM json_each(?))' : ''} GROUP BY r.key`
    )
    .all(
      JSON.stringify([bucket]),
      JSON.stringify(paths),
      ...(ids ? [JSON.stringify([...new Set<unknown>(ids)].map(id => JSON.stringify([bucket, 'id:' + id])))] : [])
    ) as { identity: string; fields: string }[])
    .map((row: { identity: string; fields: string }) => ({ id: row.identity.slice(3), ...JSON.parse(row.fields) }));
}
const api = { project, descriptors };
module.exports = api;
export type ShoppingQueryApi = typeof api;
type Reader = InstanceType<import('./sqlite-query.cjs').SqliteQueryApi['Reader']>;
/** The Shopping page's filters (checked in src/view-context.cjs). */
export type ShoppingFilters = {
  query?: string;
  listId?: string;
  maker?: string;
  supplier?: string;
  source?: string;
  status?: string;
  groupBySupplier?: boolean;
};
/** A record's searchable descriptor fields, read without its pictures. */
export type Descriptor = {
  id: string;
  name?: string;
  maker?: string;
  reference?: string;
  category?: string;
  partType?: string;
  archived?: boolean;
  carId?: string;
};
