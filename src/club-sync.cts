'use strict';
// Negotiated Dealership-only transport. This is not the public Timing API.
import type { Collection } from '../types/domain.js';
import type { DeltaPath, LazyAsset } from '../types/any-src-services.js';
const fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path'),
  crypto: typeof import('node:crypto') = require('node:crypto');
const S: import('./sqlite-storage.cjs').SqliteStorageApi = require('./sqlite-storage.cjs'),
  // Override: hash() also takes a Buffer at run time (crypto's update()); sqlite-records.cts types it as string only.
  F: Omit<import('./sqlite-records.cjs').SqliteRecords, 'hash'> & { hash(value: string | Buffer): string } = require('./sqlite-records.cjs'),
  lazy: import('./lazy-assets.cjs').LazyAssetsApi = require('./lazy-assets.cjs');
type Store = InstanceType<import('./store.cjs').StoreApi['Store']>;
type Club = InstanceType<import('./club.cjs').ClubApi['Club']>;
/** The replica's saved sync cursor (state replica_sync, written by Store.replaceReplica()). */
interface ReplicaState {
  epoch: string;
  after: number;
  revision: number;
  manifest: string;
}
/** A JSON object or array read by key. */
type Bag = Record<string | number, unknown>;
/** The committed collection's shape: which record holds each part (src/sqlite-storage.cjs). */
interface ManifestNode {
  record?: string;
  array?: ManifestNode[];
  object?: [string, ManifestNode][];
}
/** One edit of the manifest in a replicated transaction. */
interface ManifestOp {
  path: DeltaPath;
  value?: unknown;
  splice?: { start: number; remove: number; items: unknown[] };
}
/** One record changed by a replicated transaction: its new header and changed fields. */
interface RecordChange {
  key: string;
  before: string | null;
  remove?: boolean;
  header: string;
  fields: { path: string; json: string; remove?: boolean }[];
}
/** One committed transaction of the dealership's change log, as sent to members. */
interface ChangeEntry {
  sequence: number;
  /** [database id, revision] */
  from: [string, number];
  to: [string, number];
  manifestBefore: string;
  manifestAfter: string;
  manifestChanges: ManifestOp[];
  changes: RecordChange[];
}
/** A page of the change log (changes() on the dealership, the wire answer on a member). */
type ChangeBatch = {
  version: number;
  /** The dealership's change epoch (null before its first change). */
  epoch: string | null;
  latest: number;
  /** [database id, revision] */
  identity: [string, number];
} & (
  | {
      /** The cursor is from another epoch or too old: the member needs a whole snapshot. */
      snapshotRequired: true;
      reason: string;
      entries: undefined;
      next?: undefined;
      more?: undefined;
    }
  | { snapshotRequired?: undefined; entries: ChangeEntry[]; next: number; more: boolean }
);
/** A member's copy of a shared snapshot, while it is being transferred. */
type SnapshotSession = ReturnType<import('./sqlite-storage.cjs').SqliteStorageApi['sharedSnapshot']> & {
  file: string;
  expires: number;
  used: number;
  pins: Collection;
};
/** The dealership address and password to use instead of the saved pairing. */
export interface ClubConnection {
  pair: { address: string; databaseId: string; clubId?: string; [key: string]: unknown };
  code: string;
}
const KEY = JSON.stringify(['timing', 'key']),
  CHUNK = 1024 * 1024,
  MAX = 220 * 1024 * 1024;
