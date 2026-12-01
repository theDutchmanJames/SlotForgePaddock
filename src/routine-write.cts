'use strict';
// Planning-only writes never alter installed stock. Progress notes additionally
// capture the current configuration, using only this car's fitted components.
const planning: import('./planning.cjs').PlanningApi = require('./planning.cjs'),
  jobs: import('./jobs.cjs').JobsApi = require('./jobs.cjs');
const supports = (action: string) => ['planning.job.save', 'planning.job.check', 'job.note'].includes(action);
function prepare(store: Store, action: string, p: Record<string, unknown>) {
  const scoped: import('./scoped-write.cjs').ScopedWriteApi = require('./scoped-write.cjs'),
    source = store.data;
  const before: Workspace = {
    schema: source.schema,
    id: source.id,
    revision: source.revision,
    catalogueRevision: source.catalogueRevision,
    jobs: []
  };
  const keys = new Map<string, string>();
  const deps: Dependencies = store.deferredState!.read((r: Reader) => {
    const one = (bucket: string, id: unknown) => r.record(JSON.stringify([bucket, 'id:' + id]), { assetHandle: true });
    const job = one('jobs', action === 'job.note' ? p.id : p.jobId) as Job | null;
    if (!job) throw Error('Workshop job not found.');
    before.jobs = [job];
    if (action !== 'job.note') {
      // Plans predate stable IDs: select by jobId but retain their index identity.
      const rows = r.db
        .prepare(
          'SELECT r.key FROM records r JOIN record_fields f ON f.record=r.key WHERE r.bucket=? AND f.path=? AND f.json=?'
        )
        .all('["planning","jobs"]', '["jobId"]', JSON.stringify(job.id)) as { key: string }[];
      if (rows.length > 1) throw Error('Duplicate job plan.');
      // Sparse car deletion leaves gaps. A count can collide with a surviving
      // index; allocate beyond the highest stored identity instead.
      const target =
        rows[0]?.key ||
        JSON.stringify([
          'planning',
          'jobs',
          'index:' +
            (r.db
              .prepare('SELECT coalesce(max(CAST(substr(identity,7) AS INTEGER)),-1)+1 n FROM records WHERE bucket=?')
              .get('["planning","jobs"]') as { n: number }).n
        ]);
      keys.set(JSON.stringify(['planning', 'jobs', 'index:0']), target);
      before.planning = { jobs: rows.map(row => r.record(row.key, { assetHandle: true })) };
      return {};
    }
    const car = one('cars', job.carId) as Car | null;
    if (!car) throw Error('Car not found.');
    const installations = (r.db
      .prepare(
        "SELECT key FROM query_records WHERE bucket='[\"installations\"]' AND car_id=? AND json_extract(aux,'$.removed')=0"
      )
      .all(job.carId) as { key: string }[])
      .map(row => r.record(row.key, { assetHandle: true }) as Installation);
    const ids = new Set<string>(
      [...installations, ...(job.baseline?.installations || []), ...job.log.flatMap((e: JobLogEntry) => e.actual.installations)].map(
        i => i.partId
      )
    );
    const parts: Part[] = [...ids].map(id => one('parts', id));
    if (parts.some(p => !p)) throw Error('A workshop component is missing.');
    before.events = [];
    if (source.planning.shoppingLists !== undefined) before.planning = { shoppingLists: source.planning.shoppingLists };
    return { cars: [car], parts, installations, assemblies: [], setups: [] };
  });
  // Legacy general jobs may carry a requirements flag. Their reconciliation
  // needs the physical dependency scope, not just the job's notes.
  if (action === 'job.note' && before.jobs[0].shoppingRequirements)
    return (require('./physical-write.cjs') as import('./physical-write.cjs').PhysicalWriteApi).prepare(store, action, p);
  const workspace = (d: Workspace) => ({
    ...deps,
    revision: d.revision,
    jobs: d.jobs,
    events: d.events || [],
    planning: { shopping: [], jobs: [], shelves: [], focus: [], ...d.planning }
    // A partial collection: the commands read only the job, its plan and the car's fitted components loaded above.
  }) as Partial<WorkspaceDb> as WorkspaceDb;
  const validate = (d: Workspace) => {
    if (action === 'job.note') jobs.validate(workspace(d), (require('./store.cjs') as import('./store.cjs').StoreApi).TECH_FIELDS);
    else planning.validate(workspace(d));
  };
  validate(before);
  const updated = (require('./record-draft.cjs') as import('./record-draft.cjs').RecordDraft).produce(before, draft =>
    action === 'job.note'
      ? jobs.mutate(workspace(draft), action, p, (require('./store.cjs') as import('./store.cjs').StoreApi).TECH_FIELDS)
      : planning.mutate(workspace(draft), action, p)
  );
  validate(updated.data);
  // Partial collections: the job and what the write read for it.
  return scoped.prepare(
    store,
    before as Collection,
    { ...updated.data, revision: before.revision + 1 } as Collection,
    updated.result,
    keys.size ? keys : null
  );
}
const api = { supports, prepare };
module.exports = api;
export type RoutineWriteApi = typeof api;
type Store = import('../types/any-src-core.js').Store;
/** What the job and planning commands take: a whole collection, though they read only the job's part of it. */
type WorkspaceDb = import('./planning.cjs').PlanningDb & import('../types/domain.js').Collection;
type Reader = InstanceType<import('./sqlite-query.cjs').SqliteQueryApi['Reader']>;
type Collection = import('../types/domain.js').Collection;
type Car = import('../types/domain.js').Car;
type Part = import('../types/domain.js').Part;
type Job = import('../types/domain.js').Job;
type Installation = import('../types/domain.js').Installation;
type Assembly = import('../types/domain.js').Assembly;
type Setup = import('../types/domain.js').Setup;
type CarEvent = import('../types/domain.js').CarEvent;
/** A workshop log entry; `actual` is the car's configuration when it was written. */
type JobLogEntry = { actual: { installations: Installation[] } };
/** The job, its plan and (for a progress note) its car's events and shopping lists, as the write starts. */
type Workspace = {
  schema: number;
  id: string;
  revision: number;
  catalogueRevision: number;
  jobs: Job[];
  events?: CarEvent[];
  planning?: { jobs?: import('./planning.cjs').JobPlan[]; shoppingLists?: import('./planning.cjs').ShoppingList[] };
};
/** The car's fitted components that a progress note captures; empty for plan writes. */
type Dependencies = {
  cars?: Car[];
  parts?: Part[];
  installations?: Installation[];
  assemblies?: Assembly[];
  setups?: Setup[];
};
