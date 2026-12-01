'use strict';
/** A collection reader (src/sqlite-query.cjs): its database and record lookup. */
interface Reader {
  db: import('node:sqlite').DatabaseSync;
  record(key: string, options?: { assetHandle?: boolean }): unknown;
}
// Use existing indexed scalar fields. Receipt polling must not hydrate every
// submitted package or car, especially when those packages contain photos.
function find(reader: Reader, packageId: string): LocalSubmission | null {
  const row = reader.db
    .prepare(
      `SELECT f.record FROM record_fields f JOIN records r ON r.key=f.record
 WHERE f.path='["package","packageId"]' AND f.json=? AND length(f.json)<=512 AND r.bucket='["submissions"]' LIMIT 1`
    )
    .get(JSON.stringify(packageId));
  return row ? (reader.record(row.record as string, { assetHandle: true }) as LocalSubmission) : null;
}
function origin(reader: Reader, sourceId: string, timingCarId: string) {
  const row = reader.db
    .prepare(
      `SELECT src.record FROM record_fields src JOIN records r ON r.key=src.record
 JOIN record_fields items ON items.record=src.record AND items.path='["localTransfer","items"]'
 JOIN json_each(items.json) item
 LEFT JOIN record_fields decision ON decision.record=src.record AND decision.path=json_array('outcomes',json_extract(item.value,'$.paddockCarId'),'decision')
 WHERE src.path='["localTransfer","sourceId"]' AND src.json=? AND length(src.json)<=512 AND r.bucket='["submissions"]'
 AND json_extract(item.value,'$.timingCarId')=? AND coalesce(decision.json,'')<>'"reject"' LIMIT 1`
    )
    .get(JSON.stringify(sourceId), timingCarId);
  if (!row) return null;
  const sub = reader.record(row.record as string, { assetHandle: true }) as LocalSubmission & { localTransfer: LocalTransfer };
  return { sub, item: sub.localTransfer.items.find(i => i.timingCarId === timingCarId) };
}
const api = { find, origin };
module.exports = api;
export type QueryLocalLibrary = typeof api;
/** One car of a local transfer from Timing (a submission's localTransfer.items[]). */
export interface LocalTransferItem {
  timingCarId: string;
  paddockCarId?: string;
  [key: string]: unknown;
}
export interface LocalTransfer {
  sourceId?: string;
  transferId?: string;
  hash?: string;
  items: LocalTransferItem[];
  [key: string]: unknown;
}
/** A stored submission (an incoming package), as far as these lookups read it. */
export interface LocalSubmission {
  id: string;
  localTransfer?: LocalTransfer;
  [key: string]: unknown;
}
