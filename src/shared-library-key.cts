'use strict';
// Legacy Timing history never had a Paddock capture key. Establish one before
// adoption, or repair only a provably unsigned historical-only cutover.
type Bundle = { provenance?: { kind?: string }; race?: { participants?: { configuration?: { kind?: string } }[] } };
type HistoryRecord = { format?: string; provenanceKind?: string; payload?: { state?: string }; bundle?: Bundle };
function ensure(file: string) {
  const { Store, validateDatabase }: import('./store.cjs').StoreApi = require('./store.cjs'),
    store = new Store(file, { deferred: true }),
    key = store.data.timing.key;
  if (key !== null) {
    if (typeof key === 'string' && /^[a-f0-9]{64}$/.test(key)) return false;
    throw Object.assign(Error('Invalid shared-library capture key. Restore a verified backup.'), {
      code: 'CAPTURE_KEY_INVALID'
    });
  }
  store.ensureLoaded();
  // Legacy Timing collections may still carry these lists beside sessions; Collection does not name them.
  const db: import('../types/domain.js').Collection & {
    timing: { audit?: { record?: HistoryRecord }[]; imports?: { item?: { bundle?: Bundle } }[] };
  } = store.data;
  const unsigned = (b: Bundle | undefined) =>
    b?.provenance?.kind === 'historical' &&
    Array.isArray(b.race?.participants) &&
    b.race.participants.every(p => !p.configuration || p.configuration.kind === 'historical');
  const historical = (r: HistoryRecord | undefined) =>
    r?.format === 'history-v1' &&
    r.provenanceKind === 'historical' &&
    (r.payload?.state === 'withdrawn' || unsigned(r.bundle));
  if (
    db.club?.replica ||
    !db.timing.sessions.every(historical) ||
    !(db.timing.audit || []).every((a: { record?: HistoryRecord }) => historical(a.record)) ||
    !(db.timing.imports || []).every((i: { item?: { bundle?: Bundle } }) => unsigned(i.item?.bundle))
  )
    throw Object.assign(
      Error(
        'The library has captured racing evidence but its signing key is missing. Restore a verified backup; no new key was created.'
      ),
      { code: 'CAPTURE_KEY_MISSING' }
    );
  validateDatabase(db);
  store.transact((d: import('../types/domain.js').Collection) => {
    d.timing.key = require('node:crypto').randomBytes(32).toString('hex');
  });
  return true;
}
const api = { ensure };
module.exports = api;
export type SharedLibraryKey = typeof api;
