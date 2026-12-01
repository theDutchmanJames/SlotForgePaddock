'use strict';
import type {
  CompanionProvenance,
  EvidenceRow,
  LibraryOrigin,
  LibraryReader,
  LibraryStore,
  MergeCompanion
} from '../types/any-src-services.js';
const Q: import('./sqlite-query.cjs').SqliteQueryApi = require('./sqlite-query.cjs'),
  S: import('./scoped-write.cjs').ScopedWriteApi = require('./scoped-write.cjs'),
  M: import('./car-merge-settings.cjs').CarMergeSettingsApi = require('./car-merge-settings.cjs'),
  A: import('./car-merge-archive.cjs').CarMergeArchiveApi = require('./car-merge-archive.cjs');
/** A Timing settings query from Timing (through the shared library); identifiers() checks it. */
type SettingsInput = { sourceId: string; carId: string };
/** A Timing settings command; prepare() checks it. */
type SettingsCommand = SettingsInput & {
  databaseId?: string;
  recoveryId?: string;
  operationId?: string;
  action: string;
  expectedRevision?: number;
  expectedBindingToken?: string;
  set?: Record<string, unknown>;
};
const fail: (code: string, message: string) => never = (code, message) => {
  throw Object.assign(Error(message), { code });
};
function identifiers(input: SettingsInput) {
  if (
    !input ||
    !(['sourceId', 'carId'] as const).every(k => typeof input[k] === 'string' && /^[\w-]{1,100}$/.test(input[k]))
  )
    fail('INVALID_QUERY', 'Choose a source installation and car.');
}
function load(r: LibraryReader, input: SettingsInput) {
  identifiers(input);
  require('./car-merge-query.cjs').assertWritable(r, input.carId);
  const bindingId = M.id(input.sourceId, input.carId),
    stored: MergeCompanion | null = r.record(JSON.stringify(['mergeCompanions', 'id:' + bindingId]));
  let fields: Record<string, unknown> = {},
    provenance: Record<string, CompanionProvenance> = {},
    localCarId = input.carId;
  if (stored) {
    fields = stored.fields;
    provenance = stored.provenance;
    localCarId = stored.localCarId;
  } else {
    const keys = r.db
      .prepare(
        // (Timing 2.4.0, speed) the car's few origins through the field index, in the order the bucket index gave them (identity, then
        // row): going through every origin of the library took 60 ms a car with 2,500 races, 3 s for a page of the car list
        `SELECT o.key FROM record_fields c CROSS JOIN records o ON o.key=c.record JOIN record_fields s ON s.record=o.key AND s.path='["sourceId"]' AND s.json=?1
 WHERE c.path='["carId"]' AND c.json=?2 AND length(c.json)<=512 AND o.bucket='["libraryOrigins"]' ORDER BY o.identity,o.rowid`
      )
      .all(JSON.stringify(input.sourceId), JSON.stringify(input.carId)) as { key: string }[];
    const origins = keys.map((k: { key: string }): LibraryOrigin => r.record(k.key)).filter((o: LibraryOrigin) => o.entity === 'car');
    const extras = origins
      .map((o: LibraryOrigin): EvidenceRow | null =>
        r.record(
          JSON.stringify([
            'libraryExtras',
            'id:extra-' + require('./timing-integration.cjs').digest(['timing.carExtras', o.sourceId, o.originalId])
          ])
        )
      )
      .filter(Boolean) as EvidenceRow[];
    const states = M.states({ libraryOrigins: origins, libraryExtras: extras }, input.carId, input.sourceId);
    const ids = [...new Set<string>(states.map(s => s.localCarId))];
    if (ids.length === 1) localCarId = ids[0];
    for (const key of M.fields) {
      const b = M.baseline(states, key);
      if (b.ambiguous)
        fail(
          'SETTINGS_CONFLICT',
          'Several original Timing records disagree on ' + M.labels[key] + '. Resolve their values in merge Review.'
        );
      if (b.present) fields[key] = b.value;
      provenance[key] = { kind: b.present ? 'main' : 'default', carId: input.carId, origins: b.origins };
    }
  }
  M.validateFields(fields);
  const revision = stored?.revision || 0,
    bindingToken = A.digest({ bindingId, localCarId, revision, fields, provenance });
  return {
    stored,
    value: {
      version: 1,
      databaseId: r.id,
      recoveryId: r.epoch,
      mergeRevision: r.merges.revision,
      carId: input.carId,
      sourceId: input.sourceId,
      bindingId,
      localCarId,
      revision,
      bindingToken,
      fields,
      effective: M.effective(fields),
      provenance
    }
  };
}
function read(store: LibraryStore, input: SettingsInput) {
  identifiers(input);
  if (Object.keys(input).some(k => !['carId', 'sourceId'].includes(k)))
    fail('INVALID_QUERY', 'Unknown Timing settings query option.');
  return Q.read(store, null, (r: LibraryReader) => load(r, input).value).value;
}
function prepare(store: LibraryStore, options: { installationId: string }, input: SettingsCommand) {
  identifiers(input);
  if (input.sourceId !== options.installationId)
    fail('SOURCE_MISMATCH', 'Timing settings belong to this installation only.');
  if (
    Object.keys(input).some(
      k =>
        ![
          'databaseId',
          'recoveryId',
          'operationId',
          'sourceId',
          'carId',
          'action',
          'expectedRevision',
          'expectedBindingToken',
          'set'
        ].includes(k)
    ) ||
    !['bind', 'patch'].includes(input.action)
  )
    fail('INVALID_OPERATION', 'Choose bind or patch for Timing settings.');
  const set = input.set === undefined ? {} : input.set;
  M.validateFields(set);
  if (input.action === 'bind' && Object.keys(set).length)
    fail('INVALID_OPERATION', 'Binding does not change settings.');
  const { stored, value } = Q.read(store, null, (r: LibraryReader) => load(r, input)).value;
  if (input.expectedRevision !== value.revision || input.expectedBindingToken !== value.bindingToken)
    fail('REVISION_CONFLICT', 'Timing settings changed. Reopen the editor before saving.');
  if (input.action === 'bind' && stored) return { noop: true, result: value };
  const fields = { ...value.fields, ...set },
    provenance = { ...value.provenance };
  for (const k of Object.keys(set)) provenance[k] = { kind: 'edit', carId: input.carId, sourceId: input.sourceId };
  const row = {
    id: value.bindingId,
    carId: input.carId,
    sourceId: input.sourceId,
    localCarId: value.localCarId,
    revision: value.revision + 1,
    fields,
    provenance,
    ...(stored?.mergeId ? { mergeId: stored.mergeId } : {})
  };
  const before: import('../types/domain.js').Collection & { mergeCompanions?: MergeCompanion[] } = S.context(
    store,
    '@history-import'
  ).data;
  before.mergeCompanions = stored ? [stored] : [];
  const after = { ...before, revision: before.revision + 1, mergeCompanions: [row] };
  const result = {
    ...value,
    revision: row.revision,
    fields,
    effective: M.effective(fields),
    provenance,
    bindingToken: A.digest({
      bindingId: row.id,
      localCarId: row.localCarId,
      revision: row.revision,
      fields,
      provenance
    })
  };
  return S.prepare(store, before, after, result);
}
const api = { read, prepare, load };
module.exports = api;
export type CarMergeSettingsStoreApi = typeof api;
