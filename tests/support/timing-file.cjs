'use strict';
// Where a main-process file of a Timing checkout or unpacked app is. Timing moved these files from
// its root into main/ (after 2.12.2); older checkouts and packages still have them at the root.
const fs = require('node:fs'),
  path = require('node:path');
/**
 * @param {string} root the Timing folder
 * @param {string} name the file name with its .js, for example 'db.js'
 * @returns {string}
 */
module.exports = function timingFile(root, name) {
  // Timing's TypeScript sources need Timing's own loader (it finds x.ts for a require of './x').
  // Load it here, not with --require: processes the tests start would inherit that and start slowly.
  const loader = path.join(root, 'tools', 'ts-sources.cts');
  if (fs.existsSync(loader)) require(loader);
  const moved = path.join(root, 'main', name);
  return [moved, moved.replace(/\.js$/, '.ts')].some(file => fs.existsSync(file)) ? moved : path.join(root, name);
};
