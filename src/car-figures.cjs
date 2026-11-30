// @ts-check
'use strict';
// The figures on a car's page (Race weekend layout): Timing results, counts for the side menu
// and the next service reminder. Read for one car; nothing here loads the whole collection.
function timing(r, carId) {
  try {
    const s = require('./shared-history-read.cjs').statistics(
      r,
      new URL('http://paddock.local/v1/history/cars/x/statistics'),
      carId
    );
    if (!s.acceptedSessions) return null;
    return {
      races: s.acceptedSessions,
      bestLapMs: s.bestPersonalLapMs ?? null,
      averageLapMs: s.averageLapMs ?? null,
      validLaps: s.validLaps || 0,
      laps: s.measuredLaps || 0,
      distanceM: s.distanceComplete ? s.distanceM : null
    };
  } catch {
    return null;
  }
}
function count(r, bucket, options) {
  try {
    return r.count(bucket, options);
  } catch {
    return 0;
  }
}
// The car's most pressing service reminder (due ones first), with laps driven since the work.
function service(r, carId) {
  try {
    const row = r.reminders().find(x => x.carId === carId);
    if (!row) return null;
    const event = r.record(row.key, { assetHandle: true });
    return {
      task: event?.task || event?.title || 'Service',
      done: event?.performedDate || event?.date || '',
      due: row.due || '',
      laps: row.laps || null
    };
  } catch {
    return null;
  }
}
/** @returns {import('../types/view.js').CarFigures} */
function figures(r, carId) {
  return {
    timing: timing(r, carId),
    setups: count(r, 'setups', { carId }),
    documents: count(r, 'documents', { carId }),
    events: count(r, 'events', { carId }),
    services: count(r, 'events', { carId, types: ['maintenance'] }),
    service: service(r, carId)
  };
}
module.exports = { figures };
