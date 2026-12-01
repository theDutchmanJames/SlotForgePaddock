'use strict';
import type { DatabaseSync } from 'node:sqlite';
import type { Store } from '../types/any-src-core.js';
import type { Car, Specifications } from '../types/domain.js';
/** A compared car: the fields the comparison shows. */
export type ComparedCar = Pick<Car, 'id' | 'name' | 'technical'> &
  Partial<
    Pick<Car, 'maker' | 'marque' | 'model' | 'scale' | 'reference' | 'raceClass' | 'usage' | 'availability' | 'archived' | 'custom' | 'picture'>
  >;
/** A run on the pace chart; renderer/pace-model.js has the other fields. */
type PaceRun = { carId: string; date: string; technical: Specifications; [key: string]: unknown };
/** renderer/pace-model.js, a script shared with the interface (its types are written out here). */
type PaceModel = { runs(db: object): PaceRun[] };
/** The parts of a collection reader (src/sqlite-query.cjs) the comparison uses. */
interface Reader {
  db: DatabaseSync;
  one(bucket: string, id: string): Record<string, unknown> | null;
  list(bucket: string, options: Record<string, unknown>): { rows: unknown[]; nextOffset: number | null };
}
const Pace: PaceModel = require('../renderer/pace-model.js'),
  lazy: import('./lazy-assets.cjs').LazyAssetsApi = require('./lazy-assets.cjs');
function compare(store: Store, ids: string[]) {
  if (!Array.isArray(ids) || ids.length !== 2 || ids.some(id => typeof id !== 'string') || ids[0] === ids[1])
    throw Error('Choose two different cars.');
  const db = store.data,
    choose = (read?: Reader) => {
      const cars = ids.map(id => {
        const c = read ? read.one('cars', id) : db.cars.find(c => c.id === id);
        if (!c) throw Error('A selected car no longer exists. Choose again.');
        const out: Record<string, unknown> = {};
        for (const k of [
          'id',
          'name',
          'maker',
          'marque',
          'model',
          'scale',
          'reference',
          'raceClass',
          'usage',
          'availability',
          'archived',
          'technical',
          'custom'
        ])
          if (Object.hasOwn(c, k)) out[k] = c[k];
        lazy.copyProperty(out, 'picture', c);
        return out as ComparedCar; // copied from a stored car
      });
      const tests = read
        ? ids.flatMap(id => {
            const rows: unknown[] = [];
            let offset = 0;
            for (;;) {
              const page = read.list('tests', { carId: id, offset, limit: 200 });
              rows.push(...page.rows);
              if (page.nextOffset === null) break;
              offset = page.nextOffset;
            }
            return rows;
          })
        : db.tests.filter(t => ids.includes(t.carId!));
      const timing = read
        ? read.db
            .prepare(
              "SELECT value FROM (SELECT DISTINCT key FROM query_car_results WHERE car_id IN (?,?)) selected JOIN query_sessions s ON s.key=selected.key, json_each(json_extract(s.json,'$._query.runs')) WHERE json_extract(value,'$.carId') IN (?,?)"
            )
            .all(...ids, ...ids)
            .map(r => JSON.parse(r.value as string) as PaceRun)
        : Pace.runs({ ...db, tests: [] }).filter(r => ids.includes(r.carId));
      const runs = [...timing, ...Pace.runs({ cars, tests, timing: { sessions: [] } })].sort((a, b) =>
        b.date.localeCompare(a.date)
      );
      return { databaseId: db.id, revision: db.revision, cars, runs, customFields: db.customFields };
    };
  return store.file && store.expectedIdentity !== null
    ? (require('./sqlite-query.cjs') as import('./sqlite-query.cjs').SqliteQueryApi).read(store, null, choose).value
    : choose();
}
const api = { compare };
module.exports = api;
export type CarComparisonApi = typeof api;
