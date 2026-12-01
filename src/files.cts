const fs: typeof import('node:fs') = require('node:fs');
const path: typeof import('node:path') = require('node:path');
const { randomUUID }: typeof import('node:crypto') = require('node:crypto');
function readJSON(file: string, maxBytes = 256 * 1024 * 1024) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw Error('Invalid JSON file limit.');
  const fd = fs.openSync(file, 'r'),
    chunks = [];
  let total = 0;
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw Error('Choose a JSON file.');
    const tooLarge = () => Error(`File exceeds ${maxBytes / (1024 * 1024)} MB.`);
    if (stat.size > maxBytes) throw tooLarge();
    // Bound the read itself as well as the stat: the file may grow while open.
    for (;;) {
      const chunk = Buffer.alloc(Math.min(65536, maxBytes - total + 1)),
        size = fs.readSync(fd, chunk, 0, chunk.length, null);
      if (!size) break;
      total += size;
      if (total > maxBytes) throw tooLarge();
      chunks.push(chunk.subarray(0, size));
    }
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    } catch {
      throw Error('Save the JSON file as UTF-8 text.');
    }
    try {
      return JSON.parse(text);
    } catch {
      throw Error('Invalid JSON. Choose the completed .json file without Markdown code fences.');
    }
  } finally {
    fs.closeSync(fd);
  }
}
function sameFile(a: string, b: string) {
  const normal = (p: string) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  if (normal(a) === normal(b)) return true;
  if (fs.existsSync(a) && fs.existsSync(b)) {
    const x = fs.statSync(a),
      y = fs.statSync(b);
    return x.dev === y.dev && x.ino === y.ino;
  }
  return false;
}
function exportBytes(destination: string, bytes: string | NodeJS.ArrayBufferView, protectedFiles: string[] = []) {
  if (protectedFiles.some(file => sameFile(file, destination)))
    throw new Error('Choose an export location outside the live database files.');
  const temp = path.join(path.dirname(destination), '.slotforge-export-' + randomUUID() + '.tmp');
  let fd;
  try {
    fd = fs.openSync(temp, 'wx');
    fs.writeFileSync(fd, bytes);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(temp, destination);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
  return { path: destination };
}
function exportJSON(destination: string, content: unknown, protectedFiles: string[] = []) {
  const text = (require('./json-encoding.cjs') as import('./json-encoding.cjs').JsonEncodingApi).boundedStringify(
    content,
    256 * 1024 * 1024,
    'JSON export exceeds 256 MiB. Use a portable backup, or export fewer cars.'
  );
  return exportBytes(destination, text, protectedFiles);
}
const api = { readJSON, exportJSON, exportBytes, sameFile };
module.exports = api;
export type FilesApi = typeof api;
