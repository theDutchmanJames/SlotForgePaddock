'use strict';
// Attach late-history Review decisions to the SAME transaction as the incoming
// evidence. Never modify the result payload, signature or delivery receipt.
import type {
  EvidenceRow,
  LibraryOrigin,
  LibraryReader,
  LibraryStore,
  MergeContributionRef,
  MergeDb,
  MergeInclusion,
  MergeMapping,
  MergeMeta,
  MergeSessionRecord
} from '../types/any-src-services.js';
const Q: import('./sqlite-query.cjs').SqliteQueryApi = require('./sqlite-query.cjs'),
  S: import('./scoped-write.cjs').ScopedWriteApi = require('./scoped-write.cjs'),
  M: import('./car-merge-model.cjs').CarMergeModelApi = require('./car-merge-model.cjs'),
  A: import('./car-merge-archive.cjs').CarMergeArchiveApi = require('./car-merge-archive.cjs');
const { cloneJSON: clone }: import('./json-data.cjs').JsonData = require('./json-data.cjs');
/** A prepared write (src/transaction.cjs): a full collection, or a scoped one with its packed records. */
type Prepared<R> = import('./transaction.cjs').Prepared<R>;
/** A record of an incoming history write: a Timing session, a library origin or a preserved original. */
type Incoming = MergeSessionRecord & LibraryOrigin & EvidenceRow & { payload?: { source: { id: string }; sessionId: string } };
function prepare<R>(store: LibraryStore, prepared: Prepared<R>): Prepared<R> {
  if (
    prepared.noop ||
    !store.file ||
    (['backup.restore', 'replica.sync'] as (string | undefined)[]).includes(prepared.scope?.kind)
  )
    return prepared;
  if (prepared.scope?.kind !== 'scoped') {
    // Full-model writes already own their history. Copy only mutable merge
    // metadata; unchanged frozen archives and lazy photographs remain shared.
    // The merge collections are not part of Collection; src/car-merge-model.cjs init() adds them (reads guard them).
    const data = prepared.data as MergeDb | undefined;
    if (!data?.mergeMappings?.length || data.id !== store.data.id) return prepared;
    const next = { ...data, mergeMeta: clone(data.mergeMeta), mergeInclusions: clone(data.mergeInclusions) };
    if (!M.reconcileHistory(next)) return prepared;
    return { ...prepared, data: next };
  }
  const scope = prepared.scope,
    changed: { path: string[]; value: Incoming }[] = [],
    buckets = new Map<string, Map<string, Incoming>>();
  for (const record of scope.packed.records) {
    const path: string[] = JSON.parse(record.key);
    if (
      (path[0] === 'timing' && path[1] === 'sessions') ||
      path[0] === 'libraryOrigins' ||
      path[0] === 'libraryExtras'
    ) {
      // Use the prepared objects: packed envelopes replace media/evidence chunks
      // with null + asset references, which must not change the evidence digest.
      const bucket = JSON.stringify(path.slice(0, -1));
      if (!buckets.has(bucket)) {
        const values = path
          .slice(0, -1)
          .reduce<unknown>((v, k) => (v as Record<string, unknown>)[k], scope.after) as Incoming[];
        buckets.set(
          bucket,
          new Map<string, Incoming>(
            values.map((v, i) => [
              typeof v?.id === 'string'
                ? 'id:' + v.id
                : path[0] === 'timing' && v?.payload
                  ? 'session:' + JSON.stringify([v.payload.source.id, v.payload.sessionId])
                  : 'index:' + i,
              v
            ])
          )
        );
      }
      const value = buckets.get(bucket)!.get(path.at(-1)!);
      if (!value) throw Error('Incoming history record is missing from its prepared transaction.');
      changed.push({ path, value });
    }
  }
  const sessions = changed.filter(r => r.path[0] === 'timing' && r.path[1] === 'sessions').map(r => r.value);
  const origins = changed.filter(r => r.path[0] === 'libraryOrigins' && r.value.entity === 'session').map(r => r.value);
  const extras = changed
    .filter(r => r.path[0] === 'libraryExtras' && r.value.namespace === 'timing.historyOriginals')
    .map(r => r.value);
  if (!sessions.length && !origins.length && !extras.length) return prepared;
  const context = Q.read(store, null, (r: LibraryReader) => {
    if (!r.merges.active) return null;
    const all = (bucket: string): MergeMapping[] =>
      (r.db
        .prepare('SELECT key FROM records WHERE bucket=?')
        .all(JSON.stringify([bucket])) as { key: string }[])
        .map((k: { key: string }) => r.record(k.key));
    const rawOrigins = new Map<string, LibraryOrigin>(origins.map(o => [o.id, o]));
    for (const extra of extras) {
      const keys = (r.db
        .prepare(
          // (Timing 2.4.0, speed) through the field index, in the order the bucket index gave (identity, then row): every origin was read
          `SELECT o.key FROM record_fields i CROSS JOIN records o ON o.key=i.record JOIN record_fields s ON s.record=o.key AND s.path='["sourceId"]' AND s.json=?1 WHERE i.path='["originalId"]' AND i.json=?2 AND length(i.json)<=512 AND o.bucket='["libraryOrigins"]' ORDER BY o.identity,o.rowid`
        )
        .all(JSON.stringify(extra.sourceId), JSON.stringify(extra.originalId)) as { key: string }[]);
      for (const k of keys) {
        const o: LibraryOrigin = r.record(k.key);
        if (o.entity === 'session' && !rawOrigins.has(o.id)) rawOrigins.set(o.id, o);
      }
    }
    const rows: MergeContributionRef[] = M.contributions({ timing: { sessions } });
    for (const o of rawOrigins.values())
      if (o.projectionStatus === 'raw-only') {
        let extra: EvidenceRow | undefined = extras.find(e => e.sourceId === o.sourceId && e.originalId === o.originalId);
        if (!extra) {
          const id =
            'extra-' +
            require('./timing-integration.cjs').digest(['timing.historyOriginals', o.sourceId, o.originalId]);
          extra = r.record(JSON.stringify(['libraryExtras', 'id:' + id]));
        }
        if (!extra)
          throw Object.assign(Error('Original-only session has lost its evidence.'), {
            code: 'MERGE_LINEAGE_CONFLICT'
          });
        for (const carId of o.carIds || []) {
          const participantId = 'raw-car-' + A.digest(carId).slice(0, 48);
          rows.push({
            key: M.historyKey(o.sourceId, o.sessionId!, participantId),
            carId,
            format: 'raw-only',
            record: { origin: o, extra }
          });
        }
      }
    const keys = [...new Set<string>(rows.map(row => row.key))];
    const selected = (r.db
      .prepare(
        `SELECT i.key FROM records i JOIN record_fields k ON k.record=i.key AND k.path='["key"]' WHERE i.bucket='["mergeInclusions"]' AND k.json IN (SELECT json_quote(value) FROM json_each(?))`
      )
      .all(JSON.stringify(keys)) as { key: string }[]);
    return {
      rows,
      mergeMappings: all('mergeMappings'),
      mergeMeta: r.scalar('mergeMeta') as MergeMeta,
      mergeInclusions: selected.map((k: { key: string }): MergeInclusion => r.record(k.key))
    };
  }).value;
  if (!context) return prepared;
  const next = {
    mergeMappings: context.mergeMappings,
    mergeMeta: clone(context.mergeMeta),
    mergeInclusions: clone(context.mergeInclusions)
  };
  if (!M.reconcileRows(next, context.rows)) return prepared;
  const before = { ...scope.before, mergeMeta: context.mergeMeta, mergeInclusions: context.mergeInclusions };
  const after = { ...scope.after, mergeMeta: next.mergeMeta, mergeInclusions: next.mergeInclusions };
  const result: Prepared<R> = S.prepare(store, before, after, prepared.result);
  if (scope.receipt) (result.scope as import('./store.cjs').ScopedWriteScope).receipt = scope.receipt;
  return result;
}
const api = { prepare };
module.exports = api;
export type CarMergeIntakeApi = typeof api;
