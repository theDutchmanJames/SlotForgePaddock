'use strict';
// Trusted-local history projections. Run in the domain worker, never hydrate
// the collection or reconstruct complete lap arrays to browse accepted history.
import type { LibraryStore, TimingParticipant, TimingStanding, TimingStint } from '../types/any-src-services.js';
import type { Reader } from './sqlite-query.cjs';
const crypto: typeof import('node:crypto') = require('node:crypto'),
  Q: import('./sqlite-query.cjs').SqliteQueryApi = require('./sqlite-query.cjs'),
  T: import('./timing-integration.cjs').TimingIntegrationApi = require('./timing-integration.cjs');
/** A stored session's identity fields, as the listings project them from query_sessions. */
interface Projected {
  payload: { source: { id: string }; sessionId: string; revision: number; state: string };
  contentHash: string;
  carIds?: string[];
}
/** A listing's continuation: sealed (signed) so that a client cannot change it. */
interface PageToken {
  snapshot: string;
  filters: string;
  limit: number;
  last: [number, string, string];
}
/** Query parameters by name. */
type Query = Record<string, string>;
/** One row of the session listing's query. */
type ListRow = {
  source: string;
  session: string;
  started: string | null;
  saved: string | null;
  effectiveDate: string | null;
  track: string | null;
  trackName: string;
  name: string;
  format: string | null;
  provenance: string | null;
  sortDate: number;
  value: string;
};
/** A car's participation in a session, as statistics() reads it (JSON text; standings and classification are present for their format). */
type StatisticsRow = {
  key: string;
  type: string;
  quarantined: number | null;
  participant: string;
  standings: string;
  format: string | null;
  provenance: string | null;
  classification: string;
};
/** A timing-v1 participant's lap sums (statistics()); sums of no laps are null. */
type LapSums = {
  n: number;
  measured: number | null;
  valid: number | null;
  time: number | null;
  eligible: number | null;
  best: number | null;
  distance: number | null;
  unknown: number | null;
};
const BASE = '/v1/shared-history',
  ID = /^[a-zA-Z0-9_-]{1,100}$/;
const fail: (code: string, message: string, status?: number) => never = (code, message, status = 400) => {
  throw T.fault(code, message, status);
};
const encode = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url');
const snapshot = (r: Reader) =>
  encode({
    databaseId: r.id,
    epoch: r.epoch,
    after: Number((r.db.prepare("SELECT value FROM state WHERE key='change_sequence'").get() as { value: string }).value)
  });
const base = (r: Reader) => ({ version: 1, databaseId: r.id, recoveryId: r.epoch });
const accepted = (x: Projected) => ({ revision: x.payload.revision, contentHash: x.contentHash, state: x.payload.state });
const token = (r: Reader, x: Projected) =>
  T.digest({
    databaseId: r.id,
    epoch: r.epoch,
    sourceId: x.payload.source.id,
    sessionId: x.payload.sessionId,
    contentHash: x.contentHash
  });
