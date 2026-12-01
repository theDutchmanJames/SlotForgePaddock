'use strict';
import type { Collection, Job } from '../types/domain.js';
import type { MutatePayloads } from '../types/mutate.js';
import type { Focus, JobPlan } from './planning.cjs';
const workshop: import('./workshop.cjs').WorkshopApi = require('./workshop.cjs');
/** The collection lists whose records belong to one car (and the cars themselves). */
type CarRecords = Record<
  'cars' | 'setups' | 'tests' | 'jobs' | 'events' | 'documents' | 'installations',
  { id: string; carId?: unknown }[]
>;
type RebuildLinks = import('./workshop.cjs').RebuildLinks;
function plan(db: Collection, id: string) {
  const car = db.cars.find((c) => c.id === id);
  if (!car) throw Error('Car not found.');
  const counts = Object.fromEntries(
    (['setups', 'tests', 'jobs', 'events', 'documents', 'installations'] as const).map(k => [
      k,
      (db as CarRecords)[k].filter((x) => x.carId === id).length
    ])
  ) as Record<'setups' | 'tests' | 'jobs' | 'events' | 'documents' | 'installations', number>;
  return {
    id,
    name: car.name,
    revision: db.revision,
    counts,
    loosePieces: db.installations
      .filter((i) => i.carId === id && !i.removed && !i.assemblyId)
      .reduce((n: number, i) => n + i.quantity, 0),
    assemblies: db.assemblies.filter((a) => a.carId === id && !a.dismantled).length
  };
}
function checkRebuild(db: Collection, id: string) {
  if (
    db.cars.find((c) => c.id === id)?.rebuild ||
    db.cars.some(
      (c) => (c.rebuild as RebuildLinks | undefined)?.from?.id === id || (c.rebuild as RebuildLinks | undefined)?.to?.id === id
    )
  )
    throw Error('Keep linked rebuild records to preserve the car’s history. Archive this car instead.');
}
function remove(db: Collection, p: MutatePayloads['car.delete']) {
  const preview = plan(db, p.id);
  checkRebuild(db, p.id);
  if (p.revision !== db.revision) throw Error('The collection changed. Review deletion again.');
  if (p.confirmName !== preview.name || p.confirmed !== true)
    throw Error('Type the exact car name and confirm permanent deletion.');
  for (const a of db.assemblies.filter((a) => a.carId === p.id && !a.dismantled))
    workshop.detachAssembly(db, a, 'Used assemblies');
  for (const i of db.installations.filter((i) => i.carId === p.id && !i.removed))
    workshop.returnPart(db, i, 'Used spares');
  const jobs = new Set<string | null>(db.jobs.filter((j) => j.carId === p.id).map((j) => j.id));
  for (const d of db.buildDrafts.filter((d: BuildDraft) => d.data.rebuild?.carId === p.id))
    (require('./purchasing.cjs') as BuildCancel).cancelBuild(db, d.id, new Date().toISOString());
  for (const j of db.jobs.filter((j) => jobs.has(j.id) && j.shoppingRequirements)) {
    j.status = 'cancelled';
    (require('./shopping-requirements.cjs') as RequirementsSync).job(db, j, new Date().toISOString());
  }
  db.buildDrafts = db.buildDrafts.filter((d: BuildDraft) => d.data.rebuild?.carId !== p.id);
  for (const key of ['cars', 'setups', 'tests', 'jobs', 'events', 'documents', 'installations'] as const)
    (db as CarRecords)[key] = (db as CarRecords)[key].filter((x) => (key === 'cars' ? x.id !== p.id : x.carId !== p.id));
  for (const a of db.assemblies) if (a.carId === p.id) a.carId = null;
  db.planning.jobs = db.planning.jobs.filter((j: JobPlan) => !jobs.has(j.jobId));
  // Retain purchase history, but detach its deleted job.
  for (const s of db.planning.shopping) if (jobs.has(s.jobId)) s.jobId = null;
  for (const s of db.planning.shelves) s.carIds = s.carIds.filter((id: string) => id !== p.id);
  db.planning.focus = db.planning.focus.filter((f: Focus) => f.carId !== p.id);
  if (db.settings.showroomFeaturedId === p.id) db.settings.showroomFeaturedId = '';
  return p.id;
}
/** src/shopping-requirements.cjs job(), whose stock argument callers here leave out. */
type RequirementsSync = { job(db: Collection, j: Job, stamp: string): void };
/** src/purchasing.cjs cancelBuild(); its PlanningDb is Collection once Collection.planning is typed as Planning. */
type BuildCancel = { cancelBuild(db: Collection, buildId: string, stamp: string): void };
/** A saved Build from Scratch draft. */
type BuildDraft = import('../types/domain.js').BuildDraft;
const api = { plan, remove };
module.exports = api;
export type CarRemoval = typeof api;
