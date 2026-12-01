'use strict';
// Internal worker transport only. Keep lazy originals out of structuredClone:
// its getter evaluation would otherwise read photographs on the UI thread.
const lazy = require('./lazy-assets.cjs');
function pack(value: any) {
  const assets: any[] = [];
  function walk(v: any, path: any[] = []) {
    if (!v || typeof v !== 'object' || ArrayBuffer.isView(v)) return v;
    const out = Array.isArray(v) ? [] : {};
    for (const k of Object.keys(v)) {
      const a = lazy.property(v, k);
      const next = a ? null : walk(v[k], [...path, k]);
      Object.defineProperty(out, k, { value: next, enumerable: true, configurable: true, writable: true });
      if (a) assets.push({ path: [...path, k], file: a.file, meta: a.meta });
    }
    return out;
  }
  return { value: walk(value), assets };
}
function unpack(envelope: any) {
  for (const a of envelope.assets) {
    let owner = envelope.value;
    for (const k of a.path.slice(0, -1)) owner = owner[k];
    lazy.attach(owner, a.path.at(-1), lazy.asset(a.file, a.meta));
  }
  return envelope.value;
}
const api = { pack, unpack };
module.exports = api;
export type DomainTransfer = typeof api;
