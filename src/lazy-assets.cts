'use strict';
// Internal accessors are never accepted from JSON or exposed on the wire.
// Normal JSON serialization still materializes the exact original string.
import type { AssetMeta, LazyAsset } from '../types/any-src-services.js';
const crypto: typeof import('node:crypto') = require('node:crypto'),
  path: typeof import('node:path') = require('node:path');
// A getter's asset. Looked up with whatever a property descriptor holds (undefined for a plain value,
// which a WeakMap answers with undefined).
const getters: { get(getter: unknown): LazyAsset | undefined; set(getter: () => string, a: LazyAsset): unknown } =
    new WeakMap<() => string, LazyAsset>(),
  sources = new Map<string, Map<string, WeakRef<LazyAsset>>>(),
  cache = new Map<string, string>(),
  handles = new WeakSet<object>();
let cacheBytes = 0,
  reads = 0;
const LIMIT = 32 * 1024 * 1024;
const digest = (value: import('node:crypto').BinaryLike) => crypto.createHash('sha256').update(value).digest('hex');
function metadata(value: string): AssetMeta {
  const image = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(value),
    body = image ? image[2] : value,
    bytes = Buffer.from(body, 'base64');
  let width: number | null = null,
    height: number | null = null;
  if (
    image?.[1] === 'image/png' &&
    bytes.length >= 24 &&
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) {
    width = bytes.readUInt32BE(16);
    height = bytes.readUInt32BE(20);
  }
  if (image?.[1] === 'image/jpeg' && bytes[0] === 255 && bytes[1] === 216) {
    let i = 2;
    while (i + 4 < bytes.length) {
      if (bytes[i++] !== 255) break;
      while (i < bytes.length && bytes[i] === 255) i++;
      if (i + 3 > bytes.length) break;
      const marker = bytes[i++];
      if (marker === 217 || marker === 218) break;
      if (marker === 1 || (marker >= 208 && marker <= 215)) continue;
      const n = bytes.readUInt16BE(i);
      if (n < 2 || i + n > bytes.length) break;
      if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker) && n >= 7) {
        height = bytes.readUInt16BE(i + 3);
        width = bytes.readUInt16BE(i + 5);
        break;
      }
      i += n;
    }
  }
  if (
    image?.[1] === 'image/webp' &&
    bytes.length >= 30 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    const kind = bytes.toString('ascii', 12, 16);
    if (kind === 'VP8X') {
      width = 1 + bytes.readUIntLE(24, 3);
      height = 1 + bytes.readUIntLE(27, 3);
    } else if (kind === 'VP8L' && bytes[20] === 47) {
      const bits = bytes.readUInt32LE(21);
      width = (bits & 16383) + 1;
      height = ((bits >>> 14) & 16383) + 1;
    } else if (kind === 'VP8 ' && bytes[23] === 157 && bytes[24] === 1 && bytes[25] === 42) {
      width = bytes.readUInt16LE(26) & 16383;
      height = bytes.readUInt16LE(28) & 16383;
    }
  }
  return {
    hash: digest(value),
    chars: value.length,
    encodedBytes: Buffer.byteLength(value),
    mime: image?.[1] || null,
    bytes: bytes.length,
    width: width || null,
    height: height || null,
    photo: !!image,
    canonical: bytes.toString('base64') === body,
    head: bytes.subarray(0, 16).toString('hex')
  };
}
function valid(meta: any, hash: string, size: unknown): unknown { // any: parsed JSON, checked below
  return (
    meta &&
    meta.hash === hash &&
    Number.isSafeInteger(meta.chars) &&
    meta.chars > 0 &&
    meta.encodedBytes === size &&
    meta.chars === size &&
    Number.isSafeInteger(meta.bytes) &&
    meta.bytes >= 0 &&
    typeof meta.photo === 'boolean' &&
    typeof meta.canonical === 'boolean' &&
    typeof meta.head === 'string' &&
    /^[a-f0-9]{0,32}$/.test(meta.head) &&
    (!meta.photo || ['image/png', 'image/jpeg', 'image/webp'].includes(meta.mime)) &&
    (['width', 'height'] as const).every(k => meta[k] === null || (Number.isSafeInteger(meta[k]) && meta[k] > 0))
  );
}
// Verified attachment descriptions, remembered per collection file and change epoch.
//
// In the assets table the description (meta) is stored after the attachment itself, so
// SQLite has to read through the whole photograph (megabytes) to reach it: about 2 ms per
// photo, on every page that shows cars. An attachment is identified by the hash of its
// content, so a description that passed the integrity check stays true for that hash. The
// caller still checks that the attachment exists, which only touches the index.
const verified = new Map<string, AssetMeta>(),
  VERIFIED_LIMIT = 50000;
