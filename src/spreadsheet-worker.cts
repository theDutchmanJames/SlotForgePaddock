'use strict';
require('./typescript-dev.cjs'); // Development: load converted .cts files (see that file).
type Fields = import('./spreadsheet-fields.cjs').SpreadsheetFieldsApi;
type Parser = import('./spreadsheet-parser.cjs').SpreadsheetParser;
/** A spreadsheet to read (spreadsheet-parser.cjs parse()). */
interface ParseInput {
  bytes: Parameters<Parser['parse']>[0];
  extension: string;
  options?: Parameters<Parser['parse']>[2];
}
/** A mapped worksheet to compare with the collection's cars. */
interface PreviewInput {
  file: string;
  /** The collection the import was started for. */
  expected: import('../types/any-src-services.js').PictureIdentity | null;
  customFields: Parameters<Fields['fields']>[0];
  workbook: { sheets: Parameters<Fields['mapRows']>[0][] };
  config: Parameters<Fields['mapRows']>[1] & { sheet: number };
}
type Job = { method: 'parse'; p: ParseInput } | { method: 'preview'; p: PreviewInput };
type SqlValue = import('node:sqlite').SQLOutputValue;
/** A car as the preview query reads it (its identity fields, straight from the saved record). */
type CarRow = {
  key: string;
  id: string;
  name: SqlValue;
  maker: SqlValue;
  reference: SqlValue;
  number: SqlValue;
  revision: SqlValue;
  archived: SqlValue;
  collectionStatus: SqlValue;
};
type PreviewRow = ReturnType<Fields['mapRows']>[number] & {
  key?: string;
  candidates?: { id: string; name: unknown; revision: unknown; archived: boolean; wishlist: boolean }[];
  duplicate?: boolean;
  choice?: string;
  fields?: string[];
};
// parentPort and workerData are set in the worker, the only place this file reads them.
const {
  Worker,
  isMainThread,
  parentPort,
  workerData
}: {
  Worker: typeof import('node:worker_threads').Worker;
  isMainThread: boolean;
  parentPort: import('node:worker_threads').MessagePort;
  workerData: Job;
} = require('node:worker_threads');
const fields: Fields = require('./spreadsheet-fields.cjs'),
  P: import('./catalogue-picture-requests.cjs').CataloguePictureRequestsApi = require('./catalogue-picture-requests.cjs');
function preview(p: PreviewInput) {
  return P.withReader({ file: p.file }, (r, active) => {
    P.identity(active, p.expected);
    const available = fields.fields(p.customFields),
      sheet = p.workbook.sheets[p.config.sheet];
    if (!sheet) throw Error('Choose a worksheet');
    const rows: PreviewRow[] = fields.mapRows(sheet, p.config, available),
      lookup = new Map<string, CarRow[]>(),
      within = new Map<string, number>();
    const names = ['name', 'maker', 'reference', 'number', 'revision', 'archived', 'collectionStatus'];
    const records = r.db
      .prepare(
        `SELECT r.key,substr(r.identity,4) id,${names.map(k => `(SELECT json_extract(f.json,'$') FROM record_fields f WHERE f.record=r.key AND f.path='["${k}"]') AS ${k}`).join(',')} FROM records r WHERE r.bucket='["cars"]'`
      )
      .all() as CarRow[];
    const identity = (c: { name?: unknown; maker?: unknown; reference?: unknown; number?: unknown }) =>
      c.maker && c.reference
        ? 'ref:' + JSON.stringify([fields.normal(c.maker), fields.normal(c.reference)])
        : c.number
          ? 'number:' + fields.normal(c.number)
          : 'name:' + fields.normal(c.name);
    for (const car of records) {
      const key = identity(car),
        found = lookup.get(key) || [];
      found.push(car);
      lookup.set(key, found);
    }
    for (const row of rows) {
      const key = identity(row.data);
      within.set(key, (within.get(key) || 0) + 1);
      row.key = key;
    }
    for (const row of rows) {
      row.candidates = (lookup.get(row.key!) || []).slice(0, 20).map(c => ({
        id: c.id,
        name: c.name,
        revision: c.revision,
        archived: !!c.archived,
        wishlist: c.collectionStatus === 'wishlist'
      }));
      row.duplicate = within.get(row.key!)! > 1;
      delete row.key;
      row.choice = row.errors.length || row.candidates.length || row.duplicate ? 'skip' : 'new';
      row.fields = available
        .filter((f: { id: string }) => {
          const [a, b] = f.id.split('.');
          // A field id with a dot names a group (technical, factory...), which mapRows() makes an object.
          return b ? Object.hasOwn((row.data[a] as Record<string, unknown> | undefined) || {}, b) : Object.hasOwn(row.data, a);
        })
        .map((f: { id: string }) => f.id);
    }
    return { active, rows };
  });
}
function run(method: 'parse', p: ParseInput): Promise<ReturnType<Parser['parse']>>;
function run(method: 'preview', p: PreviewInput): Promise<ReturnType<typeof preview>>;
function run(method: Job['method'], p: ParseInput | PreviewInput) {
  return new Promise<unknown>((resolve, reject) => {
    const worker = new Worker(__filename, {
      workerData: { method, p },
      resourceLimits: { maxOldGenerationSizeMb: 256 }
    });
    let done = false;
    const finish = (error: unknown, value?: unknown) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      worker.terminate();
      error ? reject(error) : resolve(value);
    };
    const timer = setTimeout(
      () => finish(Error('Spreadsheet processing timed out. Export just the car table and try again.')),
      30000
    );
    worker.once('message', (m: { value?: unknown; error?: string; code?: string }) => finish(m.error ? Object.assign(Error(m.error), { code: m.code }) : null, m.value));
    worker.once('error', (e: Error) => finish(e));
    worker.once('exit', (code: number) => {
      if (!done) finish(Error('Spreadsheet processing stopped (' + code + '). Try a smaller file.'));
    });
  });
}
if (!isMainThread) {
  try {
    let value;
    if (workerData.method === 'parse')
      value = require('./spreadsheet-parser.cjs').parse(
        workerData.p.bytes,
        workerData.p.extension,
        workerData.p.options
      );
    else if (workerData.method === 'preview') value = preview(workerData.p);
    else throw Error('Unknown spreadsheet operation');
    parentPort.postMessage({ value });
  } catch (e) {
    parentPort.postMessage({ error: (e as Error).message, code: (e as NodeJS.ErrnoException).code });
  }
}
const api = { run, preview };
module.exports = api;
export type SpreadsheetWorkerApi = typeof api;
