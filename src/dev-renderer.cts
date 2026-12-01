'use strict';
// Development only (never in the packaged app): lets the interface's scripts be TypeScript.
// index.html loads `x.js`; in the sources a converted script is `x.ts`, which a browser cannot run.
// The main process answers the window's file: requests itself: a missing renderer `x.js` whose
// `x.ts` exists is served as that file with its types removed (the same transform as
// scripts/build-app.cjs, so lines and columns stay where they were). Every other request goes
// to the normal file handler unchanged. The packaged app and app/ hold plain .js files.
const fs = require('node:fs'),
  path = require('node:path'),
  { fileURLToPath } = require('node:url'),
  { stripTypeScriptTypes } = require('node:module');

type Protocol = import('electron').Protocol;
type Net = import('electron').Net;

function strip(code: string): string {
  const warn = process.emitWarning;
  process.emitWarning = () => {}; // "stripTypeScriptTypes is experimental": known, not news on every load.
  try {
    return stripTypeScriptTypes(code, { mode: 'strip' });
  } finally {
    process.emitWarning = warn;
  }
}

/** Serves renderer TypeScript as JavaScript for windows of the default session. */
function serve(protocol: Protocol, net: Net, rendererFolder: string): void {
  const root = path.resolve(rendererFolder) + path.sep;
  const cache = new Map<string, { mtimeMs: number; code: string }>();
  protocol.handle('file', async (request: Request) => {
    let file = '';
    try {
      file = fileURLToPath(request.url);
    } catch {}
    if (file.endsWith('.js') && path.resolve(file).startsWith(root) && !fs.existsSync(file)) {
      const typed = file.slice(0, -'.js'.length) + '.ts';
      try {
        const stat = fs.statSync(typed);
        let hit = cache.get(typed);
        if (!hit || hit.mtimeMs !== stat.mtimeMs) {
          hit = { mtimeMs: stat.mtimeMs, code: strip(fs.readFileSync(typed, 'utf8')) };
          cache.set(typed, hit);
        }
        return new Response(hit.code, { headers: { 'content-type': 'text/javascript; charset=utf-8' } });
      } catch {}
    }
    return net.fetch(request, { bypassCustomProtocolHandlers: true });
  });
}

const api = { serve, strip };
module.exports = api;
export type DevRendererApi = typeof api;
