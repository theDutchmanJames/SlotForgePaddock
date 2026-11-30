# Development

Use Node.js 24 or newer. Install locked dependencies with `npm ci`, run `npm run check` and `npm test`, and start the desktop app with `npm start`. Use an isolated test profile for destructive or migration tests; never use a personal collection as a test fixture.

Production code lives in `src`, `renderer` and `packages/shared-library`. Tests and synthetic protocol fixtures are retained in `tests`; they are not included in packaged apps. Build scripts and the native release workflow are described in [Building installers](BUILDING.md).

## TypeScript

The code is moving to TypeScript one file at a time. Each folder has a `tsconfig.json`. `npm run check` compiles every JavaScript file (syntax, found automatically) and type-checks every project with TypeScript 7. JavaScript files are only parsed unless they start with `// @ts-check`; those, and TypeScript files, are fully checked. Shared types for the collection, the save actions, the bridge to the main process and the page views are in `types/`; `types/contract-checks.ts` proves they catch mistakes, and `tests/types-contract.test.cjs` keeps the action lists complete. Only TypeScript whose types can simply be removed is allowed (`erasableSyntaxOnly`): no `enum`, `namespace` with code, parameter properties, `import x = require()` or `export =`. CommonJS modules keep `require` and `module.exports`; the exporting file adds `export type Name = typeof api;` and the importing file uses `import type { Name } from './x.cjs'` with `const x: Name = require('./x.cjs');`.

Development and tests run straight from the sources: `npm test` loads `scripts/typescript-require.cjs`, which lets `require('./x.cjs')` find `x.cts`, and Node removes the types. The installers are packaged from `app/`, which `npm run build` makes: JavaScript and other files are copied unchanged, and TypeScript is turned into JavaScript by removing only the types (`.ts` to `.js`, `.cts` to `.cjs`), so every line and column stays where it was. Every `dist` and `pack` script builds `app/` first. `app/` is not committed.

Code is being reformatted for readability one folder at a time with Prettier (settings in `.prettierrc.json`). Format files with `node scripts/format-check.cjs --write <files>` rather than calling Prettier directly: it refuses any file whose program would change, so formatting never alters behaviour. Third-party code in `src/vendor` and the generated drawing data in `renderer/icon-art.js` and `renderer/build-art.js` are not formatted. Formatted engine files reach SlotForge Timing the next time the shared library is packaged.

Coordination handoffs, design drafts, test output and historical review notes are kept outside the published source. Release notes are on the [GitHub releases page](https://github.com/theDutchmanJames/SlotForgePaddock/releases).
