'use strict';
// Private Phase 2 storage primitive. No renderer, IPC or HTTP entry point.
import type { ArchiveNode, MergeArchive, MergeChunk, MergeGraph } from '../types/any-src-services.js';
const { cloneJSON: clone }: import('./json-data.cjs').JsonData = require('./json-data.cjs'),
  lazy: import('./lazy-assets.cjs').LazyAssetsApi = require('./lazy-assets.cjs');
const crypto: typeof import('node:crypto') = require('node:crypto');
// Hash asset identities without loading their bodies. This also makes a digest
// identical before and after SQLite replaces inline media with lazy references.
function normalized(value: unknown, key?: string | number): unknown[] {
  if (value === undefined) return ['undefined'];
  if (
    typeof value === 'string' &&
    (require('./json-encoding.cjs').isPhoto(value) ||
      (key === 'data' && value.length >= 1024 && /^[A-Za-z0-9+/=]+$/.test(value)))
  )
    return ['asset', lazy.digest(value)];
  if (Array.isArray(value))
    return [
      'array',
      Array.from({ length: value.length }, (_, i): unknown[] => {
        const a = lazy.property(value, i);
        return a ? ['asset', a.meta.hash] : normalized(value[i], i);
      })
    ];
  if (value && typeof value === 'object')
    return [
      'object',
      Object.keys(value)
        .sort()
        .map((k): unknown[] => {
          const a = lazy.property(value, k);
          return [k, a ? ['asset', a.meta.hash] : normalized((value as Record<string, unknown>)[k], k)];
        })
    ];
  return [typeof value, value];
}
const digest = (value: unknown) =>
  crypto
    .createHash('sha256')
    .update(JSON.stringify(normalized(value)))
    .digest('hex');
function freeze(graph: Record<string, unknown>, archiveId: string) {
  const chunks: MergeChunk[] = [];
  function leaf(value: unknown, path: (string | number)[]): ArchiveNode {
    const id = 'chunk-' + digest([archiveId, path]);
    chunks.push({ id, archiveId, value: clone(value), digest: digest(value) });
    return { chunk: id };
  }
  function member<K extends string | number>(value: Record<K, unknown>, key: K, path: (string | number)[]): ArchiveNode {
    const asset = lazy.property(value, key);
    if (asset) {
      const holder: Record<string, unknown> = {};
      lazy.attach(holder, 'data', asset);
      return { asset: leaf(holder, path) };
    }
    const raw = value[key];
    if (key === 'data' && typeof raw === 'string' && raw.length >= 1024 && /^[A-Za-z0-9+/=]+$/.test(raw))
      return { asset: leaf({ data: raw }, path) };
    return node(raw, path);
  }
  function node(value: unknown, path: (string | number)[] = []): ArchiveNode {
    // Split large evidence at actual JSON boundaries; no base64 re-encoding or
    // unbounded single archive envelope. Lazy media remains owned by its chunk.
    const bytes = Buffer.byteLength(JSON.stringify(normalized(value)));
    if (bytes > 1024 * 1024 && value && typeof value === 'object') {
      if (Array.isArray(value))
        return { array: Array.from({ length: value.length }, (_, i): ArchiveNode => member(value, i, [...path, i])) };
      return { object: Object.keys(value).map((k): [string, ArchiveNode] => [k, member(value as Record<string, unknown>, k, [...path, k])]) };
    }
    if (bytes > 24 * 1024 * 1024)
      throw Object.assign(Error('An archive value exceeds the existing record limit.'), {
        code: 'MERGE_ARCHIVE_LIMIT'
      });
    return leaf(value, path);
  }
  // Each graph collection starts separately, avoiding a single giant snapshot.
  const tree: ArchiveNode = {
    object: Object.keys(graph).map(k => [
      k,
      Array.isArray(graph[k]) ? { array: graph[k].map((v, i): ArchiveNode => node(v, [k, i])) } : node(graph[k], [k])
    ])
  };
  return { chunks, tree, digest: digest(graph) };
}
/** A stored archive record holds a frozen car graph (src/car-merge-model.cjs archive()). */
function thaw(archive: MergeArchive, chunks: MergeChunk[]): MergeGraph;
/** Any frozen value: thaw() reads only the archive's id, tree and digest. */
function thaw(archive: Pick<MergeArchive, 'id' | 'tree' | 'digest'>, chunks: MergeChunk[]): unknown;
function thaw(archive: Pick<MergeArchive, 'id' | 'tree' | 'digest'>, chunks: MergeChunk[]) {
  const rows = new Map<string, MergeChunk>(chunks.filter(c => c.archiveId === archive.id).map(c => [c.id, c])),
    used = new Set<string>();
  function member<K extends string | number>(out: Record<K, unknown>, key: K, n: ArchiveNode) {
    if (n.asset) {
      const holder = node(n.asset) as Record<string, unknown>;
      lazy.copyProperty(out, key, holder, 'data');
    } else Object.defineProperty(out, key, { value: node(n), enumerable: true, writable: true, configurable: true });
  }
  function node(n: ArchiveNode): unknown {
    if (n.chunk) {
      const row = rows.get(n.chunk);
      if (!row || used.has(row.id) || digest(row.value) !== row.digest)
        throw Error('Merge archive integrity check failed.');
      used.add(row.id);
      return clone(row.value);
    }
    if (n.array) {
      const out: unknown[] = [];
      n.array.forEach((v, i) => member(out, i, v));
      return out;
    }
    if (n.object) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of n.object) member(out, k, v);
      return out;
    }
    throw Error('Invalid merge archive directory.');
  }
  const value = node(archive.tree);
  if (used.size !== rows.size || digest(value) !== archive.digest) throw Error('Merge archive integrity check failed.');
  return value;
}
const api = { digest, normalized, freeze, thaw };
module.exports = api;
export type CarMergeArchiveApi = typeof api;
