'use strict';
// Internal worker transport only. Keep lazy originals out of structuredClone:
// its getter evaluation would otherwise read photographs on the UI thread.
import type { AssetMeta } from '../types/any-src-services.js';
/** Where a lazy original was taken out of the copied tree, and how to read it again. */
interface PackedAsset {
  path: string[];
  file: string;
  meta: AssetMeta;
}
const lazy: import('./lazy-assets.cjs').LazyAssetsApi = require('./lazy-assets.cjs');
function pack(value: unknown) {
  const assets: PackedAsset[] = [];
  function walk(v: unknown, path: string[] = []): unknown {
    if (!v || typeof v !== 'object' || ArrayBuffer.isView(v)) return v;
    const out = Array.isArray(v) ? [] : {};
    for (const k of Object.keys(v)) {
      const a = lazy.property(v, k);
      const next = a ? null : walk((v as Record<string, unknown>)[k], [...path, k]);
      Object.defineProperty(out, k, { value: next, enumerable: true, configurable: true, writable: true });
      if (a) assets.push({ path: [...path, k], file: a.file, meta: a.meta });
    }
    return out;
  }
  return { value: walk(value), assets };
}
function unpack(envelope: { value: unknown; assets: PackedAsset[] }) {
  for (const a of envelope.assets) {
    let owner = envelope.value as Record<string, unknown>;
    for (const k of a.path.slice(0, -1)) owner = owner[k] as Record<string, unknown>;
    lazy.attach(owner, a.path.at(-1)!, lazy.asset(a.file, a.meta));
  }
  return envelope.value;
}
const api = { pack, unpack };
module.exports = api;
export type DomainTransfer = typeof api;
