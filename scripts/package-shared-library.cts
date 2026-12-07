'use strict';
require('../src/typescript-dev.cjs'); // Development: load converted .cts files.
// Reproducible source artifact: both apps execute the same engine, never the
// other installed application's files. No profile/database is included.
const fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path'),
  crypto: typeof import('node:crypto') = require('node:crypto');
const root = path.resolve(__dirname, '..'),
  destination = path.resolve(process.argv[2] || path.join(root, 'dist', 'shared-library-engine'));
if (fs.existsSync(destination) && fs.readdirSync(destination).length)
  throw Error('Choose an empty package destination. Existing content will not be deleted.');
fs.mkdirSync(destination, { recursive: true });
// The engine is copied from app/, where files converted to TypeScript are plain JavaScript again
// (types removed, lines unchanged). Timing runs it as JavaScript.
(require('./build-app.cts') as import('./build-app.cts').BuildAppApi).build();
for (const folder of ['src', 'renderer'])
  fs.cpSync(path.join(root, 'app', folder), path.join(destination, 'engine', folder), {
    recursive: true,
    filter: (file) => fs.statSync(file).isDirectory() || /\.(?:cjs|js|json)$/.test(file)
  });
// The entry: its JavaScript from app/ (built from the .cts sources), its types beside it (since 1.1.0).
for (const file of ['index.cjs', 'thumbnail-client.cjs'])
  fs.copyFileSync(path.join(root, 'app', 'packages', 'shared-library', file), path.join(destination, file));
for (const file of ['index.d.cts', 'thumbnail-client.d.cts'])
  fs.copyFileSync(path.join(root, 'packages', 'shared-library', 'declarations', file), path.join(destination, file));
fs.copyFileSync(path.join(root, 'packages', 'shared-library', 'CONTRACT.md'), path.join(destination, 'CONTRACT.md'));
fs.cpSync(
  path.join(root, 'tests', 'fixtures', 'contracts', 'car-merges-v1'),
  path.join(destination, 'merge-contract'),
  { recursive: true, filter: (file) => fs.statSync(file).isDirectory() || /\.(?:md|json)$/.test(file) }
);
fs.copyFileSync(path.join(root, 'LICENSE'), path.join(destination, 'LICENSE'));
// The version is the one the library reports (`version` in packages/shared-library/index.cts).
const versionMatch = /\bversion\s*:\s*'(\d+\.\d+\.\d+)'/.exec(
  fs.readFileSync(path.join(destination, 'index.cjs'), 'utf8')
);
if (!versionMatch) throw Error('packages/shared-library/index.cts reports no version.');
const version = versionMatch[1];
fs.writeFileSync(
  path.join(destination, 'package.json'),
  JSON.stringify(
    {
      name: '@slotforge/shared-library',
      version,
      main: 'index.cjs',
      types: 'index.d.cts',
      private: true,
      license: 'SEE LICENSE IN LICENSE'
    },
    null,
    2
  ) + '\n'
);
const files: { path: string; sha256: string }[] = [];
function walk(folder: string) {
  for (const name of fs.readdirSync(folder).sort()) {
    const file = path.join(folder, name);
    if (fs.statSync(file).isDirectory()) walk(file);
    else
      files.push({
        path: path.relative(destination, file).split(path.sep).join('/'),
        sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
      });
  }
}
walk(destination);
// A version already handed to Timing must always mean the same files: otherwise two different
// packages would carry one version number. Change the code, raise the version.
const releasesFile = process.env.SF_LIBRARY_RELEASES || path.join(__dirname, 'shared-library-releases.json');
const released: Record<string, string> = JSON.parse(fs.readFileSync(releasesFile, 'utf8')).releases;
const fingerprint = crypto
  .createHash('sha256')
  .update(files.map((f) => f.path + ' ' + f.sha256).join('\n'))
  .digest('hex');
if (released[version] && released[version] !== fingerprint) {
  // The destination was empty (or new) before this run: everything in it was written above.
  fs.rmSync(destination, { recursive: true, force: true });
  throw Error(
    `Shared library ${version} was already handed out with different files. ` +
      'Raise the version in packages/shared-library/index.cts, then package again.'
  );
}
fs.writeFileSync(
  path.join(destination, 'MANIFEST.json'),
  JSON.stringify({ engineVersion: '1.0.0', files }, null, 2) + '\n'
);
console.log(
  JSON.stringify({ destination, version, files: files.length, fingerprint, released: released[version] === fingerprint })
);
if (!released[version])
  console.log(`After handing ${version} to Timing, add it to scripts/shared-library-releases.json: "${version}": "${fingerprint}"`);
