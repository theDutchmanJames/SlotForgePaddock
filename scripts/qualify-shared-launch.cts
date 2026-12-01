'use strict';
const fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path'),
  { spawn }: typeof import('node:child_process') = require('node:child_process');
const root = fs.mkdtempSync(path.join(__dirname, '..', '.qa', 'shared-launch-')),
  electron: string = require('electron'), // in Node, the electron package gives the path of its executable
  entry = path.resolve(__dirname, '..', 'tests', 'support', 'shared-launch-desktop.cts');
function run(executable: string, args: string[]) {
  return new Promise<void>((resolve, reject) => {
    let output = '';
    const p = spawn(executable, args, {
        env: { ...process.env, SF_SHARED_LAUNCH_TEST_ROOT: root },
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      }),
      timer = setTimeout(() => {
        p.kill();
        reject(Error('Native launch timeout'));
      }, 70000);
    p.stdout.on('data', (b) => (output += b));
    p.stderr.on('data', (b) => (output += b));
    p.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    p.on('exit', (code) => {
      clearTimeout(timer);
      code ? reject(Error(output || 'Native launch failed ' + code)) : resolve();
    });
  });
}
(async () => {
  await run(electron, [entry]);
  const registration = JSON.parse(fs.readFileSync(path.join(root, 'registration.json')));
  await run(registration.executable, registration.args);
  const result = JSON.parse(fs.readFileSync(path.join(root, 'native-result.json')));
  console.log(JSON.stringify({ ...result, profile: root }));
})().catch(e => {
  console.error(e.stack);
  process.exitCode = 1;
});