const check: (v: unknown, m: string) => asserts v = (v, m) => {
  if (!v) throw Error(m);
};
function removeStage(folder: string, target: string) {
  const root = path.resolve(folder),
    resolved = path.resolve(target);
  check(
    path.dirname(resolved) === root && /^sync-stage-[a-zA-Z0-9]+$/.test(path.basename(resolved)),
    'Invalid staging cleanup path.'
  );
  fs.rmSync(resolved, { recursive: true, force: true });
}
// Photo staging folders in use by this run. Paddock runs once per profile, so any other staging folder
// belongs to a copy that was cut off (computer switched off, app closed mid-transfer). It can hold every
// photo of the collection, so it is removed at once instead of after a day.
const activeStages = new Set<string>();
function cleanup(folder: string) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    if (!/^sync-(snapshot-[a-f0-9-]{36}|stage-[a-zA-Z0-9]+)$/.test(entry.name)) continue;
    const file = path.join(folder, entry.name);
    try {
      const stage = entry.isDirectory() && entry.name.startsWith('sync-stage-');
      if (stage && activeStages.has(path.resolve(file))) continue;
      if (!stage && Date.now() - fs.statSync(file).mtimeMs < 86400000) continue;
      if (entry.isDirectory()) removeStage(folder, file);
      else fs.rmSync(file, { force: true });
    } catch {
      /* Retry stale, locked temporary files on the next start. */
    }
  }
}

