'use strict';
// Revision/epoch/sequence-bound derived size counters. Updated in the same SQL
// transaction as records; older writers invalidate them by advancing the cursor.
type DatabaseSync = import('node:sqlite').DatabaseSync;
type ManifestNode = import('./sqlite-storage.cjs').ManifestNode;
/** A collection's size as JSON: in full, and with each photo counted as a 256-byte reference. */
interface CollectionSizes {
  logicalBytes: number;
  metadataBytes: number;
}
function overhead(node: ManifestNode): number {
  if (Object.hasOwn(node, 'record')) return 0;
  if (node.array) return 2 + Math.max(0, node.array.length - 1) + node.array.reduce((n: number, c) => n + overhead(c), 0);
  return (
    2 +
    Math.max(0, node.object!.length - 1) +
    node.object!.reduce((n: number, [k, c]) => n + Buffer.byteLength(JSON.stringify(k)) + 1 + overhead(c), 0)
  );
}
function cached(db: DatabaseSync, identity: string): CollectionSizes | null {
  try {
    const entry: (CollectionSizes & { identity?: string; epoch?: string; sequence?: string }) | null = JSON.parse(
      (db.prepare("SELECT value FROM state WHERE key='collection_sizes_v1'").get() as { value: string } | undefined)?.value ||
        'null'
    );
    const state = db.prepare('SELECT value FROM state WHERE key=?');
    if (
      entry?.identity === identity &&
      entry.epoch === state.get('change_epoch')?.value &&
      entry.sequence === state.get('change_sequence')?.value &&
      (['logicalBytes', 'metadataBytes'] as const).every(k => Number.isSafeInteger(entry[k]) && entry[k] >= 2)
    )
      return { logicalBytes: entry.logicalBytes, metadataBytes: entry.metadataBytes };
  } catch {
    /* Missing/obsolete derived metadata is rebuilt from SQL. */
  }
  return null;
}
function tracker(db: DatabaseSync, identity: string, previous: string, next: string) {
  const size = cached(db, identity);
  if (!size) return null;
  const delta = overhead(JSON.parse(next)) - overhead(JSON.parse(previous));
  size.logicalBytes += delta;
  size.metadataBytes += delta;
  const length = db.prepare('SELECT length(value) bytes FROM assets WHERE hash=?'),
    assets = new Map<string, number>();
  return {
    size,
    change(json: string | null, sign: number) {
      if (!json) return;
      const entry: import('./sqlite-records.cjs').RecordEnvelope = JSON.parse(json),
        base = Buffer.byteLength(JSON.stringify(entry.value));
      let logical = base,
        metadata = base;
      for (const ref of entry.refs) {
        if (!assets.has(ref.hash)) {
          const row = length.get(ref.hash) as { bytes: number } | undefined;
          if (!row) throw Error('Missing attachment.');
          assets.set(ref.hash, row.bytes);
        }
        logical += assets.get(ref.hash)! - 2;
        metadata += 252;
      }
      size.logicalBytes += sign * logical;
      size.metadataBytes += sign * metadata;
    }
  };
}
function save(db: DatabaseSync, identity: string, manifest: string, tracking: Tracker | null) {
  const size =
    tracking?.size ||
    (require('./deferred-store.cjs') as import('./deferred-store.cjs').DeferredStoreApi).measure(db, JSON.parse(manifest));
  (require('./storage-resources.cjs') as import('./storage-resources.cjs').StorageResources).checkCollectionSize(
    size.metadataBytes
  );
  if (!Number.isSafeInteger(size.logicalBytes) || size.logicalBytes < 2) throw Error('Invalid collection size.');
  const state = db.prepare('SELECT value FROM state WHERE key=?');
  db.prepare(
    "INSERT INTO state(key,value) VALUES('collection_sizes_v1',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value"
  ).run(
    JSON.stringify({
      identity,
      epoch: state.get('change_epoch')?.value,
      sequence: state.get('change_sequence')?.value,
      ...size
    })
  );
  return size;
}
const api = { cached, tracker, save };
module.exports = api;
export type SqliteSizesApi = typeof api;
/** Keeps the stored sizes current while a save changes records (null when they must be measured afresh). */
type Tracker = NonNullable<ReturnType<typeof tracker>>;
export type { CollectionSizes, Tracker };
