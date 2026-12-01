require('./typescript-dev.cjs'); // Development: load converted .cts files (see that file).
import type { BackupOptions, BackupProgress } from '../types/any-src-services.js';
// Started by backup-jobs.cjs, which sends these.
const {
  parentPort,
  workerData
}: {
  parentPort: import('node:worker_threads').MessagePort;
  workerData: {
    action: string;
    source: string;
    destination: string;
    options: BackupOptions;
    cancel: SharedArrayBuffer;
  };
} = require('node:worker_threads');
const api: import('./portable-backup.cjs').PortableBackupApi = require('./portable-backup.cjs'),
  cancel = new Int32Array(workerData.cancel);
let last = 0;
const options = {
  ...workerData.options,
  cancel: () => Atomics.load(cancel, 0) !== 0,
  progress: (value: BackupProgress) => {
    const now = Date.now();
    if (now - last > 100 || value.done === value.total) {
      last = now;
      parentPort.postMessage({ progress: value });
    }
  }
};
try {
  const value =
    workerData.action === 'export'
      ? api.exportBackup(workerData.source, workerData.destination, options)
      : workerData.action === 'stage'
        ? api.stageBackup(workerData.source, workerData.destination, options)
        : (() => {
            throw Error('Unknown backup operation.');
          })();
  parentPort.postMessage({ value });
} catch (e) {
  parentPort.postMessage({ error: (e as Error).message, code: (e as NodeJS.ErrnoException).code });
}
