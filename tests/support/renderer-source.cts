'use strict';
// The JavaScript of an interface script, for tests that run it in a sandbox: renderer/x.js, or for a
// script converted to TypeScript, renderer/x.ts with its types removed (as scripts/build-app.cts does).
const fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path');
const { strip } = require('../../scripts/build-app.cts');
module.exports = (name: string): string => {
  const file = path.join(__dirname, '..', '..', 'renderer', name);
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  const typed = file.replace(/\.js$/, '.ts');
  return strip(fs.readFileSync(typed, 'utf8'), typed);
};
export type RendererSource = (name: string) => string;
