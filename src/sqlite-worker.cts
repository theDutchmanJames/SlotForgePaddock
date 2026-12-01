'use strict';
require('./typescript-dev.cjs'); // Development: load converted .cts files (see that file).
const { parentPort, workerData } = require('node:worker_threads');
function execute(job: any) {
  try {
    parentPort.postMessage({
      id: job.id,
      value: require('./sqlite-storage.cjs').write(job.file, job.packed, job.expected)
    });
  } catch (error) {
    parentPort.postMessage({ id: job.id, error: (error as any).message, code: (error as any).code });
  }
}
if (workerData) execute(workerData);
else parentPort.on('message', execute);
