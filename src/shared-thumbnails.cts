'use strict';
// Disposable, shared derivatives. Never modifies the collection or its revision.
type LibraryInput = import('../types/any-src-services.js').LibraryInput;
type DatabaseSync = import('node:sqlite').DatabaseSync;
/** A row of the thumbnail cache: the thumbnail, or a lease while one app makes it. */
interface ThumbnailRow {
  key: string;
  data: string | null;
  digest: string | null;
  lease: string | null;
  expires: number;
}
/** What read() found in the cache: the thumbnail, a lease to make it, or that another app is making it. */
type CacheAnswer =
  | { key: string; data: string; lease?: undefined; pending?: undefined }
  | { key: string; pending: true; data?: undefined; lease?: undefined }
  | { key: string; lease: import('node:crypto').UUID; data?: undefined; pending?: undefined };
/**
 * What read() answers: no photograph (or not the expected one), the cached thumbnail, that another app is making it,
 * or a lease with the photograph to make it from (then storeResult() takes the thumbnail).
 */
export type ThumbnailReply =
  | { data: null; key?: undefined; lease?: undefined; pending?: undefined; source?: undefined }
  | (Exclude<CacheAnswer, { lease: import('node:crypto').UUID }> & { source?: undefined })
  | (Extract<CacheAnswer, { lease: import('node:crypto').UUID }> & { source: string });
const fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path'),
  crypto: typeof import('node:crypto') = require('node:crypto');
const { DatabaseSync }: typeof import('node:sqlite') = require('node:sqlite'),
  Q: import('./sqlite-query.cjs').SqliteQueryApi = require('./sqlite-query.cjs'),
  lazy: import('./lazy-assets.cjs').LazyAssetsApi = require('./lazy-assets.cjs');
const FORMAT = 'png-512-v1',
  MAX_BYTES = 2 * 1024 * 1024,
  LEASE_MS = 60000;
const digest = (b: import('node:crypto').BinaryLike) => crypto.createHash('sha256').update(b).digest('hex');
function valid(data: unknown) {
  if (
    typeof data !== 'string' ||
    data.length > MAX_BYTES * 1.4 ||
    !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(data)
  )
    return false;
  const b = Buffer.from(data.slice(22), 'base64');
  return (
    b.length <= MAX_BYTES &&
    b.length >= 33 &&
    b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
    b.toString('ascii', 12, 16) === 'IHDR' &&
    b.readUInt32BE(16) > 0 &&
    b.readUInt32BE(16) <= 512 &&
    b.readUInt32BE(20) > 0 &&
    b.readUInt32BE(20) <= 512
  );
}
function cache<T>(root: string, fn: (db: DatabaseSync) => T) {
  const folder = path.join(root, 'thumbnails', FORMAT);
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(folder, 'cache.sqlite'), { timeout: 5000 });
  try {
    db.exec(
      'CREATE TABLE IF NOT EXISTS thumbnails (key TEXT PRIMARY KEY,data TEXT,digest TEXT,lease TEXT,expires INTEGER NOT NULL DEFAULT 0);'
    );
    return fn(db);
  } finally {
    db.close();
  }
}
function read(
  store: import('../types/any-src-services.js').LibraryStore,
  root: string,
  input: LibraryInput
): ThumbnailReply {
  if (!input || typeof input.carId !== 'string' || !/^[\w-]{1,100}$/.test(input.carId))
    throw Error('Choose a car for its thumbnail.');
  if (input.expectedHash !== undefined && !/^[a-f0-9]{64}$/.test(input.expectedHash))
    throw Error('Invalid expected photograph hash.');
  return Q.read(store, input.token, (r: import('../types/any-src-services.js').LibraryReader): ThumbnailReply => {
    const car = r.one('cars', input.carId);
    if (!car) throw Object.assign(Error('Car no longer exists.'), { code: 'CAR_NOT_FOUND' });
    const asset = lazy.property(car, 'picture'),
      source = asset ? null : car.picture;
    if (!asset && !source) return { data: null };
    const key = asset?.meta.hash || digest(source);
    // Immutable media URLs must never receive a newer photograph's derivative.
    if (input.expectedHash && input.expectedHash !== key) return { data: null };
    const result = cache(root, (db): CacheAnswer => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const row = db.prepare('SELECT * FROM thumbnails WHERE key=?').get(key) as ThumbnailRow | undefined;
        if (row?.data && digest(row.data) === row.digest && valid(row.data)) {
          db.exec('COMMIT');
          return { key, data: row.data };
        }
        if (row?.lease && row.expires > Date.now()) {
          db.exec('COMMIT');
          return { key, pending: true };
        }
        const lease = crypto.randomUUID();
        db.prepare(
          'INSERT INTO thumbnails(key,lease,expires) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET data=NULL,digest=NULL,lease=excluded.lease,expires=excluded.expires'
        ).run(key, lease, Date.now() + LEASE_MS);
        db.exec('COMMIT');
        return { key, lease };
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    });
    if (!result.lease) return result;
    try {
      return { ...result, source: asset ? asset.read() : source };
    } catch (e) {
      storeResult(root, { ...result, data: null });
      throw e;
    }
  }).value;
}
function storeResult(root: string, input: LibraryInput) {
  if (
    !input ||
    !/^[a-f0-9]{64}$/.test(input.key) ||
    typeof input.lease !== 'string' ||
    !/^[a-f0-9-]{36}$/.test(input.lease) ||
    (input.data !== null && !valid(input.data))
  )
    throw Error('Invalid shared thumbnail result.');
  return cache(root, db => ({
    stored:
      db
        .prepare('UPDATE thumbnails SET data=?,digest=?,lease=NULL,expires=0 WHERE key=? AND lease=?')
        .run(input.data, input.data ? digest(input.data) : null, input.key, input.lease).changes === 1
  }));
}
const api = { read, storeResult, valid, FORMAT };
module.exports = api;
export type SharedThumbnailsApi = typeof api;
