'use strict';
// Read-only desktop projections. Called in the domain worker; public contracts
// and mutation capabilities are unchanged. Every response uses one read snapshot.
import type {
  HistoryIdentity,
  HistoryParticipant,
  LibraryStore,
  TimingParticipant
} from '../types/any-src-services.js';
import type { Reader } from './sqlite-query.cjs';
import type { HistoryListing, HistorySessionHead } from './shared-history-read.cjs';
const Q: import('./sqlite-query.cjs').SqliteQueryApi = require('./sqlite-query.cjs'),
  H: import('./shared-history-read.cjs').SharedHistoryReadApi = require('./shared-history-read.cjs'),
  T: import('./timing-integration.cjs').TimingIntegrationApi = require('./timing-integration.cjs');
/** A history view request from the page (sf:history-view), checked by read(). */
interface HistoryViewInput {
  operation: string;
  databaseId?: string;
  recoveryId?: string;
  carId?: string;
  sourceId?: string;
  sessionId?: string;
  participantId?: string;
  driverId?: string;
  lane?: number;
  page?: string;
  offset?: number;
  resultToken?: string;
  /** Compare pace (pace-* operations, forwarded to src/history-pace.cjs): the search text. */
  query?: string;
  /** Compare pace: the snapshot the page was read from. */
  snapshot?: string;
  /** Compare pace: the two sides of pace-compare. */
  left?: PaceSelection;
  right?: PaceSelection;
  /** An original-only session (the original operation, forwarded to src/shared-library-originals.cjs). */
  originId?: string;
}
/** One side of a pace comparison (src/history-pace.cjs). */
type PaceSelection = Extract<
  Parameters<import('./history-pace.cjs').HistoryPaceApi['read']>[1],
  { operation: 'pace-compare' }
>['left'];
/** Which laps a consistency figure counts. */
interface LapFilter {
  sourceId?: string;
  sessionId?: string;
  participantId?: string;
  driverId?: string;
  lane?: number;
}
/** A consistency query's aggregate (consistency()); with no samples the figures are null. */
type LapMoments = {
  n: number;
  mean: number | null;
  fastest: number | null;
  slowest: number | null;
  variance: number | null;
};
/** A track lane's fastest valid lap of the car (laneRecords()). */
type LaneRecordRow = {
  source: string;
  session: string;
  trackId: string;
  track: string;
  name: string;
  participantId: string;
  lapId: string;
  lapNumber: number;
  durationMs: number;
  startedAt: string | null;
  savedAt: string | null;
  endedAtMs: number | null;
  lane: number;
  total: number;
  driver: string | null;
};
/** A listed session's extra fields for the car page (participants is JSON text). */
type ListedSessionRow = {
  receivedAt: string;
  corrections: number;
  reason: string;
  quarantined: number | null;
  participants: string;
};
/** A session's stored fields for the session page (history is JSON text). */
type SessionHeadRow = {
  name: string;
  receivedAt: string;
  reason: string;
  quarantined: number | null;
  history: string;
};
/** A participant of either result format. */
type Participant = TimingParticipant | HistoryParticipant;
const fail: (code: string, message: string) => never = (code, message) => {
  throw T.fault(code, message, 409);
};
const owner: import('./car-merge-query.cjs').CarMergeQueryApi['owner'] = require('./car-merge-query.cjs').owner;
const resultJoin = (r: Reader) => (r.merges.active ? '' : ' JOIN query_car_results c ON c.key=s.key AND c.car_id=?');
const url = (route: string, values: Record<string, any> = {}) => // any: URLSearchParams takes text only in its typings; numbers become text
  'http://localhost/v1/shared-history/' +
  route +
  '?' +
  new URLSearchParams(Object.entries(values).filter(([, v]) => v !== undefined));
