'use strict';
require('./typescript-dev.cjs'); // Development: load converted .cts files (see that file).
// A save sent by sqlite-writer.cjs (as workerData for a one-off worker, or as a message).
interface Job {
  id: number;
  file: string;
  packed: unknown;
  expected: unknown;
}
const {
  parentPort,
  workerData
}: { parentPort: import('node:worker_threads').MessagePort; workerData: Job | null } = require('node:worker_threads');
function execute(job: Job) {
  try {
    parentPort.postMessage({
      id: job.id,
      value: require('./sqlite-storage.cjs').write(job.file, job.packed, job.expected)
    });
  } catch (error) {
    parentPort.postMessage({ id: job.id, error: (error as Error).message, code: (error as NodeJS.ErrnoException).code });
  }
}
if (workerData) execute(workerData);
else parentPort.on('message', execute);
