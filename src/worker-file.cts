'use strict';
// The file a worker thread runs. Worker threads are started by file name, which the .cts
// require hook cannot redirect, so a worker converted to TypeScript is found here instead:
// the packaged app and app/ hold `x.cjs`, which is used whenever it exists; during development only
// `x.cts` exists, and Node and Electron run it directly (they strip the types themselves).
const fs = require('node:fs'),
  path = require('node:path');

function workerFile(dir: string, name: string): string {
  const file = path.join(dir, name);
  if (fs.existsSync(file) || !name.endsWith('.cjs')) return file;
  const typed = file.slice(0, -'.cjs'.length) + '.cts';
  return fs.existsSync(typed) ? typed : file;
}

const api = { workerFile };
module.exports = api;
export type WorkerFileApi = typeof api;
