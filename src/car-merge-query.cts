'use strict';
// Snapshot-bound identity and contribution resolution. This reads only small
// mapping/decision records; it never hydrates cars, lap arrays or archives.
import type {
  LibraryOrigin,
  LibraryReader,
  LibraryStore,
  MergeContributionStatus,
  MergeIdentity,
  MergeInclusion,
  MergeIndex,
  MergeMapping,
  MergeMeta
} from '../types/any-src-services.js';
/** A SQL function as node:sqlite types it; the queries that call these pass text (or NULL where the parameter says so). */
type SqlFunction = (...args: import('node:sqlite').SQLOutputValue[]) => import('node:sqlite').SQLInputValue;
/** A contributions() query; each field is checked before use. */
type ContributionQuery = {
  sourceId: string;
  sessionId: string;
  offset?: number;
  limit?: number;
  token?: { id: string; revision: number; epoch: string };
};
const ID = /^[a-zA-Z0-9_-]{1,100}$/;
const rawParticipant = (id: string) => 'raw-car-' + require('./car-merge-archive.cjs').digest(id).slice(0, 48);
const fail: (code: string, message: string) => never = (code, message) => {
  throw Object.assign(Error(message), { code });
};
function install(reader: LibraryReader): MergeIndex {
  const db = reader.db,
    edges = new Map<string, MergeMapping>(),
    decisions = new Map<string, MergeInclusion[]>(),
    resolved = new Map<string, MergeContributionStatus>();
  const keys = db.prepare('SELECT key FROM records WHERE bucket=? ORDER BY key');
  for (const row of keys.all('["mergeMappings"]') as { key: string }[]) {
    const edge: MergeMapping = reader.record(row.key);
    if (edges.has(edge.retiredCarId)) fail('MERGE_LINEAGE_CONFLICT', 'Duplicate merge retirement.');
    edges.set(edge.retiredCarId, edge);
  }
  const meta: MergeMeta | null = edges.size ? reader.scalar('mergeMeta') : null;
  function path(id: string) {
    const chain = [],
      seen = new Set<string>();
    let current = id;
    while (edges.has(current)) {
      if (seen.has(current)) fail('MERGE_LINEAGE_CONFLICT', 'Merge identity cycle.');
      seen.add(current);
      const edge = edges.get(current)!;
      chain.push(edge);
      current = edge.mainCarId;
    }
    return { current, chain };
  }
  // Validate all chains once, before allowing queries to resolve any identity.
  for (const id of edges.keys()) path(id);
  const decisionRows = db.prepare(`SELECT r.key FROM records r JOIN record_fields f ON f.record=r.key
  WHERE r.bucket='["mergeInclusions"]' AND f.path='["key"]' AND f.json=? ORDER BY r.key`);
  function forContribution(key: string) {
    if (!decisions.has(key))
      decisions.set(
        key,
        (decisionRows.all(JSON.stringify(key)) as { key: string }[]).map((row: { key: string }): MergeInclusion => reader.record(row.key))
      );
    return decisions.get(key)!;
  }
  function contribution(
    sourceId: string,
    sessionId: string,
    participantId: string,
    originalCarId: string,
    format = 'timing-v1'
  ): MergeContributionStatus {
    const cacheKey = JSON.stringify([sourceId, sessionId, participantId, originalCarId, format]);
    if (resolved.has(cacheKey)) return resolved.get(cacheKey)!;
    const { current, chain } = path(originalCarId),
      key = JSON.stringify([sourceId, sessionId, participantId]);
    let status = 'included';
    if (edges.size) {
      const items = forContribution(key);
      if (items.some(i => i.originalCarId !== originalCarId || i.format !== format)) status = 'conflict';
      else
        for (const edge of chain) {
          const matches = items.filter(i => i.mergeId === edge.id);
          if (matches.length > 1) fail('MERGE_LINEAGE_CONFLICT', 'Duplicate contribution decision.');
          const item = matches[0];
          if (!item || item.status === 'pending') {
            status = 'pending';
            break;
          }
          if (item.status !== 'included') {
            status = 'excluded';
            break;
          }
        }
    }
    const result = { originalCarId, canonicalCarId: current, status, mergeIds: chain.map(e => e.id) };
    resolved.set(cacheKey, result);
    return result;
  }
  function identity(carId: string): MergeIdentity {
    if (typeof carId !== 'string' || !ID.test(carId)) fail('INVALID_QUERY', 'Choose a valid car identity.');
    const exists = (id: string) => !!db.prepare('SELECT 1 FROM records WHERE key=?').get(JSON.stringify(['cars', 'id:' + id]));
    if (!exists(carId)) fail('CAR_NOT_FOUND', 'Car no longer exists.');
    const { current, chain } = path(carId);
    if (!exists(current)) fail('MERGE_LINEAGE_CONFLICT', 'The main car is missing.');
    return {
      version: 1,
      databaseId: reader.id,
      recoveryId: reader.epoch,
      mergeRevision: meta?.revision || 0,
      requestedCarId: carId,
      canonicalCarId: current,
      state: chain.length ? 'merged' : 'current',
      mergeIds: chain.map(e => e.id)
    };
  }
  db.function('sf_history_car', { deterministic: true }, ((source: string, session: string, participant: string, car: string | null, format: string | null) => {
    if (car === null) return null;
    const result = contribution(source, session, participant, car, format || 'timing-v1');
    return result.status === 'included' ? result.canonicalCarId : null;
  }) as SqlFunction);
  db.function('sf_history_withdrawal', { deterministic: true }, ((source: string, session: string, carIds: string | null, target: string) => {
    const ids: string[] = JSON.parse(carIds || '[]');
    if (ids.includes(target) && !edges.has(target)) return 1;
    if (!edges.size) return 0;
    const rows = db
      .prepare(
        `SELECT r.key FROM records r JOIN record_fields f ON f.record=r.key
   WHERE r.bucket='["mergeInclusions"]' AND f.path='["key"]'
   AND json_extract(json_extract(f.json,'$'),'$[0]')=?
   AND json_extract(json_extract(f.json,'$'),'$[1]')=?`
      )
      .all(source, session) as { key: string }[];
    for (const row of rows) {
      const i: MergeInclusion = reader.record(row.key),
        tuple: string[] = JSON.parse(i.key);
      if (!ids.includes(i.originalCarId)) continue;
      const v = contribution(source, session, tuple[2], i.originalCarId, i.format);
      if (v.status === 'included' && v.canonicalCarId === target) return 1;
    }
    return 0;
  }) as SqlFunction);
  db.function('sf_original_car', { deterministic: true }, ((source: string, session: string, car: string | null) => {
    if (car === null) return null;
    const result = contribution(source, session, rawParticipant(car), car, 'raw-only');
    return result.status === 'included' ? result.canonicalCarId : null;
  }) as SqlFunction);
  reader.merges = {
    identity,
    contribution,
    active: edges.size > 0,
    revision: meta?.revision || 0,
    mappings: (input?: { limit?: number; cursor?: string | null }) =>
      require('./car-merge-model.cjs').mappingPage(
        {
          id: reader.id,
          mergeMeta: meta,
          mergeMappings: [...edges.values()].sort((a, b) => a.revision - b.revision || a.id.localeCompare(b.id))
        },
        reader.epoch,
        input
      ),
    originalIds: (target: string) =>
      edges.has(target) ? [] : [target, ...[...edges.keys()].filter(id => path(id).current === target)]
  };
  return reader.merges;
}
// These aliases are fixed internal SQL identifiers, never user input.
const owner = (s = 's', p = 'p') =>
  `sf_history_car(${s}.source,${s}.session,json_extract(${p}.value,'$.id'),json_extract(${p}.value,'$.carId'),coalesce(json_extract(${s}.json,'$.format'),'timing-v1'))`;
