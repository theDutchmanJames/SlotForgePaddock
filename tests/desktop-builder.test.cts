const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const fs: typeof import('node:fs') = require('node:fs');
const os: typeof import('node:os') = require('node:os');
const path: typeof import('node:path') = require('node:path');
const vm: typeof import('node:vm') = require('node:vm');
// The builder script is TypeScript; the sandbox runs its JavaScript (types removed, as the build does).
const source = require('../scripts/build-app.cts').strip(
  fs.readFileSync(path.join(__dirname, '../scripts/build-desktop.cts'), 'utf8'),
  'build-desktop.cts'
);

function fixture(t: import('node:test').TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-builder-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({version: '1.2.3'}));
  fs.writeFileSync(path.join(root, 'package-lock.json'), '{}');
  function execute(args: string[] = [], {host = 'linux', node = '24.0.0', fail, missing = false, stale = false}: {host?: string; node?: string; fail?: string; missing?: boolean; stale?: boolean} = {}) {
    const calls: string[] = [], messages: string[] = [];
    const fakeProcess: {[key: string]: unknown; exitCode?: number} = {platform: host, arch: 'x64', versions: {node}, getuid: () => 1000, execPath: '/node', env: {}, argv: ['node', 'builder', host === 'darwin' ? 'mac' : 'linux', '--no-pause', ...args], stdin: {isTTY: false}, stdout: {isTTY: false}};
    const module = {exports: {}};
    const mockRequire = (name: string) => name === 'node:child_process' ? {spawnSync(_command: string, argv: string[]) {
      const action = argv.join(' '); calls.push(action);
      if (fail && action.includes(fail)) return {status: 1};
      if (action === 'ci') {
        const bin = path.join(root, 'node_modules/electron/dist', host === 'darwin' ? 'Electron.app/Contents/MacOS/Electron' : 'electron');
        fs.mkdirSync(path.dirname(bin), {recursive: true}); fs.writeFileSync(bin, 'fake');
        fs.mkdirSync(path.join(root, 'node_modules/electron-builder'), {recursive: true});
        fs.writeFileSync(path.join(root, 'node_modules/electron-builder/cli.js'), 'fake');
      }
      if (action.includes('dist:') && !missing) {
        const platform = host === 'darwin' ? 'mac' : 'linux';
        const arch = argv.find((a) => ['--x64', '--arm64', '--universal'].includes(a))!.slice(2);
        const output = path.join(root, 'dist/v1.2.3'); fs.mkdirSync(output, {recursive: true});
        for (const ext of platform === 'mac' ? ['dmg', 'zip'] : ['AppImage', 'deb']) {
          const packageArch = platform === 'linux' && arch === 'x64' ? (ext === 'deb' ? 'amd64' : 'x86_64') : arch;
          const file = path.join(output, `SlotForgePaddock-1.2.3-${platform}-${packageArch}.${ext}`);
          fs.writeFileSync(file, 'fake installer');
          if (stale) fs.utimesSync(file, new Date(0), new Date(0));
        }
      }
      return {status: 0};
    }} : require(name);
    mockRequire.main = module;
    vm.runInNewContext(source, {require: mockRequire, module, __dirname: path.join(root, 'scripts'), process: fakeProcess, console: {log: (s: string) => messages.push(s), error: (s: string) => messages.push(s)}, Buffer, Date});
    return {calls, messages, code: fakeProcess.exitCode || 0};
  }
  return {root, execute};
}

test('normal native build checks before packaging and writes usable checksums', (t) => {
  const {root, execute} = fixture(t), result = execute();
  assert.equal(result.code, 0);
  assert.deepEqual(result.calls, ['ci', 'run check', 'test', 'run dist:linux -- --x64 --publish never']);
  const sums = fs.readFileSync(path.join(root, 'dist/v1.2.3/SHA256SUMS-linux-x64.txt'), 'utf8');
  assert.match(sums, /^[a-f0-9]{64}  SlotForgePaddock-1.2.3-linux-x86_64.AppImage\n/);
  assert.match(sums, /linux-amd64\.deb\n$/);
});

test('builders reject pre-SQLite-supported Node versions before installing dependencies',(t)=>{
 const {execute}=fixture(t);for(const node of ['20.19.0','22.12.0','23.0.0']){const result=execute([],{node});assert.equal(result.code,1);assert.deepEqual(result.calls,[]);assert.ok(result.messages.some((s)=>s.includes('Node.js 24')));}
});
test('failed checks stop packaging and never claim success', (t) => {
  const {execute} = fixture(t), result = execute([], {fail: 'run check'});
  assert.equal(result.code, 1);
  assert.deepEqual(result.calls, ['ci', 'run check']);
  assert.ok(!result.messages.some((s) => s.includes('Ready in')));
});
test('quick builds reinstall on lockfile changes and otherwise reuse matching dependencies', (t) => {
  const {root, execute} = fixture(t);
  assert.equal(execute().code, 0);
  assert.deepEqual(execute(['--quick']).calls, ['run dist:linux -- --x64 --publish never']);
  fs.writeFileSync(path.join(root, 'package-lock.json'), '{"changed":true}');
  assert.deepEqual(execute(['--quick']).calls, ['ci', 'run dist:linux -- --x64 --publish never']);
});
test('macOS defaults to universal installers and accepts Apple Silicon-only builds', (t) => {
  const {execute} = fixture(t);
  const universal = execute([], {host: 'darwin'});
  assert.equal(universal.code, 0);
  assert.equal(universal.calls.at(-1), 'run dist:mac -- --universal --publish never');
  assert.equal(execute(['--quick', '--arch', 'arm64'], {host: 'darwin'}).calls.at(-1), 'run dist:mac -- --arm64 --publish never');
});
test('missing or stale installers cannot be reported as a successful build', (t) => {
  const {execute} = fixture(t);
  for (const state of [{missing: true}, {stale: true}, {fail: 'dist:linux'}]) {
    const result = execute([], state);
    assert.equal(result.code, 1);
    assert.ok(!result.messages.some((s) => s.includes('Ready in')));
  }
});

test('a quick rebuild cannot reuse recent untouched installers as if it produced them', (t) => {
  const {execute}=fixture(t);
  assert.equal(execute().code,0);
  const result=execute(['--quick'],{missing:true});
  assert.equal(result.code,1);
  assert.ok(!result.messages.some((s)=>s.includes('Ready in')));
});
test('wrong operating systems and unsupported architectures stop before modifying dependencies', (t) => {
  const {execute} = fixture(t);
  for (const result of [execute([], {host: 'win32'}), execute(['--arch', 'universal']), execute(['--arch']), execute(['--unknown'])]) {
    assert.equal(result.code, 1); assert.deepEqual(result.calls, []);
  }
  assert.equal(execute(['--help'], {host: 'win32'}).code, 0);
});
