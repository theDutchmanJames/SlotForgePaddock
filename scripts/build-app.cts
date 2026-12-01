'use strict';
// Builds app/, the folder the installers are packaged from. JavaScript and every other file are
// copied unchanged. TypeScript is turned into JavaScript by removing the types only
// (node:module stripTypeScriptTypes), so lines and columns stay where they were:
// .ts becomes .js, .cts becomes .cjs and .mts becomes .mjs. Type declarations and tsconfig
// files are not copied. Files in app/ that no longer have a source are removed.
// Tests and the main process run from the sources; packaging uses app/, and so does the window of a
// development run (its interface, workers and preload; see dev() below).
const fs: typeof import('node:fs') = require('node:fs');
const path: typeof import('node:path') = require('node:path');
const { stripTypeScriptTypes }: typeof import('node:module') = require('node:module');

const ROOT = path.resolve(__dirname, '..');
// The folders electron-builder packages (package.json "build.files").
const FOLDERS = ['src', 'packages/shared-library', 'renderer', 'assets'];
const TYPESCRIPT: Record<string, string> = { '.ts': '.js', '.cts': '.cjs', '.mts': '.mjs' };
const skipped = (name: string) => /\.d\.[cm]?ts$/.test(name) || /^tsconfig(\..+)?\.json$/.test(name);

// Removes the types; the result has the same length, lines and columns.
function strip(code: string, file: string) {
  const warn = process.emitWarning;
  process.emitWarning = () => {}; // "stripTypeScriptTypes is experimental": known, not news on every build.
  try {
    return stripTypeScriptTypes(code, { mode: 'strip' });
  } catch (error) {
    throw Error(`${path.relative(ROOT, file)}: ${(error as Error).message}`);
  } finally {
    process.emitWarning = warn;
  }
}

// Lists [source, output], both relative to root, for one folder.
function plan(root: string, folder: string, out: [string, string][] = []) {
  if (!fs.existsSync(path.join(root, folder))) return out;
  for (const entry of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
    const rel = path.posix.join(folder, entry.name);
    if (entry.isDirectory()) plan(root, rel, out);
    else if (entry.isFile() && !skipped(entry.name)) {
      const ext = path.extname(entry.name);
      out.push([rel, TYPESCRIPT[ext] ? rel.slice(0, -ext.length) + TYPESCRIPT[ext] : rel]);
    }
  }
  return out;
}

function build({ root = ROOT, out = path.join(root, 'app'), folders = FOLDERS, quiet = false } = {}) {
  const started = Date.now();
  const files = folders.flatMap(folder => plan(root, folder));
  const targets = new Map<string, string>();
  for (const [source, target] of files) {
    const key = target.toLowerCase(); // Windows and macOS file names ignore case.
    if (targets.has(key)) throw Error(`Both ${targets.get(key)} and ${source} would become ${target}.`);
    targets.set(key, source);
  }
  // app/ itself must be a real folder: writing through a link would change the files it points to.
  try {
    if (fs.lstatSync(out).isSymbolicLink()) throw Error(`${out} is a link; app/ must be a real folder.`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  // First remove what has no source, with names compared exactly. Doing this before writing means a
  // rename that changes only letter case (race.js to Race.js) on Windows or macOS replaces the file
  // instead of the old name passing for the new one and then being removed.
  const wanted = new Set<string>(files.map(([, target]) => path.join(out, target)));
  const base = fs.existsSync(out) ? fs.realpathSync(out) + path.sep : null;
  let removed = 0;
  const prune = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        // A link (or Windows junction) is removed as itself, never entered and never followed.
        fs.unlinkSync(full);
        removed++;
      } else if (entry.isDirectory()) {
        prune(full);
        if (!fs.readdirSync(full).length) fs.rmdirSync(full);
      } else if (!wanted.has(full)) {
        if (!fs.realpathSync(full).startsWith(base!)) throw Error(`Refusing to remove ${full}: it is outside app/.`);
        fs.rmSync(full);
        removed++;
      }
    }
  };
  if (base) prune(out);
  let written = 0;
  for (const [source, target] of files) {
    const from = path.join(root, source),
      to = path.join(out, target);
    const typescript = !!TYPESCRIPT[path.extname(source)];
    // Each output carries its source's modification time; a match means it is current.
    const stat = fs.statSync(from);
    let current = false;
    try {
      const done = fs.statSync(to);
      current = Math.abs(done.mtimeMs - stat.mtimeMs) < 1 && (typescript || done.size === stat.size);
    } catch {}
    if (current) continue;
    const data = typescript ? strip(fs.readFileSync(from, 'utf8'), from) : fs.readFileSync(from);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, data);
    fs.utimesSync(to, stat.atime, stat.mtime);
    written++;
  }
  const typescript = files.filter(([source]) => TYPESCRIPT[path.extname(source)]).length;
  if (!quiet)
    console.log(
      `app/ built: ${files.length} files (${typescript} TypeScript), ${written} written, ${removed} removed, ${Date.now() - started} ms.`
    );
  return { files: files.length, typescript, written, removed };
}

// A development run (src/main-process.cts, not packaged) loads the interface and the preload from
// app/. Builds it quietly (only changed files are written) and returns its folder.
function dev() {
  build({ quiet: true });
  return path.join(ROOT, 'app');
}

const api = { build, dev, strip, plan, FOLDERS };
module.exports = api;
export type BuildAppApi = typeof api;
if (require.main === module) build();
