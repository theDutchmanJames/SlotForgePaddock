'use strict';
require('./typescript-dev.cjs'); // Development: load converted .cts files (see that file).
// Qualification only. No normal database path is accepted by this worker.
const { parentPort }: { parentPort: import('node:worker_threads').MessagePort } = require('node:worker_threads');
/** A request from src/sqlite-writer.cjs Writer: a merge command or a review query for a qualification folder. */
type ReviewJob = { id: number; file: string; packed: { command?: unknown; [key: string]: unknown } };
parentPort.on('message', (job: ReviewJob) => {
  try {
    const repo = require('./car-merge-storage.cjs').openQualification(job.file),
      q = job.packed;
    let value;
    if (q.command) value = repo.command(q.command);
    else {
      const state = repo.state();
      value = require('./car-merge-review.cjs').read(state.data, state.recoveryId, q);
    }
    parentPort.postMessage({ id: job.id, value });
  } catch (e) {
    parentPort.postMessage({
      id: job.id,
      error: (e as import('../types/any-src-services.js').LibraryError).message,
      code: (e as import('../types/any-src-services.js').LibraryError).code
    });
  }
});
