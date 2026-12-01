'use strict';
// The TypeScript build pipeline: app/ gets JavaScript unchanged and TypeScript with only its types
// removed; the sources (and tests) can require a .cts file by its .cjs name.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const fs: typeof import('node:fs') = require('node:fs');
const os: typeof import('node:os') = require('node:os');
const path: typeof import('node:path') = require('node:path');
const { spawnSync }: typeof import('node:child_process') = require('node:child_process');
const { build, FOLDERS }: import('../scripts/build-app.cts').BuildAppApi = require('../scripts/build-app.cts');
import type { TestContext } from '../types/any-tests-b.js';

const ROOT = path.resolve(__dirname, '..');
const TYPED = [
  'const api = { twice(n: number): number { return n * 2; } };',
  'interface Unused { a: string }',
  'module.exports = api;',
  'export type Api = typeof api;',
  ''
].join('\n');

function tree(t: TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-ts-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file: string, text: string | Buffer): void => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  write('src/plain.cjs', "'use strict';\r\nmodule.exports = 1; // CRLF kept\r\n");
  write('src/typed.cts', TYPED);
  write('src/typed.d.cts', 'export type X = 1;\n');
  write('src/tsconfig.json', '{}');
  write('src/data.json', '{"a":1}');
  write('renderer/view.ts', 'const shown: boolean = true;\n');
  write('renderer/tsconfig.worker.json', '{}');
  write('assets/icon.png', Buffer.from([0, 1, 2, 255]));
  return {
    root,
    write,
    out: path.join(root, 'app'),
    opts: { root, quiet: true, folders: ['src', 'renderer', 'assets'] }
  };
}

test('app/ gets JavaScript and other files unchanged and TypeScript with only its types removed', (t) => {
  const { root, out, opts } = tree(t);
  const result = build(opts);
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }))
      e.isDirectory()
        ? walk(path.join(dir, e.name))
        : files.push(path.relative(out, path.join(dir, e.name)).replace(/\\/g, '/'));
  };
  walk(out);
  assert.deepEqual(files.sort(), [
    'assets/icon.png',
    'renderer/view.js',
    'src/data.json',
    'src/plain.cjs',
    'src/typed.cjs'
  ]);
  assert.deepEqual(result, { files: 5, typescript: 2, written: 5, removed: 0 });
  for (const same of ['src/plain.cjs', 'src/data.json', 'assets/icon.png'])
    assert.ok(fs.readFileSync(path.join(root, same)).equals(fs.readFileSync(path.join(out, same))), same);
  const stripped = fs.readFileSync(path.join(out, 'src/typed.cjs'), 'utf8');
  assert.equal(stripped.length, TYPED.length, 'same length');
  assert.deepEqual(
    stripped.split('\n').map((l) => l.length),
    TYPED.split('\n').map(l => l.length),
    'every line keeps its place, so stack traces point at the source lines'
  );
  assert.doesNotMatch(stripped, /number|interface|export type/);
  assert.equal((require(path.join(out, 'src/typed.cjs')) as { twice(n: number): number }).twice(21), 42);
});

test('a rebuild writes only what changed and removes what lost its source', (t) => {
  const { root, write, out, opts } = tree(t);
  build(opts);
  assert.equal(build(opts).written, 0);
  const later = new Date(Date.now() + 5000);
  write('src/typed.cts', TYPED.replace('n * 2', 'n * 3'));
  fs.utimesSync(path.join(root, 'src/typed.cts'), later, later);
  assert.equal(build(opts).written, 1);
  assert.match(fs.readFileSync(path.join(out, 'src/typed.cjs'), 'utf8'), /n \* 3/);
  fs.rmSync(path.join(root, 'renderer/view.ts'));
  const after = build(opts);
  assert.equal(after.removed, 1);
  assert.equal(fs.existsSync(path.join(out, 'renderer')), false, 'empty folders go too');
});

test('two sources that would build the same file are refused', (t) => {
  const { write, opts } = tree(t);
  write('src/typed.cjs', 'module.exports = 2;\n');
  assert.throws(() => build(opts), /src\/typed\.c(js|ts) and src\/typed\.c(js|ts) would become src\/typed\.cjs/);
});

test('TypeScript that cannot simply be stripped is refused with its file name', (t) => {
  const { write, opts } = tree(t);
  write('src/bad.cts', 'enum Colour { Red }\nmodule.exports = Colour;\n');
  assert.throws(() => build(opts), /src[\\/]bad\.cts/);
});

test('the sources can require a .cts file by its .cjs name', (t) => {
  const { root, write } = tree(t);
  write(
    'src/use.cjs',
    "console.log(require('./typed.cjs').twice(21));\ntry { require('./missing.cjs'); } catch (e) { console.log(e.code); }\n"
  );
  const run = spawnSync(
    process.execPath,
    ['--require', path.join(ROOT, 'scripts/typescript-require.cjs'), path.join(root, 'src/use.cjs')],
    {
      encoding: 'utf8'
    }
  );
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(run.stdout.trim().split(/\r?\n/), ['42', 'MODULE_NOT_FOUND']);
});

test('a process started by a test keeps the .cts lookup (spawn does not pass on --require)', (t) => {
  const { root, write } = tree(t);
  write('src/use.cjs', "console.log(require('./typed.cjs').twice(21));\n");
  const child = `const r=require('node:child_process').spawnSync(process.execPath,[${JSON.stringify(
    path.join(root, 'src/use.cjs')
  )}],{encoding:'utf8'});process.stdout.write(r.stdout+r.stderr)`;
  const env = { ...process.env, NODE_OPTIONS: '' };
  const run = spawnSync(
    process.execPath,
    ['--require', path.join(ROOT, 'scripts/typescript-require.cjs'), '-e', child],
    {
      encoding: 'utf8',
      env
    }
  );
  assert.equal(run.stdout.trim(), '42', run.stdout + run.stderr);
});

