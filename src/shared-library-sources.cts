'use strict';
// Which SlotForge application recorded each race (library 1.2.1, CONTRACT.md "Applications").
// A race's "recorded by" application is fixed when the race first enters the library: it is the editor application of
// the race's first accepted revision in the immutable history audit. Later edits never change it, whoever makes them
// (Paddock corrections, Historical Review, merges, Timing or Grid edits), because the first audit row never changes.
// Paddock does not race: a first revision written by Paddock (an adoption on a Paddock handle, Historical Review) counts
// as SlotForge Timing, like an unattributed first revision (adopted or imported before 1.2.0), a race with no audit row
// and original-only evidence. Nothing new is stored, so an engine older than 1.2.0 opens the same library unchanged.
import type { LibraryReader, LibraryStore } from '../types/any-src-services.js';
type SqlArg = string | number | null;
const apps: import('./slotforge-applications.cjs').SlotforgeApplicationsApi = require('./slotforge-applications.cjs');
const field = (alias: string, path: string[]) => `${alias}.path='${JSON.stringify(path)}'`;
/** Applications that edit history but never record races: their first revisions count as the default (Timing). */
const NOT_RECORDERS = ['SlotForge Paddock'];
const recorder = (column: string) =>
  `CASE WHEN ${column} IS NULL OR ${column} IN (${NOT_RECORDERS.map(a => `'${a}'`).join(',')}) THEN '${apps.DEFAULT}' ELSE ${column} END`;
/** (source, session, application) for every race with an audit row: the recorder of its first accepted revision. */
const FIRSTS = `SELECT source,session,${recorder('application')} application FROM (
 SELECT json_extract(s.json,'$') source,json_extract(x.json,'$') session,json_extract(a.json,'$') application,
  row_number() OVER (PARTITION BY s.json,x.json ORDER BY CAST(v.json AS INTEGER)) n
 FROM record_fields s
 JOIN record_fields x ON x.record=s.record AND ${field('x', ['sessionId'])}
 JOIN record_fields v ON v.record=s.record AND ${field('v', ['revision'])}
 LEFT JOIN record_fields a ON a.record=s.record AND ${field('a', ['operation', 'editor', 'application'])}
 WHERE ${field('s', ['sourceId'])} AND length(s.json)<=512 AND substr(s.record,1,18)='["timing","audit",') WHERE n=1`;
/** (source, session, application) for every accepted race, in any state. A complete SELECT; use it as a subquery. */
const RACES = `SELECT q.source source,q.session session,coalesce(f.application,'${apps.DEFAULT}') application
 FROM query_sessions q LEFT JOIN (${FIRSTS}) f ON f.source=q.source AND f.session=q.session`;
const fail = (message: string): never => {
  throw Object.assign(new Error(message), { code: 'INVALID_QUERY' });
};
/** Checks an `application` filter: one SlotForge application name. */
function application(value: unknown): string {
  if (!apps.isApplication(value)) fail('Choose a SlotForge application, for example "SlotForge Timing".');
  return value as string;
}
/** An SQL condition keeping the races (`source`, `session` columns) recorded by one application, with its argument. A race
 * missing from the audit (original-only evidence) counts as SlotForge Timing. The subquery is not correlated, so SQLite
 * works it out once per statement. */
function condition(source: string, session: string, value: unknown): { sql: string; args: SqlArg[] } {
  const wanted = application(value);
  return wanted === apps.DEFAULT
    ? { sql: `(${source},${session}) NOT IN (SELECT source,session FROM (${FIRSTS}) WHERE application<>?)`, args: [wanted] }
    : { sql: `(${source},${session}) IN (SELECT source,session FROM (${FIRSTS}) WHERE application=?)`, args: [wanted] };
}
/** Every source with each application that recorded races in it, and how many: in source then application order. */
function rows(r: LibraryReader): { sourceId: string; application: string; sessions: number }[] {
  return (
    r.db
      .prepare(
        `SELECT source,application,count(*) sessions FROM (${RACES}) GROUP BY source,application ORDER BY source,application LIMIT 10000`
      )
      .all() as { source: string; application: string; sessions: number }[]
  ).map(row => ({ sourceId: row.source, application: row.application, sessions: Number(row.sessions) }));
}
/** The applications that recorded a car's accepted races, Timing first then by name. Empty without races. */
function applicationsForCar(r: LibraryReader, carId: string): string[] {
  const found = r.db
    .prepare(
      `SELECT DISTINCT g.application application FROM query_car_results c JOIN query_sessions s ON s.key=c.key JOIN (${RACES}) g ON g.source=s.source AND g.session=s.session WHERE c.car_id=?`
    )
    .all(carId) as { application: string }[];
  return found.map(x => x.application).sort((a, b) => (a === apps.DEFAULT ? -1 : b === apps.DEFAULT ? 1 : a.localeCompare(b)));
}
/** Races recorded by another application than SlotForge Timing: source ID → session ID → application. A window assumes
 * Timing for any race missing here. */
function otherApplications(r: LibraryReader): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const row of r.db
    .prepare(`SELECT source,session,application FROM (${FIRSTS}) WHERE application<>? LIMIT 100000`)
    .all(apps.DEFAULT) as { source: string; session: string; application: string }[])
    (out[row.source] ??= {})[row.session] = row.application;
  return out;
}
/** The `sources` handle method: `{version, databaseId, recoveryId, revision, rows}`, optionally for one application. */
function read(store: LibraryStore, input: { application?: unknown } = {}) {
  if (!input || typeof input !== 'object' || Object.keys(input).some(k => k !== 'application'))
    fail('Sources accept only an application filter.');
  const wanted = input.application === undefined ? null : application(input.application);
  const Q: import('./sqlite-query.cjs').SqliteQueryApi = require('./sqlite-query.cjs');
  return Q.read(store, null, (r: LibraryReader) => ({
    version: 1,
    databaseId: r.id,
    recoveryId: r.epoch,
    revision: r.revision,
    rows: rows(r).filter(row => !wanted || row.application === wanted)
  })).value;
}
const api = { FIRSTS, RACES, application, condition, rows, read, applicationsForCar, otherApplications };
module.exports = api;
export type SharedLibrarySourcesApi = typeof api;
