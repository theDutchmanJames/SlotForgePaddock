'use strict';
// The shared library package Timing takes: one version number always means the same files.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const fs: typeof import('node:fs') = require('node:fs');
const os: typeof import('node:os') = require('node:os');
const path: typeof import('node:path') = require('node:path');
const { spawnSync }: typeof import('node:child_process') = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const VERSION = /\bversion\s*:\s*'(\d+\.\d+\.\d+)'/.exec(
  fs.readFileSync(path.join(ROOT, 'packages/shared-library/index.cts'), 'utf8')
)![1];

function pack(t: import('node:test').TestContext, releases: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-library-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const record = path.join(dir, 'releases.json');
  fs.writeFileSync(record, JSON.stringify({ releases }));
  const destination = path.join(dir, 'package');
  const run = spawnSync(process.execPath, [path.join(ROOT, 'scripts/package-shared-library.cts'), destination], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, SF_LIBRARY_RELEASES: record }
  });
  return { run, destination };
}

test('a version not handed out yet is packaged under the version the library reports', (t) => {
  const { run, destination } = pack(t, {});
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(fs.readFileSync(path.join(destination, 'package.json'), 'utf8')).version, VERSION);
  assert.ok(fs.existsSync(path.join(destination, 'MANIFEST.json')));
  assert.match(run.stdout, /add it to scripts\/shared-library-releases\.json/);
});

test('a version already handed out with other files is refused and leaves nothing behind', (t) => {
  const { run, destination } = pack(t, { [VERSION]: '0'.repeat(64) });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /already handed out with different files/);
  assert.equal(fs.existsSync(destination), false);
});

test('every recorded version has a full fingerprint', () => {
  const { releases } = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/shared-library-releases.json'), 'utf8'));
  assert.ok(releases['1.1.0']);
  for (const [version, fingerprint] of Object.entries(releases)) {
    assert.match(version, /^\d+\.\d+\.\d+$/);
    assert.match(String(fingerprint), /^[0-9a-f]{64}$/);
  }
});
