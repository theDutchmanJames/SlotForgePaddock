'use strict';
// One-shot workers release migration memory before the UI adopts a collection.
// Coalesce opens of the same file, and wait for worker exit (not just its reply)
// so failure/timeout never leaves a writer racing a subsequent retry.
type Worker = import('node:worker_threads').Worker;
const path: typeof import('node:path') = require('node:path'),
  { Worker }: typeof import('node:worker_threads') = require('node:worker_threads');
/** What collection-open-worker.cjs reports: whether the file is ready to open, and what Store needs to adopt it. */
type Prepared = {
  ready: boolean;
  token?: unknown;
  /** Store.storageRecoveryFile of the worker's Store: the copy kept before an upgrade, if one was made. */
  recoveryFile?: InstanceType<import('./store.cjs').StoreApi['Store']>['storageRecoveryFile'];
};
type Message = { error?: string; code?: string; value?: Prepared };
class CollectionOpener {
  declare timeoutMs: number;
  declare createWorker: (file: string) => Worker;
  declare jobs: Map<string, Promise<Prepared>>;
  constructor({
    timeoutMs = 600000,
    createWorker = (file: string) =>
      new Worker(require('./worker-file.cjs').workerFile(__dirname, 'collection-open-worker.cjs'), {
        workerData: { file }
      })
  }: { timeoutMs?: number; createWorker?: (file: string) => Worker } = {}) {
    this.timeoutMs = timeoutMs;
    this.createWorker = createWorker;
    this.jobs = new Map<string, Promise<Prepared>>();
  }
  prepare(file: string): Promise<Prepared> {
    file = path.resolve(file);
    if (this.jobs.has(file)) return this.jobs.get(file)!;
    const job = new Promise<Prepared>((resolve, reject) => {
      let worker: Worker, timer: NodeJS.Timeout, result: Prepared | undefined, error: unknown;
      try {
        worker = this.createWorker(file);
      } catch (e) {
        reject(e);
        return;
      }
      const stop = (e: Error) => {
        error = e;
        void worker.terminate().catch(() => {});
      };
      timer = setTimeout(
        () => stop(Error('Preparing this collection took too long. Reopen Paddock to retry.')),
        this.timeoutMs
      );
      worker.on('message', (message: Message) => {
        if (message.error) error = Object.assign(Error(message.error), { code: message.code });
        else result = message.value;
      });
      worker.on('error', (e: Error) => {
        error = e;
      });
      worker.on('exit', (code: number) => {
        clearTimeout(timer);
        if (error || code !== 0 || !result)
          reject(error || Error('Collection preparation stopped before completion. Reopen Paddock to retry.'));
        else resolve(result);
      });
    }).finally(() => this.jobs.delete(file));
    this.jobs.set(file, job);
    return job;
  }
  get pending() {
    return this.jobs.size > 0;
  }
  async whenIdle() {
    while (this.jobs.size) await Promise.allSettled([...this.jobs.values()]);
  }
}
const opener = new CollectionOpener();
const api = {
  CollectionOpener,
  prepare: (file: string) => opener.prepare(file),
  pending: () => opener.pending,
  whenIdle: () => opener.whenIdle()
};
module.exports = api;
export type CollectionOpenApi = typeof api;
