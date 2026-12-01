// Optional research about the full-size car represented by a model.
// This is separate from the slotcar's maintenance and race history.
const classifications = ['Unverified', 'Real Racing Car', 'Fantasy Livery', 'Tribute Livery', 'Road / Show Car'];
const fields = ['team', 'drivers', 'event', 'year', 'raceNumber', 'qualifying', 'finish', 'history'];
/** A reference photograph as a car save sends it; the data may be a stored attachment. */
interface ResearchPhotoInput {
  id: unknown;
  name: string;
  caption?: string;
  sourceUrl?: string;
  data?: unknown;
  [key: string]: unknown;
}
/** Real-car research as a car save sends it (checked by clean()). */
interface ResearchInput {
  classification?: string;
  evidence?: unknown;
  sources?: { title?: string; url: string }[];
  photos?: ResearchPhotoInput[];
  [field: string]: unknown;
}
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}
function text(value: unknown, max: number) {
  check(typeof value === 'string' && value.length <= max, 'Invalid real-car history text.');
  return value;
}
function url(value: string) {
  text(value, 2000);
  if (!value) return '';
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw Error('Enter a complete http:// or https:// source link.');
  }
  check(
    ['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password,
    'Use an HTTP or HTTPS source link without login details.'
  );
  return value;
}
function clean(input: ResearchInput, photo: (value: unknown) => unknown, ident: (value: unknown) => string) {
  check(input && typeof input === 'object' && !Array.isArray(input), 'Invalid real-car history.');
  const classification = input.classification ?? 'Unverified';
  check(classifications.includes(classification), 'Choose a supported livery classification.');
  const out: Record<string, unknown> = { classification };
  for (const field of fields) out[field] = text(input[field] ?? '', field === 'history' ? 20000 : 500);
  out.evidence = require('../renderer/history-research-model.js').evidence(input.evidence ?? []);
  const sources = input.sources ?? [],
    photos = input.photos ?? [];
  check(Array.isArray(sources) && sources.length <= 20, 'Maximum 20 history sources.');
  out.sources = sources.map(s => {
    check(s && typeof s === 'object', 'Invalid history source.');
    const link = url(s.url);
    check(link, 'A source needs a link.');
    return { title: text(s.title ?? '', 200), url: link };
  });
  check(Array.isArray(photos) && photos.length <= 8, 'Maximum eight real-car photographs.');
  const ids = new Set();
  if (Object.hasOwn(input, 'photos'))
    out.photos = photos.map(p => {
      check(p && typeof p === 'object', 'Invalid history photograph.');
      const id = ident(p.id);
      check(!ids.has(id), 'Duplicate history photograph.');
      ids.add(id);
      const lazy: import('./lazy-assets.cjs').LazyAssetsApi = require('./lazy-assets.cjs');
      check(lazy.property(p, 'data') || p.data, 'A reference photograph needs image data.');
      return lazy.copyPhoto(
        {
          id,
          name: text(p.name, 200),
          data: null,
          caption: text(p.caption ?? '', 1000),
          sourceUrl: url(p.sourceUrl ?? '')
        },
        'data',
        p,
        photo
      );
    });
  return out;
}
function patch(current: Record<string, unknown> = {}, changes: Record<string, unknown>) {
  check(changes && typeof changes === 'object' && !Array.isArray(changes), 'Invalid real-car history.');
  const next = { ...current, ...changes };
  // Sparse edits retain unrelated research, but never retain evidence for a
  // value that was manually replaced without new supporting evidence.
  if (!Object.hasOwn(changes, 'evidence'))
    next.evidence = require('../renderer/history-research-model.js').editedEvidence(current, next, next.sources || []);
  return next;
}
const api = { classifications, fields, url, clean, patch };
module.exports = api;
export type RealHistoryApi = typeof api;
