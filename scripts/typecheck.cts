'use strict';
// `npm run check`: every JavaScript file must compile, and every project must type-check.
// 1. Syntax: each .js/.cjs/.mjs file is compiled in this process, as a CommonJS module or, for the
//    interface and the Portal page, as a browser script. Nothing runs. Files are found by walking
//    the folders, so new files are checked without being listed anywhere.
// 2. Types: `tsc -p` for each project (a tsconfig.json per folder). JavaScript files without
//    `// @ts-check` are only parsed; files with it, and TypeScript files, are fully checked.
// Exit code 1 on any error.
const fs: typeof import('node:fs') = require('node:fs');
const path: typeof import('node:path') = require('node:path');
const vm: typeof import('node:vm') = require('node:vm');
const { spawnSync }: typeof import('node:child_process') = require('node:child_process');

const root = path.resolve(__dirname, '..');
const FOLDERS = ['src', 'renderer', 'packages', 'assets', 'tests', 'scripts'];
const PROJECTS = [
  'types',
  'src',
  'renderer',
  'renderer/tsconfig.worker.json',
  'assets/portal',
  'packages/shared-library',
  'tsconfig.tools.json'
];
// Scripts a browser page loads directly (not CommonJS modules).
const browserScript = (rel: string) => /^(renderer|assets)\//.test(rel);

function javascript(dir: string, out: string[] = []) {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory() && entry.name !== 'node_modules') javascript(rel, out);
    else if (entry.isFile() && /\.(c|m)?js$/.test(entry.name)) out.push(rel);
  }
  return out;
}

function syntax() {
  const files = FOLDERS.flatMap(folder => javascript(folder)),
    errors = [];
  for (const rel of files) {
    const code = fs.readFileSync(path.join(root, rel), 'utf8').replace(/^#!.*/, '');
    try {
      if (browserScript(rel)) new vm.Script(code, { filename: rel });
      else vm.compileFunction(code, ['exports', 'require', 'module', '__filename', '__dirname'], { filename: rel });
    } catch (error) {
      errors.push(`${rel}: ${(error as Error).message}`);
    }
  }
  for (const error of errors) console.log(error);
  console.log(`${errors.length ? 'FAIL' : 'ok  '} syntax of ${files.length} JavaScript files`);
  return errors.length === 0;
}

function types() {
  const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');
  let failed = 0;
  for (const project of PROJECTS) {
    const started = Date.now();
    const run = spawnSync(process.execPath, [tsc, '-p', project, '--pretty', 'false'], { cwd: root, encoding: 'utf8' });
    const output = (run.stdout + run.stderr).trim();
    if (run.status !== 0) failed++;
    console.log(`${run.status === 0 ? 'ok  ' : 'FAIL'} types of ${project} (${Date.now() - started} ms)`);
    if (output) console.log(output);
  }
  return failed === 0;
}

const ok = [syntax(), types()].every(Boolean);
if (!ok) {
  console.error('Check failed.');
  process.exit(1);
}
console.log('All checks passed.');