// The car's participants are selected first (one pass over the sessions), then their laps are found by index;
// joining laps to every session's participant list made this grow with the whole history.
function consistency(r: Reader, carId: string, { sourceId, sessionId, participantId, driverId, lane }: LapFilter = {}) {
  const conditions = [
      "json_extract(p.value,'$.kind')='physical'",
      owner() + '=?',
      "coalesce(json_extract(s.json,'$._query.requiresCorrection'),0)=0",
      "json_extract(s.json,'$.payload.state')='active'"
    ],
    args: (string | number)[] = [carId];
  if (sourceId) {
    conditions.push('s.source=?');
    args.push(sourceId);
  }
  if (sessionId) {
    conditions.push('s.session=?');
    args.push(sessionId);
  }
  if (participantId) {
    conditions.push("json_extract(p.value,'$.id')=?");
    args.push(participantId);
  }
  const valid = 'l.duration IS NOT NULL AND l.valid=1 AND l.pit=0';
  const lapWhere = [valid];
  if (lane !== undefined) {
    lapWhere.push(
      "CASE WHEN parts.format='history-v1' THEN l.lane ELSE (SELECT json_extract(st.value,'$.lane') FROM json_each(parts.participant,'$.stints') st WHERE json_extract(st.value,'$.id')=l.stint_id) END=?"
    );
    args.push(lane);
  }
  if (driverId !== undefined) {
    lapWhere.push(
      "CASE WHEN parts.format='history-v1' THEN l.driver_id ELSE (SELECT json_extract(st.value,'$.driverId') FROM json_each(parts.participant,'$.stints') st WHERE json_extract(st.value,'$.id')=l.stint_id) END=?"
    );
    args.push(driverId);
  }
  const row = r.db
    .prepare(
      `WITH parts AS MATERIALIZED (SELECT s.key key,json_extract(p.value,'$.id') pid,json_extract(s.json,'$.format') format,p.value participant FROM query_sessions s ${resultJoin(r)} JOIN json_each(s.json,'$.payload.participants') p WHERE ${conditions.join(' AND ')}), samples AS MATERIALIZED (SELECT l.duration duration FROM parts JOIN query_lap_values l ON l.key=parts.key AND l.participant=parts.pid WHERE ${lapWhere.join(' AND ')}), moments AS (SELECT count(*) n,avg(duration) mean,min(duration) fastest,max(duration) slowest FROM samples) SELECT *, (SELECT avg((duration-moments.mean)*(duration-moments.mean)) FROM samples) variance FROM moments`
    )
    .get(...(r.merges.active ? [] : [carId]), ...args) as LapMoments;
  // Two or more samples have a variance.
  const deviation = row.n >= 2 ? Math.sqrt(Math.max(0, row.variance!)) : null;
  return {
    sampleLaps: row.n,
    standardDeviationMs: deviation,
    coefficientPercent: deviation === null || !row.mean ? null : (deviation / row.mean) * 100,
    fastestValidMs: row.fastest,
    slowestValidMs: row.slowest
  };
}
function linked(r: Reader, id: string | null | undefined) {
  if (!id) return null;
  const row = r.db
    .prepare(
      "SELECT json_extract(f.json,'$') name,q.archived FROM query_records q JOIN record_fields f ON f.record=q.key AND f.path='[\"name\"]' WHERE q.bucket='[\"cars\"]' AND q.key=?"
    )
    .get(JSON.stringify(['cars', 'id:' + id])) as { name: string; archived: number } | undefined;
  return row ? { id, ...row } : null;
}
function laneRecords(r: Reader, carId: string, offset = 0) {
  const rows = r.db
    .prepare(
      `WITH parts AS MATERIALIZED (
  SELECT s.key key,s.source source,s.session session,json_extract(s.json,'$.payload.track.id') trackId,json_extract(s.json,'$.payload.track.name') track,
   json_extract(s.json,'$.payload.name') name,json_extract(s.json,'$.payload.startedAt') startedAt,json_extract(s.json,'$.bundle.context.savedAt') savedAt,
   json_extract(s.json,'$.format') format,json_extract(p.value,'$.id') participantId,p.value participant,json_extract(p.value,'$.drivers') drivers
  FROM query_sessions s ${resultJoin(r)} JOIN json_each(s.json,'$.payload.participants') p
  WHERE json_extract(s.json,'$.payload.state')='active' AND coalesce(json_extract(s.json,'$._query.requiresCorrection'),0)=0
   AND json_extract(p.value,'$.kind')='physical' AND ${owner()}=? AND json_extract(s.json,'$.payload.track.id') IS NOT NULL
 ), laps AS (
  SELECT parts.source,parts.session,trackId,track,name,startedAt,savedAt,participantId,l.lap_id lapId,l.number lapNumber,
   l.duration durationMs,l.ended_at endedAtMs,
   CASE WHEN parts.format='history-v1' THEN l.lane ELSE json_extract(st.value,'$.lane') END lane,
   CASE WHEN parts.format='history-v1' THEN l.driver_id ELSE json_extract(st.value,'$.driverId') END driverId,
   drivers
  FROM parts JOIN query_lap_values l ON l.key=parts.key AND l.participant=parts.participantId
   LEFT JOIN json_each(parts.participant,'$.stints') st ON json_extract(st.value,'$.id')=l.stint_id
  WHERE l.valid=1 AND l.pit=0 AND l.duration IS NOT NULL
   AND CASE WHEN parts.format='history-v1' THEN l.track_eligible ELSE l.record_eligible END=1
 ), ranked AS (SELECT *,row_number() OVER(PARTITION BY source,trackId,lane ORDER BY durationMs,coalesce(startedAt,savedAt,'9999'),coalesce(endedAtMs,1e20),session,participantId,lapId) rank FROM laps WHERE lane IS NOT NULL),
 winners AS (SELECT *,count(*) OVER() total FROM ranked WHERE rank=1)
 SELECT source,session,trackId,track,name,participantId,lapId,lapNumber,durationMs,startedAt,savedAt,endedAtMs,lane,total,
 (SELECT json_extract(d.value,'$.name') FROM json_each(winners.drivers) d WHERE json_extract(d.value,'$.id')=winners.driverId) driver FROM winners ORDER BY track,source,trackId,lane LIMIT 20 OFFSET ?`
    )
    .all(...(r.merges.active ? [] : [carId]), carId, offset) as LaneRecordRow[];
  return {
    rows,
    total: rows[0]?.total ?? 0,
    offset,
    token: JSON.stringify(r.token),
    nextOffset: rows.length && offset + rows.length < rows[0]!.total ? offset + rows.length : null
  };
}
/** A listed session with its stored state and this car's participants (drivers, lanes, configuration). */
function listedEntry<E extends { sourceId: string; sessionId: string }>(r: Reader, carId: string, e: E) {
  const row = r.db
    .prepare(
      `SELECT json_extract(json,'$.receivedAt') receivedAt,json_array_length(json,'$.history') corrections,json_extract(json,'$.payload.reason') reason,json_extract(json,'$._query.requiresCorrection') quarantined,
    json((SELECT json_group_array(json_object('id',json_extract(p.value,'$.id'),'name',json_extract(p.value,'$.displayName'),'drivers',json_extract(p.value,'$.drivers'),'configurationKind',json_extract(p.value,'$.configuration.kind'),'configurationRevision',json_extract(p.value,'$.configuration.revision'),'capturedAt',json_extract(p.value,'$.configuration.capturedAt'),'lanes',json((SELECT json_group_array(lane) FROM (SELECT json_extract(st.value,'$.lane') lane FROM json_each(p.value,'$.stints') st UNION SELECT l.lane lane FROM query_lap_values l WHERE l.key=query_sessions.key AND l.participant=json_extract(p.value,'$.id')) WHERE lane IS NOT NULL ORDER BY lane)))) FROM json_each(query_sessions.json,'$.payload.participants') p WHERE ${owner('query_sessions')}=?)) participants FROM query_sessions WHERE source=? AND session=?`
    )
    .get(carId, e.sourceId, e.sessionId) as ListedSessionRow;
  return { ...e, ...row, participants: JSON.parse(row.participants) as { lanes: number[] }[] };
}
/** The figures one session gave this car (session scope, optionally one lane), for the Performance season chart. */
function trendFigures(r: Reader, carId: string, sourceId: string, sessionId: string, lane?: number) {
  const s = H.statistics(
    r,
    new URL(url('cars/' + carId + '/statistics', { sourceId, sessionId, lane })),
    carId,
    { sessionScope: true }
  ) as { bestTrackLapMs: number | null; bestPersonalLapMs: number | null; averageLapMs: number | null; validLaps: number } | null;
  return s
    ? { bestTrackLapMs: s.bestTrackLapMs, bestPersonalLapMs: s.bestPersonalLapMs, averageLapMs: s.averageLapMs, validLaps: s.validLaps }
    : null;
}
/** The most recent sessions a car raced, at most this many, for the season chart. */
const TREND_SESSIONS = 100;
function read(store: LibraryStore, input: HistoryViewInput) {
  if (['originals', 'original'].includes(input?.operation))
    return require('./shared-library-originals.cjs').read(store, input);
  if (input?.operation?.startsWith?.('pace-')) return require('./history-pace.cjs').read(store, input);
  if (!input || typeof input !== 'object' || !['car', 'records', 'session', 'laps', 'trend'].includes(input.operation))
    fail('INVALID_QUERY', 'Choose a history view.');
  const allowed = new Set<string>([
    'operation',
    'databaseId',
    'recoveryId',
    'carId',
    'sourceId',
    'sessionId',
    'participantId',
    'driverId',
    'lane',
    'page',
    'offset',
    'resultToken'
  ]);
  if (Object.keys(input).some(k => !allowed.has(k))) fail('INVALID_QUERY', 'Unknown history view option.');
  for (const k of ['databaseId', 'recoveryId', 'carId', 'sourceId', 'sessionId', 'participantId', 'driverId'] as const)
    if (input[k] !== undefined && (typeof input[k] !== 'string' || !/^[\w-]{1,100}$/.test(input[k])))
      fail('INVALID_QUERY', 'Invalid ' + k + '.');
  if (input.lane !== undefined && (!Number.isInteger(input.lane) || input.lane < 1 || input.lane > 64))
    fail('INVALID_QUERY', 'Invalid lane.');
  if (input.offset !== undefined && (!Number.isSafeInteger(input.offset) || input.offset < 0))
    fail('INVALID_QUERY', 'Invalid lap offset.');
  for (const k of ['page', 'resultToken'] as const)
    if (input[k] !== undefined && (typeof input[k] !== 'string' || input[k].length > 4000))
      fail('INVALID_QUERY', 'Invalid page token.');
  return Q.read(store, null, (r: Reader) => {
    if (input.databaseId !== r.id) fail('DATABASE_MISMATCH', 'The collection changed. Reopen its history.');
    if (input.recoveryId !== r.epoch) fail('RECOVERY_CHANGED', 'The collection was restored. Reopen its history.');
    let value;
    if (input.operation === 'trend') {
      if (!input.carId || !linked(r, input.carId)) fail('CAR_NOT_FOUND', 'This car no longer exists.');
      const carId = input.carId;
      // Read-only: the listing pages through the same snapshot, newest first.
      const points = [];
      let page: string | undefined, truncated = false;
      do {
        const list = H.readWith(r, url('sessions', { carId, limit: 50, page })) as HistoryListing;
        for (const e of list.entries as unknown as { sourceId: string; sessionId: string }[]) {
          if (points.length >= TREND_SESSIONS) {
            truncated = true;
            break;
          }
          const entry = listedEntry(r, carId, e),
            lanes = [...new Set(entry.participants.flatMap(p => p.lanes))].sort((a, b) => a - b);
          points.push({
            ...entry,
            figures: trendFigures(r, carId, e.sourceId, e.sessionId),
            lanes: Object.fromEntries(lanes.map(l => [l, trendFigures(r, carId, e.sourceId, e.sessionId, l)]))
          });
        }
        page = !truncated && list.nextPage ? list.nextPage : undefined;
      } while (page);
      value = { points, truncated, limit: TREND_SESSIONS };
    } else if (input.operation === 'car' || input.operation === 'records') {
      if (!input.carId || !linked(r, input.carId)) fail('CAR_NOT_FOUND', 'This car no longer exists.');
      if (input.operation === 'records') {
        if (input.resultToken !== JSON.stringify(r.token))
          fail('SNAPSHOT_CHANGED', 'History changed. Refresh its lane records.');
        return { databaseId: r.id, recoveryId: r.epoch, ...laneRecords(r, input.carId, input.offset || 0) };
      }
      const list = H.readWith(r, url('sessions', { carId: input.carId, limit: 10, page: input.page })) as HistoryListing;
      const entries = list.entries.map((e: { sourceId: string; sessionId: string }) => listedEntry(r, input.carId!, e));
      const statistics = H.statistics(r, new URL(url('cars/' + input.carId + '/statistics')), input.carId);
      value = {
        ...list,
        entries,
        statistics,
        consistency: consistency(r, input.carId),
        records: laneRecords(r, input.carId)
      };
    } else {
      if (!input.sourceId || !input.sessionId) fail('INVALID_QUERY', 'Choose a session.');
      const route = 'sessions/' + input.sourceId + '/' + input.sessionId;
      if (input.operation === 'laps') {
        if (!input.participantId) fail('INVALID_QUERY', 'Choose a participant.');
        value = H.readWith(
          r,
          url(route + '/laps/' + input.participantId, { token: input.resultToken, offset: input.offset })
        );
      } else {
        const head = H.readWith(r, url(route)) as HistorySessionHead;
        if (input.resultToken && head.resultToken !== input.resultToken)
          fail('RESULT_CHANGED', 'This session changed. Reload its current revision.');
        const row = r.db
          .prepare(
            "SELECT json_extract(json,'$.lastName') name,json_extract(json,'$.receivedAt') receivedAt,json_extract(json,'$.payload.reason') reason,json_extract(json,'$._query.requiresCorrection') quarantined,json_extract(json,'$.history') history FROM query_sessions WHERE source=? AND session=?"
          )
          .get(input.sourceId, input.sessionId) as SessionHeadRow;
        const history = JSON.parse(row.history),
          race = head.body?.race || head.body?.payload,
          participants = race?.participants || [];
        if (input.participantId && !participants.some((p: Participant) => p.id === input.participantId))
          fail('PARTICIPANT_NOT_FOUND', 'This participant is no longer in the session.');
        const resolved = (p: Participant | undefined) =>
          p?.carId
            ? // The session was checked above.
              r.merges.contribution(input.sourceId!, input.sessionId!, p.id, p.carId, head.body?.format || 'timing-v1')
            : null;
        const matches = (p: Participant) => {
          const v = resolved(p);
          return v?.status === 'included' && v.canonicalCarId === input.carId;
        };
        const p: Participant | undefined =
            participants.find((p: Participant) => p.id === input.participantId) || participants.find(matches) || participants[0],
          ownership = resolved(p),
          car =
            p?.kind === 'physical'
              ? linked(r, ownership?.status === 'included' ? ownership.canonicalCarId : p.carId)
              : null;
        if (input.driverId && !p?.drivers.some((d: HistoryIdentity) => d.id === input.driverId)) fail('INVALID_QUERY', 'Unknown driver.');
        const filter = {
          sourceId: input.sourceId,
          sessionId: input.sessionId,
          lane: input.lane,
          // A driver is only accepted for a participant that has it (checked above).
          ...(input.driverId ? { participantId: p!.id, driverId: input.driverId } : {})
        };
        const statistics = car
          ? H.statistics(r, new URL(url('cars/' + car.id + '/statistics', filter)), car.id, { sessionScope: true })
          : null;
        value = {
          ...head,
          ...row,
          history: history.slice(-20),
          historyCount: history.length,
          participantId: p?.id || null,
          requestedCarAbsent: !!input.carId && !participants.some(matches),
          linkedCars: Object.fromEntries(
            participants
              .filter((p: Participant) => p.carId)
              .map((p: Participant) => [p.carId, linked(r, resolved(p)?.status === 'included' ? resolved(p)!.canonicalCarId : p.carId)])
          ),
          statistics,
          consistency: car ? consistency(r, car.id, filter) : null
        };
      }
    }
    if (Buffer.byteLength(JSON.stringify(value)) > 8388608)
      fail('RESPONSE_TOO_LARGE', 'This history view exceeds the display limit.');
    return value;
  }).value;
}
const api = { read, consistency, laneRecords };
module.exports = api;
export type HistoryViewApi = typeof api;
