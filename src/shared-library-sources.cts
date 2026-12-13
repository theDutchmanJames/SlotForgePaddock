'use strict';
// Which SlotForge application each race source belongs to (library 1.2.0, CONTRACT.md "Applications").
// Nothing new is stored: the answer is worked out from the accepted-history audit, whose rows already record the editor
// application of every write. A source belongs to the application of its most recent attributed write, so a source
// whose application started signing with its own name moves to it with that write. Paddock's Historical
// Review ('paddock-review') writes on behalf of the source it imports, so it never decides. A source with no attributed
// write (adopted or imported before 1.2.0) belongs to SlotForge Timing, where all such history came from.
// Because nothing is stored, an engine older than 1.2.0 opens the same library unchanged.
import type { LibraryReader, LibraryStore } from '../types/any-src-services.js';
type SqlArg = string | number | null;
const apps: import('./slotforge-applications.cjs').SlotforgeApplicationsApi = require('./slotforge-applications.cjs');
const field = (alias: string, path: string[]) => `${alias}.path='${JSON.stringify(path)}'`;
/** (source, application, sessions) for every source with accepted history. A complete SELECT; use it as a subquery. */
const REGISTER = `SELECT q.source source,coalesce(f.application,'${apps.DEFAULT}') application,count(*) sessions FROM query_sessions q LEFT JOIN (
 SELECT source,application FROM (SELECT json_extract(s.json,'$') source,json_extract(a.json,'$') application,
  row_number() OVER (PARTITION BY s.json ORDER BY json_extract(d.json,'$') DESC,a.json) n
  FROM record_fields a
  JOIN record_fields s ON s.record=a.record AND ${field('s', ['sourceId'])}
  JOIN record_fields d ON d.record=a.record AND ${field('d', ['acceptedAt'])}
  JOIN record_fields i ON i.record=a.record AND ${field('i', ['operation', 'editor', 'installationId'])}
  WHERE ${field('a', ['operation', 'editor', 'application'])} AND length(a.json)<=512
   AND substr(a.record,1,18)='["timing","audit",' AND i.json<>'"paddock-review"') WHERE n=1
) f ON f.source=q.source GROUP BY q.source`;
const fail = (message: string): never => {
  throw Object.assign(new Error(message), { code: 'INVALID_QUERY' });
};
/** Checks an `application` filter: one SlotForge application name. */
function application(value: unknown): string {
  if (!apps.isApplication(value)) fail('Choose a SlotForge application, for example "SlotForge Timing".');
  return value as string;
}
/** An SQL condition limiting `column` (a source ID) to one application's sources, with its argument. A source missing from
 * the register (original-only evidence, which has no accepted history) belongs to SlotForge Timing like any other
 * unattributed source. The subquery is not correlated, so SQLite works it out once per statement. */
function condition(column: string, value: unknown): { sql: string; args: SqlArg[] } {
  const wanted = application(value);
  return wanted === apps.DEFAULT
    ? { sql: `${column} NOT IN (SELECT source FROM (${REGISTER}) WHERE application<>?)`, args: [wanted] }
    : { sql: `${column} IN (SELECT source FROM (${REGISTER}) WHERE application=?)`, args: [wanted] };
}
/** Every source and its application, in source order. */
function rows(r: LibraryReader): { sourceId: string; application: string; sessions: number }[] {
  return (
    r.db.prepare(`SELECT source,application,sessions FROM (${REGISTER}) ORDER BY source LIMIT 10000`).all() as {
      source: string;
      application: string;
      sessions: number;
    }[]
  ).map(row => ({ sourceId: row.source, application: row.application, sessions: Number(row.sessions) }));
}
/** The applications whose sources recorded a car's accepted races, Timing first then by name. Empty without races. */
function applicationsForCar(r: LibraryReader, carId: string): string[] {
  const found = r.db
    .prepare(
      `SELECT DISTINCT g.application application FROM query_car_results c JOIN query_sessions s ON s.key=c.key JOIN (${REGISTER}) g ON g.source=s.source WHERE c.car_id=?`
    )
    .all(carId) as { application: string }[];
  return found.map(x => x.application).sort((a, b) => (a === apps.DEFAULT ? -1 : b === apps.DEFAULT ? 1 : a.localeCompare(b)));
}
/** The sources that do not belong to SlotForge Timing, by source ID (Timing is what a window assumes when a source is missing). */
function otherApplications(r: LibraryReader): Record<string, string> {
  return Object.fromEntries(rows(r).filter(x => x.application !== apps.DEFAULT).map(x => [x.sourceId, x.application]));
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
const api = { REGISTER, application, condition, rows, read, applicationsForCar, otherApplications };
module.exports = api;
export type SharedLibrarySourcesApi = typeof api;