test('a rename that only changes letter case replaces the file in app/', (t) => {
  const { root, write, out, opts } = tree(t);
  write('renderer/race.js', 'race\n');
  build(opts);
  fs.renameSync(path.join(root, 'renderer/race.js'), path.join(root, 'renderer/Race.js'));
  build(opts);
  assert.ok(fs.readdirSync(path.join(out, 'renderer')).includes('Race.js'));
  assert.ok(!fs.readdirSync(path.join(out, 'renderer')).includes('race.js'));
  assert.equal(fs.readFileSync(path.join(out, 'renderer/Race.js'), 'utf8'), 'race\n');
});

test('a link inside app/ is removed as a link; the files it points to are never touched', (t) => {
  const { root, out, opts } = tree(t);
  build(opts);
  const outside = path.join(root, 'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'precious.txt'), 'keep');
  fs.symlinkSync(outside, path.join(out, 'src', 'linked'), 'junction'); // a directory link elsewhere
  build(opts);
  assert.equal(fs.existsSync(path.join(out, 'src', 'linked')), false);
  assert.equal(fs.readFileSync(path.join(outside, 'precious.txt'), 'utf8'), 'keep');
  // app/ itself being a link is refused before anything is written or removed.
  fs.rmSync(out, { recursive: true });
  fs.symlinkSync(outside, out, 'junction');
  assert.throws(() => build(opts), /is a link/);
  assert.deepEqual(fs.readdirSync(outside), ['precious.txt']);
});

test('the installers are packaged from app/, holding exactly the folders the build copies', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const set = pkg.build.files.find((f: unknown) => typeof f === 'object');
  assert.deepEqual(set, { from: 'app', to: '.', filter: FOLDERS.map((f) => f + '/**/*') });
  assert.deepEqual(
    pkg.build.files.filter((f: unknown) => typeof f === 'string'),
    ['package.json']
  );
  assert.equal(pkg.main, 'src/main.cjs');
  for (const script of ['dist', 'pack', 'dist:mac', 'dist:linux', 'dist:portable', 'dist:installer'])
    assert.match(pkg.scripts[script], /^node scripts\/build-app\.cts && electron-builder /, script);
});

test('the main process and every worker load the TypeScript hook before anything else', () => {
  const src = path.join(ROOT, 'src');
  const sources = fs.readdirSync(src).filter((f) => /\.c[jt]s$/.test(f));
  const entries = new Set<string>(['main.cjs']);
  // Every worker start: a named file ('x.cjs') or the file starting itself (__filename). The require
  // may carry its type: new ((require('node:worker_threads') as typeof import('node:worker_threads')).Worker)(
  for (const file of sources)
    for (const m of fs
      .readFileSync(path.join(src, file), 'utf8')
      .matchAll(
        /new \(?(?:\(?require\('node:worker_threads'\)(?: as typeof import\('node:worker_threads'\)\))?\.)?Worker\)?\(([^;]{0,240})/g
      )) {
      const named = m[1].match(/'([a-z-]+\.cjs)'/);
      if (named) entries.add(named[1]);
      else if (/^\s*__filename/.test(m[1])) entries.add(file);
      else assert.fail('Unrecognised worker start in ' + file + ': ' + m[0]);
    }
  entries.add('shared-library-worker.cjs'); // started by packages/shared-library/index.cjs
  assert.ok(entries.size >= 11, [...entries].join(', '));
  for (const entry of entries) {
    // A worker converted to TypeScript is x.cts in the sources (src/worker-file.cts finds it).
    const file = fs.existsSync(path.join(src, entry)) ? entry : entry.replace(/\.cjs$/, '.cts');
    const head = fs.readFileSync(path.join(src, file), 'utf8').split(/\r?\n/).slice(0, 2).join('\n');
    assert.match(head, /^(?:'use strict';\n)?require\('\.\/typescript-dev\.cjs'\);/, entry);
  }
});

test('a require by absolute path also finds the .cts file', (t) => {
  const { root, write } = tree(t);
  write('src/abs.cjs', `console.log(require(${JSON.stringify(path.join(root, 'src', 'typed.cjs'))}).twice(4));\n`);
  const run = spawnSync(
    process.execPath,
    ['--require', path.join(ROOT, 'scripts/typescript-require.cjs'), path.join(root, 'src/abs.cjs')],
    { encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '' } }
  );
  assert.equal(run.stdout.trim(), '8', run.stderr);
});

test('a worker is started from x.cjs when it exists, else from its TypeScript x.cts', (t) => {
  const { root, write } = tree(t);
  const { workerFile }: import('../src/worker-file.cjs').WorkerFileApi = require('../src/worker-file.cjs');
  write('src/js-worker.cjs', '');
  write('src/ts-worker.cts', '');
  write('src/both-worker.cjs', '');
  write('src/both-worker.cts', '');
  const dir = path.join(root, 'src');
  assert.equal(workerFile(dir, 'js-worker.cjs'), path.join(dir, 'js-worker.cjs'));
  assert.equal(workerFile(dir, 'ts-worker.cjs'), path.join(dir, 'ts-worker.cts'));
  assert.equal(workerFile(dir, 'both-worker.cjs'), path.join(dir, 'both-worker.cjs'), 'the built JavaScript wins');
  assert.equal(
    workerFile(dir, 'missing.cjs'),
    path.join(dir, 'missing.cjs'),
    'a missing worker keeps its name for the error'
  );
});
