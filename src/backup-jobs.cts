const { Worker } = require('node:worker_threads'),
  { randomUUID } = require('node:crypto');
class BackupJobs {
  declare notify: any;
  declare active: any;
  constructor(notify = () => {}) {
    this.notify = notify;
    this.active = null;
  }
  cancel(id: any) {
    if (this.active?.id !== id) return false;
    Atomics.store(this.active.cancel, 0, 1);
    return true;
  }
  run(action: any, source: any, destination: any, options: Record<string, any> = {}) {
    if (this.active) return Promise.reject(Error('A backup operation is already running.'));
    const id = randomUUID(),
      buffer = new SharedArrayBuffer(4),
      cancel = new Int32Array(buffer);
    this.active = { id, cancel };
    // An optional label (for example "Automatic backup") prefixes every progress phase.
    const { label, ...workerOptions } = options,
      named = (phase: any) => (label ? label + ' · ' + phase : phase);
    this.notify({
      id,
      phase: named(action === 'export' ? 'Preparing backup' : 'Checking backup'),
      done: 0,
      total: 1,
      cancelable: true
    });
    return new Promise<any>((resolve, reject) => {
      let worker,
        settled = false;
      const finish = (error: any, value?: any) => {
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
        worker.on('message', (message: any) => {
          if (message.progress)
            this.notify({ id, ...message.progress, phase: named(message.progress.phase), cancelable: true });
          else if (message.error) finish(Object.assign(Error(message.error), { code: message.code }));
          else finish(null, message.value);
        });
        worker.on('error', (e: any) => finish(e));
        worker.on('exit', (code: any) => {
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