const rawMember = (record = 'r', ids = 'c.json') => `EXISTS(SELECT 1 FROM json_each(${ids}) j WHERE sf_original_car(
 (SELECT json_extract(ms.json,'$') FROM record_fields ms WHERE ms.record=${record}.key AND ms.path='["sourceId"]'),
 (SELECT json_extract(mn.json,'$') FROM record_fields mn WHERE mn.record=${record}.key AND mn.path='["sessionId"]'),j.value)=?)`;
function assertWritable(reader: LibraryReader, id: string) {
  const value = reader.merges.identity(id);
  if (value.state === 'merged')
    throw Object.assign(Error('This car was merged. Reopen the main car before making a new change.'), {
      code: 'CAR_MERGED',
      details: { identity: value }
    });
}
function contributions(store: LibraryStore, input: ContributionQuery) {
  const allowed = ['sourceId', 'sessionId', 'offset', 'limit', 'token'];
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some(k => !allowed.includes(k)) ||
    !ID.test(input.sourceId || '') ||
    !ID.test(input.sessionId || '')
  )
    fail('INVALID_QUERY', 'Choose a source and session identity.');
  const offset = input.offset ?? 0,
    limit = input.limit ?? 50;
  if (
    input.token !== undefined &&
    (!input.token ||
      typeof input.token !== 'object' ||
      Array.isArray(input.token) ||
      Object.keys(input.token).some(k => !['id', 'revision', 'epoch'].includes(k)) ||
      !ID.test(input.token.id || '') ||
      !ID.test(input.token.epoch || '') ||
      !Number.isSafeInteger(input.token.revision) ||
      input.token.revision < 0)
  )
    fail('INVALID_QUERY', 'Use the contribution page snapshot token unchanged.');
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100)
    fail('INVALID_QUERY', 'Choose a bounded contribution page.');
  if (offset && !input.token) fail('SNAPSHOT_REQUIRED', 'Continue with the first page token.');
  return require('./sqlite-query.cjs').read(store, input.token, (r: LibraryReader) => {
    const head = r.db
      .prepare('SELECT json FROM query_sessions WHERE source=? AND session=?')
      .get(input.sourceId, input.sessionId) as { json: string } | undefined;
    let rows: ({ participantId: string } & MergeContributionStatus)[], format: string, state: string;
    if (head) {
      const s: { format?: string; payload: { state: string; participants?: { id: string; carId?: string }[] } } =
        JSON.parse(head.json);
      format = s.format || 'timing-v1';
      state = s.payload.state;
      rows = (s.payload.participants || [])
        .filter(p => p.carId)
        .map(p => ({
          participantId: p.id,
          ...r.merges.contribution(input.sourceId, input.sessionId, p.id, p.carId!, format)
        }));
    } else {
      const keys = r.db
        .prepare(
          // (Timing 2.4.0, speed) through the field index, in the order the bucket index gave (identity, then row): every origin was read
          `SELECT o.key FROM record_fields n CROSS JOIN records o ON o.key=n.record JOIN record_fields s ON s.record=o.key AND s.path='["sourceId"]' AND s.json=?1 WHERE n.path='["sessionId"]' AND n.json=?2 AND length(n.json)<=512 AND o.bucket='["libraryOrigins"]' ORDER BY o.identity,o.rowid`
        )
        .all(JSON.stringify(input.sourceId), JSON.stringify(input.sessionId)) as { key: string }[];
      const originals = keys
        .map((k: { key: string }): LibraryOrigin => r.record(k.key))
        .filter((o: LibraryOrigin) => o.entity === 'session' && o.projectionStatus === 'raw-only');
      if (!originals.length) fail('SESSION_NOT_FOUND', 'Session not found.');
      if (originals.length !== 1) fail('MERGE_LINEAGE_CONFLICT', 'Ambiguous original session identity.');
      const o = originals[0];
      format = 'raw-only';
      state = o.state || 'active';
      rows = (o.carIds || []).map((id: string) => ({
        participantId: rawParticipant(id),
        ...r.merges.contribution(input.sourceId, input.sessionId, rawParticipant(id), id, format)
      }));
    }
    if (offset > rows.length) fail('INVALID_QUERY', 'Contribution offset is outside this session.');
    const page = rows.slice(offset, offset + limit);
    return {
      version: 1,
      databaseId: r.id,
      recoveryId: r.epoch,
      mergeRevision: r.merges.revision,
      token: r.token,
      sourceId: input.sourceId,
      sessionId: input.sessionId,
      format,
      state,
      rows: page,
      total: rows.length,
      offset,
      nextOffset: offset + page.length < rows.length ? offset + page.length : null
    };
  }).value;
}
const api = { install, owner, rawParticipant, rawMember, assertWritable, contributions };
module.exports = api;
export type CarMergeQueryApi = typeof api;
