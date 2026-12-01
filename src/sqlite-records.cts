'use strict';
const crypto = require('node:crypto');
const hash = (value: any) => crypto.createHash('sha256').update(value).digest('hex');
// Object member order belongs to the shape. Each scalar/array value is stored
// separately, so changing one scalar updates one field rather than its neighbours.
// Arrays remain bounded values here; large lap arrays need their dedicated reader.
/** Splits a record's JSON into a header and its large fields. */
function split(json: string) {
  const envelope = JSON.parse(json),
    fields: any[] = [];
  function visit(value: any, path: any[] = []): any {
    if (value && typeof value === 'object' && !Array.isArray(value))
      return { object: Object.keys(value).map((key): any => [key, visit(value[key], [...path, key])]) };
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
function reconstruct(header: string, fields: [string, string][]) {
  const entry = JSON.parse(header);
  if (!Object.hasOwn(entry, 'shape')) return { value: entry, json: header };
  const values = new Map(fields),
    used = new Set();
  function visit(shape: any): unknown {
    if (Object.hasOwn(shape, 'field')) {
      if (!values.has(shape.field) || used.has(shape.field))
        throw Error('SQLite field reference integrity check failed.');
      used.add(shape.field);
      return JSON.parse(values.get(shape.field) as string);
    }
    if (Array.isArray(shape.object)) return Object.fromEntries(shape.object.map(([key, node]: any) => [key, visit(node)]));
    throw Error('Invalid SQLite field shape.');
  }
  const value = { value: visit(entry.shape), refs: entry.refs },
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
