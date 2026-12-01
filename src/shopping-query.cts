'use strict';
const purchasing = require('./purchasing.cjs');
// Compact descriptors only: page filters never materialise catalogue photographs.
function project(db: any, filters: Record<string, any> = {}, reader: any = null) {
  const state = {
    purchasingVersion: db.planning.purchasingVersion,
    shopping: db.planning.shopping.map((s: any) => ({ ...s })),
    shoppingLists: db.planning.shoppingLists?.map((l: any) => ({ ...l }))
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
  const stock = (bucket: any, ids: any) => (reader ? descriptors(reader, bucket, ids) : db[bucket]);
  // A job's list (a rebuild's, for instance) is always named "Car · Job" and cannot be renamed by hand,
  // so the name is taken from the car and job as they are now: renaming either shows at once.
  const jobLists = (state.shoppingLists || []).filter((l: any) => l.source?.kind === 'job' && l.source.id);
  if (jobLists.length) {
    const ids = jobLists.map((l: any) => l.source.id),
      jobs = new Map<any, any>(
        (reader ? descriptors(reader, 'jobs', ids, ['name', 'carId']) : db.jobs.filter((j: any) => ids.includes(j.id))).map(
          (j: any) => [j.id, j]
        )
      ),
      cars = new Map<any, any>(stock('cars', [...jobs.values()].map(j => j.carId).filter(Boolean)).map((c: any) => [c.id, c]));
    for (const list of jobLists) {
      const job = jobs.get(list.source.id);
      if (job) list.name = [cars.get(job.carId)?.name, job.name].filter(Boolean).join(' · ').slice(0, 200) || list.name;
    }
  }
  const parts = new Map<any, any>(
      stock('parts', state.shopping.map((l: any) => l.partId).filter(Boolean)).map((p: any) => [p.id, p])
    ),
    supplies = new Map<any, any>(
      stock(
        'supplies',
        state.shopping.filter((l: any) => l.purchase?.item.kind === 'supply').map((l: any) => l.purchase.item.id)
      ).map((p: any) => [p.id, p])
    );
  const C = require('./shopping-checklist.cjs');
  const rows = state.shopping
    .filter((l: any) => !C.deleted(l))
    .map((line: any) => {
      const item = line.purchase.item,
        stock = item.kind === 'part' ? parts.get(item.id) : item.kind === 'supply' ? supplies.get(item.id) : item;
      return {
        line,
        name: stock?.name || 'Unavailable item',
        maker: stock?.maker || '',
        reference: stock?.reference || '',
        source: line.jobId ? 'job' : line.buildId ? 'build' : 'general',
        ...purchasing.counts(line)
      };
    });
  const unique = (values: any) =>
    [...new Map<any, any>(values.filter(Boolean).map((v: any) => [v.toLowerCase(), v])).values()].sort((a, b) =>
      a.localeCompare(b)
    );
  const makers = unique(rows.map((r: any) => r.maker)),
    suppliers = unique(rows.map((r: any) => r.line.supplier));
  const base = rows.filter(
    (r: any) =>
      (!filters.listId || r.line.purchase.listId === filters.listId) &&
      (!filters.maker || r.maker.toLowerCase() === filters.maker.toLowerCase()) &&
      (!filters.supplier || r.line.supplier.toLowerCase() === filters.supplier.toLowerCase()) &&
      (!filters.source || r.source === filters.source) &&
      [r.name, r.maker, r.reference, r.line.notes, r.line.supplier, r.line.buildName]
        .join(' ')
        .toLowerCase()
        .includes((filters.query || '').toLowerCase())
  );
  const matches = (r: any, status: any) =>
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
    ['outstanding', 'toBuy', 'ordered', 'received'].map(s => [s, base.filter((r: any) => matches(r, s)).length])
  );
  let visible = base.filter((r: any) => matches(r, filters.status || 'outstanding')).map((r: any) => r.line);
  if (filters.groupBySupplier)
    visible.sort(
      (a: any, b: any) => a.supplier.toLowerCase().localeCompare(b.supplier.toLowerCase()) || a.id.localeCompare(b.id)
    );
  if (filters.status === 'all') {
    const order = new Map<any, any>(state.shopping.map((l: any, i: any) => [l.id, i]));
    visible.sort(
      (a: any, b: any) =>
        Number(C.done(a)) - Number(C.done(b)) ||
        String(b.created).localeCompare(String(a.created)) ||
        order.get(b.id) - order.get(a.id)
    );
  }
  const listCounts = Object.fromEntries(
    ['', ...state.shoppingLists.map((l: any) => l.id)].map(id => [
      id,
      rows.filter((r: any) => (!id || r.line.purchase.listId === id) && !C.done(r.line)).length
    ])
  );
  return {
    totals: require('./purchase-orders.cjs').totals(visible),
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
  reader: any,
  bucket: any,
  ids: any = null,
  fields = ['name', 'maker', 'reference', 'category', 'partType', 'archived']
) {
  if (ids && !ids.length) return [];
  const paths = fields.map(k => JSON.stringify([k]));
  return reader.db
    .prepare(
      `SELECT r.identity,json_group_object(json_extract(f.path,'$[0]'),json(f.json)) fields FROM records r JOIN record_fields f ON f.record=r.key WHERE r.bucket=? AND f.path IN (SELECT value FROM json_each(?)) ${ids ? 'AND r.key IN (SELECT value FROM json_each(?))' : ''} GROUP BY r.key`
    )
    .all(
      JSON.stringify([bucket]),
      JSON.stringify(paths),
      ...(ids ? [JSON.stringify([...new Set<any>(ids)].map(id => JSON.stringify([bucket, 'id:' + id])))] : [])
    )
    .map((row: any) => ({ id: row.identity.slice(3), ...JSON.parse(row.fields) }));
}
const api = { project, descriptors };
module.exports = api;
export type ShoppingQueryApi = typeof api;
