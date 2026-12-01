'use strict';
require('./typescript-dev.cjs'); // Development: load converted .cts files (see that file).
// Started by collection-open.cjs with the collection file.
const {
  parentPort,
  workerData
}: { parentPort: import('node:worker_threads').MessagePort; workerData: { file: string } } = require('node:worker_threads'),
  fs: typeof import('node:fs') = require('node:fs');
try {
  const file = workerData.file;
  if (!fs.existsSync(file)) parentPort.postMessage({ value: { ready: false } });
  else {
    // Preserve established validation/recovery for stale indexes and old formats.
    // Current summaries upgrade or repair without materializing source lap bodies.
    const store = new (require('./store.cjs').Store)(file, { deferred: true });
    const state = store.deferredState || require('./deferred-store.cjs').open(file, false);
    parentPort.postMessage({ value: { ready: !!state, token: state?.token, recoveryFile: store.storageRecoveryFile } });
  }
} catch (e) {
  parentPort.postMessage({ error: (e as Error).message, code: (e as NodeJS.ErrnoException).code });
}
