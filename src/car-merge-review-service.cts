'use strict';
const S: import('./car-merge-storage.cjs').CarMergeStorageApi = require('./car-merge-storage.cjs');
// Compiled availability plus collection-authority checks. Preferences, IPC
// arguments and environment flags cannot bypass a disabled build or replica.
type ReviewQuery = import('./car-merge-review.cjs').ReviewQuery;
type ReviewReplies = import('./car-merge-review.cjs').ReviewReplies;
type Repository = ReturnType<import('./car-merge-storage.cjs').CarMergeStorageApi['openHost']>;
/** What the merge editor sends: the status check, a merge command, or a review query (src/domain-worker.cjs). */
type DispatchInput =
  | { action: 'status' }
  | { command: Parameters<Repository['command']>[0]; action?: undefined }
  | ReviewQuery;
/** The reply to each input: status at once; a command's or query's reply from the background worker. */
type DispatchReply<I> = I extends { action: 'status' }
  ? { enabled: boolean }
  : I extends { command: object }
    ? Promise<ReturnType<Repository['command']>>
    : I extends ReviewQuery
      ? Promise<ReviewReplies[I['action']]>
      : never;
function dispatch<I extends DispatchInput>(
  input: I | null | undefined,
  store?: import('../types/any-src-services.js').LibraryStore | null,
  selectionGuard?: () => void
): DispatchReply<I>;
function dispatch(
  input: DispatchInput | null | undefined,
  store?: import('../types/any-src-services.js').LibraryStore | null,
  selectionGuard = () => {}
) {
  if (input?.action === 'status') return { enabled: S.enabled() && !store?.data.club?.replica };
  if (!S.enabled()) return S.execute();
  if (!store?.file) throw Error('Open a saved collection before reviewing merges.');
  const guard = () => {
    selectionGuard();
    if (!S.enabled()) S.execute();
    if (store.data.club?.replica)
      throw Object.assign(Error('Review merges on the dealership computer.'), { code: 'MERGE_AUTHORITY_REQUIRED' });
  };
  guard();
  return require('./domain-tasks.cjs').run(store, { kind: 'car-merge', input }, guard);
}
function qualification(directory: string) {
  S.openQualification(directory);
  const { Worker }: typeof import('node:worker_threads') = require('node:worker_threads'),
    { Writer }: import('./sqlite-writer.cjs').SqliteWriterApi = require('./sqlite-writer.cjs');
  const writer = new Writer(
    () => new Worker(require('./worker-file.cjs').workerFile(__dirname, 'car-merge-review-worker.cjs'))
  );
  return {
    request: (q: Record<string, unknown>) => writer.write(directory, q, null),
    close: async () => {
      if (writer.active || writer.queue.length) throw Error('Wait for merge operations before closing.');
      if (writer.worker) {
        const w = writer.worker;
        writer.worker = null;
        await w.terminate();
      }
    }
  };
}
const api = { dispatch, qualification };
module.exports = api;
export type CarMergeReviewServiceApi = typeof api;
