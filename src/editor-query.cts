'use strict';
// Editor identities are typed; a part ID is never searched through car history.
import type { CustomField } from '../types/domain.js';
type Reader = import('./sqlite-query.cjs').Reader;
const groups = {
  cars: [
    'factory-specs',
    'edit-car',
    'main-photo',
    'add-photo',
    'photo-focus',
    'viewer-photo-focus',
    'add-test',
    'attach-document'
  ],
  parts: ['edit-part', 'part-appearance', 'delete-part', 'receive-stock', 'install-stock'],
  supplies: ['edit-supply', 'archive-supply', 'delete-supply'],
  jobs: ['edit-job', 'open-job', 'job-plan', 'job-note', 'job-photo'],
  setups: ['compare-setup', 'apply-setup'],
  tests: ['test-snapshot'],
  documents: ['guide-edit', 'guide-remove', 'remove-document'],
  assemblies: ['assembly-photo', 'install-assembly', 'remove-assembly', 'replace-assembly', 'dismantle-assembly']
};
/** The record list an editor action edits, if it edits a record. */
const bucket = (action: string) => (Object.keys(groups) as EditorBucket[]).find(k => groups[k].includes(action));
const focused = (action: string) =>
  [
    'factory-specs',
    'add-part',
    'edit-part',
    'part-appearance',
    'add-supply',
    'edit-supply',
    'archive-supply',
    'delete-supply',
    'edit-job',
    'job-plan',
    'job-note',
    'shop-new-list',
    'shop-rename-list',
    'add-car',
    'edit-car',
    'main-photo',
    'add-photo',
    'delete-photo',
    'make-main-photo',
    'delete-main-photo',
    'photo-focus',
    'viewer-photo-focus',
    'add-test',
    'attach-document',
    'remove-document',
    'guide-add',
    'guide-edit',
    'guide-remove'
  ].includes(action);
// Remembered per revision (see revision-memory.cjs): opening Add part again does not rescan the catalogue.
function suggestions(r: Reader, section: 'parts' | 'supplies'): Suggestions {
  return (require('./revision-memory.cjs') as import('./revision-memory.cjs').RevisionMemory).remember(
    r,
    'suggestions:' + section,
    () => scanSuggestions(r, section)
  );
}
function scanSuggestions(r: Reader, section: 'parts' | 'supplies'): Suggestions {
  const fields =
    section === 'parts'
      ? ['name', 'maker', 'location', 'material', 'partType', 'category']
      : ['maker', 'location', 'partType'];
  const rows = r.db
    .prepare(
      `SELECT f.path,f.json FROM record_fields f JOIN records r ON r.key=f.record WHERE r.bucket=? AND f.path IN (SELECT value FROM json_each(?)) GROUP BY f.path,f.json ORDER BY f.path,f.json`
    )
    .all(JSON.stringify([section]), JSON.stringify(fields.map(k => JSON.stringify([k]))));
  const result: Suggestions = Object.fromEntries(fields.map(k => [k, [] as string[]]));
  for (const row of rows) {
    const value: unknown = JSON.parse(row.json as string);
    if (typeof value === 'string' && value) (result[JSON.parse(row.path as string)[0]] as string[]).push(value);
  }
  // Preserve category-specific custom part types without reading whole parts.
  if (section === 'parts')
    result.typesByCategory = r.db
      .prepare(
        `SELECT DISTINCT json_extract(c.json,'$') category,json_extract(t.json,'$') partType FROM records r JOIN record_fields c ON c.record=r.key AND c.path='["category"]' JOIN record_fields t ON t.record=r.key AND t.path='["partType"]' WHERE r.bucket='["parts"]' AND t.json<>'""' ORDER BY category,partType`
      )
      .all() as unknown as CategoryPartType[];
  return result;
}
/** The planning records of one section (planning.jobs, planning.focus) whose field is one of the ids. */
function relatedPlanning<T = PlanningRecord>(r: Reader, section: string, field: string, ids: string[]): T[] {
  if (!ids.length) return [];
  return r.db
    .prepare(
      `SELECT r.key FROM records r JOIN record_fields f ON f.record=r.key WHERE r.bucket=? AND f.path=? AND json_extract(f.json,'$') IN (SELECT value FROM json_each(?)) ORDER BY CAST(substr(r.identity,7) AS INTEGER)`
    )
    .all(JSON.stringify(['planning', section]), JSON.stringify([field]), JSON.stringify(ids))
    .map(row => r.record(row.key as string, { assetHandle: true }) as T);
}
/** The values in use for each choice-type custom field, by field id. */
function customChoices(r: Reader, definitions: CustomField[]): Record<string, string[]> {
  const ids = definitions.filter(f => f.type === 'choice').map(f => f.id);
  if (!ids.length) return {};
  const rows = r.db
    .prepare(
      `SELECT f.path,f.json FROM records r JOIN record_fields f ON f.record=r.key WHERE r.bucket='["cars"]' AND f.path IN (SELECT value FROM json_each(?)) GROUP BY f.path,f.json ORDER BY f.path,f.json`
    )
    .all(JSON.stringify(ids.map(id => JSON.stringify(['custom', id]))));
  const result: Record<string, string[]> = {};
  for (const row of rows) {
    const id: string = JSON.parse(row.path as string)[1],
      value: unknown = JSON.parse(row.json as string);
    if (typeof value === 'string' && value) (result[id] ??= []).push(value);
  }
  return result;
}
const api = { bucket, focused, suggestions, relatedPlanning, customChoices };
module.exports = api;
export type EditorQueryApi = typeof api;
/** A record list an editor action can edit. */
export type EditorBucket = keyof typeof groups;
/** A part type used in a category (part suggestions only). */
export interface CategoryPartType {
  category: string;
  partType: string;
}
/** suggestions(): the values already used in each text field of parts or supplies. */
export interface Suggestions {
  [field: string]: string[] | CategoryPartType[] | undefined;
  typesByCategory?: CategoryPartType[];
}
/** A planning entry (a job plan, a focus entry and so on), as stored. */
export type PlanningRecord = Record<string, unknown>;
