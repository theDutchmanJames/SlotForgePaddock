'use strict';
require('./typescript-dev.cjs'); // Development: load converted .cts files (see that file).
// Domain validation, derived statistics and SQLite commits all run off the UI
// thread. The caller owns the collection write lock until publication.
type OpenStore = import('../types/any-src-core.js').Store;
/** A thrown error with the details the main thread passes on to the caller. */
type ErrorDetails = Error & { code?: string; apiCode?: string; httpStatus?: number; details?: unknown };
const { parentPort }: typeof import('node:worker_threads') = require('node:worker_threads');
const { Store }: import('./store.cjs').StoreApi = require('./store.cjs');
function describe(store: OpenStore) {
  const state = (require('./deferred-store.cjs') as import('./deferred-store.cjs').DeferredStoreApi).open(store.file!);
  if (!state) throw Error('The committed database needs reopening.');
  return {
    manifest: state.manifest,
    token: state.token,
    catalogueRevision: state.data.catalogueRevision,
    stats: store.lastWrite,
    photoPreviewWrites: store.photoPreviewWrites
  };
}
parentPort!.on('message', (job: {
  id: number;
  file: string;
  /** src/domain-transfer.cjs pack() in the main thread. */
  packed: Parameters<import('./domain-transfer.cjs').DomainTransfer['unpack']>[0];
  expected: string | null;
}) => {
  let task: any, // any: wire data (a task from the main thread, dispatched on its kind below)
    completed = false;
  try {
    task = (require('./domain-transfer.cjs') as import('./domain-transfer.cjs').DomainTransfer).unpack(job.packed);
    let store = new Store(job.file, { deferred: true });
    if (task.kind === 'refresh' ? store.data.id !== task.databaseId : store.expectedIdentity !== job.expected)
      throw Object.assign(Error('The database changed. Reopen Paddock before retrying.'), { code: 'QUERY_CHANGED' });
    if (!store.deferredState) {
      store = new Store(job.file, { deferred: true });
      if (!store.deferredState) throw Error('Reopen this database before background processing.');
    }
    (store as OpenStore & { additionalPins?: string[] }).additionalPins = task.pins || [];
    let result;
    if (task.kind === 'car-merge') {
      const M: import('./car-merge-storage.cjs').CarMergeStorageApi = require('./car-merge-storage.cjs');
      if (!M.enabled()) M.execute();
      if (store.data.club?.replica)
        throw Object.assign(Error('Review merges on the dealership computer.'), { code: 'MERGE_AUTHORITY_REQUIRED' });
      const repo = M.openHost(store.file!),
        q = task.input;
      if (q?.command) result = repo.command(q.command);
      else {
        const state = repo.state();
        (require('./car-merge-model.cjs') as import('./car-merge-model.cjs').CarMergeModelApi).init(state.data);
        result = (require('./car-merge-review.cjs') as import('./car-merge-review.cjs').CarMergeReviewApi).read(
          state.data,
          state.recoveryId,
          q
        );
      }
    } else if (task.kind === 'dealership-disable') {
      const p = task.input;
      if (
        p.databaseId !== store.data.id ||
        p.clubId !== store.data.club?.id ||
        p.revision !== store.data.revision ||
        p.recoveryId !== store.deferredState.token.epoch ||
        store.data.club?.replica
      )
        throw Error('The collection changed. Reopen Turn off Dealership Mode.');
      store.scopedTransact('@club', db => {
        db.club = null;
      });
      result = { disabled: true };
    } else if (task.kind === 'history-view')
      result = (require('./history-view.cjs') as import('./history-view.cjs').HistoryViewApi).read(store, task.input);
    else if (task.kind === 'timing-collection-review')
      result = (
        require('./timing-collection-review.cjs') as import('./timing-collection-review.cjs').TimingCollectionReviewApi
      ).decide(store, task.input);
    else if (task.kind === 'history-import') {
      const H: import('./history-imports.cjs').HistoryImportsApi = require('./history-imports.cjs');
      let input = task.input;
      if (task.bytes)
        try {
          input = (require('./strict-json.cjs') as import('./strict-json.cjs').StrictJson).parse(task.bytes);
        } catch {
          throw (require('./timing-integration.cjs') as import('./timing-integration.cjs').TimingIntegrationApi).fault(
            'INVALID_PAYLOAD',
            'Send unambiguous UTF-8 JSON with unique keys, finite numbers and valid Unicode.'
          );
        }
      if (task.action === 'receive') result = H.receive(store, input);
      else if (task.action === 'lookup') result = H.lookup(store, task.installationId, task.operationId, input);
      else if (task.action === 'cancel') result = H.cancel(store, task.installationId, task.operationId, input);
      else if (task.action === 'review') result = H.review(store, input);
      else throw Error('Unknown historical import action.');
    } else if (task.kind === 'history-upload') {
      result = (require('./history-uploads.cjs') as import('./history-uploads.cjs').HistoryUploadsApi).run(store, task);
    } else if (task.kind === 'shared-history-read') {
      result = (require('./shared-history-read.cjs') as import('./shared-history-read.cjs').SharedHistoryReadApi).read(
        store,
        task.url
      );
    } else if (task.kind === 'shared-history-write') {
      let input;
      try {
        input = (require('./strict-json.cjs') as import('./strict-json.cjs').StrictJson).parse(task.bytes);
      } catch {
        throw (require('./timing-integration.cjs') as import('./timing-integration.cjs').TimingIntegrationApi).fault(
          'INVALID_PAYLOAD',
          'Send unambiguous UTF-8 JSON with unique keys, finite numbers and valid Unicode.'
        );
      }
      result = (require('./shared-history.cjs') as import('./shared-history.cjs').SharedHistoryApi).receive(
        store,
        input as import('../types/any-src-services.js').HistoryOperation // receive() checks the envelope
      );
    } else if (task.kind === 'shared-history-receipt') {
      result = (require('./shared-history.cjs') as import('./shared-history.cjs').SharedHistoryApi).lookup(
        store,
        task.installationId,
        task.operationId,
        task.recoveryId
      );
    } else if (task.kind === 'shared-car-write') {
      result = (require('./shared-car-library.cjs') as import('./shared-car-library.cjs').SharedCarLibraryApi).receive(
        store,
        (require('./local-library-api.cjs') as import('./local-library-api.cjs').LocalLibraryApiApi).parse(task.bytes)
      );
    } else if (task.kind === 'shared-car-receipt') {
      result = (require('./shared-car-library.cjs') as import('./shared-car-library.cjs').SharedCarLibraryApi).lookup(
        store,
        task.sourceId,
        task.operationId,
        task.recoveryId
      );
    } else if (task.kind === 'local-library-cancel') {
      const local: import('./local-library-api.cjs').LocalLibraryApiApi = require('./local-library-api.cjs');
      result = local.cancel(store, task.sourceId, task.transferId, local.parse(task.bytes));
    } else if (task.kind === 'local-library-import') {
      const local: import('./local-library-api.cjs').LocalLibraryApiApi = require('./local-library-api.cjs');
      result = local.receive(store, local.parse(task.bytes));
    } else if (task.kind === 'local-library-origin') {
      result = (require('./local-library-api.cjs') as import('./local-library-api.cjs').LocalLibraryApiApi).originReceipt(
        store,
        task.sourceId,
        task.timingCarId
      );
    } else if (task.kind === 'local-library-receipt') {
      result = (require('./local-library-api.cjs') as import('./local-library-api.cjs').LocalLibraryApiApi).lookup(
        store,
        task.sourceId,
        task.transferId
      );
    } else if (task.kind === 'timing') {
      let payload;
      try {
        payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(task.bytes));
      } catch {
        throw (require('./timing-integration.cjs') as import('./timing-integration.cjs').TimingIntegrationApi).fault(
          'INVALID_JSON',
          'Request must contain valid UTF-8 JSON.'
        );
      }
      result = (require('./timing-integration.cjs') as import('./timing-integration.cjs').TimingIntegrationApi).receive(
        store,
        payload
      );
    } else if (task.kind === 'timing-receipt') {
      result = store.deferredState.read(r =>
        (require('./query-timing.cjs') as import('./query-timing.cjs').QueryTimingApi).receipt(r, task.sourceId, task.sessionId)
      );
    } else if (task.kind === 'receipt')
      result = (require('./command-receipts.cjs') as import('./command-receipts.cjs').CommandReceiptsApi).lookupFile(
        store.file!, // opened from job.file
        task.command
      );
    else if (task.kind === 'portal-read')
      result = (require('./portal-store.cjs') as import('./portal-store.cjs').PortalStoreApi).read(store, task.input, task.expected);
    else if (task.kind === 'portal-photos')
      result = (require('./portal-store.cjs') as import('./portal-store.cjs').PortalStoreApi).append(
        store,
        task.input,
        task.expected
      );
    else if (task.kind === 'portal-create')
      result = (require('./portal-store.cjs') as import('./portal-store.cjs').PortalStoreApi).create(
        store,
        task.input,
        task.expected
      );
    else if (task.kind === 'portal-receipt')
      result = (require('./portal-store.cjs') as import('./portal-store.cjs').PortalStoreApi).receipt(
        store,
        task.id,
        task.expected
      );
    else if (task.kind === 'command')
      result = (require('./command-receipts.cjs') as import('./command-receipts.cjs').CommandReceiptsApi).execute(
        store,
        task.command
      );
    else if (task.kind !== 'refresh') throw Error('Unknown background database operation.');
    completed = true;
    parentPort!.postMessage({ id: job.id, value: { result, ...describe(store) } });
  } catch (e) {
    if (
      completed &&
      [
        'portal-photos',
        'portal-create',
        'command',
        'shared-car-write',
        'shared-history-write',
        'history-upload',
        'history-import',
        'timing-collection-review',
        'dealership-disable',
        'car-merge'
      ].includes(task?.kind)
    )
      (e as ErrorDetails).code = 'WRITE_UNCERTAIN';
    parentPort!.postMessage({
      id: job.id,
      error: (e as ErrorDetails).message,
      code: (e as ErrorDetails).code,
      apiCode: (e as ErrorDetails).apiCode,
      httpStatus: (e as ErrorDetails).httpStatus,
      details: (e as ErrorDetails).details
    });
  }
});
