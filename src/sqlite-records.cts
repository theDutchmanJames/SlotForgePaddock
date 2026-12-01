'use strict';
const crypto: typeof import('node:crypto') = require('node:crypto');
const hash = (value: import('node:crypto').BinaryLike) => crypto.createHash('sha256').update(value).digest('hex');
/** A location inside a record value: object keys and array indexes. */
type JsonPath = (string | number)[];
/** A photo or document extracted from a record, stored once in the assets table by its hash. */
interface AssetRef {
  path: JsonPath;
  hash: string;
}
/** A stored record: its value with photos and documents replaced by null, and where they belong. */
interface RecordEnvelope {
  value: any; // any: parsed JSON (a stored record; its shape depends on the record key)
  refs: AssetRef[];
}
/** How a record header lays out its fields: an object of members, or one stored field. */
interface FieldShape {
  field?: string;
  object?: [string, FieldShape][];
}
// Object member order belongs to the shape. Each scalar/array value is stored
// separately, so changing one scalar updates one field rather than its neighbours.
// Arrays remain bounded values here; large lap arrays need their dedicated reader.
/** Splits a record's JSON into a header and its large fields. */
function split(json: string) {
  const envelope: RecordEnvelope = JSON.parse(json),
    fields: [string, string][] = [];
  function visit(value: unknown, path: string[] = []): FieldShape {
    if (value && typeof value === 'object' && !Array.isArray(value))
      return {
        object: Object.keys(value).map((key): [string, FieldShape] => [
          key,
          visit((value as Record<string, unknown>)[key], [...path, key])
        ])
      };
    const key = JSON.stringify(path);
    fields.push([key, JSON.stringify(value)]);
    return { field: key };
  }
  return {
    header: JSON.stringify({ shape: visit(envelope.value), refs: envelope.refs, digest: hash(json) }),
    fields,
    digest: hash(json)
  };
}
function reconstruct(header: string, fields: [string, string][]): { value: RecordEnvelope; json: string } {
  const entry: RecordEnvelope & { shape?: FieldShape; digest?: string } = JSON.parse(header);
  if (!Object.hasOwn(entry, 'shape')) return { value: entry, json: header };
  const values = new Map(fields),
    used = new Set<string>();
  function visit(shape: FieldShape): unknown {
    if (Object.hasOwn(shape, 'field')) {
      if (!values.has(shape.field!) || used.has(shape.field!))
        throw Error('SQLite field reference integrity check failed.');
      used.add(shape.field!);
      return JSON.parse(values.get(shape.field!) as string);
    }
    if (Array.isArray(shape.object)) return Object.fromEntries(shape.object.map(([key, node]) => [key, visit(node)]));
    throw Error('Invalid SQLite field shape.');
  }
  const value = { value: visit(entry.shape!), refs: entry.refs },
    json = JSON.stringify(value);
  if (used.size !== values.size || hash(json) !== entry.digest) throw Error('SQLite field integrity check failed.');
  return { value, json };
}
function merge(header: string, fields: [string, string][]) {
  return reconstruct(header, fields).json;
}
function decode(header: string, fields: [string, string][]) {
  return reconstruct(header, fields).value;
}
const api = { split, merge, decode, hash };
module.exports = api;
export type SqliteRecords = typeof api;
export type { JsonPath, AssetRef, RecordEnvelope, FieldShape };
