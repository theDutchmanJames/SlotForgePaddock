'use strict';
// The TypeScript build pipeline: app/ gets JavaScript unchanged and TypeScript with only its types
// removed; the sources (and tests) can require a .cts file by its .cjs name.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { build, FOLDERS } = require('../scripts/build-app.cjs');

const ROOT = path.resolve(__dirname, '..');
const TYPED = [
  'const api = { twice(n: number): number { return n * 2; } };',
  'interface Unused { a: string }',
  'module.exports = api;',
  'export type Api = typeof api;',
  ''
].join('\n');

function tree(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-ts-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, text) => {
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

test('app/ gets JavaScript and other files unchanged and TypeScript with only its types removed', t => {
  const { root, out, opts } = tree(t);
  const result = build(opts);
  const files = [];
  const walk = dir => {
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
    stripped.split('\n').map(l => l.length),
    TYPED.split('\n').map(l => l.length),
    'every line keeps its place, so stack traces point at the source lines'
  );
  assert.doesNotMatch(stripped, /number|interface|export type/);
  assert.equal(require(path.join(out, 'src/typed.cjs')).twice(21), 42);
});

test('a rebuild writes only what changed and removes what lost its source', t => {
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

test('two sources that would build the same file are refused', t => {
  const { write, opts } = tree(t);
  write('src/typed.cjs', 'module.exports = 2;\n');
  assert.throws(() => build(opts), /src\/typed\.c(js|ts) and src\/typed\.c(js|ts) would become src\/typed\.cjs/);
});

test('TypeScript that cannot simply be stripped is refused with its file name', t => {
  const { write, opts } = tree(t);
  write('src/bad.cts', 'enum Colour { Red }\nmodule.exports = Colour;\n');
  assert.throws(() => build(opts), /src[\\/]bad\.cts/);
});

test('the sources can require a .cts file by its .cjs name', t => {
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

test('the installers are packaged from app/, holding exactly the folders the build copies', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const set = pkg.build.files.find(f => typeof f === 'object');
  assert.deepEqual(set, { from: 'app', to: '.', filter: FOLDERS.map(f => f + '/**/*') });
  assert.deepEqual(
    pkg.build.files.filter(f => typeof f === 'string'),
    ['package.json']
  );
  assert.equal(pkg.main, 'src/main.cjs');
  for (const script of ['dist', 'pack', 'dist:mac', 'dist:linux', 'dist:portable', 'dist:installer'])
    assert.match(pkg.scripts[script], /^node scripts\/build-app\.cjs && electron-builder /, script);
});
