'use strict';
// Type-checks every project (each folder's tsconfig.json). Exit code 1 on any error.
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');
const PROJECTS = ['src', 'renderer', 'renderer/tsconfig.worker.json', 'packages/shared-library', 'tests', 'scripts'];
let failed = 0;
for (const project of PROJECTS) {
  const started = Date.now();
  const run = spawnSync(process.execPath, [tsc, '-p', project, '--pretty', 'false'], { cwd: root, encoding: 'utf8' });
  const output = (run.stdout + run.stderr).trim();
  if (run.status !== 0) failed++;
  console.log(`${run.status === 0 ? 'ok  ' : 'FAIL'} ${project} (${Date.now() - started} ms)`);
  if (output) console.log(output);
}
if (failed) {
  console.error(`${failed} of ${PROJECTS.length} projects have type errors.`);
  process.exit(1);
}
console.log(`All ${PROJECTS.length} projects type-check.`);
