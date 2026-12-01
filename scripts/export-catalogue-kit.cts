require('../src/typescript-dev.cjs'); // Development: load converted .cts files.
// Keep the standalone AI template identical to Import & Export's download.
const fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path');
const { kit }: import('../src/catalogue-import.cjs').CatalogueImportApi = require('../src/catalogue-import.cjs');
const target = path.join(__dirname, '..', 'docs', 'templates', 'slotforge-catalogue-kit.json');
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, JSON.stringify((kit as (...args: Partial<Parameters<typeof kit>>) => ReturnType<typeof kit>)(), null, 2) + '\n');
console.log('Exported catalogue template to ' + target);
