'use strict';
// Read-only dependency selection for car details, media and manual test writes.
// Run the existing domain commands/validators on this workspace, then merge its
// changed records through the normal revision-checked SQLite transaction.
const supports = (a: string) =>
  [
    'car.save',
    'planning.focus',
    'document.add',
    'document.remove',
    'guide.add',
    'guide.edit',
    'guide.remove',
    'test.add'
  ].includes(a);
function context(store: Store, action: MutateAction | '@choice', p: any) { // any: untrusted IPC payload
  const { Store, validateDatabase }: import('./store.cjs').StoreApi = require('./store.cjs'),
    s = new Store(),
    data = s.data,
    source = store.data,
    recordKeys = new Map<string, string>();
  for (const key of [
    'schema',
    'id',
    'revision',
    'catalogueRevision',
    'settings',
    'choices',
    'choiceAliases',
    'views',
    'customFields'
  ] as const)
    (data as Record<keyof Collection, unknown>)[key] = source[key];
  store.deferredState!.read((r: Reader) => {
    const maps = new Map<RecordBucket, Map<unknown, StoredRecord>>(),
      add = (bucket: RecordBucket, id: unknown): StoredRecord | null => {
        if (!id) return null;
        let map = maps.get(bucket);
        if (!map) maps.set(bucket, (map = new Map<unknown, StoredRecord>()));
        if (map.has(id)) return map.get(id)!;
        const value = r.record(JSON.stringify([bucket, 'id:' + id]), { assetHandle: true }) as StoredRecord | null;
        if (!value) throw Error('Missing ' + bucket + ' record.');
        map.set(id, value);
        (data[bucket] as StoredRecord[]).push(value);
        return value;
      };
    // Relationships come from authoritative scalar fields, not UI search text.
    // IDs/booleans/null fit the existing small-value lookup index; state its
    // partial predicate so SQLite need not probe every record in the bucket.
    const related = (bucket: RecordBucket, field: string, value: unknown, status: string | null = null) =>
      (r.db
        .prepare(
          `SELECT r.key FROM records r JOIN record_fields f ON f.record=r.key WHERE r.bucket=? AND f.path=? AND f.json=? AND length(f.json)<=512 ${status ? 'AND EXISTS(SELECT 1 FROM record_fields state WHERE state.record=r.key AND state.path=? AND state.json=?)' : ''}`
        )
        .all(
          JSON.stringify([bucket]),
          JSON.stringify([field]),
          JSON.stringify(value),
          ...(status ? [JSON.stringify(['status']), JSON.stringify(status)] : [])
        ) as { key: string }[])
        .map(row => add(bucket, JSON.parse(row.key)[1].slice(3)));
    const installed = (field: string, value: unknown, fields: string[] | null = null) =>
      (r.db
        .prepare(
          `SELECT r.key FROM records r JOIN record_fields f ON f.record=r.key JOIN record_fields removed ON removed.record=r.key AND removed.path='["removed"]' AND removed.json IN ('null','""') WHERE r.bucket='["installations"]' AND f.path=? AND f.json=? AND length(f.json)<=512 ${fields ? "AND EXISTS(SELECT 1 FROM record_fields slot WHERE slot.record=r.key AND slot.path='[\"field\"]' AND json_extract(slot.json,'$') IN(SELECT value FROM json_each(?)))" : ''}`
        )
        .all(JSON.stringify([field]), JSON.stringify(value), ...(fields ? [JSON.stringify(fields)] : [])) as { key: string }[])
        .map(row => add('installations', JSON.parse(row.key)[1].slice(3)));
    let carId = action === 'car.save' ? p.id : p.carId;
    if (['document.remove', 'guide.edit', 'guide.remove'].includes(action)) {
      const d = add('documents', p.id);
      if (d) carId = d.carId;
    }
    if (carId) add('cars', carId);
    if (action === '@choice')
      for (const id of p.ids) {
        add('cars', id);
        installed('carId', id, [p.field]);
      }
    if (action === 'guide.edit' && p.carId) add('cars', p.carId);
    if (action === 'car.save' && p.id && p.data?.technical) installed('carId', p.id, Object.keys(p.data.technical));
    if (action === 'test.add') {
      if (p.setupId) add('setups', p.setupId);
      else {
        installed('carId', p.carId);
        related('jobs', 'carId', p.carId, 'active');
      }
    }
    // Snapshots may reference old parts or assemblies that have since moved.
    // Include those dependencies without loading unrelated stock or car history.
    for (const job of data.jobs) {
      if (job.setupId) add('setups', job.setupId);
      for (const snap of [job.baseline, job.target, job.actual, ...job.log.map((e: JobLogEntry) => e.actual)].filter(Boolean) as Snapshot[])
        for (const i of snap.installations) add('parts', i.partId);
    }
    for (const setup of data.setups) {
      add('cars', setup.carId);
      for (const i of setup.installations) {
        add('parts', i.partId);
        if (i.assemblyId) add('assemblies', i.assemblyId);
      }
    }
    let i = 0,
      a = 0;
    while (i < data.installations.length || a < data.assemblies.length) {
      while (i < data.installations.length) {
        const row = data.installations[i++];
        add('cars', row.carId);
        add('parts', row.partId);
        if (row.assemblyId) add('assemblies', row.assemblyId);
      }
      while (a < data.assemblies.length) {
        const assembly = data.assemblies[a++];
        if (assembly.carId) add('cars', assembly.carId);
        for (const c of [...assembly.components, ...(assembly.history || []).flatMap((h: AssemblyChange) => [...h.before, ...h.after])])
          add('parts', c.partId);
        if (!assembly.dismantled && assembly.carId) installed('assemblyId', assembly.id);
      }
    }
    if (
      action === 'planning.focus' ||
      (action === 'car.save' &&
        p.id &&
        (Object.hasOwn(p.data || {}, 'picture') || Object.hasOwn(p.data || {}, 'photos')))
    ) {
      const rows = r.db
        .prepare(
          `SELECT r.key FROM records r JOIN record_fields f ON f.record=r.key WHERE r.bucket='["planning","focus"]' AND f.path='["carId"]' AND f.json=? AND length(f.json)<=512 ORDER BY CAST(substr(r.identity,7) AS INTEGER)`
        )
        .all(JSON.stringify(carId)) as { key: string }[];
      data.planning.focus = rows.map((row, index) => {
        recordKeys.set(JSON.stringify(['planning', 'focus', 'index:' + index]), row.key);
        return r.record(row.key, { assetHandle: true });
      });
      // Positional records can have gaps after a previous sparse deletion.
      const next = (r.db
        .prepare(
          `SELECT coalesce(max(CAST(substr(identity,7) AS INTEGER)),-1)+1 n FROM records WHERE bucket='["planning","focus"]'`
        )
        .get() as { n: number }).n;
      recordKeys.set(
        JSON.stringify(['planning', 'focus', 'index:' + rows.length]),
        JSON.stringify(['planning', 'focus', 'index:' + next])
      );
    }
  });
  s.data = validateDatabase(data);
  return { store: s, recordKeys };
}
function documentLimits(store: Store, before: Collection, after: Collection) {
  store.deferredState!.read((r: Reader) => {
    const count = (field: string, value: unknown) =>
      (r.db
        .prepare(
          `SELECT count(*) n FROM records r JOIN record_fields f ON f.record=r.key WHERE r.bucket='["documents"]' AND f.path=? AND f.json=? AND length(f.json)<=512`
        )
        .get(JSON.stringify([field]), JSON.stringify(value)) as { n: number }).n;
    if (
      count('guide', true) +
        after.documents.filter(d => d.guide).length -
        before.documents.filter(d => d.guide).length >
      5000
    )
      throw Error('Maximum 5,000 guides per collection.');
    for (const id of new Set<string | null>(after.documents.map(d => d.carId))) {
      const total =
        count('carId', id) +
        after.documents.filter(d => d.carId === id).length -
        before.documents.filter(d => d.carId === id).length;
      if (total > (id === null ? 5000 : 100))
        throw Error(id === null ? 'Maximum 5,000 general guides.' : 'Maximum 100 documents per car.');
    }
  });
}
function prepare(store: Store, action: MutateAction, p: any) { // any: untrusted IPC payload
  const scoped: import('./scoped-write.cjs').ScopedWriteApi = require('./scoped-write.cjs');
  p = scoped.compact(store, action, p);
  const { store: s, recordKeys } = context(store, action, p),
    before = s.data,
    result = s.mutate(action, p, { snapshot: false }).result;
  if (action.startsWith('guide.') || action.startsWith('document.')) documentLimits(store, before, s.data);
  return scoped.prepare(store, before, s.data, result, recordKeys.size ? recordKeys : null);
}
const api = { supports, context, prepare };
module.exports = api;
export type CarDetailWriteApi = typeof api;
type Store = import('../types/any-src-core.js').Store;
type Collection = import('../types/domain.js').Collection;
type MutateAction = import('../types/mutate.js').MutateAction;
type Reader = InstanceType<import('./sqlite-query.cjs').SqliteQueryApi['Reader']>;
/** A record as read from one of the collection's buckets (car, part, job, installation and so on). */
/** The buckets these writes load records from. */
type RecordBucket = 'cars' | 'parts' | 'setups' | 'jobs' | 'installations' | 'assemblies' | 'documents';
type StoredRecord = { id: string; carId?: string; [key: string]: unknown };
/** A configuration snapshot kept on a job (baseline, target, actual and each log entry). */
type Snapshot = { installations: { partId: string }[] };
type JobLogEntry = { actual?: Snapshot };
/** One edit in an assembly's history: its components before and after. */
type AssemblyChange = { before: { partId: string }[]; after: { partId: string }[] };
