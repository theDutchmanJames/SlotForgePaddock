'use strict';
// types/mutate.d.ts lists every save action (MutateAction) and preview (PlanAction). These checks keep
// the lists true: an action added to the store must be added to the type, an action the interface
// sends must be a listed one, and a listed action must still exist.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const fs: typeof import('node:fs') = require('node:fs');
const path: typeof import('node:path') = require('node:path');

const ROOT = path.resolve(__dirname, '..');
// A source file converted to TypeScript is read from its .cts (or .ts) twin.
const read = (file: string) => {
  const full = path.join(ROOT, file),
    typed = full.replace(/\.cjs$/, '.cts').replace(/\.js$/, '.ts');
  return fs.readFileSync(fs.existsSync(full) ? full : typed, 'utf8');
};
const NAME = /'([a-z][A-Za-z0-9-]*(?:\.[A-Za-z0-9-]+)+)'/g;
const names = (text: string) => [...text.matchAll(NAME)].map(m => m[1]);
const listed = (type: string) => {
  const block = read('types/mutate.d.ts').match(new RegExp(`export type ${type} =([^;]*);`));
  assert.ok(block, type + ' not found');
  return new Set<string>(names(block[1]));
};
const MUTATE = listed('MutateAction'),
  PLAN = listed('PlanAction');
// A method's body in src/store.cjs: from its first line to the next method at class level.
const method = (signature: string, next: string): string => {
  const text = read('src/store.cjs'),
    start = text.indexOf(signature),
    end = text.indexOf(next, start);
  assert.ok(start > 0 && end > start, signature);
  return text.slice(start, end);
};
// Modules Store.mutate hands actions to; their action comparisons name save actions.
const MODULES = [
  'build',
  'collection',
  'custom-fields',
  'guides',
  'jobs',
  'planning',
  'purchase-orders',
  'shopping-checklist',
  'shopping-requirements',
  'toolbox',
  'workshop',
  'scoped-write'
];
// Strings in Store.mutate shaped like action names that are not actions.
const NOT_ACTIONS = new Set<string>(['car.edit']);

test('every save action the store handles is listed in MutateAction', () => {
  const handled = new Set<string>(names(method('\n  mutate<A extends MutateAction>(', '\n  restore(')));
  for (const file of MODULES)
    for (const line of read(`src/${file}.cjs`).split('\n'))
      if (/\b(case|action ===|action !==)/.test(line)) for (const name of names(line)) handled.add(name);
  const missing = [...handled].filter(n => !MUTATE.has(n) && !PLAN.has(n) && !NOT_ACTIONS.has(n));
  assert.deepEqual(missing, [], 'Add these to MutateAction in types/mutate.d.ts');
});

test('every preview the store handles is listed in PlanAction', () => {
  const handled = names(method('\n  plan(action', '\n  packCarChange('));
  assert.deepEqual(
    handled.filter(n => !PLAN.has(n)),
    [],
    'Add these to PlanAction in types/mutate.d.ts'
  );
});

test('every action the interface sends is a listed save action', () => {
  const sent = new Set<string>();
  for (const file of fs.readdirSync(path.join(ROOT, 'renderer')).filter((f) => /\.[jt]s$/.test(f))) {
    const text = fs.readFileSync(path.join(ROOT, 'renderer', file), 'utf8');
    for (const m of text.matchAll(/\b(?:change|api\('mutate',)\s*\(?\s*'([a-z][A-Za-z0-9.-]+)'/g)) sent.add(m[1]);
    for (const m of text.matchAll(/\bplanningChange\(\s*'([a-z][A-Za-z0-9.-]+)'/g)) sent.add('planning.' + m[1]);
  }
  // A name ending in a dot is a prefix joined at run time ('planning.' + action); those are not checked here.
  for (const name of sent) if (name.endsWith('.')) sent.delete(name);
  assert.ok(sent.size > 60, 'found the interface saves: ' + sent.size);
  assert.deepEqual(
    [...sent].filter(n => !MUTATE.has(n)),
    [],
    'The interface sends actions the store does not list'
  );
});

test('every listed action still exists in the code', () => {
  const source = fs
    .readdirSync(path.join(ROOT, 'src'))
    .filter((f) => /\.c[jt]s$/.test(f))
    .map((f) => read('src/' + f))
    .join('\n');
  const gone = [...MUTATE, ...PLAN].filter(n => !source.includes(`'${n}'`));
  assert.deepEqual(gone, [], 'Remove these from types/mutate.d.ts or restore them');
});