function cursor(store: Store) {
  const s = S.syncState(store.file!);
  return { epoch: s.epoch, after: s.after, revision: s.identity[1] };
}
function project(entry: ChangeEntry) {
  return { ...entry, changes: entry.changes.filter(c => c.key !== KEY) };
}
// The declared result: sqlite-storage changesSince() always has entries unless it requires a snapshot.
function changes(store: Store, epoch: string | null, after: number): ChangeBatch;
function changes(store: Store, epoch: string | null, after: number) {
  const r = S.changesSince(store.file!, { epoch, after, limit: 32, maxBytes: 2 * CHUNK });
  return { version: 2, ...r, entries: (r as { entries?: ChangeEntry[] }).entries?.map(project) };
}
function safePath(root: unknown, parts: DeltaPath) {
  let node = root as Bag;
  for (const p of parts) {
    check(
      (typeof p === 'string' || Number.isInteger(p)) &&
        !['__proto__', 'constructor', 'prototype'].includes(String(p)) &&
        node &&
        Object.hasOwn(node, p),
      'Invalid change path.'
    );
    node = node[p] as Bag;
  }
  return node;
}
function patch(manifest: ManifestNode, ops: ManifestOp[]) {
  let root = manifest;
  for (const op of ops) {
    check(Array.isArray(op.path), 'Invalid manifest patch.');
    if (op.splice) {
      const a = safePath(root, op.path),
        s = op.splice;
      check(
        Array.isArray(a) &&
          Number.isSafeInteger(s.start) &&
          s.start >= 0 &&
          s.start <= a.length &&
          Number.isSafeInteger(s.remove) &&
          s.remove >= 0 &&
          s.start + s.remove <= a.length &&
          Array.isArray(s.items),
        'Invalid manifest splice.'
      );
      a.splice(s.start, s.remove, ...s.items);
    } else if (!op.path.length) root = op.value as ManifestNode;
    else {
      const parent = safePath(root, op.path.slice(0, -1)),
        key = op.path.at(-1)!;
      check(Object.hasOwn(parent, key), 'Invalid manifest destination.');
      parent[key] = op.value;
    }
  }
  return root;
}
function decode(
  manifest: ManifestNode,
  rows: Map<string, string>,
  assets: Map<string, LazyAsset>,
  unchanged: Map<string, unknown> | null = null
) {
  function record(key: string) {
    if (!rows.has(key) && unchanged?.has(key)) return unchanged.get(key);
    check(rows.has(key), 'Missing replicated record.');
    const e = JSON.parse(rows.get(key)!);
    for (const ref of e.refs) {
      check(assets.has(ref.hash), 'Missing replicated attachment.');
      if (!ref.path.length) {
        e.value = assets.get(ref.hash);
        continue;
      }
      const owner = safePath(e.value, ref.path.slice(0, -1)),
        key = ref.path.at(-1);
      check(Object.hasOwn(owner, key), 'Invalid attachment destination.');
      lazy.attach(owner, key, assets.get(ref.hash)!);
    }
    return e.value;
  }
  function tree(t: ManifestNode): unknown {
    if (t.record) return t.record === KEY ? null : record(t.record);
    if (t.array || t.object) {
      const target = t.array ? [] : {};
      for (const [key, n] of t.array ? t.array.map((n, i): [number, ManifestNode] => [i, n]) : t.object!) {
        const value = tree(n);
        if (lazy.isAsset(value)) lazy.attach(target, key, value);
        else Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true });
      }
      return target;
    }
    throw Error('Invalid replicated manifest.');
  }
  const db = tree(manifest) as Collection;
  check(db.club && db.timing, 'Invalid Dealership snapshot.');
  db.club.replica = true;
  db.timing.key = null;
  return db;
}
async function fetchAssets(
  club: { request(route: string): Promise<{ hash: string; offset: number; size: number; data: string }> },
  hashes: Iterable<string>,
  assets: Map<string, LazyAsset>,
  route: (hash: string, offset: number) => string,
  stage: Store
) {
  for (const hash of hashes) {
    if (assets.has(hash)) continue;
    let offset = 0,
      size = null,
      chunks = [];
    do {
      const r = await club.request(route(hash, offset));
      check(
        r.hash === hash &&
          r.offset === offset &&
          Number.isSafeInteger(r.size) &&
          r.size > 0 &&
          r.size <= 28 * CHUNK &&
          (size === null || size === r.size),
        'Invalid attachment chunk.'
      );
      const bytes = Buffer.from(r.data, 'base64');
      check(bytes.length > 0 && bytes.length <= CHUNK && offset + bytes.length <= r.size, 'Invalid attachment length.');
      size = r.size;
      chunks.push(bytes);
      offset += bytes.length;
    } while (offset < size);
    const value = Buffer.concat(chunks).toString('utf8');
    check(F.hash(value) === hash, 'Attachment checksum mismatch.');
    const meta = S.stageAsset(stage.file!, hash, value);
    assets.set(hash, lazy.asset(stage.file!, meta));
  }
}
function hashes(rows: Map<string, string>) {
  return new Set<string>([...rows.values()].flatMap(json => JSON.parse(json).refs.map((r: { hash: string }) => r.hash)));
}
async function staging<T>(club: Club, fn: (stage: Store) => Promise<T>) {
  const { Store }: import('./store.cjs').StoreApi = require('./store.cjs'),
    dir = fs.mkdtempSync(path.join(club.folder, 'sync-stage-'));
  activeStages.add(path.resolve(dir));
  try {
    const stage = new Store(path.join(dir, 'assets.sqlite'));
    stage.persist(stage.data);
    return await fn(stage);
  } finally {
    activeStages.delete(path.resolve(dir));
    try {
      removeStage(club.folder, dir);
    } catch {
      /* A locked QA/OS handle can be cleaned up later; the live copy is independent. */
    }
  }
}
async function apply(club: Club, batch: ChangeBatch, generation: number | undefined) {
  const state = S.syncState(club.cache.file!).replica as ReplicaState | null;
  check(batch.version === 2 && state && batch.epoch === state.epoch, 'Replication epoch changed.');
  if (batch.snapshotRequired) return false;
  check(
    Array.isArray(batch.entries) && batch.entries.length <= 32 && Number.isSafeInteger(batch.next),
    'Invalid change batch.'
  );
  if (batch.next <= state.after) return true;
  check(batch.entries.length > 0, 'Empty advancing change batch.');
  let current = { ...state },
    manifest = JSON.parse(state.manifest);
  const keys = [...new Set<string>(batch.entries.flatMap(e => e.changes.map(c => c.key)))],
    rows = S.envelopes(club.cache.file!, keys) as Map<string, string>, // its undefined entries are deleted below
    unchanged = S.recordValues(club.cache.data),
    assets = new Map<string, LazyAsset>();
  for (const [key, value] of rows) if (value === undefined) rows.delete(key);
  for (const e of batch.entries) {
    check(
      e.sequence === current.after + 1 &&
        e.from[0] === club.cache.data.id &&
        e.from[1] === current.revision &&
        e.to[0] === e.from[0] &&
        e.to[1] > e.from[1],
      'Missing or unordered Dealership change.'
    );
    check(F.hash(JSON.stringify(manifest)) === e.manifestBefore, 'Manifest baseline mismatch.');
    manifest = patch(manifest, e.manifestChanges);
    check(F.hash(JSON.stringify(manifest)) === e.manifestAfter, 'Manifest checksum mismatch.');
    for (const c of e.changes) {
      check(c.key !== KEY, 'Signing credentials cannot be replicated.');
      const old = rows.get(c.key);
      check((old ? F.hash(old) : null) === c.before, 'Record baseline mismatch.');
      if (c.remove) {
        rows.delete(c.key);
        unchanged.delete(c.key);
      } else {
        const split = old ? F.split(old) : { fields: [] },
          values = new Map<string, string>(split.fields);
        for (const f of c.fields) {
          if (f.remove) values.delete(f.path);
          else values.set(f.path, f.json);
        }
        rows.set(c.key, F.merge(c.header, [...values]));
      }
    }
    current = { epoch: batch.epoch, after: e.sequence, revision: e.to[1], manifest: JSON.stringify(manifest) };
  }
  check(current.after === batch.next, 'Invalid batch cursor.');
  if (current.after === state.after) return true;
  for (const meta of S.availableAssetMetadata(club.cache.file!, [...hashes(rows)]))
    assets.set(meta.hash, lazy.asset(club.cache.file!, meta));
  return staging(club, async stage => {
    await fetchAssets(
      club,
      hashes(rows),
      assets,
      (hash, offset) => '/v1/club/sync/asset?hash=' + hash + '&offset=' + offset,
      stage
    );
    check(generation === club.generation && !club.closed, 'Connection changed during synchronization.');
    const data = club.verify(decode(manifest, rows, assets, unchanged), undefined, true, club.cache.data);
    check(data.revision === current.revision, 'Replicated revision mismatch.');
    await club.cache.replaceReplica(data, current, () => {
      check(generation === club.generation && !club.closed, 'Connection changed during synchronization.');
      const live = S.syncState(club.cache.file!).replica as ReplicaState | null;
      if (!live || live.epoch !== state.epoch || live.after !== state.after || live.manifest !== state.manifest) {
        const e: Error & { retryable?: boolean } = Error(
          'The saved copy advanced during this transfer. Reconnecting from its committed cursor.'
        );
        e.retryable = true;
        throw e;
      }
    });
    return true;
  });
}
class Snapshots {
  declare club: Club;
  /** Keyed by transfer id; a request without one finds nothing. */
  declare sessions: Map<string | null, SnapshotSession>;
  constructor(club: Club) {
    this.club = club;
    this.sessions = new Map<string | null, SnapshotSession>();
    if (fs.existsSync(club.folder)) cleanup(club.folder);
  }
  prune() {
    for (const [id, s] of this.sessions) if (s.expires < Date.now()) this.release(id);
  }
  create() {
    this.prune();
    // A member that was switched off or lost its connection mid-copy leaves its transfer open for two
    // minutes, and two such leftovers blocked every new join. A live transfer asks for pieces many times a
    // second and needs nothing more once it has them, so one that has been quiet for 15 seconds gives way.
    if (this.sessions.size >= 2) {
      const quiet = [...this.sessions]
        .filter(([, s]) => Date.now() - s.used > 15000)
        .sort((a, b) => a[1].used - b[1].used);
      if (quiet.length) this.release(quiet[0][0]);
    }
    check(this.sessions.size < 2, 'Two snapshot transfers are already in progress. Retry shortly.');
    const store = this.club.main,
      id = crypto.randomUUID(),
      file = path.join(this.club.folder, 'sync-snapshot-' + id),
      written = S.sharedSnapshot(store, file, MAX);
    const s: SnapshotSession = {
      file,
      ...written,
      expires: Date.now() + 120000,
      used: Date.now(),
      pins: store.data
    };
    this.sessions.set(id, s);
    return { version: 2, id, size: s.size, digest: s.digest, cursor: s.cursor, chunkSize: CHUNK };
  }

