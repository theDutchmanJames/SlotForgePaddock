'use strict';
import type { EvidenceRow, RawOriginal } from '../types/any-src-services.js';
const zlib: typeof import('node:zlib') = require('node:zlib'),
  T: import('./timing-integration.cjs').TimingIntegrationApi = require('./timing-integration.cjs');
const MAX = 200 * 1024 * 1024,
  CHUNK = 1024 * 1024;
function encode(value: unknown) {
  const json = JSON.stringify(value);
  if (json === undefined || Buffer.byteLength(json) > MAX)
    throw Object.assign(Error('Original evidence exceeds the preservation limit.'), { code: 'ORIGINAL_TOO_LARGE' });
  const bytes = zlib.gzipSync(json),
    chunks = [];
  for (let i = 0; i < bytes.length; i += CHUNK) chunks.push({ data: bytes.subarray(i, i + CHUNK).toString('base64') });
  return { hash: T.digest(value), encoding: 'gzip-json-chunks-v1', chunks };
}
/** The encoded part of an evidence row (what encode() returns, plus a companion's overrides): all decode() reads. */
type EncodedEvidence = Pick<EvidenceRow, 'hash' | 'baseHash' | 'encoding' | 'data' | 'chunks' | 'overrides'>;
function decode(row: EncodedEvidence) {
  let bytes;
  if (row.encoding === 'gzip-json-v1') bytes = Buffer.from(row.data!, 'base64');
  else if (
    row.encoding === 'gzip-json-chunks-v1' &&
    Array.isArray(row.chunks) &&
    row.chunks.length > 0 &&
    row.chunks.length <= 202
  ) {
    bytes = Buffer.concat(
      row.chunks.map(c => {
        if (typeof c.data !== 'string' || c.data.length > Math.ceil(CHUNK / 3) * 4)
          throw Error('Invalid original evidence chunk.');
        return Buffer.from(c.data, 'base64');
      })
    );
  } else throw Error('Unsupported original evidence encoding.');
  let value: RawOriginal = JSON.parse(zlib.gunzipSync(bytes, { maxOutputLength: MAX }).toString('utf8'));
  if (T.digest(value) !== (row.baseHash || row.hash))
    throw Object.assign(Error('Original evidence failed its integrity check.'), { code: 'ORIGINAL_INTEGRITY' });
  if (row.overrides) {
    value = { ...value, ...row.overrides };
    if (T.digest(value) !== row.hash)
      throw Object.assign(Error('Companion fields failed their integrity check.'), { code: 'ORIGINAL_INTEGRITY' });
  }
  return value;
}
// Compact projections retain no photograph strings. Fingerprint compressed evidence
// as well as its declared digest, so corruption is never hidden by a cached summary.
const summaries = new Map<string, { value: RawOriginal; bytes: number }>();
let summaryBytes = 0;
function summary(row: EncodedEvidence) {
  const key = T.digest(row);
  if (summaries.has(key)) return structuredClone(summaries.get(key)!.value);
  const value = decode(row);
  delete value.picture;
  delete value.extraPictures;
  const bytes = Buffer.byteLength(JSON.stringify(value));
  if (bytes <= 1024 * 1024) {
    while (summaries.size && (summaries.size >= 128 || summaryBytes + bytes > 4 * 1024 * 1024)) {
      const k = summaries.keys().next().value!;
      summaryBytes -= summaries.get(k)!.bytes;
      summaries.delete(k);
    }
    summaries.set(key, { value, bytes });
    summaryBytes += bytes;
  }
  return structuredClone(value);
}
const api = { encode, decode, summary };
module.exports = api;
export type SharedLibraryEvidenceApi = typeof api;
