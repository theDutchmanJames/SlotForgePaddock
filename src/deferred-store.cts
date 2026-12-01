'use strict';
// A revision-bound read model for current-format collections. Only the small
// record directory is opened eagerly; section bodies are decoded on demand.
// No connection is kept open between requests and no work runs on a timer.
import type { Collection } from '../types/domain.js';
type DatabaseSync = import('node:sqlite').DatabaseSync;
type ManifestNode = import('./sqlite-storage.cjs').ManifestNode;
type RevisionToken = import('./sqlite-query.cjs').RevisionToken;
type Reader = import('./sqlite-query.cjs').Reader;
type LazyAsset = import('./sqlite-storage.cjs').LazyAsset;
const { DatabaseSync }: typeof import('node:sqlite') = require('node:sqlite'),
  { Reader }: import('./sqlite-query.cjs').SqliteQueryApi = require('./sqlite-query.cjs'),
  lazy: import('./lazy-assets.cjs').LazyAssetsApi = require('./lazy-assets.cjs');
const models = new WeakMap<object, DeferredState>();
let integrityWorker: InstanceType<import('./sqlite-writer.cjs').SqliteWriterApi['Writer']> | undefined;
const yieldTurn = () => new Promise<void>(resolve => setImmediate(resolve));
const own = (object: object, key: PropertyKey, value: unknown) =>
  Object.defineProperty(object, key, { value, writable: true, enumerable: true, configurable: true });
