'use strict';
// The figures on a car page (Race weekend layout): Timing results, side-menu counts and the
// next service reminder, read for one car through the same view the app uses.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const fs: typeof import('node:fs') = require('node:fs');
const os: typeof import('node:os') = require('node:os');
const path: typeof import('node:path') = require('node:path');
const { Store }: import('../src/store.cjs').StoreApi = require('../src/store.cjs');
const V: import('../src/view-query.cjs').ViewQueryApi = require('../src/view-query.cjs');
const { fixtures }: typeof import('./support/timing-fixtures.cjs') = require('./support/timing-fixtures.cjs');
const T: import('../src/timing-integration.cjs').TimingIntegrationApi = require('../src/timing-integration.cjs');

/** A car page's figures (an older view shape carried them under info). */
type CarFigures = ReturnType<import('../src/view-query.cjs').ViewQueryApi['view']>['_view']['carFigures'];
const act = <A extends import('../types/mutate.js').MutateAction>(s: import('../types/any-tests-a.js').Store, action: A, p = {}) =>
  s.mutate(action, { revision: s.data.revision, ...p } as import('../types/mutate.js').MutatePayload<A>, { snapshot: false }).result;

test('a car page carries its Timing results, counts and next service reminder', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-car-figures-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'db.sqlite'),
    s = new Store(file);
  const f = fixtures();
  s.replace(f.store.snapshot());
  T.receive(s, f.normal as import('../types/any-src-services.js').TimingPayload /* timing-fixtures.cjs is plain JS: its states widen to string */); // a Timing race for car-a
  const view = (carId: string, section: string) =>
    (V.view(new Store(file, { deferred: true }), { page: 'Cars', carId, section }) as { info?: { carFigures?: CarFigures } }).info?.carFigures ??
    V.view(new Store(file, { deferred: true }), { page: 'Cars', carId, section })._view.carFigures!; // a car page has its figures

  const before = view('car-a', 'Overview');
  assert.equal(before.service, null);
  assert.equal(before.services, 0);
  assert.ok(before.timing, 'the fixture car has Timing races');
  assert.ok(before.timing.races >= 1);
  assert.ok(Number.isFinite(before.timing.bestLapMs));
  assert.ok(before.timing.averageLapMs! >= before.timing.bestLapMs!); // !: the fixture race has laps

  act(s, 'work.add', { carId: 'car-a', type: 'maintenance', title: 'New braids', task: 'Braids', nextDueLaps: 500 });
  const after = view('car-a', 'Overview');
  assert.equal(after.services, 1);
  assert.equal(after.events, before.events + 1);
  assert.equal(after.service!.task, 'Braids'); // !: the work above added a reminder
  assert.equal((after.service!.laps as import('../src/lap-reminders.cjs').LapProgress).interval, 500); // !: the work above added a reminder
  assert.equal((after.service!.laps as import('../src/lap-reminders.cjs').LapProgress).reached, false); // !: the work above added a reminder
  // The counts are there on every section, for the side menu.
  assert.equal(view('car-a', 'History').services, 1);

  // Another car with nothing recorded.
  const other = act(s, 'car.save', { data: { name: 'Empty car' } }) as string; // car.save returns the new id
  const empty = view(other, 'Overview');
  assert.deepEqual(
    { timing: empty.timing, setups: empty.setups, services: empty.services, service: empty.service },
    { timing: null, setups: 0, services: 0, service: null }
  );
});
