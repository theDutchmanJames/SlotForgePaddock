import type { Collection } from '../types/domain.js';
require('../src/typescript-dev.cjs'); // Development: load converted .cts files.
// Synthetic local benchmark: 40 cars, 512 KiB photo payload each.
// Creates and removes a temporary test collection; never opens a user database.
// Timings include durable synchronous saves and depend on CPU/storage load.

const { performance }: typeof import('node:perf_hooks') = require('node:perf_hooks'),
  fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path'),
  os: typeof import('node:os') = require('node:os');
const root = path.resolve(__dirname, '..'),
  { Store }: import('../src/store.cjs').StoreApi = require(path.join(root, 'src/store.cjs')),
  { Club }: import('../src/club.cjs').ClubApi = require(path.join(root, 'src/club.cjs')),
  { Network }: import('../src/network.cjs').NetworkApi = require(path.join(root, 'src/network.cjs')),
  timing: import('../src/timing-integration.cjs').TimingIntegrationApi = require(path.join(root, 'src/timing-integration.cjs')),
  M: import('../src/club-model.cjs').ClubModelApi = require(path.join(root, 'src/club-model.cjs'));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-benchmark-')),
  s = new Store(path.join(dir, 'database.json')),
  report: Record<string, number> = {};
let club: InstanceType<typeof Club> | undefined, net: InstanceType<typeof Network> | undefined;
const measure = <T,>(name: string, fn: () => T) => {
  const start = performance.now(),
    v = fn();
  report[name] = Math.round(performance.now() - start);
  return v;
};
(async () => {
  try {
    for (let i = 0; i < 40; i++) s.mutate('car.save', { data: { name: 'Benchmark car ' + i } });
    s.transact((db: Collection) => {
      for (const [i, car] of db.cars.entries())
        car.picture = 'data:image/jpeg;base64,' + Buffer.alloc(512 * 1024, 72 + i).toString('base64');
    });
    report.databaseMiB = Math.round(Buffer.byteLength(JSON.stringify(s.data)) / 1024 / 1024);
    net = new Network(s);
    club = new Club(s, net, dir);
    club.enable('Benchmark', 'Club test password');
    measure('snapshot', () => s.snapshot());
    measure('sharedSnapshot', () => M.shared(s.data));
    measure('conflictDigest', () => M.digest(s.data));
    measure('firstTimingProfile', () => timing.profile(s, s.data.cars[0].id));
    measure('nextTimingProfile', () => timing.profile(s, s.data.cars[0].id));
    measure('privateTransaction', () =>
      s.mutate('work.add', { carId: s.data.cars[0].id, type: 'maintenance', title: 'Private work' })
    );
    measure('workshopSave', () =>
      s.mutate('job.start', {
        revision: s.data.revision,
        kind: 'general',
        carId: s.data.cars[1].id,
        name: 'Service motor'
      })
    );
    const start = performance.now();
    await club.mutate('car.save', {
      id: s.data.cars[0].id,
      revision: s.data.cars[0].revision,
      data: { name: 'Proposed' }
    });
    report.propose = Math.round(performance.now() - start);
    const p = measure('reviewPreview', () => club!.preview(s.data.club!.proposals[0].id));
    measure('reviewApproval', () => club!.review({ id: p.id as string, token: p.token as string, decision: 'accept' }));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    club?.close();
    net?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