// Exact JSON-size accounting from shapes and SQL byte lengths. Settings does
// not need to reconstruct lap arrays or the complete inventory just for totals.
function measure(connection: DatabaseSync, tree: ManifestNode): import('./sqlite-sizes.cjs').CollectionSizes {
  const assets = new Map<string, number>(
      (connection.prepare('SELECT hash,length(value) bytes FROM assets').all() as { hash: string; bytes: number }[]).map(
        (r): [string, number] => [r.hash, r.bytes]
      )
    ),
    sizes = new Map<string, { logical: number; metadata: number }>();
  const structure = (node: import('./sqlite-records.cjs').FieldShape): number => {
    if (Object.hasOwn(node, 'field')) return 0;
    if (!Array.isArray(node.object)) throw Error('Invalid stored field shape.');
    return (
      2 +
      Math.max(0, node.object.length - 1) +
      node.object.reduce((n: number, [key, child]) => n + Buffer.byteLength(JSON.stringify(key)) + 1 + structure(child), 0)
    );
  };
  for (const row of connection
    .prepare(
      'SELECT r.key,r.json,coalesce(sum(length(CAST(f.json AS BLOB))),0) bytes FROM records r LEFT JOIN record_fields f ON f.record=r.key GROUP BY r.key'
    )
    .iterate() as Iterable<{ key: string; json: string; bytes: number }>) {
    const entry: import('./sqlite-records.cjs').RecordEnvelope & { shape?: import('./sqlite-records.cjs').FieldShape } =
        JSON.parse(row.json),
      base = entry.shape ? structure(entry.shape) + row.bytes : Buffer.byteLength(JSON.stringify(entry.value));
    let logical = base,
      metadata = base;
    for (const ref of entry.refs) {
      const bytes = assets.get(ref.hash);
      if (bytes === undefined) throw Error('Missing attachment.');
      logical += bytes + 2 - 4;
      metadata += 256 - 4;
    }
    sizes.set(row.key, { logical, metadata });
  }
  const total = (node: ManifestNode, kind: 'logical' | 'metadata'): number => {
    if (Object.hasOwn(node, 'record')) {
      const size = sizes.get(node.record!);
      if (!size) throw Error('Missing collection record.');
      return size[kind];
    }
    if (node.array)
      return 2 + Math.max(0, node.array.length - 1) + node.array.reduce((n: number, child) => n + total(child, kind), 0);
    return (
      2 +
      Math.max(0, node.object!.length - 1) +
      node.object!.reduce(
        (n: number, [key, child]) => n + Buffer.byteLength(JSON.stringify(key)) + 1 + total(child, kind),
        0
      )
    );
  };
  return { logicalBytes: total(tree, 'logical'), metadataBytes: total(tree, 'metadata') };
}
function open(file: string, allowUpgrade = true): DeferredState | null {
  // A hot rollback journal needs a writable SQLite open to recover. Keep that
  // exceptional case on the established recovery/validation path.
  const journal = file + '-journal';
  if (
    (require('node:fs') as typeof import('node:fs')).existsSync(journal) &&
    (require('node:fs') as typeof import('node:fs')).statSync(journal).size > 0
  )
    (require('./sqlite-storage.cjs') as import('./sqlite-storage.cjs').SqliteStorageApi).recoverForRead(file);
  const connection = new DatabaseSync(file, { readOnly: true, timeout: 5000 });
  let manifest: string | undefined,
    tree: ManifestNode,
    token: RevisionToken | undefined,
    upgrade: string | undefined;
  try {
    connection.exec('BEGIN; PRAGMA trusted_schema=OFF;');
    if (
      (connection.prepare('PRAGMA application_id').get() as { application_id: number }).application_id !== 0x53465044 ||
      (connection.prepare('PRAGMA user_version').get() as { user_version: number }).user_version !== 3
    )
      return null;
    const structure = (require('./storage-structure.cjs') as import('./storage-structure.cjs').StorageStructure).check(
      connection,
      3
    );
    const values = Object.fromEntries(
      (connection.prepare('SELECT key,value FROM state').all() as { key: string; value: string }[]).map(
        (r): [string, string] => [r.key, r.value]
      )
    );
    if (
      values.query_index_identity !==
      JSON.stringify(['identity', 'change_epoch', 'change_sequence'].map(k => values[k] ?? null))
    )
      return null;
    if (values.query_index_version === '7' && allowUpgrade) upgrade = values.identity;
    else if (values.query_index_version !== '8') return null;
    else if (!(require('./query-index.cjs') as import('./query-index.cjs').QueryIndexApi).objectsReady(connection)) {
      if (
        !allowUpgrade ||
        !(require('./query-index.cjs') as import('./query-index.cjs').QueryIndexApi).structure(connection).records
      )
        return null;
      upgrade = values.identity;
    } else if (!(require('./query-indexes.cjs') as import('./query-indexes.cjs').QueryIndexes).ready(connection)) {
      if (!allowUpgrade) return null;
      upgrade = values.identity;
    }
    if (!structure.initialized) {
      if (!allowUpgrade) return null;
      upgrade = values.identity;
    }
    const [id, revision]: [string, number] = JSON.parse(values.identity);
    token = { id, revision, epoch: values.change_epoch };
    manifest = values.manifest;
    tree = JSON.parse(manifest);
    const keys = new Set<string>(
        (connection.prepare('SELECT key FROM records').all() as { key: string }[]).map(r => r.key)
      ),
      seen = new Set<string>();
    function directory(node: any, depth = 0) { // any: parsed JSON, checked below
      if (!node || typeof node !== 'object' || depth > 20) throw Error('Invalid collection directory.');
      if (Object.hasOwn(node, 'record')) {
        if (typeof node.record !== 'string' || !keys.has(node.record) || seen.has(node.record))
          throw Error('Missing or duplicate collection record.');
        seen.add(node.record);
        return;
      }
      if (Array.isArray(node.array)) {
        for (const child of node.array) directory(child, depth + 1);
        return;
      }
      if (Array.isArray(node.object)) {
        const names = new Set<string>();
        for (const pair of node.object) {
          if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || names.has(pair[0]))
            throw Error('Invalid collection member.');
          names.add(pair[0]);
          directory(pair[1], depth + 1);
        }
        return;
      }
      throw Error('Invalid collection directory.');
    }
    directory(tree);
    if (seen.size !== keys.size) throw Error('Unreferenced collection records.');
  } finally {
    connection.close();
  }
  // Summary upgrades and repairs use the current record/session projections.
  // Release the read transaction first; never hydrate all car/lap data here.
  if (upgrade) {
    (require('./sqlite-storage.cjs') as import('./sqlite-storage.cjs').SqliteStorageApi).upgrade(file, upgrade);
    return open(file, false);
  }
  return create(file, manifest!, token!);
}
// Build the next revision before committing it. Seed only its identity; all
// other reads are revision-bound and happen after the atomic SQL commit.
function create(file: string, manifest: string, token: RevisionToken, seed: Record<string, unknown> = {}) {
  const tree: ManifestNode = JSON.parse(manifest);
  const stats = { recordReads: 0, loadedSections: [] as string[] },
    resolvers = new WeakMap<object, () => unknown>();
  let reader: Reader | null = null,
    complete = false,
    measured: import('./sqlite-sizes.cjs').CollectionSizes | undefined;
  const read = <T,>(fn: (reader: Reader) => T): T => {
    if (reader) return fn(reader);
    reader = new Reader(file, token);
    try {
      return fn(reader);
    } finally {
      stats.recordReads += reader.reads;
      reader.close();
      reader = null;
    }
  };
  function build(node: ManifestNode, path: string[] = []): unknown {
    if (Object.hasOwn(node, 'record'))
      return Object.hasOwn(seed, node.record!)
        ? seed[node.record!]
        : read(r => r.record(node.record!, { assetHandle: true }));
    if (node.array)
      return read(() => {
        const result: unknown[] = [];
        for (const child of node.array!) {
          const value = build(child, path),
            index = result.length;
          if (lazy.isAsset(value)) lazy.attach(result, index, value);
          else result.push(value);
        }
        return result;
      });
    const result: Record<string, unknown> = {};
    for (const [key, child] of node.object!) {
      const load = () => {
        const value = build(child, [...path, key]);
        stats.loadedSections.push([...path, key].join('.'));
        if (lazy.isAsset(value)) {
          lazy.attach(result, key, value);
          return value;
        }
        own(result, key, value);
        return value;
      };
      const get = () => {
        const value = load();
        return lazy.isAsset(value) ? (value as LazyAsset).read() : value;
      };
      resolvers.set(get, load);
      Object.defineProperty(result, key, { enumerable: true, configurable: true, get });
    }
    return result;
  }
  const data = build(tree) as Collection;
  const identity = <T,>(fn: () => T): T => (Object.keys(seed).length ? fn() : read(fn));
  const supported = identity(() => data.schema === 11 && Object.hasOwn(data, 'catalogueRevision'));
  if (!supported) return null;
  identity(() => {
    if (
      data.id !== token.id ||
      data.revision !== token.revision ||
      typeof data.id !== 'string' ||
      !Number.isSafeInteger(data.revision) ||
      data.revision < 0 ||
      !Number.isSafeInteger(data.catalogueRevision)
    )
      throw Error('Invalid collection identity.');
  });
  const state = {
    file,
    data,
    token,
    manifest,
    stats,
    read,
    get complete() {
      return complete;
    },
    // This state describes one revision, so its sizes cannot change: Settings asks for them
    // on every visit, and walking every record takes a few hundred milliseconds.
    measure: (connection: DatabaseSync) => (measured ??= measure(connection, tree)),
    materialize() {
      if (complete) return data;
      return read(r => {
        if (
          (r.db.prepare('PRAGMA quick_check').get() as { quick_check: string }).quick_check !== 'ok' ||
          r.db.prepare('PRAGMA foreign_key_check').get()
        )
          throw Error('SQLite integrity check failed.');
        const visit = (object: Record<string, unknown>, node: ManifestNode) => {
          if (!node.object) return;
          for (const [key, child] of node.object) {
            if (lazy.property(object, key)) continue;
            const load = resolvers.get(Object.getOwnPropertyDescriptor(object, key)?.get!),
              value = load ? load() : object[key];
            if (child.object) visit(value as Record<string, unknown>, child);
          }
        };
        visit(data as unknown as Record<string, unknown>, tree);
        return data;
      });
    },
    async materializeAsync(): Promise<Collection | void> {
      if (complete) return data;
      integrityWorker ??= new ((require('./sqlite-writer.cjs') as import('./sqlite-writer.cjs').SqliteWriterApi).Writer)(
        () =>
          new ((require('node:worker_threads') as typeof import('node:worker_threads')).Worker)(
            (require('./worker-file.cjs') as import('./worker-file.cjs').WorkerFileApi).workerFile(
              __dirname,
              'startup-check-worker.cjs'
            )
          )
      );
      await integrityWorker.write(file, token, null);
      // Decode bounded batches between event-loop turns. The first write still
      // needs global domain validation, but its disk scan does not block the UI.
      const visit = async (object: Record<string, unknown>, node: ManifestNode, path: string[] = []) => {
        if (!node.object) return;
        for (const [key, child] of node.object) {
          if (lazy.property(object, key)) continue;
          const load = resolvers.get(Object.getOwnPropertyDescriptor(object, key)?.get!);
          if (load && child.array) {
            const result: unknown[] = [];
            for (let i = 0; i < child.array.length; i += 64) {
              read(() => {
                for (const item of child.array!.slice(i, i + 64)) {
                  const value = build(item, [...path, key]);
                  if (lazy.isAsset(value)) lazy.attach(result, result.length, value);
                  else result.push(value);
                }
              });
              await yieldTurn();
            }
            own(object, key, result);
            stats.loadedSections.push([...path, key].join('.'));
          } else {
            const value = load ? load() : object[key];
            if (child.object) await visit(value as Record<string, unknown>, child, [...path, key]);
          }
        }
      };
      await visit(data as unknown as Record<string, unknown>, tree);
      read(() => {}); // Reject external revision changes even for empty sections.
    },
    validated() {
      complete = true;
      models.delete(data);
    },
    references() {
      return read(r => {
        const refs = new Map<string, string[]>();
        for (const row of r.db.prepare('SELECT record,hash FROM asset_refs').iterate() as Iterable<{
          record: string;
          hash: string;
        }>) {
          if (!refs.has(row.record)) refs.set(row.record, []);
          refs.get(row.record)!.push(row.hash);
        }
        return refs;
      });
    },
    liveHashes(hashes: string[]) {
      return read(r => {
        const has = r.db.prepare('SELECT 1 FROM asset_refs WHERE hash=? LIMIT 1');
        return hashes.filter(hash => has.get(hash));
      });
    }
  };
  models.set(data, state);
  return state;
}
const api = { open, create, measure, state: (data: object) => models.get(data) };
module.exports = api;
export type DeferredStoreApi = typeof api;
/** One committed revision of an open collection: its lazily loaded data and revision-bound reads. */
type DeferredState = NonNullable<ReturnType<typeof create>>;
export type { DeferredState, RevisionToken };
