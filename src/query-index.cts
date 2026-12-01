'use strict';
// Rebuildable search metadata. This is never an authority for mutations or
// exported fields, and updates share the authoritative record's transaction.
import type { DatabaseSync } from 'node:sqlite';
const fields: import('./sqlite-records.cjs').SqliteRecords = require('./sqlite-records.cjs');
/** The fields of a stored record (of every kind) that the search metadata reads; each is checked or converted before use. */
interface IndexedFields {
  name?: unknown;
  number?: unknown;
  maker?: unknown;
  model?: unknown;
  reference?: unknown;
  location?: unknown;
  category?: unknown;
  partType?: unknown;
  compatibility?: unknown;
  tags?: unknown[];
  technical?: Record<string, unknown>;
  field?: unknown;
  partId?: unknown;
  dismantled?: unknown;
  /** An assembly's parts. */
  components?: { partId: string; quantity: number }[];
  quantity?: unknown;
  removed?: unknown;
  status?: unknown;
  /** A submission's package and decisions by car id. */
  package?: { cars?: { id: string }[] };
  outcomes?: Record<string, unknown>;
  carId?: unknown;
  updated?: unknown;
  date?: unknown;
  receivedAt?: unknown;
  created?: unknown;
  archived?: unknown;
  usage?: unknown;
  type?: unknown;
  task?: unknown;
  title?: unknown;
  performedDate?: unknown;
  nextDue?: unknown;
}
/** value: a stored record of whichever bucket (a car, part, event, Timing session and so on). */
function update(db: DatabaseSync, key: string, bucket: string, value: unknown) {
  (require('./query-timing.cjs') as import('./query-timing.cjs').QueryTimingApi).update(
    db,
    key,
    bucket,
    value as import('./query-timing.cjs').TimingSessionRecord
  );
  const v = (value && typeof value === 'object' ? value : {}) as IndexedFields,
    name = String(v.name || ''),
    maker = String(v.maker || '');
  const search = [
    v.name,
    v.number,
    v.maker,
    v.model,
    v.reference,
    v.location,
    v.category,
    v.partType,
    v.compatibility,
    ...(v.tags || []),
    ...Object.values(v.technical || {})
  ]
    .filter(x => typeof x === 'string')
    .join(' ')
    .toLowerCase();
  const aux = {
    field: v.field || '',
    category: v.category || '',
    partType: v.partType || '',
    partId: v.partId || '',
    dismantled: !!v.dismantled,
    components: Array.isArray(v.components) && !v.dismantled && !v.carId ? v.components : [],
    quantity: Number(v.quantity) || 0,
    removed: !!v.removed,
    reserved:
      Array.isArray(v.components) && !v.dismantled && !v.carId ? v.components.reduce((n, c) => n + c.quantity, 0) : 0,
    incoming: v.status === 'pending' && v.package?.cars ? v.package.cars.filter(c => !v.outcomes![c.id]).length : 0
  };
  db.prepare(
    `INSERT INTO query_records(key,bucket,car_id,name,maker,updated,date,archived,status,usage,search,type,task,rank,due,aux) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET bucket=excluded.bucket,car_id=excluded.car_id,name=excluded.name,maker=excluded.maker,updated=excluded.updated,date=excluded.date,archived=excluded.archived,status=excluded.status,usage=excluded.usage,search=excluded.search,type=excluded.type,task=excluded.task,rank=excluded.rank,due=excluded.due,aux=excluded.aux`
  ).run(
    key,
    bucket,
    typeof v.carId === 'string' ? v.carId : null,
    name.toLowerCase(),
    maker.toLowerCase(),
    String(v.updated || ''),
    String(v.date || v.receivedAt || v.created || ''),
    v.archived ? 1 : 0,
    String(v.status || ''),
    JSON.stringify(v.usage || []),
    search,
    String(v.type || ''),
    String(v.task || v.title || '')
      .trim()
      .toLowerCase(),
    String(v.performedDate || String(v.date || '').slice(0, 10)) + '|' + String(v.date || ''),
    String(v.nextDue || ''),
    JSON.stringify(aux)
  );
}
function identity(db: DatabaseSync) {
  return JSON.stringify(
    ['identity', 'change_epoch', 'change_sequence'].map(
      key => db.prepare('SELECT value FROM state WHERE key=?').get(key)?.value ?? null
    )
  );
}
function stamp(db: DatabaseSync) {
  db.prepare(
    "INSERT INTO state(key,value) VALUES('query_index_identity',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value"
  ).run(identity(db));
}
function structure(db: DatabaseSync) {
  const objects = new Map(
    db
      .prepare("SELECT name,type FROM sqlite_master WHERE name LIKE 'query_%'")
      .all()
      .map(row => [row.name, row.type])
  );
  const has = (type: string, names: string[]) => names.every(name => objects.get(name) === type);
  return {
    records: has('table', ['query_records', 'query_sessions', 'query_laps', 'query_car_results']),
    totals:
      has('table', ['query_totals']) &&
      has('trigger', ['query_totals_insert', 'query_totals_update', 'query_totals_delete']),
    performance:
      has('table', ['query_performance', 'query_performance_dirty']) &&
      has('trigger', ['query_performance_insert', 'query_performance_update', 'query_performance_delete']),
    // (Timing 2.4.0, speed) the values of each lap, see query-lap-values.cjs
    laps: has('table', ['query_lap_values']) && has('trigger', (require('./query-lap-values.cjs') as import('./query-lap-values.cjs').QueryLapValues).TRIGGERS)
  };
}
function objectsReady(db: DatabaseSync) {
  return Object.values(structure(db)).every(Boolean);
}
function ensure(db: DatabaseSync) {
  // These maintenance queries run on every commit. In particular, bytes is
  // stored after the potentially large log JSON; a covering index avoids
  // traversing its overflow pages just to enforce the replay budget.
  db.exec(
    'CREATE INDEX IF NOT EXISTS field_versions_revision ON field_versions(revision); CREATE INDEX IF NOT EXISTS change_log_sizes ON change_log(sequence,bytes);'
  );
  const version = db.prepare("SELECT value FROM state WHERE key='query_index_version'").get()?.value as string | undefined,
    current = db.prepare("SELECT value FROM state WHERE key='query_index_identity'").get()?.value === identity(db);
  const ready = structure(db);
  if (current && ready.records) {
    if (version === '8' && ready.totals && ready.performance && ready.laps) {
      (require('./query-indexes.cjs') as import('./query-indexes.cjs').QueryIndexes).ensure(db);
      return;
    }
    // Versions 6 and 7 have the same record/lap projections. Build totals from
    // their small metadata rows without decoding any cars or measured laps.
    if ((['6', '7', '8'] as (string | undefined)[]).includes(version)) {
      // Missing maintenance triggers can have left their summaries stale. Rebuild
      // the affected family, but preserve the independent healthy family.
      if (version === '6' || !ready.totals) (require('./query-totals.cjs') as import('./query-totals.cjs').QueryTotals).rebuild(db);
      if (version !== '8' || !ready.performance)
        (require('./query-performance.cjs') as import('./query-performance.cjs').QueryPerformance).rebuild(db);
      if (!ready.laps) (require('./query-lap-values.cjs') as import('./query-lap-values.cjs').QueryLapValues).rebuild(db);
      (require('./query-indexes.cjs') as import('./query-indexes.cjs').QueryIndexes).ensure(db);
      if (version !== '8') db.prepare("UPDATE state SET value='8' WHERE key='query_index_version'").run();
      return;
    }
  }
  (require('./query-timing.cjs') as import('./query-timing.cjs').QueryTimingApi).schema(db);
  (require('./query-performance.cjs') as import('./query-performance.cjs').QueryPerformance).schema(db);
  (require('./query-lap-values.cjs') as import('./query-lap-values.cjs').QueryLapValues).schema(db);
  db.exec(
    'DELETE FROM query_laps; DELETE FROM query_car_results; DELETE FROM query_sessions; DELETE FROM query_performance;'
  );
  db.exec(`DROP TABLE IF EXISTS query_records;
 CREATE TABLE query_records(key TEXT PRIMARY KEY REFERENCES records(key) ON DELETE CASCADE,bucket TEXT NOT NULL,car_id TEXT,name TEXT NOT NULL,maker TEXT NOT NULL,updated TEXT NOT NULL,date TEXT NOT NULL,archived INTEGER NOT NULL,status TEXT NOT NULL,usage TEXT NOT NULL,search TEXT NOT NULL,type TEXT NOT NULL,task TEXT NOT NULL,rank TEXT NOT NULL,due TEXT NOT NULL,aux TEXT NOT NULL) STRICT;
 CREATE INDEX query_names ON query_records(bucket,archived,name,key);
 CREATE INDEX query_makers ON query_records(bucket,archived,maker,key);
 CREATE INDEX query_updated ON query_records(bucket,archived,updated,key);
 CREATE INDEX query_car ON query_records(bucket,car_id,date,key);
 CREATE INDEX query_status ON query_records(bucket,status,key);
 CREATE INDEX query_reminders ON query_records(bucket,type,car_id,task,rank);`);
  (require('./query-totals.cjs') as import('./query-totals.cjs').QueryTotals).schema(db);
  const get = db.prepare('SELECT path,json FROM record_fields WHERE record=?');
  for (const row of db.prepare('SELECT key,bucket,json FROM records').iterate()) {
    const envelope = fields.decode(
      row.json as string,
      get.all(row.key).map((f): [string, string] => [f.path as string, f.json as string])
    );
    update(db, row.key as string, row.bucket as string, envelope.value);
  }
  (require('./query-performance.cjs') as import('./query-performance.cjs').QueryPerformance).flush(db);
  (require('./query-indexes.cjs') as import('./query-indexes.cjs').QueryIndexes).ensure(db);
  db.prepare(
    "INSERT INTO state(key,value) VALUES('query_index_version','8') ON CONFLICT(key) DO UPDATE SET value='8'"
  ).run();
  stamp(db);
}
const api = { ensure, update, stamp, identity, objectsReady, structure };
module.exports = api;
export type QueryIndexApi = typeof api;
