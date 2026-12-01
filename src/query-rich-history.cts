'use strict';
// Same session/lap index as timing-v1, with a format discriminator. Lap JSON
// preserves unknown values; ended=0 is only an internal ordering index sentinel.
import type { DatabaseSync } from 'node:sqlite';
type TimingSessionRecord = import('./query-timing.cjs').TimingSessionRecord;
/** A racer in a shared-history race bundle, with its laps. */
interface HistoryParticipant {
  id: string;
  laps: { endedAtMs?: number; [key: string]: unknown }[];
  [key: string]: unknown;
}
/** A stored shared-history race (format 'history-v1'): the session record plus the race bundle. */
type HistoryRecord = TimingSessionRecord & {
  bundle?: { race?: { participants?: HistoryParticipant[]; [key: string]: unknown }; [key: string]: unknown } | null;
};
function update(db: DatabaseSync, key: string, record: HistoryRecord): void {
  const race = record.bundle?.race,
    participants = race?.participants || [];
  const head = record.bundle
    ? { ...record.bundle, race: { ...race, participants: participants.map(({ laps, ...p }) => p) } }
    : null;
  const payload = {
    ...record.payload,
    ...(race ? { ...race, participants: participants.map(({ laps, ...p }) => ({ ...p, laps: [] })) } : {})
  };
  const lite = { ...record, bundle: head, payload, _query: { requiresCorrection: false, summaries: [], runs: [] } };
  db.prepare(
    'INSERT INTO query_sessions(key,source,session,received,json) VALUES(?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET source=excluded.source,session=excluded.session,received=excluded.received,json=excluded.json'
  ).run(key, record.payload.source.id, record.payload.sessionId, record.receivedAt, JSON.stringify(lite));
  const ids = new Set<unknown>(participants.map(p => p.id));
  for (const row of db.prepare('SELECT DISTINCT participant FROM query_laps WHERE key=?').all(key))
    if (!ids.has(row.participant))
      db.prepare('DELETE FROM query_laps WHERE key=? AND participant=?').run(key, row.participant);
  const put = db.prepare(
    'INSERT INTO query_laps VALUES(?,?,?,?,?) ON CONFLICT(key,participant,position) DO UPDATE SET ended=excluded.ended,json=excluded.json'
  );
  for (const p of participants) {
    const old = new Map(
      db
        .prepare('SELECT position,json FROM query_laps WHERE key=? AND participant=?')
        .all(key, p.id)
        .map(r => [r.position, r.json])
    );
    for (let i = 0; i < p.laps.length; i++) {
      const l = p.laps[i],
        json = JSON.stringify(l);
      if (old.get(i) !== json) put.run(key, p.id, i, l.endedAtMs ?? 0, json);
    }
    db.prepare('DELETE FROM query_laps WHERE key=? AND participant=? AND position>=?').run(key, p.id, p.laps.length);
  }
  // Existing car-result keys drive filtering and invalidation. Legacy summaries
  // must not approximate separate eligibility/classification as timing-v1.
  const zero = JSON.stringify(
    // The interface script has no module types; only this call is typed.
    (require('../renderer/timing-results-model.js') as { aggregateStatistics(statistics: unknown[]): unknown }).aggregateStatistics([])
  );
  const old = new Map(
    db
      .prepare('SELECT car_id,json,lanes FROM query_car_results WHERE key=?')
      .all(key)
      .map(r => [r.car_id as string, r])
  );
  for (const id of record.carIds) {
    const prior = old.get(id);
    old.delete(id);
    if (!prior) db.prepare('INSERT INTO query_car_results VALUES(?,?,?,?)').run(key, id, zero, '[]');
    else if (prior.json !== zero || prior.lanes !== '[]')
      db.prepare('UPDATE query_car_results SET json=?,lanes=? WHERE key=? AND car_id=?').run(zero, '[]', key, id);
  }
  for (const id of old.keys()) db.prepare('DELETE FROM query_car_results WHERE key=? AND car_id=?').run(key, id);
}
const api = { update };
module.exports = api;
export type QueryRichHistoryApi = typeof api;
