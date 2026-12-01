'use strict';
// Portable logical backup v2. This is a separate SQLite container, not a copy
// of the application's live schema, journal, passwords or derived indexes.
import type { BackupOptions } from '../types/any-src-services.js';
const fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path'),
  crypto: typeof import('node:crypto') = require('node:crypto'),
  { DatabaseSync }: typeof import('node:sqlite') = require('node:sqlite');
const S: import('./sqlite-storage.cjs').SqliteStorageApi = require('./sqlite-storage.cjs'),
  F: import('./sqlite-records.cjs').SqliteRecords = require('./sqlite-records.cjs'),
  lazy: import('./lazy-assets.cjs').LazyAssetsApi = require('./lazy-assets.cjs'),
  { sameFile }: import('./files.cjs').FilesApi = require('./files.cjs');
/** A backup's metadata table (header() checks that it has exactly these names). */
type BackupHeader = {
  manifest: string;
  /** JSON [databaseId, revision] */
  identity: string;
  created: string;
  digest: string;
  recordCount: string;
  assetCount: string;
};
/** A record of a backup: its value, with null where each attachment (by hash) goes. */
interface Envelope {
  refs: { hash: string; path: (string | number)[] }[];
  value: unknown;
}
/** A staged backup (stageBackup()); data is the validated collection when options.keepData asked for it. */
interface StagedBackup {
  path: string;
  sourceDigest: string;
  databaseId: string;
  revision: number;
  name?: string;
  cars?: number;
  data?: import('../types/domain.js').Collection;
}
// Rows of the queries below, by the columns each one names.
type RecordRow = { key: string; json: string; digest: string };
type DigestRow = { key: string; digest: string };
type AssetRow = { hash: string; size: number };
type Database = import('node:sqlite').DatabaseSync;
const APPLICATION = 0x53464250,
  VERSION = 2,
  CHUNK = 1024 * 1024,
  MAX_RECORD = 32 * CHUNK,
  MAX_ASSET = 28 * CHUNK;
const check: (v: unknown, m: string) => asserts v = (v, m) => {
    if (!v) throw Error(m);
  },
  hash = (v: import('node:crypto').BinaryLike) => crypto.createHash('sha256').update(v).digest('hex');