function params(url: URL, allowed: string[]) {
  const result: Query = {};
  for (const [k, v] of url.searchParams) {
    if (!allowed.includes(k) || Object.hasOwn(result, k)) fail('INVALID_QUERY', 'Unknown or repeated query parameter.');
    result[k] = v;
  }
  return result;
}
function integer<F>(v: string | undefined, min: number, max: number, fallback: F) {
  if (v === undefined) return fallback;
  if (!/^\d+$/.test(v) || !Number.isSafeInteger(+v) || +v < min || +v > max)
    fail('INVALID_QUERY', 'Integer outside the supported range.');
  return +v;
}
function filters(p: Query) {
  if (p.dateBasis !== undefined && !['started', 'available'].includes(p.dateBasis))
    fail('INVALID_QUERY', 'Unknown date basis.');
  for (const k of ['carId', 'sourceId', 'trackId', 'sessionId', 'participantId', 'driverId'])
    if (p[k] !== undefined && !ID.test(p[k])) fail('INVALID_QUERY', 'Invalid ' + k + '.');
  if (p.trackId && !p.sourceId) fail('INVALID_QUERY', 'Track IDs require sourceId.');
  for (const k of ['from', 'to'])
    if (p[k] !== undefined) {
      if (
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(p[k]) ||
        !Number.isFinite(Date.parse(p[k])) ||
        new Date(p[k]).toISOString().replace('.000Z', 'Z') !== p[k].replace('.000Z', 'Z')
      )
        fail('INVALID_QUERY', 'Use a valid UTC ISO timestamp.');
      p[k] = new Date(p[k]).toISOString();
    }
  if (p.from && p.to && p.from >= p.to) fail('INVALID_QUERY', 'from must precede to.');
  if (p.q !== undefined && p.q.length > 200) fail('INVALID_QUERY', 'Search text is limited to 200 characters.');
  if (p.state !== undefined && !['all', 'active', 'withdrawn'].includes(p.state))
    fail('INVALID_QUERY', 'Unknown session state.');
  return p;
}
// lastActive is retained on new withdrawals. Already-discarded legacy metadata
// remains unknown rather than being replaced by the receipt date/current track.
const meta = `WITH metadata AS (SELECT s.key,s.source,s.session,s.json,
 json_extract(s.json,'$.payload.state') state,
 coalesce(json_extract(s.json,'$.bundle.context.savedAt'),json_extract(s.json,'$.lastActive.savedAt')) saved,
 coalesce(json_extract(s.json,'$.payload.startedAt'),json_extract(s.json,'$.lastActive.startedAt'),json_extract(s.json,'$.bundle.context.savedAt'),json_extract(s.json,'$.lastActive.savedAt')) effectiveDate,
 CASE WHEN json_extract(s.json,'$.payload.state')='active' THEN json_extract(s.json,'$.payload.startedAt') ELSE json_extract(s.json,'$.lastActive.startedAt') END started,
 CASE WHEN json_extract(s.json,'$.payload.state')='active' THEN json_extract(s.json,'$.payload.track.id') ELSE json_extract(s.json,'$.lastActive.trackId') END track,
 CASE WHEN json_extract(s.json,'$.payload.state')='active' THEN json_extract(s.json,'$.payload.track.name') ELSE coalesce(json_extract(s.json,'$.lastActive.trackName'),'') END trackName,
 coalesce(json_extract(s.json,'$.payload.name'),json_extract(s.json,'$.lastName'),'') name FROM query_sessions s)`;
