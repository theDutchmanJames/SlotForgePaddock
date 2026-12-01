import type { BackupJobOptions, BackupJobProgress, BackupProgress } from '../types/any-src-services.js';
const { Worker }: typeof import('node:worker_threads') = require('node:worker_threads'),
  { randomUUID }: typeof import('node:crypto') = require('node:crypto');
/** What backup-worker.cjs posts: progress, then the operation's result or its error. */
type WorkerMessage =
  | { progress: BackupProgress; error?: undefined; value?: undefined }
  | { progress?: undefined; error: string; code?: string; value?: undefined }
  | { progress?: undefined; error?: undefined; value: unknown };
class BackupJobs {
  declare notify: (value: BackupJobProgress) => void;
  declare active: { id: string; cancel: Int32Array } | null;
  constructor(notify: (value: BackupJobProgress) => void = () => {}) {
    this.notify = notify;
    this.active = null;
  }
  cancel(id: unknown) {
    if (this.active?.id !== id) return false;
    Atomics.store(this.active!.cancel, 0, 1);
    return true;
  }
  run(action: 'export' | 'stage', source: string, destination: string, options: BackupJobOptions = {}) {
    if (this.active) return Promise.reject(Error('A backup operation is already running.'));
    const id = randomUUID(),
      buffer = new SharedArrayBuffer(4),
      cancel = new Int32Array(buffer);
    this.active = { id, cancel };
    // An optional label (for example "Automatic backup") prefixes every progress phase.
    const { label, ...workerOptions } = options,
      named = (phase: string) => (label ? label + ' · ' + phase : phase);
    this.notify({
      id,
      phase: named(action === 'export' ? 'Preparing backup' : 'Checking backup'),
      done: 0,
      total: 1,
      cancelable: true
    });
    return new Promise<unknown>((resolve, reject) => {
      let worker,
        settled = false;
      const finish = (error: unknown, value?: unknown) => {
        if (settled) return;
        settled = true;
        this.active = null;
        this.notify(null);
        if (error) reject(error);
        else resolve(value);
      };
      try {
        worker = new Worker(require('./worker-file.cjs').workerFile(__dirname, 'backup-worker.cjs'), {
          workerData: { action, source, destination, options: workerOptions, cancel: buffer }
        });
        worker.on('message', (message: WorkerMessage) => {
          if (message.progress)
            this.notify({ id, ...message.progress, phase: named(message.progress.phase), cancelable: true });
          else if (message.error) finish(Object.assign(Error(message.error), { code: message.code }));
          else finish(null, message.value);
        });
        worker.on('error', (e: Error) => finish(e));
        worker.on('exit', (code: number) => {
          if (!settled) finish(Error('Backup worker stopped before completing (' + code + ').'));
        });
      } catch (e) {
        finish(e);
      }
    });
  }
}
const api = { BackupJobs };
module.exports = api;
export type BackupJobsApi = typeof api;
