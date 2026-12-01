'use strict';
require('../src/typescript-dev.cjs'); // Development: load converted .cts files.
// Reusable qualification entry point. All mutations use generated profiles.
const fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path'),
  os: typeof import('node:os') = require('node:os'),
  { spawn }: typeof import('node:child_process') = require('node:child_process');
async function child(args: string[]) {
  return new Promise<unknown>((resolve, reject) => {
    const p = spawn(process.execPath, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '',
      error = '';
    p.stdout.on('data', (b) => (output += b));
    p.stderr.on('data', (b) => (error += b));
    p.on('error', reject);
    p.on('exit', (code) => {
      if (code) reject(Error(error || output));
      else
        try {
          resolve(JSON.parse(output.trim()));
        } catch (e) {
          reject(Error('Invalid qualification output: ' + output.slice(-1000)));
        }
    });
  });
}
(async () => {
  const qa = path.resolve(__dirname, '..', '.qa');
  fs.mkdirSync(qa, { recursive: true });
  const report: Record<string, unknown> = {
    date: new Date().toISOString(),
    environment: { node: process.version, platform: process.platform, cpu: os.cpus()[0]?.model },
    recovery: await (require('../tests/support/local-recovery-qualification.cjs') as typeof import('../tests/support/local-recovery-qualification.cjs')).run({
      progress: (message: string) => console.log('PASS ' + message)
    })
  };
  if (process.argv.includes('--large')) {
    const profile = fs.mkdtempSync(path.join(qa, 'sf-local-qualify-'));
    report.fixture = profile;
    const helper = path.join(__dirname, '..', 'tests', 'support', 'local-large-qualification.cts');
    report.seed = await child(['--max-old-space-size=3072', helper, '--seed', profile]);
    report.large = await child([helper, '--measure', profile]);
  }
  const file = path.join(qa, 'local-library-phase-three.json');
  fs.writeFileSync(file, JSON.stringify(report, null, 2));
  console.log('Report: ' + file);
  if (report.large) console.log(JSON.stringify(report.large, null, 2));
})().catch(e => {
  console.error(e.stack);
  process.exitCode = 1;
});
