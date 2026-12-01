'use strict';
require('../src/typescript-dev.cjs'); // Development: load converted .cts files.
const fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict'),
  { spawnSync }: typeof import('node:child_process') = require('node:child_process');
(async () => {
  const source = process.env.SF_TIMING_SOURCE;
  if (!source) throw Error('Set SF_TIMING_SOURCE to the local Timing checkout.');
  const base = path.resolve(__dirname, '..'),
    root = fs.mkdtempSync(path.join(base, '.qa/thumbnail-joint-'));
  fs.mkdirSync(path.join(root, 'profiles'));
  const png: import('../types/any-tests-b.js').Png = require('../tests/support/thumbnail-images.cjs'),
    original = png(1600, 1000, 72),
    replacement = png(1600, 1000, 147),
    engine: import('../packages/shared-library/index.cjs').SharedLibraryApi = require('../packages/shared-library/index.cjs'),
    h = await engine.open({
      application: 'Joint seed',
      installationId: 'joint-seed',
      sharedRoot: path.join(root, 'shared'),
      legacyProfiles: []
    });
  let state, car;
  try {
    state = await h.status();
    car = await h.adoptCar({
      databaseId: state.databaseId,
      recoveryId: state.recoveryId,
      operationId: 'seed',
      sourceId: 'joint-seed',
      originalId: 'original',
      data: { name: 'Joint preview car', maker: 'NSR', model: 'Test car', picture: original },
      rawOriginal: { id: 'original' }
    });
  } finally {
    await h.close();
  }
  fs.writeFileSync(
    path.join(root, 'thumbnail-joint.json'),
    JSON.stringify({ carId: car.carId, original, replacement })
  );
  console.log(root);
  const env: NodeJS.ProcessEnv = { ...process.env, SF_THUMBNAIL_JOINT_ROOT: root };
  delete env.ELECTRON_RUN_AS_NODE;
  const run = (name: string, exe: string, args: string[], extra = {}) => {
    const result = spawnSync(exe, args, {
      cwd: base,
      env: { ...env, ...extra },
      encoding: 'utf8',
      windowsHide: true,
      timeout: 90000
    });
    fs.writeFileSync(path.join(root, name + '.log'), (result.stdout || '') + (result.stderr || ''));
    assert.equal(result.status, 0, name + ' failed: ' + root + ' ' + result.stderr);
    const record = JSON.parse(fs.readFileSync(path.join(root, name + '.json')));
    assert.equal(record.passed, true, JSON.stringify(record));
    return record;
  };
  const timingElectron: string = require(path.join(source, 'node_modules/electron')),
    cold = run('timing-cold', timingElectron, [path.join(base, 'tests/support/timing-thumbnail-joint.cts')], {
      SF_THUMBNAIL_STAGE: 'cold'
    }),
    paddock = run('paddock-joint', require('electron') as string, ['.', `--shared-folder-smoke=${root}`]),
    reopen = run('timing-reopen', timingElectron, [path.join(base, 'tests/support/timing-thumbnail-joint.cts')], {
      SF_THUMBNAIL_STAGE: 'reopen'
    });
  assert.equal(paddock.thumbnail, reopen.thumbnail);
  assert.notEqual(cold.thumbnail, reopen.thumbnail);
  const result = {
    passed: true,
    root,
    checks: [
      'Timing native encoder creates shared preview',
      'Paddock native UI reuses it without decoding',
      'Paddock IPC photo save generates replacement',
      'Timing fresh process/UI reuses replacement without decoding',
      'Both detail views show exact 1600px originals',
      'Timing legacy source car rows remain unchanged'
    ]
  };
  fs.writeFileSync(path.join(root, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
