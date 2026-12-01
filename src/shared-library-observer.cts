'use strict';
const fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path'),
  { DatabaseSync }: typeof import('node:sqlite') = require('node:sqlite');
function token(file: string): { identity: string; epoch: string | undefined } {
  const db = new DatabaseSync(file, { readOnly: true, timeout: 100 });
  try {
    db.exec('BEGIN');
    const values = Object.fromEntries(
      db
        .prepare("SELECT key,value FROM state WHERE key IN ('identity','change_epoch')")
        .all()
        .map(r => [r.key, r.value] as [string, string])
    );
    return { identity: values.identity, epoch: values.change_epoch };
  } finally {
    db.close();
  }
}
function observe(
  store: import('../types/any-src-services.js').LibraryStore,
  onChange: () => void,
  onError: (error: import('../types/any-src-services.js').LibraryError) => void = () => {}
) {
  // The shared library's store is always file-backed, so store.file is set below.
  let closed = false,
    pending: Promise<boolean> | null = null,
    timer: NodeJS.Timeout | undefined,
    last: { identity: string | null; epoch: string | undefined } = token(store.file!),
    reportedError: string | null = null;
  async function refresh() {
    if (closed) return false;
    if (pending) return pending;
    pending = (async () => {
      await store.whenIdle();
      const actual = token(store.file!);
      if (JSON.parse(actual.identity)[0] !== store.data.id)
        throw Object.assign(
          Error(
            'The shared library was replaced by another collection. Close and reopen Paddock to use it. Unsaved edits have not been applied.'
          ),
          { code: 'DATABASE_MISMATCH' }
        );
      if (
        actual.identity === store.expectedIdentity &&
        actual.epoch === (store.deferredState?.token.epoch ?? last.epoch)
      ) {
        last = actual;
        return false;
      }
      await require('./domain-tasks.cjs').run(store, { kind: 'refresh', databaseId: store.data.id });
      // The refresh above leaves the store deferred.
      last = { identity: store.expectedIdentity, epoch: store.deferredState!.token.epoch };
      onChange();
      return true;
    })().finally(() => {
      pending = null;
    });
    return pending;
  }
  const poll = () =>
    refresh().then(
      () => {
        reportedError = null;
      },
      error => {
        const key = JSON.stringify([error.code, error.message]);
        if (key !== reportedError) {
          reportedError = key;
          onError(error);
        }
      }
    );
  const check = () => {
    clearTimeout(timer);
    timer = setTimeout(poll, 100);
    timer.unref();
  };
  let watcher: import('node:fs').FSWatcher | undefined;
  try {
    watcher = fs.watch(path.dirname(store.file!), { persistent: false }, (_kind, name) => {
      if (!name || String(name).startsWith(path.basename(store.file!))) check();
    });
  } catch {
    /* Bounded fallback also covers dropped filesystem notifications. */
  }
  const fallback = setInterval(poll, 3000);
  fallback.unref();
  return {
    refresh,
    async close() {
      closed = true;
      clearTimeout(timer);
      clearInterval(fallback);
      watcher?.close();
      await pending;
    }
  };
}
const api = { observe, token };
module.exports = api;
export type SharedLibraryObserverApi = typeof api;
