'use strict';
import type { Installation, Job } from '../types/domain.js';
import type { BuildDraft } from './shopping-requirements.cjs';
const pages: import('./page-query.cjs').PageQueryApi = require('./page-query.cjs'),
  requirements: import('./shopping-requirements.cjs').ShoppingRequirementsApi = require('./shopping-requirements.cjs');
// Cache only derived demand, never authoritative inventory or mutation checks.
// Relevant record digests + database recovery epoch also invalidate external
// Timing/Dealership writes and restores. Checklist-only edits reuse demand.
const cache = new Map<string, { signature: string; demands: Demands }>();
function demand(r: Reader): Demands {
  const hash = (require('node:crypto') as typeof import('node:crypto')).createHash('sha256');
  hash.update(JSON.stringify([r.id, r.epoch]));
  for (const row of r.db
    .prepare(
      `SELECT key,json_extract(json,'$.digest') digest FROM records WHERE bucket IN ('["buildDrafts"]','["jobs"]','["installations"]','["assemblies"]') ORDER BY key`
    )
    .iterate())
    hash.update(JSON.stringify(row));
  const signature = hash.digest('hex'),
    prior = cache.get(r.file);
  if (prior?.signature === signature) return prior.demands;
  const demands: Demands = new Map(),
    collect = (name: string, totals: Map<string, number>) => {
      for (const [id, quantity] of totals) {
        let d = demands.get(id);
        if (!d) {
          d = { quantity: 0, plans: [] };
          demands.set(id, d);
        }
        d.quantity += quantity;
        d.plans.push(name);
      }
    };
  for (const d of pages.descriptors<BuildDraft>(r, 'buildDrafts', [
    ['data', 'name'],
    ['data', 'parts']
  ]))
    collect(d.data.name || 'Untitled build', requirements.buildDemand(d));
  const jobIds = (r.db
    .prepare(
      `SELECT q.key FROM query_records q JOIN record_fields f ON f.record=q.key AND f.path='["shoppingRequirements"]' AND f.json='true' WHERE q.bucket='["jobs"]' AND q.status='active'`
    )
    .all() as { key: string }[]).map((x: { key: string }) => JSON.parse(x.key)[1].slice(3));
  const jobs: Job[] = pages.descriptors(r, 'jobs', ['name'], jobIds).map((j: { id: string }) => r.one('jobs', j.id));
  if (jobs.length) {
    const carIds = [...new Set<string>(jobs.map((j: Job) => j.carId))];
    const installed = (r.db
      .prepare(
        `SELECT key FROM query_records WHERE bucket='["installations"]' AND json_extract(aux,'$.removed')=0 AND car_id IN (SELECT value FROM json_each(?))`
      )
      .all(JSON.stringify(carIds)) as { key: string }[]).map((x: { key: string }) => r.record(x.key));
    const fitted = (r.db
      .prepare(
        `SELECT key FROM query_records WHERE bucket='["assemblies"]' AND json_extract(aux,'$.dismantled')=0 AND car_id IN (SELECT value FROM json_each(?))`
      )
      .all(JSON.stringify(carIds)) as { key: string }[]).map((x: { key: string }) => r.record(x.key));
    const db = {
      jobs,
      cars: carIds.map(id => ({ id })),
      installations: installed,
      assemblies: fitted,
      parts: pages.descriptors(
        r,
        'parts',
        ['name'],
        installed.map((i: Installation) => i.partId)
      )
    };
    // jobs.model reads the job's car and parts by id only when it lists requirements, so ids and names suffice.
    for (const job of jobs) collect(job.name, requirements.jobDemand(db as Parameters<typeof requirements.jobDemand>[0], job));
  }
  cache.delete(r.file);
  cache.set(r.file, { signature, demands });
  while (cache.size > 4) cache.delete(cache.keys().next().value!);
  return demands;
}
function conflicts(r: Reader) {
  const demands = demand(r),
    ids = [...demands].filter(([, d]) => d.plans.length >= 2).map(([id]) => id);
  const parts = pages.descriptors<StockDescriptor>(r, 'parts', ['name', 'quantity'], ids),
    stock = pages.availability(r, parts);
  return parts.flatMap((p: StockDescriptor) => {
    const d = demands.get(p.id)!;
    return d.quantity > stock[p.id]
      ? [{ partId: p.id, name: p.name, required: d.quantity, available: stock[p.id], plans: [...d.plans] }]
      : [];
  });
}
function sources(r: Reader) {
  return [
    ...pages
      .descriptors<DraftDescriptor>(r, 'buildDrafts', [
        ['data', 'name'],
        ['data', 'rebuild', 'jobId']
      ])
      .map((d: DraftDescriptor) => ({
        kind: 'build',
        id: d.id,
        listKind: d.data.rebuild ? 'job' : 'build',
        listSourceId: d.data.rebuild?.jobId || d.id
      })),
    ...pages
      .descriptors<JobDescriptor>(r, 'jobs', ['kind', 'status'])
      .filter((j: JobDescriptor) => j.status === 'active' && j.kind !== 'general')
      .map((j: JobDescriptor) => ({ kind: 'job', id: j.id, listKind: 'job', listSourceId: j.id }))
  ];
}
const api = { conflicts, sources };
module.exports = api;
export type ShoppingDemandQueryApi = typeof api;
type Reader = InstanceType<import('./sqlite-query.cjs').SqliteQueryApi['Reader']>;
/** Each part's total demand across active build and job plans, and the plans' names. */
type Demands = Map<string, { quantity: number; plans: string[] }>;
type StockDescriptor = { id: string; name?: string; quantity: number };
type DraftDescriptor = { id: string; data: { rebuild?: { jobId?: string } } };
type JobDescriptor = { id: string; kind?: string; status?: string };
