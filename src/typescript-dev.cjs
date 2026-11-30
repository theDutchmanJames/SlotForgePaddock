'use strict';
// Development only: lets this process (or worker) load source files converted to TypeScript, by
// loading scripts/typescript-require.cjs. Each entry point (main.cjs and every worker file) requires
// this first. The packaged app, app/ and the shared library copy in Timing have no scripts folder,
// and hold only JavaScript, so there this does nothing.
const fs = require('node:fs'),
  path = require('node:path');
const hook = path.join(__dirname, '..', 'scripts', 'typescript-require.cjs');
if (fs.existsSync(hook)) require(hook);
