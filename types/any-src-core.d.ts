// Types shared by the core main-process modules (src/store.cjs, the storage layer, queries and
// writers). Module-specific types live in their modules (`export type`); this file holds the ones
// several modules use.
import type { StoreApi } from '../src/store.cjs';

/** An open collection: src/store.cjs `new Store(file)`. */
export type Store = InstanceType<StoreApi['Store']>;

/**
 * An open collection saved in a file: every store the app opens from disk. `Store.file` is missing only for an
 * in-memory store (`new Store()`, as Store.mutateAsync simulates a command), which never saves.
 */
export type FileStore = Store & { file: string };
