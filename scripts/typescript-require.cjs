'use strict';
// Lets the sources run while some files are TypeScript: a require of './x.cjs' (or .js, .mjs)
// that finds no such file loads './x.cts' (.ts, .mts) instead. Node removes the types itself.
// Loaded with --require by `npm test`; the packaged app never needs it (app/ has only .js).
const { registerHooks } = require('node:module');
const TYPESCRIPT = { '.js': '.ts', '.cjs': '.cts', '.mjs': '.mts' };
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      const ext = /^\.\.?\//.test(specifier) && specifier.match(/\.[cm]?js$/)?.[0];
      if (!ext || !/MODULE_NOT_FOUND/.test(error.code || '')) throw error;
      try {
        return next(specifier.slice(0, -ext.length) + TYPESCRIPT[ext], context);
      } catch {
        throw error;
      }
    }
  }
});
