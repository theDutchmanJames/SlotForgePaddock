'use strict';
// The JavaScript of an interface script, for tests that run it in a sandbox: renderer/x.js, or for a
// script converted to TypeScript, renderer/x.ts with its types removed (as scripts/build-app.cjs does).
const fs = require('node:fs'),
  path = require('node:path');
const { strip } = require('../../scripts/build-app.cjs');
module.exports = name => {
  const file = path.join(__dirname, '..', '..', 'renderer', name);
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  const typed = file.replace(/\.js$/, '.ts');
  return strip(fs.readFileSync(typed, 'utf8'), typed);
};
