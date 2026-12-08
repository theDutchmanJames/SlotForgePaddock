'use strict';
// The header's timing ticker: every page's view carries the collection figures, and shopping counts
// only lines still to buy (not done, not deleted), read in SQL without loading the shopping list.
import type { TestContext, Store as OpenStore, Loose } from '../types/any-tests-b.js';
import type { MutateAction } from '../types/mutate.js';
const test: typeof import('node:test') = require('node:test'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict'),
  fs: typeof import('node:fs') = require('node:fs'),
  os: typeof import('node:os') = require('node:os'),
  path: typeof import('node:path') = require('node:path');
const { Store }: import('../src/store.cjs').StoreApi = require('../src/store.cjs'),
  { view } = require('../src/view-query.cjs') as import('../src/view-query.cjs').ViewQueryApi;
const act = (s: OpenStore, a: MutateAction, p: Loose = {}) =>
  s.mutate(a, { revision: s.data.revision, ...p }, { snapshot: false }).result as string;

function fixture(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-ticker-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const s = new Store(path.join(dir, 'db.sqlite'));
  const car = act(s, 'car.save', { data: { name: 'Car' } });
  act(s, 'car.save', { data: { name: 'Wanted', collectionStatus: 'wishlist' } });
  const part = act(s, 'part.save', { data: { name: 'Motor', quantity: 2, tracking: 'quantity' } });
  act(s, 'job.start', { kind: 'general', carId: car, name: 'Job' });
  return { s, part, open: () => new Store(s.file, { deferred: true }) };
}

test('every page carries the ticker figures, and shopping counts only lines still to buy', (t) => {
  const { s, part, open } = fixture(t);
  const a = act(s, 'planning.shopping.add', { partId: part, quantity: 2 }),
    b = act(s, 'planning.shopping.add', { partId: part, quantity: 1 });
  act(s, 'planning.shopping.add', { partId: part, quantity: 3 });
  for (const page of ['Overview', 'Settings', 'Workshop', 'Library']) {
    const ticker = view(open(), { page })._view.ticker!;
    assert.deepEqual(ticker, { cars: 1, jobs: 1, parts: 1, due: 0, shopping: 3 }, page);
  }
  act(s, 'planning.checklist.done', { id: a, done: true });
  act(s, 'planning.checklist.delete', { id: b });
  assert.equal(view(open(), { page: 'Cars' })._view.ticker!.shopping, 1);
  act(s, 'planning.checklist.done', { id: a, done: false });
  assert.equal(view(open(), { page: 'Cars' })._view.ticker!.shopping, 2);
});
