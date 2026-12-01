'use strict';
import type { Collection } from '../types/domain.js';
import type { MutateAction, PlanAction } from '../types/mutate.js';
import type { Store } from '../types/any-tests-b.js';
require('../src/typescript-dev.cjs'); // Development: load converted .cts files.
// Disposable synthetic database; never opens an installed profile.
const fs: typeof import('node:fs') = require('node:fs'),
  os: typeof import('node:os') = require('node:os'),
  path: typeof import('node:path') = require('node:path');
const { Store }: import('../src/store.cjs').StoreApi = require('../src/store.cjs'),
  catalogue: import('../src/catalogue-import.cjs').CatalogueImportApi = require('../src/catalogue-import.cjs'),
  collection: import('../src/collection.cjs').CollectionApi = require('../src/collection.cjs'),
  inventory: import('../src/inventory.cjs').InventoryApi = require('../src/inventory.cjs'),
  workshop: import('../src/workshop.cjs').WorkshopApi = require('../src/workshop.cjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-review-bench-'));
try {
  const file = path.join(dir, 'db.sqlite'),
    s = new Store(file),
    act = (a: MutateAction, p: Record<string, unknown> = {}) => s.mutate(a, { revision: s.data.revision, ...p }, { snapshot: false }).result as string; // the new record's id
  const car = act('car.save', { data: { name: 'Benchmark car', maker: 'Old maker' } }),
    part = act('part.save', {
      data: { name: 'Motor', maker: 'Example', reference: 'M1', quantity: 5, tracking: 'quantity' }
    });
  act('part.install', { carId: car, partId: part, quantity: 1, field: 'motor' });
  act('setup.save', { carId: car, name: 'Setup' });
  const setup = s.data.setups[0].id;
  s.transact((d: Collection) => {
    for (let i = 1; i < 500; i++) d.cars.push({ ...d.cars[0], id: 'car-' + i, maker: 'Other' });
    for (let i = 1; i < 3000; i++)
      d.parts.push({ ...d.parts[0], id: 'part-' + i, reference: 'M' + (i + 1), notes: 'Description '.repeat(80) });
  });
  const input = {
    format: 'slotforge-catalogue',
    version: 1,
    products: [
      {
        kind: 'part',
        name: 'Motor',
        manufacturer: 'Example',
        reference: 'M1',
        category: 'Motors & motor parts',
        partType: 'Motor',
        supplyKind: '',
        packSize: 1,
        packUnit: 'piece',
        packDescription: 'Single motor',
        sourceUrl: 'https://example.com/motor',
        checkedDate: '2026-10-31',
        reviewNotes: '',
        specifications: []
      }
    ]
  };
  const context = {
    textFields: (require('../src/store.cjs') as import('../src/store.cjs').StoreApi).TEXT_FIELDS,
    techFields: (require('../src/store.cjs') as import('../src/store.cjs').StoreApi).TECH_FIELDS
  };
  const cases: [string, PlanAction, Record<string, unknown>, (store: Store, p: Record<string, unknown>) => unknown][] = [
    [
      'Bulk preview',
      'bulk.preview',
      { ids: [car], updates: { location: 'Shelf' } },
      (store, p) => collection.applyBulk(store.snapshot(), p as Parameters<typeof collection.applyBulk>[1], true)
    ],
    [
      'Choice preview',
      'choice.preview',
      { field: 'maker', from: 'Old maker', to: 'Correct maker', updateCars: true },
      (store, p) => collection.renameChoice(store.snapshot(), p as Parameters<typeof collection.renameChoice>[1], context, true)
    ],
    [
      'Setup preview',
      'setup.preview',
      { id: setup, selections: { 0: 'p:' + part } },
      (store, p) => workshop.applySetup(store.snapshot(), p as Parameters<typeof workshop.applySetup>[1], true)
    ],
    ['Part deletion preview', 'part.delete', { id: part }, (store, p) => inventory.deletion(store.data, p.id as string)],
    ['Catalogue preview', 'catalogue.preview', { input }, (store, p) => catalogue.preview(store.data, p.input)]
  ];
  const reports = [];
  for (const [name, action, input, old] of cases)
    for (const broad of [true, false]) {
      const samples = [];
      for (let i = 0; i < 3; i++) {
        const store = new Store(file, { deferred: true }),
          state = store.deferredState,
          p = { revision: store.data.revision, ...input },
          start = performance.now();
        if (broad) old(store, p);
        else store.plan(action, p);
        samples.push({ ms: +(performance.now() - start).toFixed(1), ...state!.stats });
      }
      reports.push({ name, mode: broad ? 'previous broad preview' : 'targeted preview', samples });
    }
  console.log(
    JSON.stringify(
      {
        collection: { cars: 500, parts: 3000 },
        note: 'Preview preparation only, excluding startup and renderer work. Broad baseline omits its final validation, so it is a conservative comparison.',
        reports
      },
      null,
      2
    )
  );
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
