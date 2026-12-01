'use strict';
require('./typescript-dev.cjs'); // Development: load converted .cts files (see that file).
const { parentPort }: { parentPort: import('node:worker_threads').MessagePort } = require('node:worker_threads'),
  { Reader }: import('./sqlite-query.cjs').SqliteQueryApi = require('./sqlite-query.cjs');
// A check sent through sqlite-writer.cjs at startup.
parentPort.on('message', (job: { id: number; file: string; packed: ConstructorParameters<typeof Reader>[1] }) => {
  let reader;
  try {
    reader = new Reader(job.file, job.packed);
    if (
      (reader.db.prepare('PRAGMA quick_check').get() as { quick_check: string }).quick_check !== 'ok' ||
      reader.db.prepare('PRAGMA foreign_key_check').get()
    )
      throw Error('SQLite integrity check failed.');
    parentPort.postMessage({ id: job.id, value: true });
  } catch (error) {
    parentPort.postMessage({ id: job.id, error: (error as Error).message });
  } finally {
    reader?.close();
  }
});