function guard(options: BackupOptions) {
  if (options.cancel?.()) throw Object.assign(Error('Backup operation cancelled.'), { code: 'CANCELLED' });
}
function space(folder: string, required: number, options: BackupOptions = {}) {
  const stat = fs.statfsSync(folder),
    available = options.freeBytes ?? stat.bavail * stat.bsize;
  check(
    Number.isFinite(required) && required >= 0 && available >= required,
    'Not enough free disk space for the backup, staging files and recovery copy.'
  );
}
function open(file: string, readOnly = false) {
  const db = new DatabaseSync(file, { readOnly, timeout: 5000 });
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL;');
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
function keysOf(manifest: string) {
  const keys = new Set<string>();
  let count = 0;
  function visit(n: any, depth = 0) { // any: parsed JSON, checked below
    check(
      depth < 64 && ++count < 2000000 && n && typeof n === 'object' && !Array.isArray(n),
      'Invalid backup manifest.'
    );
    const keysHere = Object.keys(n);
    check(keysHere.length === 1, 'Invalid backup manifest node.');
    if (Object.hasOwn(n, 'record')) {
      check(typeof n.record === 'string' && !keys.has(n.record), 'Duplicate backup record reference.');
      keys.add(n.record);
    } else if (Array.isArray(n.array)) n.array.forEach((x: unknown) => visit(x, depth + 1));
    else if (Array.isArray(n.object)) {
      const names = new Set<string>();
      for (const pair of n.object) {
        check(
          Array.isArray(pair) &&
            pair.length === 2 &&
            typeof pair[0] === 'string' &&
            !names.has(pair[0]) &&
            !['__proto__', 'constructor', 'prototype'].includes(pair[0]),
          'Invalid backup object.'
        );
        names.add(pair[0]);
        visit(pair[1], depth + 1);
      }
    } else throw Error('Invalid backup manifest node.');
  }
  visit(JSON.parse(manifest));
  return keys;
}
function envelope(json: string): Envelope {
  check(Buffer.byteLength(json) <= MAX_RECORD, 'Backup record exceeds 32 MiB.');
  const e = JSON.parse(json);
  check(e && Object.keys(e).sort().join() === 'refs,value' && Array.isArray(e.refs), 'Invalid backup record.');
  const paths = new Set<string>();
  for (const ref of e.refs) {
    check(
      ref && /^[a-f0-9]{64}$/.test(ref.hash) && Array.isArray(ref.path) && ref.path.length < 64,
      'Invalid backup attachment reference.'
    );
    const name = JSON.stringify(ref.path);
    check(!paths.has(name), 'Duplicate attachment reference.');
    paths.add(name);
    let node = e.value;
    for (const part of ref.path) {
      check(
        (typeof part === 'string' || (Number.isSafeInteger(part) && part >= 0)) &&
          !['__proto__', 'constructor', 'prototype'].includes(String(part)) &&
          node &&
          Object.hasOwn(node, part),
        'Invalid backup attachment path.'
      );
      node = node[part];
    }
    check(node === null, 'Backup attachment placeholder must be null.');
  }
  return e;
}
function assetHash(db: Database, schema: string, id: string, size: number, options: BackupOptions) {
  check(Number.isSafeInteger(size) && size > 0 && size <= MAX_ASSET, 'Backup attachment exceeds 28 MiB.');
  const digest = crypto.createHash('sha256'),
    get = db.prepare('SELECT substr(value,?,?) bytes FROM ' + schema + 'assets WHERE hash=?');
  for (let offset = 0; offset < size; offset += CHUNK) {
    guard(options);
    const bytes = Buffer.from((get.get(offset + 1, Math.min(CHUNK, size - offset), id) as { bytes: Uint8Array }).bytes);
    check(bytes.length === Math.min(CHUNK, size - offset), 'Truncated attachment.');
    digest.update(bytes);
  }
  check(digest.digest('hex') === id, 'Backup attachment checksum mismatch.');
}
function header(db: Database, prefix = '') {
  const schema = prefix ? prefix.slice(0, -1) : 'main';
  check(
    (db.prepare('PRAGMA ' + schema + '.application_id').get() as { application_id: number }).application_id ===
      APPLICATION &&
      (db.prepare('PRAGMA ' + schema + '.user_version').get() as { user_version: number }).user_version === VERSION,
    'Choose a supported SlotForge portable backup.'
  );
  const objects = db.prepare('SELECT type,name FROM ' + prefix + "sqlite_master WHERE name NOT LIKE 'sqlite_%'").all() as {
    type: string;
    name: string;
  }[];
  check(
    objects.length === 3 &&
      objects.every(x => x.type === 'table' && ['metadata', 'records', 'assets'].includes(x.name)),
    'Unexpected backup database schema.'
  );
  for (const [table, columns] of [
    ['metadata', 'name,value'],
    ['records', 'key,json,digest'],
    ['assets', 'hash,value']
  ]) {
    const info = db.prepare('PRAGMA ' + schema + '.table_info(' + table + ')').all() as {
      name: string;
      type: string;
      notnull: number;
      pk: number;
    }[];
    check(
      info.map(x => x.name).join() === columns &&
        info.every(
          (x, i) =>
            x.type === (table === 'assets' && i === 1 ? 'BLOB' : 'TEXT') &&
            x.notnull === 1 &&
            x.pk === (i === 0 ? 1 : 0)
        ) &&
        (db.prepare('PRAGMA ' + schema + '.table_list').all() as { name: string; strict: number; ncol: number }[]).some(
          x => x.name === table && x.strict === 1 && x.ncol === info.length),
      'Invalid backup table.'
    );
  }
  check(
    (db.prepare('SELECT count(*) n FROM ' + prefix + 'metadata').get() as { n: number }).n === 6,
    'Invalid backup metadata count.'
  );
  for (const [table, condition] of [
    ['metadata', 'length(name)>50 OR length(CAST(value AS BLOB))>33554432'],
    ['records', 'length(key)>2048 OR length(CAST(json AS BLOB))>33554432 OR length(digest)<>64'],
    ['assets', 'length(hash)<>64 OR length(value)>29360128']
  ])
    check(
      !db.prepare('SELECT 1 FROM ' + prefix + table + ' WHERE ' + condition + ' LIMIT 1').get(),
      'Backup row exceeds its format limit.'
    );
  // The names are checked next.
  const meta = Object.fromEntries(
    (db.prepare('SELECT name,value FROM ' + prefix + 'metadata').all() as { name: string; value: string }[]).map(x => [
      x.name,
      x.value
    ])
  ) as BackupHeader;
  check(
    Object.keys(meta).sort().join() === 'assetCount,created,digest,identity,manifest,recordCount',
    'Invalid backup metadata.'
  );
  check(
    Buffer.byteLength(meta.manifest) <= MAX_RECORD &&
      /^\d{4}-\d{2}-\d{2}T/.test(meta.created) &&
      Number.isFinite(Date.parse(meta.created)) &&
      /^[a-f0-9]{64}$/.test(meta.digest) &&
      (['recordCount', 'assetCount'] as const).every(
        k => /^(0|[1-9][0-9]*)$/.test(meta[k]) && Number.isSafeInteger(Number(meta[k]))
      ),
    'Invalid backup metadata values.'
  );
  const identity = JSON.parse(meta.identity);
  check(
    Array.isArray(identity) &&
      identity.length === 2 &&
      typeof identity[0] === 'string' &&
      Number.isSafeInteger(identity[1]) &&
      identity[1] >= 0,
    'Invalid backup identity.'
  );
  return meta;
}
function verify(file: string, options: BackupOptions = {}) {
  guard(options);
  const db = open(file, true);
  try {
    db.exec('BEGIN');
    const meta = header(db),
      keys = keysOf(meta.manifest),
      assets = new Set<string>(),
      digest = crypto.createHash('sha256');
    digest.update(JSON.stringify([VERSION, meta.created, meta.identity, meta.manifest]));
    let records = 0;
    for (const row of db.prepare('SELECT key,json,digest FROM records ORDER BY key').iterate() as Iterable<RecordRow>) {
      guard(options);
      check(keys.delete(row.key), 'Unreferenced or duplicate backup record.');
      check(hash(row.json) === row.digest, 'Backup record checksum mismatch.');
      const e = envelope(row.json);
      for (const ref of e.refs) assets.add(ref.hash);
      digest.update(JSON.stringify([row.key, row.digest]));
      records++;
      options.progress?.({ phase: 'Verifying records', done: records, total: Number(meta.recordCount) });
    }
    check(!keys.size && records === Number(meta.recordCount), 'Backup record count mismatch.');
    let count = 0;
    for (const row of db.prepare('SELECT hash,length(value) size FROM assets ORDER BY hash').iterate() as Iterable<AssetRow>) {
      guard(options);
      check(assets.delete(row.hash), 'Unreferenced backup attachment.');
      assetHash(db, '', row.hash, row.size, options);
      digest.update(JSON.stringify([row.hash, row.size]));
      count++;
      options.progress?.({ phase: 'Verifying photos and documents', done: count, total: Number(meta.assetCount) });
    }
    check(
      !assets.size && count === Number(meta.assetCount) && digest.digest('hex') === meta.digest,
      'Backup manifest checksum or attachment count mismatch.'
    );
    check(
      (db.prepare('PRAGMA quick_check').get() as { quick_check: string }).quick_check === 'ok',
      'Backup SQLite integrity check failed.'
    );
    guard(options);
    return { ...meta, identity: JSON.parse(meta.identity) as [string, number] };
  } finally {
    db.close();
  }
}
// A backup cut off by a crash or power cut leaves its temporary copy (as large as the collection) and
// journal behind. Each export clears such leftovers in its own folder once they are a day old; younger
// ones may belong to another computer writing to a shared folder right now.
const LEFTOVER = /^\.slotforge-backup-[0-9a-f-]{36}\.tmp(-journal)?$/;
function sweepLeftovers(folder: string, now = Date.now()) {
  let names;
  try {
    names = fs.readdirSync(folder);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of names) {
    if (!LEFTOVER.test(name)) continue;
    const file = path.join(folder, name);
    try {
      const stat = fs.lstatSync(file);
      if (stat.isFile() && now - stat.mtimeMs > 24 * 60 * 60 * 1000) {
        fs.unlinkSync(file);
        removed++;
      }
    } catch {
      /* Still in use or already gone. */
    }
  }
  return removed;
}
function exportBackup(source: string, destination: string, options: BackupOptions = {}) {
  check(fs.existsSync(source), 'Save the database before backing it up.');
  check(
    ![source, ...(options.protectedFiles || [])].some(f => sameFile(f, destination)),
    'Choose an export location outside the live database files.'
  );
  sweepLeftovers(path.dirname(destination));
  space(path.dirname(destination), fs.statSync(source).size * 1.2 + 16 * CHUNK, options);
  guard(options);
  const temp = path.join(path.dirname(destination), '.slotforge-backup-' + crypto.randomUUID() + '.tmp');
  let db: Database | null | undefined;
  try {
    fs.closeSync(fs.openSync(temp, 'wx'));
    db = open(temp);
    db.prepare('ATTACH DATABASE ? AS original').run(source);
    db.exec(
      `PRAGMA application_id=${APPLICATION};PRAGMA user_version=${VERSION};CREATE TABLE metadata(name TEXT PRIMARY KEY,value TEXT NOT NULL) STRICT;CREATE TABLE records(key TEXT PRIMARY KEY,json TEXT NOT NULL,digest TEXT NOT NULL) STRICT;CREATE TABLE assets(hash TEXT PRIMARY KEY,value BLOB NOT NULL) STRICT;BEGIN;`
    );
    const state = (name: string) =>
      (db!.prepare('SELECT value FROM original.state WHERE key=?').get(name) as { value: string } | undefined)?.value;
    check(
      !options.expectedIdentity || state('identity') === options.expectedIdentity,
      'Database changed before backup; try again.'
    );
    if (options.expectedEpoch && state('change_epoch') !== options.expectedEpoch)
      throw Object.assign(Error('The library was restored before backup. Refresh its recovery identity.'), {
        code: 'RECOVERY_CHANGED'
      });
    const manifest = state(options.previous ? 'previous_manifest' : 'manifest');
    check(manifest, 'There is no preceding saved revision yet.');
    check(Buffer.byteLength(manifest) <= MAX_RECORD, 'Backup manifest exceeds 32 MiB.');
    const keys = keysOf(manifest),
      assets = new Set<string>(),
      put = db.prepare('INSERT INTO records VALUES(?,?,?)'),
      // (Timing 2.4.0, speed) prepared once, not for every record: 27 s for the records of a large history
      undoOf = db.prepare('SELECT json FROM original.undo_records WHERE key=?'),
      rowOf = db.prepare('SELECT json FROM original.records WHERE key=?'),
      fieldsOf = db.prepare('SELECT path,json FROM original.record_fields WHERE record=?');
    let done = 0;
    for (const key of keys) {
      guard(options);
      const undo = options.previous ? (undoOf.get(key) as { json: string | null } | undefined) : null;
      let json;
      if (undo) {
        check(undo.json !== null, 'Previous revision has a missing record.');
        json = undo.json;
      } else {
        const row = rowOf.get(key) as { json: string } | undefined;
        check(row, 'Backup has a missing record.');
        json = F.merge(
          row.json,
          (fieldsOf.all(key) as { path: string; json: string }[]).map((f): [string, string] => [f.path, f.json])
        );
      }
      const e = envelope(json);
      put.run(key, json, hash(json));
      for (const ref of e.refs) assets.add(ref.hash);
      options.progress?.({ phase: 'Saving records', done: ++done, total: keys.size });
    }
    done = 0;
    for (const id of assets) {
      guard(options);
      const row = db.prepare('SELECT length(value) size FROM original.assets WHERE hash=?').get(id) as
        | { size: number }
        | undefined;
      check(row, 'Backup attachment is missing.');
      check(row.size <= MAX_ASSET, 'Backup attachment exceeds 28 MiB.');
      db.prepare('INSERT INTO assets SELECT hash,value FROM original.assets WHERE hash=?').run(id);
      options.progress?.({ phase: 'Saving photos and documents', done: ++done, total: assets.size });
    }
    const value = (key: string) =>
        JSON.parse((db!.prepare('SELECT json FROM records WHERE key=?').get(JSON.stringify([key])) as { json: string }).json)
          .value,
      identity = JSON.stringify([value('id'), value('revision')]),
      created = new Date().toISOString(),
      digest = crypto.createHash('sha256');
    digest.update(JSON.stringify([VERSION, created, identity, manifest]));
    for (const r of db.prepare('SELECT key,digest FROM records ORDER BY key').iterate() as Iterable<DigestRow>)
      digest.update(JSON.stringify([r.key, r.digest]));
    for (const a of db.prepare('SELECT hash,length(value) size FROM assets ORDER BY hash').iterate() as Iterable<AssetRow>)
      digest.update(JSON.stringify([a.hash, a.size]));
    for (const [k, v] of Object.entries({
      manifest,
      identity,
      created,
      recordCount: String(keys.size),
      assetCount: String(assets.size),
      digest: digest.digest('hex')
    }))
      db.prepare('INSERT INTO metadata VALUES(?,?)').run(k, v);
    db.exec('COMMIT');
    db.close();
    db = null;
    verify(temp, options);
    guard(options);
    check(
      ![source, ...(options.protectedFiles || [])].some(f => sameFile(f, destination)),
      'Choose an export location outside the live database files.'
    );
    if (options.exclusive) fs.linkSync(temp, destination);
    else fs.renameSync(temp, destination);
    return { path: destination, format: 'slotforge-portable-backup', version: VERSION };
  } finally {
    db?.close();
    for (const file of [temp, temp + '-journal']) if (fs.existsSync(file)) fs.unlinkSync(file);
  }
}
function stageBackup(source: string, destination: string, options: BackupOptions = {}): StagedBackup {
  check(!fs.existsSync(destination), 'Backup staging file already exists.');
  space(path.dirname(destination), fs.statSync(source).size * 3 + 64 * CHUNK, options);
  const meta = verify(source, options);
  guard(options);
  let db;
  try {
    S.write(destination, S.pack(require('./store.cjs').initial()), null);
    db = open(destination);
    db.prepare('ATTACH DATABASE ? AS archive').run(source);
    db.exec(
      'BEGIN;DELETE FROM undo_assets;DELETE FROM undo_records;DELETE FROM change_log;DELETE FROM records;DELETE FROM assets;DELETE FROM state;'
    );
    // Recheck the attached snapshot. The input may have been replaced since verification.
    const current = header(db, 'archive.');
    check(
      current.digest === meta.digest &&
        current.manifest === meta.manifest &&
        current.identity === JSON.stringify(meta.identity) &&
        current.created === meta.created,
      'Backup changed during staging.'
    );
    const checksum = crypto.createHash('sha256');
    checksum.update(JSON.stringify([VERSION, current.created, current.identity, current.manifest]));
    for (const r of db.prepare('SELECT key,digest FROM archive.records ORDER BY key').iterate() as Iterable<DigestRow>)
      checksum.update(JSON.stringify([r.key, r.digest]));
    for (const a of db
      .prepare('SELECT hash,length(value) size FROM archive.assets ORDER BY hash')
      .iterate() as Iterable<AssetRow>)
      checksum.update(JSON.stringify([a.hash, a.size]));
    check(checksum.digest('hex') === meta.digest, 'Backup changed during staging.');
    let done = 0;
    for (const row of db
      .prepare('SELECT hash,length(value) size FROM archive.assets ORDER BY hash')
      .iterate() as Iterable<AssetRow>) {
      guard(options);
      assetHash(db, 'archive.', row.hash, row.size, options);
      const value = Buffer.from(
          (db.prepare('SELECT value FROM archive.assets WHERE hash=?').get(row.hash) as { value: Uint8Array }).value
        ).toString('utf8'),
        m = lazy.metadata(value);
      check(lazy.valid(m, row.hash, row.size), 'Invalid backup attachment encoding.');
      const json = JSON.stringify(m);
      db.prepare('INSERT INTO assets SELECT hash,value,?,? FROM archive.assets WHERE hash=?').run(
        json,
        lazy.digest(json),
        row.hash
      );
      options.progress?.({ phase: 'Staging photos and documents', done: ++done, total: Number(meta.assetCount) });
    }
    done = 0;
    for (const row of db
      .prepare('SELECT key,json,digest FROM archive.records ORDER BY key')
      .iterate() as Iterable<RecordRow>) {
      guard(options);
      check(hash(row.json) === row.digest, 'Backup changed during staging.');
      const e = envelope(row.json),
        parts = JSON.parse(row.key);
      check(
        Array.isArray(parts) && parts.length > 0 && parts.every(p => typeof p === 'string'),
        'Invalid backup record key.'
      );
      const split = F.split(row.json);
      db.prepare('INSERT INTO records VALUES(?,?,?,?)').run(
        row.key,
        JSON.stringify(parts.slice(0, -1)),
        String(parts.at(-1)),
        split.header
      );
      for (const [p, j] of split.fields) db.prepare('INSERT INTO record_fields VALUES(?,?,?)').run(row.key, p, j);
      for (const id of new Set<string>(e.refs.map(r => r.hash)))
        db.prepare('INSERT INTO asset_refs VALUES(?,?)').run(row.key, id);
      options.progress?.({ phase: 'Staging records', done: ++done, total: Number(meta.recordCount) });
    }
    for (const [k, v] of Object.entries({
      manifest: meta.manifest,
      identity: JSON.stringify(meta.identity),
      change_epoch: crypto.randomUUID(),
      change_sequence: '0',
      field_floor: String(meta.identity[1])
    }))
      db.prepare('INSERT INTO state VALUES(?,?)').run(k, v);
    // Backups carry data, not SQL triggers. Restore the old-writer fence before
    // this staged merged library can become visible to another application.
    const release = require('./car-merge-fence.cjs').begin(db, {
      install: !!db.prepare('SELECT 1 FROM records WHERE bucket=? LIMIT 1').get('["mergeMappings"]')
    });
    release();
    db.exec('COMMIT');
    db.close();
    db = null;
    guard(options);
    // Validation includes domain references, stock invariants, received result
    // signatures and the existing collection cap, with original bodies lazy.
    let info: { databaseId: string; revision: number; name?: string; cars?: number } = {
        databaseId: meta.identity[0],
        revision: meta.identity[1]
      },
      kept = null;
    if (options.validate !== false) {
      options.progress?.({ phase: 'Validating collection', done: 0, total: 1 });
      const store = new (require('./store.cjs').Store)(destination);
      check(
        S.pack(store.data).manifest === meta.manifest,
        'Backup record identities do not match their collection paths.'
      );
      check(store.expectedIdentity === JSON.stringify(meta.identity), 'Backup identity mismatch.');
      info = { ...info, name: store.data.settings.name, cars: store.data.cars.length };
      if (options.keepData) kept = store.data;
    }
    guard(options);
    const staged = { path: destination, sourceDigest: meta.digest, ...info };
    // (Timing 2.4.0, speed) the validated collection for a caller that uses it next (not part of the result): opening it again took over
    // a minute with a large history
    if (kept) Object.defineProperty(staged, 'data', { value: kept, enumerable: false });
    return staged;
  } catch (e) {
    db?.close();
    for (const file of [destination, destination + '-journal']) if (fs.existsSync(file)) fs.unlinkSync(file);
    throw e;
  }
}
const api = { exportBackup, stageBackup, verify, space, sweepLeftovers, VERSION, APPLICATION };
module.exports = api;
export type PortableBackupApi = typeof api;
