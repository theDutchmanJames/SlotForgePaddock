'use strict';
const { isDeepStrictEqual }: typeof import('node:util') = require('node:util');
const { cloneJSON }: import('./json-data.cjs').JsonData = require('./json-data.cjs');
/** One change between two manifests: a spliced array range, or a replaced value. */
interface ManifestDelta {
  path: (string | number)[];
  splice?: { start: number; remove: number; items: unknown[] };
  value?: unknown;
}
// Internal manifest deltas. A history insertion stores one splice, not the IDs
// of every existing event. Public protocols must negotiate their own schema.
function delta(before: unknown, after: unknown, path: (string | number)[] = [], out: ManifestDelta[] = []): ManifestDelta[] {
  if (isDeepStrictEqual(before, after)) return out;
  if (Array.isArray(before) && Array.isArray(after)) {
    if (before.length === after.length) {
      for (let i = 0; i < after.length; i++) delta(before[i], after[i], [...path, i], out);
      return out;
    }
    let start = 0,
      end = 0;
    while (start < before.length && start < after.length && isDeepStrictEqual(before[start], after[start])) start++;
    while (
      end < before.length - start &&
      end < after.length - start &&
      isDeepStrictEqual(before[before.length - 1 - end], after[after.length - 1 - end])
    )
      end++;
    out.push({
      path,
      splice: { start, remove: before.length - start - end, items: cloneJSON(after.slice(start, after.length - end)) }
    });
    return out;
  }
  if (
    before &&
    after &&
    typeof before === 'object' &&
    typeof after === 'object' &&
    !Array.isArray(before) &&
    !Array.isArray(after) &&
    isDeepStrictEqual(Object.keys(before), Object.keys(after))
  ) {
    for (const key of Object.keys(after))
      delta((before as Record<string, unknown>)[key], (after as Record<string, unknown>)[key], [...path, key], out);
    return out;
  }
  out.push({ path, value: cloneJSON(after) });
  return out;
}
const api = { delta };
module.exports = api;
export type SqliteDelta = typeof api;
export type { ManifestDelta };
