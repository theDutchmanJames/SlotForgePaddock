'use strict';
require('./typescript-dev.cjs'); // Development: load converted .cts files (see that file).
import type { LibraryError, LibraryInput, LibraryOptions, LibraryStore } from '../types/any-src-services.js';
/** The library's identity, change epoch and query index, as its state table says. */
type Stamp = Record<string, string>;
// This file only runs as the library's worker (packages/shared-library/index.cjs), so parentPort is there.
const {
  parentPort,
  workerData
}: { parentPort: import('node:worker_threads').MessagePort; workerData: LibraryOptions } = require('node:worker_threads');
// Set together when the library opens; every other request first checks that file is set.
let file: string | undefined,
  databaseId: string,
  root: string,
  queue = Promise.resolve(),
  closed = false,
  kept: { stamp: Stamp | null; store: LibraryStore } | null = null; // { stamp, store }: the view of the library from the last request.

// Building a view of the library reads its whole record directory (about 15 ms for a few
// thousand records), and used to happen for every request, even one cached thumbnail. The
// library's identity, revision and change epoch say whether anything changed since: when
// they are the same as after the last request, that view is still exact and is reused.
// Requests run one at a time, and a view is never kept across a failed request.
function stamp(): Stamp | null {
  try {
    const db = new (require('node:sqlite').DatabaseSync)(file, { readOnly: true, timeout: 5000 });
    try {
      const state = Object.fromEntries(
        db
          .prepare(
            "SELECT key,value FROM state WHERE key IN ('identity','change_epoch','query_index_identity','query_index_version')"
          )
          .all()
          .map((r: { key: string; value: string }) => [r.key, r.value])
      );
      return state.identity && state.change_epoch ? state : null;
    } finally {
      db.close();
    }
  } catch {
    return null; // Unreadable just now: build a fresh view, which reports the real problem.
  }
}
const sameStamp = (a: Stamp | null, b: Stamp | null) =>
  !!a && !!b && ['identity', 'change_epoch', 'query_index_identity', 'query_index_version'].every(k => a[k] === b[k]);
/** Whether this view still describes exactly what the stamp says is on disk. */
function current(store: LibraryStore, state: Stamp | null) {
  const token = store.deferredState?.token;
  if (!state || !token || store.pendingWrite) return false;
  try {
    const [id, revision] = JSON.parse(state.identity);
    return token.id === id && token.revision === revision && token.epoch === state.change_epoch;
  } catch {
    return false;
  }
}
parentPort.on('message', (message: { id: number; method: string; input: LibraryInput }) => {
  queue = queue.then(async () => {
    try {
      if (closed) throw Error('Library handle closed.');
      let value;
      if (message.method === 'open') {
        const bootstrap: import('./shared-library-bootstrap.cjs').SharedLibraryBootstrapApi = require('./shared-library-bootstrap.cjs'),
          locations: import('./shared-library-location.cjs').SharedLibraryLocationApi = require('./shared-library-location.cjs');
        // resolve() reads library.json without the lock. Re-check it inside the lock
        // so a library moved meanwhile is reopened at its new path, never written at the old one.
        for (let attempt = 0; ; attempt++) {
          const location = await locations.resolve({
            ...workerData,
            legacyPaddockPath: bootstrap.paddockPath(workerData)
          });
          try {
            const within = <T,>(fn: () => T | Promise<T>) =>
              locations.lock(location.root, () => {
                locations.assertCurrent(location.root, location.file, location.databaseId);
                return fn();
              });
            const adoption = await within(() =>
                bootstrap.adopt(location.file, location.root, workerData, (progress: unknown) => parentPort.postMessage({ progress }))
              ),
              nativeHistoryRepair = await within(() =>
                require('./shared-library-native-history.cjs').repair(location.file, location.root)
              );
            file = location.file;
            databaseId = location.databaseId;
            root = location.root;
            value = { ...location, adoption, nativeHistoryRepair };
            break;
          } catch (e) {
            if ((e as LibraryError).code !== 'LIBRARY_MOVED' || attempt >= 2) throw e;
          }
        }
      } else if (message.method === 'close') {
        closed = true;
        value = true;
      } else {
        if (!file) throw Error('Open the library first.');
        // Never let a restore through a stale handle create a new file at a moved-away path.
        if (message.method === 'restore') require('./shared-library-location.cjs').checkOpen(root, file, databaseId);
        if (message.method === 'restore')
          value = await require('./shared-library-restore.cjs').restore(
            file,
            { ...workerData, sharedRoot: root, openedDatabaseId: databaseId },
            message.input
          );
        else
          for (let attempt = 0; ; attempt++)
            try {
              if (require('./shared-library-location.cjs').checkOpen(root, file, databaseId) !== databaseId)
                throw Object.assign(Error('The shared library was replaced. Reopen it explicitly before continuing.'), {
                  code: 'DATABASE_MISMATCH'
                });
              const before = stamp(),
                reuse = kept && sameStamp(kept.stamp, before) && current(kept.store, before);
              const store = reuse ? kept!.store : new (require('./store.cjs').Store)(file, { deferred: true });
              kept = null; // Kept again only after this request succeeds.
              value = await require('./shared-library-engine.cjs').call(
                store,
                { ...workerData, thumbnailRoot: root },
                message.method,
                message.input
              );
              const after = stamp();
              if (current(store, after)) kept = { stamp: after, store };
              break;
            } catch (e) {
              if (
                attempt >= 5 ||
                (!['QUERY_CHANGED', 'SQLITE_BUSY'].includes((e as LibraryError).code) &&
                  !/database changed in another process|database is locked/.test((e as LibraryError).message))
              )
                throw e;
              await new Promise(r => setTimeout(r, 20 * (attempt + 1)));
            }
      }
      parentPort.postMessage({ id: message.id, value });
    } catch (e) {
      parentPort.postMessage({
        id: message.id,
        error: {
          message: (e as LibraryError).message,
          code: (e as LibraryError).apiCode || (e as LibraryError).code,
          details: (e as LibraryError).details
        }
      });
    }
  });
});