function where(p: Query, r: Reader) {
  const sql = [],
    args: (string | number)[] = [];
  const add = (s: string, v: string) => {
    sql.push(s);
    args.push(v);
  };
  if (p.carId) {
    if (!r.merges.active) add('EXISTS(SELECT 1 FROM query_car_results c WHERE c.key=m.key AND c.car_id=?)', p.carId);
    else {
      sql.push(
        `(EXISTS(SELECT 1 FROM json_each(m.json,'$.payload.participants') p WHERE ${require('./car-merge-query.cjs').owner('m')}=?) OR (m.state='withdrawn' AND sf_history_withdrawal(m.source,m.session,json_extract(m.json,'$.carIds'),?)=1))`
      );
      args.push(p.carId, p.carId);
    }
  }
  if (p.sourceId) add('m.source=?', p.sourceId);
  if (p.application !== undefined) {
    // (library 1.2.1) Only the races one SlotForge application recorded.
    const only = (require('./shared-library-sources.cjs') as import('./shared-library-sources.cjs').SharedLibrarySourcesApi).condition('m.source', 'm.session', p.application);
    sql.push(only.sql);
    args.push(...(only.args as string[]));
  }
  if (p.trackId) add('m.track=?', p.trackId);
  const dateColumn = p.dateBasis === 'available' ? 'm.effectiveDate' : 'm.started';
  if (p.from) add('julianday(' + dateColumn + ')>=julianday(?)', p.from);
  if (p.to) add('julianday(' + dateColumn + ')<julianday(?)', p.to);
  if (p.state && p.state !== 'all') add('m.state=?', p.state);
  if (p.q) {
    sql.push('(instr(sf_sort_text(m.name),?)>0 OR instr(sf_sort_text(m.trackName),?)>0)');
    args.push(p.q.toLowerCase(), p.q.toLowerCase());
  }
  return { sql: sql.length ? sql.join(' AND ') : '1', args };
}
function seal(r: Reader, value: PageToken) {
  const body = encode(value),
    key = r.scalar('timing', 'key');
  if (!key) fail('STORAGE_FAILED', 'History signing key is unavailable.', 503);
  return body + '.' + crypto.createHmac('sha256', key).update(body).digest('hex');
}
function open(r: Reader, raw: string) {
  let value: PageToken;
  try {
    if (raw.length > 4096 || !/^[\w-]+\.[a-f0-9]{64}$/.test(raw)) throw Error();
    value = JSON.parse(Buffer.from(raw.split('.')[0], 'base64url'));
    if (!value || typeof value.snapshot !== 'string') throw Error();
  } catch {
    fail('INVALID_PAGE', 'Invalid history continuation.');
  }
  // A restore can also replace the capture key. Reject its obsolete snapshot
  // before verifying the MAC; no unverified pagination values are used in SQL.
  if (value.snapshot !== snapshot(r)) fail('SNAPSHOT_CHANGED', 'History changed; restart this listing.', 409);
  try {
    if (seal(r, value) !== raw) throw Error();
    return value;
  } catch {
    fail('INVALID_PAGE', 'Invalid history continuation.');
  }
}
function list(r: Reader, url: URL) {
  const p = filters(
      params(url, ['carId', 'sourceId', 'trackId', 'from', 'to', 'q', 'state', 'limit', 'page', 'dateBasis', 'application'])
    ),
    limit = integer(p.limit, 1, 50, 50),
    page = p.page;
  delete p.page;
  delete p.limit;
  p.state = p.state || 'all';
  p.q = p.q || '';
  const now = snapshot(r),
    f = where(p, r);
  let after = '';
  if (page) {
    const v = open(r, page);
    if (v.snapshot !== now) fail('SNAPSHOT_CHANGED', 'History changed; restart this listing.', 409);
    if (v.filters !== T.canonical(p) || v.limit !== limit) fail('INVALID_PAGE', 'Repeat the same filters and limit.');
    after =
      ' AND (coalesce(julianday(m.effectiveDate),-1)<? OR (coalesce(julianday(m.effectiveDate),-1)=? AND (m.source>? OR (m.source=? AND m.session>?))))';
    f.args.push(v.last[0], v.last[0], v.last[1], v.last[1], v.last[2]);
  }
  const rows = r.db
    .prepare(
      meta +
        ` SELECT m.source,m.session,m.started,m.saved,m.effectiveDate,m.track,m.trackName,m.name,json_extract(m.json,'$.format') format,json_extract(m.json,'$.provenanceKind') provenance,coalesce(julianday(m.effectiveDate),-1) sortDate,
 json_object('payload',json_object('source',json_object('id',m.source),'sessionId',m.session,'revision',json_extract(m.json,'$.payload.revision'),'state',m.state),'contentHash',json_extract(m.json,'$.contentHash'),'carIds',json_extract(m.json,'$.carIds')) value
 FROM metadata m WHERE ${f.sql}${after} ORDER BY sortDate DESC,m.source,m.session LIMIT ?`
    )
    .all(...f.args, limit + 1) as ListRow[];
  const more = rows.length > limit;
  if (more) rows.pop();
  const last = rows.at(-1);
  return {
    ...base(r),
    snapshot: now,
    cursor: now,
    entries: rows.map((row: ListRow) => {
      const x: Projected = JSON.parse(row.value);
      return {
        sourceId: row.source,
        sessionId: row.session,
        accepted: accepted(x),
        name: row.name,
        startedAt: row.started,
        savedAt: row.saved,
        effectiveDate: row.effectiveDate,
        dateBasis: row.started ? 'started' : row.saved ? 'saved' : 'unknown',
        trackId: row.track,
        trackName: row.trackName,
        carIds: x.carIds,
        resultToken: token(r, x),
        format: row.format || 'timing-v1',
        provenance: row.provenance || 'measured'
      };
    }),
    nextPage: more
      ? // More rows than the limit: there is a last one.
        seal(r, { snapshot: now, filters: T.canonical(p), limit, last: [last!.sortDate, last!.source, last!.session] })
      : null
  };
}
function session(r: Reader, url: URL, match: RegExpMatchArray) {
  const [, sourceId, sessionId, participantId] = match,
    p = params(url, participantId ? ['offset', 'token'] : []);
  const projection = participantId
    ? `json_object('format',json_extract(json,'$.format'),'contentHash',json_extract(json,'$.contentHash'),'payload',json_object('source',json_object('id',source),'sessionId',session,'state',json_extract(json,'$.payload.state'),'participants',json((SELECT json_group_array(json_object('id',json_extract(p.value,'$.id'))) FROM json_each(query_sessions.json,'$.payload.participants') p))))`
    : "json_remove(json,'$._query','$.history')";
  const row = r.db
    .prepare('SELECT key,' + projection + ' json FROM query_sessions WHERE source=? AND session=?')
    // The route matched both identifiers.
    .get(sourceId!, sessionId!) as { key: string; json: string } | undefined;
  if (!row) fail('SESSION_NOT_FOUND', 'No accepted session with this identity.', 404);
  const x = JSON.parse(row.json),
    resultToken = token(r, x),
    common = { ...base(r), sourceId, sessionId, resultToken };
  if (!participantId) {
    const payload = x.payload;
    if (payload.state === 'active') payload.participants = payload.participants.map(({ laps, ...v }: TimingParticipant) => v);
    return {
      ...common,
      accepted: accepted(x),
      body:
        payload.state === 'active' ? (x.format === 'history-v1' ? x.bundle : { format: 'timing-v1', payload }) : null,
      lapCounts: r.db
        .prepare(
          'SELECT participant participantId,count(*) count FROM query_laps WHERE key=? GROUP BY participant ORDER BY participant'
        )
        .all(row.key)
    };
  }
  if (!p.token) fail('TOKEN_REQUIRED', 'Read the session head before downloading laps.');
  if (p.token !== resultToken) fail('RESULT_CHANGED', 'Discard partial pages and reload the accepted session.', 409);
  if (x.payload.state !== 'active') fail('SESSION_WITHDRAWN', 'Session has been withdrawn.', 409);
  if (!x.payload.participants.some((v: { id: string }) => v.id === participantId))
    fail('PARTICIPANT_NOT_FOUND', 'Unknown participant.', 404);
  const offset = integer(p.offset, 0, 1000000, 0),
    total = (r.db
      .prepare('SELECT count(*) n FROM query_laps WHERE key=? AND participant=?')
      .get(row.key, participantId) as { n: number }).n;
  if (offset > total) fail('INVALID_PAGE', 'Offset exceeds lap count.');
  const laps = (r.db
    .prepare('SELECT json FROM query_laps WHERE key=? AND participant=? ORDER BY position LIMIT 250 OFFSET ?')
    .all(row.key, participantId, offset) as { json: string }[])
    .map((v: { json: string }) => JSON.parse(v.json));
  return {
    ...common,
    participantId,
    format: x.format || 'timing-v1',
    offset,
    total,
    nextOffset: offset + laps.length < total ? offset + laps.length : null,
    laps
  };
}
function statistics(r: Reader, url: URL, carId: string, { sessionScope = false }: { sessionScope?: boolean } = {}) {
  const p = filters(
    params(url, [
      'sourceId',
      'trackId',
      'from',
      'to',
      'lane',
      'driverId',
      'sessionId',
      'participantId',
      'snapshot',
      'dateBasis',
      'application'
    ])
  );
  if (
    p.driverId
      ? !p.sourceId || !p.sessionId || !p.participantId
      : (!sessionScope && p.sessionId !== undefined) || p.participantId !== undefined
  )
    fail('INVALID_QUERY', 'Driver filtering requires source, session, participant and driver together.');
  const lane = integer(p.lane, 1, 64, undefined),
    now = snapshot(r);
  if (p.snapshot !== undefined && p.snapshot !== now)
    fail('SNAPSHOT_CHANGED', 'History changed; refresh the listing.', 409);
  if (
    !r.db
      .prepare('SELECT 1 FROM query_records WHERE bucket=\'["cars"]\' AND key=?')
      .get(JSON.stringify(['cars', 'id:' + carId]))
  )
    fail('CAR_NOT_FOUND', 'Car no longer exists.', 404);
  const f = where({ ...p, carId, state: 'active' }, r);
  if (p.sessionId) {
    f.sql += ' AND m.session=?';
    f.args.push(p.sessionId);
  }
  const out = {
    ...base(r),
    carId,
    snapshot: now,
    cursor: now,
    acceptedSessions: 0,
    historicalSessions: 0,
    measuredLaps: 0,
    validLaps: 0,
    personalRecordLaps: 0,
    trackRecordLaps: 0,
    measuredTimeMs: 0,
    averageLapMs: null as number | null,
    bestPersonalLapMs: null as number | null,
    bestTrackLapMs: null as number | null,
    distanceM: 0,
    distanceComplete: true,
    unknownDistanceLaps: 0,
    overallWins: 0,
    classWins: 0,
    manualIncluded: false,
    quarantinedSessions: 0
  };
  // SQLite reads only selected sessions' indexed lap rows. The worker streams
  // small participant metadata; no JS array of the collection's laps is built.
  const rows = r.db
    .prepare(
      meta +
        ` SELECT m.key,json_extract(m.json,'$.payload.type') type,json_extract(m.json,'$._query.requiresCorrection') quarantined,
 p.value participant,json_extract(m.json,'$.payload.standings') standings,json_extract(m.json,'$.format') format,json_extract(m.json,'$.bundle.provenance.kind') provenance,json_extract(m.json,'$.bundle.context.classification') classification FROM metadata m,json_each(m.json,'$.payload.participants') p
 WHERE ${f.sql} AND json_extract(p.value,'$.kind')='physical' AND ${require('./car-merge-query.cjs').owner('m')}=?`
    )
    .iterate(...f.args, carId) as Iterable<StatisticsRow>;
  const counted = new Set<string>(),
    historical = new Set<string>(),
    classes = new Set<string>(),
    quarantined = new Set<string>(),
    wins = new Set<string>();
  for (const row of rows) {
    const participant = JSON.parse(row.participant);
    if (p.participantId && participant.id !== p.participantId) continue;
    if (row.format === 'history-v1') {
      const v = require('./rich-history-statistics.cjs').participant(r.db, row.key, participant.id, {
        lane,
        driverId: p.driverId
      });
      if (v.n) {
        counted.add(row.key);
        if (row.provenance === 'historical') historical.add(row.key);
      }
      for (const field of [
        'measuredLaps',
        'validLaps',
        'measuredTimeMs',
        'personalRecordLaps',
        'trackRecordLaps',
        'distanceM',
        'unknownDistanceLaps'
      ] as const)
        out[field] += v[field];
      for (const field of ['bestPersonalLapMs', 'bestTrackLapMs'] as const)
        if (v[field] !== null) out[field] = out[field] === null ? v[field] : Math.min(out[field], v[field]);
      if (lane === undefined && !p.driverId && !['practice', 'qualifying'].includes(row.type))
        for (const award of JSON.parse(row.classification))
          if (award.participantId === participant.id && award.position === 1 && award.status === 'finished') {
            if (award.scope === 'overall') wins.add(row.key);
            if (award.scope === 'class') classes.add(JSON.stringify([row.key, award.classId]));
          }
      continue;
    }
    const stints = participant.stints
      .filter((s: TimingStint) => (lane === undefined || s.lane === lane) && (!p.driverId || s.driverId === p.driverId))
      .map((s: TimingStint) => s.id);
    if (!stints.length) continue;
    if (row.quarantined) {
      quarantined.add(row.key);
      continue;
    }
    const v = r.db
      .prepare(
        `SELECT count(*) n,sum(duration IS NOT NULL) measured,
 sum(valid=1 AND pit=0) valid,
 sum(CASE WHEN valid=1 AND pit=0 THEN duration ELSE 0 END) time,
 sum(valid=1 AND pit=0 AND record_eligible=1) eligible,
 min(CASE WHEN valid=1 AND pit=0 AND record_eligible=1 THEN duration END) best,
 sum(CASE WHEN counts_distance=1 THEN coalesce(distance,0) ELSE 0 END) distance,
 sum(counts_distance=1 AND distance IS NULL) unknown
 FROM query_lap_values WHERE key=? AND participant=? AND stint_id IN (SELECT value FROM json_each(?))`
      )
      .get(row.key, participant.id, JSON.stringify(stints)) as LapSums;
    if (v.n) counted.add(row.key);
    out.measuredLaps += v.measured || 0;
    out.validLaps += v.valid || 0;
    out.measuredTimeMs += v.time || 0;
    out.personalRecordLaps += v.eligible || 0;
    out.trackRecordLaps += v.eligible || 0;
    out.distanceM += v.distance || 0;
    out.unknownDistanceLaps += v.unknown || 0;
    if (v.best !== null)
      for (const field of ['bestPersonalLapMs', 'bestTrackLapMs'] as const)
        out[field] = out[field] === null ? v.best : Math.min(out[field], v.best);
    if (
      lane === undefined &&
      !p.driverId &&
      !['practice', 'qualifying'].includes(row.type) &&
      JSON.parse(row.standings).some(
        (s: TimingStanding) => s.participantId === participant.id && s.position === 1 && s.status === 'finished'
      )
    )
      wins.add(row.key);
  }
  out.acceptedSessions = counted.size;
  out.historicalSessions = historical.size;
  out.classWins = classes.size;
  out.quarantinedSessions = quarantined.size;
  out.overallWins = wins.size;
  out.distanceComplete = out.unknownDistanceLaps === 0;
  out.averageLapMs = out.validLaps ? out.measuredTimeMs / out.validLaps : null;
  return out;
}
function readWith(r: Reader, raw: string) {
  const url = new URL(raw);
  let value, match;
  if (url.pathname === BASE + '/sessions') value = list(r, url);
  else if (
    (match = url.pathname.match(
      /^\/v1\/shared-history\/sessions\/([\w-]{1,100})\/([\w-]{1,100})(?:\/laps\/([\w-]{1,100}))?$/
    ))
  )
    value = session(r, url, match);
  else if ((match = url.pathname.match(/^\/v1\/shared-history\/cars\/([\w-]{1,100})\/statistics$/)))
    value = statistics(r, url, match[1]);
  else fail('NOT_FOUND', 'Unknown history read route.', 404);
  if (Buffer.byteLength(JSON.stringify(value)) > 8388608)
    fail('RESPONSE_TOO_LARGE', 'History response exceeds 8 MiB.', 413);
  return value;
}
/** A query string, or none. */
type HistoryQuery = '' | `?${string}`;
/** read() by route, for a caller that passes the URL as a literal; any other string gets the union of every route's answer. */
function read(store: LibraryStore, raw: `${string}/v1/shared-history/sessions${HistoryQuery}`): HistoryListing;
function read(store: LibraryStore, raw: `${string}/v1/shared-history/sessions/${string}/${string}/laps/${string}`): HistoryLapPage;
function read(store: LibraryStore, raw: `${string}/v1/shared-history/sessions/${string}/${string}`): HistorySessionHead;
function read(store: LibraryStore, raw: `${string}/v1/shared-history/cars/${string}/statistics${HistoryQuery}`): HistoryCarStatistics;
function read(store: LibraryStore, raw: string): HistoryReply;
function read(store: LibraryStore, raw: string): HistoryReply {
  return Q.read(store, null, (r: Reader) => readWith(r, raw)).value;
}
const api = { read, readWith, statistics };
module.exports = api;
export type SharedHistoryReadApi = typeof api;
/** readWith() answers by route: a session listing, a session's head or one page of its laps, or a car's statistics. */
export type HistoryListing = ReturnType<typeof list>;
export type HistorySessionHead = Extract<ReturnType<typeof session>, { lapCounts: unknown }>;
export type HistoryLapPage = Extract<ReturnType<typeof session>, { laps: unknown }>;
export type HistoryCarStatistics = ReturnType<typeof statistics>;
/** Whatever read() answers when the route is not known from the URL's type. */
export type HistoryReply = ReturnType<typeof readWith>;
