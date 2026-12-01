'use strict';
// V8 can sample the same prefix when hashing long strings. Photo variants with
// a common prefix then make a plain Map perform repeated full-string comparisons.
// Partition by length and distributed samples; always compare the complete key
// inside the bucket. Samples are an index, never an integrity/validation check.
interface Entry<V> {
  key: string;
  value: V;
}
class StringCache<V = unknown> {
  declare buckets: Map<string, Map<string, Entry<V>>>;
  declare order: Set<Entry<V>>;
  constructor() {
    this.clear();
  }
  clear() {
    this.buckets = new Map();
    this.order = new Set();
  }
  key(value: string): string {
    if (typeof value !== 'string' || value.length < 4096) return value;
    const middle = Math.floor(value.length / 2);
    return value.length + ':' + value.slice(0, 64) + value.slice(middle, middle + 64) + value.slice(-128);
  }
  entry(value: string): Entry<V> | undefined {
    return this.buckets.get(this.key(value))?.get(value);
  }
  get(value: string): V | undefined {
    return this.entry(value)?.value;
  }
  has(value: string): boolean {
    return !!this.entry(value);
  }
  set(key: string, value: V): this {
    const index = this.key(key);
    let bucket = this.buckets.get(index);
    if (!bucket) this.buckets.set(index, (bucket = new Map()));
    const previous = bucket.get(key);
    if (previous) previous.value = value;
    else {
      const entry = { key, value };
      bucket.set(key, entry);
      this.order.add(entry);
    }
    return this;
  }
  delete(key: string): boolean {
    const index = this.key(key),
      bucket = this.buckets.get(index),
      entry = bucket?.get(key);
    if (!entry) return false;
    bucket!.delete(key);
    if (!bucket!.size) this.buckets.delete(index);
    this.order.delete(entry);
    return true;
  }
  get size(): number {
    return this.order.size;
  }
  *keys(): Generator<string> {
    for (const entry of this.order) yield entry.key;
  }
  *entries(): Generator<[string, V]> {
    for (const entry of this.order) yield [entry.key, entry.value];
  }
  [Symbol.iterator](): Generator<[string, V]> {
    return this.entries();
  }
}
const api = { StringCache };
export type { StringCache };
module.exports = api;
export type StringCacheApi = typeof api;