  get(id: string | null) {
    this.prune();
    const s = this.sessions.get(id);
    check(s, 'Snapshot transfer expired. Restart the transfer.');
    s.expires = Date.now() + 120000;
    s.used = Date.now();
    return s;
  }
  chunk(id: string | null, offset: number) {
    const s = this.get(id);
    check(Number.isSafeInteger(offset) && offset >= 0 && offset < s.size, 'Invalid snapshot offset.');
    const fd = fs.openSync(s.file, 'r');
    try {
      const b = Buffer.alloc(Math.min(CHUNK, s.size - offset));
      fs.readSync(fd, b, 0, b.length, offset);
      return { id, offset, size: s.size, data: b.toString('base64') };
    } finally {
      fs.closeSync(fd);
    }
  }
  release(id: string | null) {
    const s = this.sessions.get(id);
    if (s) {
      this.sessions.delete(id);
      try {
        fs.rmSync(s.file, { force: true });
      } catch {
        /* Expired temporary files are retried on startup. */
      }
    }
  }
  close() {
    for (const id of this.sessions.keys()) this.release(id);
  }
}
async function snapshot(club: Club, connection?: ClubConnection, expected?: number) {
  const generation = club.generation;
  const request = (route: string) => club.request(route, undefined, connection),
    head = await request('/v1/club/sync/snapshot');
  check(head.version === 2 && head.size > 0 && head.size <= MAX && head.chunkSize === CHUNK, 'Invalid snapshot offer.');
  try {
    if (expected !== undefined) {
      check(head.cursor.revision === expected, 'The dealership changed. Check the latest revision and confirm again.');
      check(head.cursor.revision >= club.cache.data.revision, 'The dealership is behind this saved copy.');
    }
    let offset = 0,
      chunks = [];
    while (offset < head.size) {
      const r = await request('/v1/club/sync/chunk?id=' + head.id + '&offset=' + offset),
        b = Buffer.from(r.data, 'base64');
      check(
        r.id === head.id &&
          r.offset === offset &&
          r.size === head.size &&
          b.length > 0 &&
          b.length <= CHUNK &&
          offset + b.length <= head.size,
        'Invalid snapshot chunk.'
      );
      chunks.push(b);
      offset += b.length;
    }
    const bytes = Buffer.concat(chunks);
    check(F.hash(bytes) === head.digest, 'Snapshot checksum mismatch.');
    const payload = JSON.parse(bytes as any), // any: JSON.parse reads the Buffer as text
      rows = new Map<string, string>(payload.rows),
      assets = new Map<string, LazyAsset>(
        club.cache.expectedIdentity
          ? S.availableAssetMetadata(club.cache.file!, [...hashes(rows)]).map((meta: import('../types/any-src-services.js').AssetMeta): [string, LazyAsset] => [
              meta.hash,
              lazy.asset(club.cache.file!, meta)
            ])
          : []
      );
    return await staging(club, async stage => {
      const adapter = { request };
      await fetchAssets(
        adapter,
        hashes(rows),
        assets,
        (hash, offset) => '/v1/club/sync/asset?id=' + head.id + '&hash=' + hash + '&offset=' + offset,
        stage
      );
      const data = club.verify(
        decode(JSON.parse(payload.manifest), rows, assets),
        connection?.pair || club.device.pair,
        true
      );
      check(data.revision === head.cursor.revision, 'Snapshot revision mismatch.');
      await club.backupAsync(club.cache, 'before-sync-replacement');
      await club.cache.replaceReplica(data, { ...head.cursor, manifest: payload.manifest }, () => {
        check(generation === club.generation && !club.closed, 'Connection changed during snapshot transfer.');
        check(
          data.id !== club.cache.data.id || data.revision >= club.cache.data.revision,
          'This snapshot is behind the saved copy.'
        );
      });
      return data;
    });
  } finally {
    await request('/v1/club/sync/release?id=' + head.id).catch(() => {});
  }
}
const api = { cursor, changes, apply, Snapshots, snapshot, decode, patch };
module.exports = api;
export type ClubSyncApi = typeof api;
