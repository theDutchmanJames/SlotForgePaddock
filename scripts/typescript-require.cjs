'use strict';
// Lets the sources run while some files are TypeScript: a require of './x.cjs' (or .js, .mjs)
// that finds no such file loads './x.cts' (.ts, .mts) instead. Node removes the types itself.
// Relative and absolute paths both count (stress scripts require path.join(SRC, 'x.cjs')).
// Loaded with --require by `npm test`; the packaged app never needs it (app/ has only .js).
const { registerHooks } = require('node:module');
const { isAbsolute } = require('node:path');
const LOADED = Symbol.for('slotforge.typescript-require');
/** @type {Record<string, string>} */
const TYPESCRIPT = { '.js': '.ts', '.cjs': '.cts', '.mjs': '.mts' };
// The once-per-thread marker lives on globalThis under a registry symbol.
if (!(/** @type {Record<symbol, boolean>} */ (globalThis))[LOADED]) {
  (/** @type {Record<symbol, boolean>} */ (globalThis))[LOADED] = true;
  registerHooks({
    resolve(specifier, context, next) {
      try {
        return next(specifier, context);
      } catch (error) {
        const ext = (/^\.\.?[\\/]/.test(specifier) || isAbsolute(specifier)) && specifier.match(/\.[cm]?js$/)?.[0];
        if (!ext || !/MODULE_NOT_FOUND/.test(/** @type {NodeJS.ErrnoException} */ (error).code || '')) throw error;
        try {
          return next(specifier.slice(0, -ext.length) + TYPESCRIPT[ext], context);
        } catch {
          throw error;
        }
      }
    }
  });
}

// Child processes started with spawn/exec do not inherit --require (fork and worker threads do),
// so pass it on through NODE_OPTIONS. Forward slashes: inside NODE_OPTIONS quotes a backslash is
// an escape, which would mangle a Windows path.
const self = __filename.replace(/\\/g, '/');
if (!(process.env.NODE_OPTIONS || '').includes(self))
  process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS || ''} --require "${self}"`.trim();
