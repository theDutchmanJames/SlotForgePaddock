'use strict';
type Store = import('../types/any-src-core.js').Store;
/** An open collection; `writeUncertain` marks a save whose outcome is unknown until the database is reopened. */
type TaskStore = Store & { writeUncertain?: boolean };
/** What domain-worker.cjs replies for a task: its result and the revision it left committed. */
type DomainReply = {
  result: any; // any: wire data (each task kind returns its own shape)
  manifest: string;
  token: import('./sqlite-query.cjs').RevisionToken;
  catalogueRevision: number;
  stats: Store['lastWrite'];
  photoPreviewWrites: Store['photoPreviewWrites'];
};
/** A background database operation for domain-worker.cjs; `kind` picks it, the other fields are its input. */
type DomainTask = { kind: string; bytes?: { byteLength: number }; [key: string]: unknown };
const { Worker }: typeof import('node:worker_threads') = require('node:worker_threads');
const writer = new ((require('./sqlite-writer.cjs') as import('./sqlite-writer.cjs').SqliteWriterApi).Writer)(
  () =>
    new Worker(
      (require('./worker-file.cjs') as import('./worker-file.cjs').WorkerFileApi).workerFile(__dirname, 'domain-worker.cjs')
    )
);
function adopt(store: TaskStore, value: DomainReply) {
  if (value.token.id !== store.data.id) throw Error('The background operation returned a different database.');
  const seed = Object.fromEntries(
    [
      ['schema', 11],
      ['id', value.token.id],
      ['revision', value.token.revision],
      ['catalogueRevision', value.catalogueRevision]
    ].map(([k, v]) => [JSON.stringify([k]), v])
  );
  const state = (require('./deferred-store.cjs') as import('./deferred-store.cjs').DeferredStoreApi).create(
    store.file!,
    value.manifest,
    value.token,
    seed
  )!;
  store.deferredState = state;
  store.data = state.data;
  store.persistedData = state.data;
  store.persistedFile = store.file;
  store.expectedIdentity = JSON.stringify([value.token.id, value.token.revision]);
  store.persistedManifest = value.manifest;
  store.persistedReferences = new Map<string, string[]>();
  store.persistedAssets = new Set<string>();
  store.assetHashes.clear();
  store.lastWrite = value.stats;
  store.photoPreviewWrites = value.photoPreviewWrites || null;
  store.writeUncertain = false;
}
async function execute(store: TaskStore, task: DomainTask, guard: () => void) {
  while (store.pendingWrite) await store.whenIdle();
  let release: () => void;
  store.pendingWrite = new Promise<void>(resolve => {
    release = resolve;
  });
  try {
    guard();
    if (store.writeUncertain)
      throw Object.assign(Error('Reopen this database before retrying the uncertain save.'), {
        code: 'WRITE_UNCERTAIN'
      });
    const packed = (require('./domain-transfer.cjs') as import('./domain-transfer.cjs').DomainTransfer).pack({
      ...task,
      pins: (require('./lazy-assets.cjs') as import('./lazy-assets.cjs').LazyAssetsApi).pins(store.file!)
    });
    let value: DomainReply;
    for (let attempt = 0; ; attempt++)
      try {
        value = await writer.write(store.file!, packed, store.expectedIdentity);
        break;
      } catch (e) {
        if ((e as { code?: string }).code !== 'QUERY_CHANGED' || attempt >= 5) throw e;
        const fresh: DomainReply = await writer.write(
          store.file!,
          (require('./domain-transfer.cjs') as import('./domain-transfer.cjs').DomainTransfer).pack({
            kind: 'refresh',
            databaseId: store.data.id
          }),
          null
        );
        adopt(store, fresh);
        store.emit();
        guard();
      }
    if (
      JSON.stringify([value.token.id, value.token.revision]) !== store.expectedIdentity ||
      value.token.epoch !== store.deferredState?.token.epoch
    ) {
      adopt(store, value);
      store.emit();
    }
    return value.result;
  } catch (error) {
    if ((error as { code?: string }).code === 'WRITE_UNCERTAIN') {
      // A commit can be durable even when its acknowledgement is lost. Reload the
      // committed generation, then let the caller retry the SAME command identity.
      try {
        const value: DomainReply = await writer.write(
          store.file!,
          (require('./domain-transfer.cjs') as import('./domain-transfer.cjs').DomainTransfer).pack({
            kind: 'refresh',
            databaseId: store.data.id
          }),
          null
        );
        const before = store.expectedIdentity;
        adopt(store, value);
        if (before !== store.expectedIdentity) store.emit();
      } catch {
        store.writeUncertain = true;
      }
    }
    throw error;
  } finally {
    store.pendingWrite = null;
    release!();
  }
}
async function run(store: TaskStore, task: DomainTask, guard = () => {}) {
  const bytes = task.bytes?.byteLength || 0;
  if ((store.domainPending || 0) >= 16 || (store.domainPendingBytes || 0) + bytes > 32 * 1024 * 1024)
    throw Object.assign(Error('Background database queue is full. Retry shortly.'), {
      code: 'WORKER_BUSY',
      httpStatus: 503
    });
  store.domainPending = (store.domainPending || 0) + 1;
  store.domainPendingBytes = (store.domainPendingBytes || 0) + bytes;
  try {
    return await execute(store, task, guard);
  } finally {
    store.domainPending!--;
    store.domainPendingBytes! -= bytes;
  }
}
const api = { run, adopt };
module.exports = api;
export type DomainTasksApi = typeof api;
export type { DomainReply, DomainTask };
