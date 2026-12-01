'use strict';
// Development only (never in the packaged app): removes the types from a TypeScript file the same way
// scripts/build-app.cts does, so lines and columns stay where they were. Used by the Paddock Portal,
// whose page scripts are .ts in the sources. (The app window itself loads from app/; see
// src/main-process.cts.)
const { stripTypeScriptTypes }: typeof import('node:module') = require('node:module');

function strip(code: string): string {
  const warn = process.emitWarning;
  process.emitWarning = () => {}; // "stripTypeScriptTypes is experimental": known, not news on every load.
  try {
    return stripTypeScriptTypes(code, { mode: 'strip' });
  } finally {
    process.emitWarning = warn;
  }
}

const api = { strip };
module.exports = api;
export type DevRendererApi = typeof api;