const verifiedKey = (file: string, epoch: string, hash: string) => sourceKey(file) + '|' + epoch + '|' + hash;
function remembered(file: string, epoch: unknown, hash: string) {
  return typeof epoch === 'string' && epoch ? verified.get(verifiedKey(file, epoch, hash)) : undefined;
}
function remember(file: string, epoch: unknown, hash: string, meta: AssetMeta) {
  if (typeof epoch !== 'string' || !epoch) return meta;
  if (verified.size >= VERIFIED_LIMIT) verified.delete(verified.keys().next().value!);
  verified.set(verifiedKey(file, epoch, hash), Object.freeze(meta));
  return meta;
}
function sourceKey(file: string) {
  const full = path.resolve(file);
  return process.platform === 'win32' ? full.toLowerCase() : full;
}
function asset(file: string, meta: AssetMeta): LazyAsset {
  const source = sourceKey(file);
  let table = sources.get(source);
  if (!table) sources.set(source, (table = new Map<string, WeakRef<LazyAsset>>()));
  let a = table.get(meta.hash)?.deref();
  if (a) return a;
  const key = source + '|' + meta.hash;
  a = {
    file,
    meta,
    key,
    read() {
      let value = cache.get(key);
      if (value) {
        cache.delete(key);
        cache.set(key, value);
        return value;
      }
      value = require('./sqlite-storage.cjs').readAsset(file, meta.hash) as string;
      reads++;
      const cost = value.length * 2;
      if (cost <= LIMIT) {
        while (cacheBytes + cost > LIMIT && cache.size) {
          const first = cache.keys().next().value!;
          cacheBytes -= cache.get(first)!.length * 2;
          cache.delete(first);
        }
        cache.set(key, value);
        cacheBytes += cost;
      }
      return value;
    }
  };
  handles.add(a);
  table.set(meta.hash, new WeakRef(a));
  return a;
}
function attach<T extends object>(object: T, key: PropertyKey, a: LazyAsset): T {
  const get = () => a.read();
  getters.set(get, a);
  Object.defineProperty(object, key, {
    enumerable: true,
    configurable: true,
    get,
    set(value: unknown) {
      Object.defineProperty(object, key, { enumerable: true, configurable: true, writable: true, value });
    }
  });
  return object;
}
// The asset behind a property, if it is one (nothing for a missing object or a plain value).
function property(object: {} | null | undefined, key: PropertyKey): LazyAsset | null | undefined {
  return object && getters.get(Object.getOwnPropertyDescriptor(object, key)?.get);
}
function copyProperty<T extends object>(
  target: T,
  key: string | number,
  source: { [key: string]: unknown },
  from: string | number = key
): T {
  const a = property(source, from);
  if (a) attach(target, key, a);
  else
    Object.defineProperty(target, key, { enumerable: true, configurable: true, writable: true, value: source[from] });
  return target;
}
function copyPhoto<T extends { [key: string]: unknown }>(
  target: T,
  key: string | number,
  source: { [key: string]: unknown },
  validator: (value: unknown) => unknown,
  from: string | number = key
): T {
  const a = property(source, from);
  if (a) {
    if (!a.meta.photo || a.meta.chars > 12 * 1024 * 1024) throw Error('Invalid stored photograph metadata.');
    attach(target, key, a);
  } else (target as { [key: string]: unknown })[key] = validator(source[from]);
  return target;
}
function pins(file: string) {
  const table = sources.get(sourceKey(file)),
    result: string[] = [];
  if (table)
    for (const [hash, ref] of table) {
      if (ref.deref()) result.push(hash);
      else table.delete(hash);
    }
  return result;
}
function stats() {
  return { reads, cacheBytes, cacheLimit: LIMIT };
}
function clearCache() {
  cache.clear();
  verified.clear();
  cacheBytes = 0;
  reads = 0;
}
function adopt(data: object, file: string, packed: { records: { key: string; json: string }[] }, metadata: AssetMeta[]) {
  const byHash = new Map<string, AssetMeta>(metadata.map((m): [string, AssetMeta] => [m.hash, m]));
  for (const row of packed.records) {
    const route = JSON.parse(row.key);
    let parent: any = data; // any: walked along a route parsed from the collection file
    for (let i = 0; i < route.length - 1; i++) parent = parent[route[i]];
    const last = route.at(-1),
      index = Array.isArray(parent)
        ? last.startsWith('id:')
          ? parent.findIndex(r => r?.id === last.slice(3))
          : last.startsWith('session:')
            ? parent.findIndex(
                r => r?.payload && JSON.stringify([r.payload.source.id, r.payload.sessionId]) === last.slice(8)
              )
            : Number(last.slice(6))
        : last;
    let record = property(parent, index) ? null : parent[index];
    for (const ref of JSON.parse(row.json).refs) {
      if (!ref.path.length) {
        const m = byHash.get(ref.hash);
        if (m && property(parent, index)?.file !== file) attach(parent, index, asset(file, m));
        continue;
      }
      let owner = record;
      for (const k of ref.path.slice(0, -1)) owner = owner[k];
      const key = ref.path.at(-1),
        m = byHash.get(ref.hash);
      if (m && property(owner, key)?.file !== file) attach(owner, key, asset(file, m));
    }
  }
}
const api = {
  metadata,
  valid,
  remembered,
  remember,
  asset,
  isAsset: (value: unknown): value is LazyAsset => !!value && typeof value === 'object' && handles.has(value),
  attach,
  property,
  copyProperty,
  copyPhoto,
  pins,
  stats,
  clearCache,
  digest,
  adopt
};
module.exports = api;
export type LazyAssetsApi = typeof api;
