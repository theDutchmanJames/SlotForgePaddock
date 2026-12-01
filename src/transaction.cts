'use strict';
import type { Collection } from '../types/domain.js';
type Store = import('../types/any-src-core.js').Store;
/** What a transaction's preparation returns: the next collection to save, or `noop` for nothing to save. */
export type Prepared<R = unknown> = {
  noop?: boolean;
  /** Required unless `noop`. */
  data?: Collection;
  result?: R;
  scope?: import('./store.cjs').PersistScope;
};
/**
 * src/car-merge-intake.cjs prepare(): returns the same preparation, or a copy whose collection carries
 * reconciled merge history. Its own type is not generic, so the result type is kept here.
 */
type CarMergeIntake = { prepare<P extends Prepared<unknown>>(store: Store, prepared: P): P };
// One commit boundary for both targeted commands and compatibility drafts.
// Preparation must not mutate the committed state. Publication follows storage.
function commit<R>(store: Store, prepared: Prepared<R>): R | undefined {
  prepared = (require('./car-merge-intake.cjs') as CarMergeIntake).prepare(store, prepared);
  if (prepared.noop) return prepared.result;
  store.persist(prepared.data!, prepared.scope);
  store.data = prepared.data!;
  store.emit();
  return prepared.result;
}
function run<R>(store: Store, prepare: (db: Collection) => Prepared<R>, { scoped = false } = {}): R | undefined {
  store.assertIdle();
  if (!scoped) store.ensureLoaded();
  return commit(store, prepare(store.data));
}
async function runAsync<R>(
  store: Store,
  prepare: (db: Collection) => Prepared<R>,
  { scoped = false } = {}
): Promise<R | undefined> {
  if (store.pendingWrite) {
    await store.whenIdle();
    return runAsync(store, prepare, { scoped });
  }
  let release: () => void;
  store.pendingWrite = new Promise<void>(resolve => {
    release = resolve;
  });
  try {
    if (!scoped) await store.ensureLoadedAsync();
    const prepared = (require('./car-merge-intake.cjs') as CarMergeIntake).prepare(store, prepare(store.data));
    if (prepared.noop) return prepared.result;
    await store.persistAsync(prepared.data!, prepared.scope);
    store.data = prepared.data!;
    store.emit();
    return prepared.result;
  } finally {
    store.pendingWrite = null;
    release!();
  }
}
const api = { run, runAsync };
module.exports = api;
export type Transaction = typeof api;
