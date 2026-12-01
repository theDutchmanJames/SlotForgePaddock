'use strict';
// The figures on a car page (Race weekend layout): Timing results, side-menu counts and the
// next service reminder, read for one car through the same view the app uses.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../src/store.cjs');
const V = require('../src/view-query.cjs');
const { fixtures } = require('./support/timing-fixtures.cjs');
const T = require('../src/timing-integration.cjs');

const act = (s: any, action: any, p: Record<string, any> = {}): any => s.mutate(action, { revision: s.data.revision, ...p }, { snapshot: false }).result;

test('a car page carries its Timing results, counts and next service reminder', (t: any) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-car-figures-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'db.sqlite'),
    s = new Store(file);
  const f = fixtures();
  s.replace(f.store.snapshot());
  T.receive(s, f.normal); // a Timing race for car-a
  const view = (carId: any, section: any): any =>
    V.view(new Store(file, { deferred: true }), { page: 'Cars', carId, section }).info?.carFigures ??
    V.view(new Store(file, { deferred: true }), { page: 'Cars', carId, section })._view.carFigures;

  const before = view('car-a', 'Overview');
  assert.equal(before.service, null);
  assert.equal(before.services, 0);
  assert.ok(before.timing, 'the fixture car has Timing races');
  assert.ok(before.timing.races >= 1);
  assert.ok(Number.isFinite(before.timing.bestLapMs));
  assert.ok(before.timing.averageLapMs >= before.timing.bestLapMs);

  act(s, 'work.add', { carId: 'car-a', type: 'maintenance', title: 'New braids', task: 'Braids', nextDueLaps: 500 });
  const after = view('car-a', 'Overview');
  assert.equal(after.services, 1);
  assert.equal(after.events, before.events + 1);
  assert.equal(after.service.task, 'Braids');
  assert.equal(after.service.laps.interval, 500);
  assert.equal(after.service.laps.reached, false);
  // The counts are there on every section, for the side menu.
  assert.equal(view('car-a', 'History').services, 1);

  // Another car with nothing recorded.
  const other = act(s, 'car.save', { data: { name: 'Empty car' } });
  const empty = view(other, 'Overview');
  assert.deepEqual(
    { timing: empty.timing, setups: empty.setups, services: empty.services, service: empty.service },
    { timing: null, setups: 0, services: 0, service: null }
  );
});
