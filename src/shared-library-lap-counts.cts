'use strict';
import type { LibraryOrigin, LibraryReader, RawOriginal } from '../types/any-src-services.js';
const Q: import('./sqlite-query.cjs').SqliteQueryApi = require('./sqlite-query.cjs'),
  T: import('./timing-integration.cjs').TimingIntegrationApi = require('./timing-integration.cjs');
function startedAt(raw: RawOriginal | null | undefined) {
  const date = raw?.session?.startedAt ?? raw?.session?.date,
    ms = typeof date === 'number' ? date : typeof date === 'string' ? Date.parse(date) : NaN;
  return Number.isFinite(ms) && Math.abs(ms) <= 8640000000000000 ? new Date(ms).toISOString() : null;
}
function rawMeta(
  store: import('../types/any-src-services.js').LibraryStore,
  sourceId: string,
  raw: RawOriginal | null | undefined,
  carIds: string[]
) {
  return Q.read(store, null, (r: LibraryReader) => {
    const allowed = new Set<string | undefined>(carIds),
      counts = Object.fromEntries(carIds.map(id => [id, 0])),
      links = new Map<string, string | undefined>();
    for (const lap of raw?.laps || []) {
      if (lap.virtual || lap.virtualRival || typeof lap.carId !== 'string') continue;
      let id: string | undefined = lap.carId;
      if (!allowed.has(id)) {
        if (!links.has(id)) {
          const origin = r.record(JSON.stringify(['libraryOrigins', 'id:origin-' + T.digest([sourceId, 'car', id])]));
          links.set(id, origin?.carId);
        }
        id = links.get(id);
      }
      if (allowed.has(id)) counts[id!]++;
    }
    return { carLapCounts: counts, startedAt: startedAt(raw) };
  }).value;
}
// options.dated: skip sessions without a known date (Paddock lap reminders).
function originals(r: LibraryReader, carId: string, from: string | null, options: { dated?: boolean } = {}) {
  let total = 0;
  const originalIds: string[] = r.merges.originalIds(carId);
  if (!originalIds.length) return 0;
  // The raw-only origins below are sessions' origins: they have a sessionId.
  const included = (o: LibraryOrigin & { sessionId: string }, id: string) => {
    const v = r.merges.contribution(
      o.sourceId,
      o.sessionId,
      require('./car-merge-query.cjs').rawParticipant(id),
      id,
      'raw-only'
    );
    return v.status === 'included' && v.canonicalCarId === carId;
  };
  const rows = r.db
    .prepare(
      // (Timing 2.4.0, speed) from the few "raw-only" origins through record_fields_lookup, not through every origin of the library (19 ms a car)
      `SELECT r.key FROM record_fields p CROSS JOIN records r ON r.key=p.record JOIN record_fields c ON c.record=r.key AND c.path='["carIds"]' WHERE p.path='["projectionStatus"]' AND p.json='"raw-only"' AND length(p.json)<=512 AND r.bucket='["libraryOrigins"]' AND EXISTS(SELECT 1 FROM json_each(c.json) WHERE value IN (SELECT value FROM json_each(?)))`
    )
    .iterate(JSON.stringify(originalIds));
  for (const row of rows) {
    const o: LibraryOrigin & { sessionId: string } = r.record(row.key as string);
    if (o.state === 'withdrawn') continue;
    if (from && o.startedAt && o.startedAt < from) continue;
    if (options.dated && o.carLapCounts && !o.startedAt) continue;
    if (o.carLapCounts) {
      for (const id of originalIds) if (included(o, id)) total += o.carLapCounts[id] || 0;
      continue;
    }
    // Compatibility for isolated earlier candidates; new writes index counts.
    const body = r.record(
      JSON.stringify(['libraryExtras', 'id:extra-' + T.digest(['timing.historyOriginals', o.sourceId, o.originalId])])
    );
    if (!body) continue;
    const raw: RawOriginal = require('./shared-library-evidence.cjs').decode(body);
    const date = o.startedAt || startedAt(raw);
    if (from && date && date < from) continue;
    if (options.dated && !date) continue;
    const links = new Map<string, string | undefined>(originalIds.map(id => [id, id]));
    for (const lap of raw.laps || []) {
      if (lap.virtual || lap.virtualRival || typeof lap.carId !== 'string') continue;
      if (!links.has(lap.carId)) {
        const origin = r.record(
          JSON.stringify(['libraryOrigins', 'id:origin-' + T.digest([o.sourceId, 'car', lap.carId])])
        );
        links.set(lap.carId, origin?.carId);
      }
      if (originalIds.includes(links.get(lap.carId)!) && included(o, links.get(lap.carId)!)) total++;
    }
  }
  return total;
}
const api = { rawMeta, originals, startedAt };
module.exports = api;
export type SharedLibraryLapCountsApi = typeof api;
