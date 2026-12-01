// Proof that the shared types catch real mistakes. Each `@ts-expect-error` line must fail to
// type-check; if a type is loosened so that it no longer fails, `npm run check` reports it.
// Type-checked only: this file never runs and is not part of the app.
import type { SlotforgeBridge } from './ipc.js';
import type { MutateResponse } from './mutate.js';
import type { StoreApi } from '../src/store.cjs';
import type { SharedLibraryApi } from '../packages/shared-library/index.cjs';

declare const bridge: SlotforgeBridge;
declare const store: InstanceType<StoreApi['Store']>;

// The bridge (window.slotforge).
bridge.mutate('car.save', { data: { name: 'Lancia 037' } });
bridge.mutate('car.save', { id: 'c1', revision: 4, data: { maker: 'Slot.it', technical: { motor: 'V12/6' } } });
// @ts-expect-error Updating a car needs the revision the editor showed.
bridge.mutate('car.save', { id: 'c1', data: { maker: 'Slot.it' } });
bridge.mutate('car.delete', { id: 'c1', revision: 4, confirmed: true, confirmName: 'Lancia 037' });
bridge.mutate('custom.add', { label: 'Box code', type: 'text', group: 'Identity & ownership' });
bridge.mutate('planning.shopping.add', { anything: 1 });
bridge.plan('car.delete', { id: 'c1' });
// @ts-expect-error A misspelled action name.
bridge.mutate('car.sav', { data: {} });
// @ts-expect-error Deleting a car needs the typed name and confirmation.
bridge.mutate('car.delete', { id: 'c1', revision: 4 });
// @ts-expect-error A custom field type that does not exist.
bridge.mutate('custom.add', { label: 'Box code', type: 'colour' });
// @ts-expect-error A car section that does not exist.
bridge.mutate('custom.add', { label: 'Box code', type: 'text', group: 'Garage' });
// @ts-expect-error Moving a field takes up or down.
bridge.mutate('custom.move', { id: 'f1', direction: 'left' });
// @ts-expect-error A car's text fields are text.
bridge.mutate('car.save', { data: { name: 7 } });
// @ts-expect-error A preview is not a save.
bridge.mutate('car.compare', {});
// @ts-expect-error Interface sizes are numbers.
bridge.setZoom('large');

// Store.mutate in the main process, with the same names and payloads.
const saved: MutateResponse = store.mutate('car.favourite', { id: 'c1', revision: 4, value: true });
saved.data.cars[0].technical.motor?.toUpperCase();
saved.data.customFields[0].group;
// @ts-expect-error A misspelled action name.
store.mutate('custom.remove', { id: 'f1' });
// @ts-expect-error The favourite flag is true or false.
store.mutate('car.favourite', { id: 'c1', revision: 4, value: 'yes' });

// The shared car library: its source (packages/shared-library/index.cts) gives what its shipped types
// (declarations/index.d.cts, index.d.cts in the package) promise, and nothing it promises is missing.
declare const library: SharedLibraryApi;
const shipped: typeof import('../packages/shared-library/declarations/index.d.cts') = library;
void shipped;
