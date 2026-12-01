'use strict';
// Lap-based service reminders: "replace the braids every 500 laps".
//
// A maintenance record can carry nextDueLaps (and/or a nextDue date). The reminder is due
// when the car has driven that many laps since the day the work was done. Laps come from:
// - race sessions from SlotForge Timing stored in this collection, read from the same lap
//   index as Timing's own counters (withdrawn and uncorrected sessions excluded, merged cars
//   included). Sessions without a known date are left out. This is Paddock's own count per
//   task; it is separate from Timing's single "laps since service" counter, and
// - the lap count of manual track tests (see manualSince for which ones count).
const domain: { today(date?: Date): string } = require('../renderer/domain.js');

const MAX_LAPS = 1000000;

/** Validates the interval entered in "Record work". Empty means no lap reminder. */
function interval(value: any) { // any: untrusted IPC payload
  if (value === undefined || value === null || value === '') return undefined;
  const n = typeof value === 'string' && /^\s*\d+\s*$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(n) || n < 1 || n > MAX_LAPS) {
    throw Object.assign(Error(`Enter the laps as a whole number from 1 to ${MAX_LAPS.toLocaleString('en')}.`), {
      code: 'INVALID_FIELD'
    });
  }
  return n;
}

/**
 * Counting starts at the beginning of the day the work was done (local time). So a race
 * that evening counts, even when the work is entered afterwards; a race earlier that same
 * day counts too, which errs on the side of servicing a little early.
 */
function since(event: WorkRecord) {
  const recorded = Date.parse(event.date);
  const day = event.performedDate || (Number.isFinite(recorded) ? domain.today(new Date(recorded)) : '');
  const start = new Date(`${day}T00:00:00`);
  return Number.isFinite(start.getTime()) ? start.toISOString() : null;
}

/**
 * Manual tests are logged in Paddock itself, so their order against the work record is known
 * when the work was logged on the day it was done: only tests recorded after it count. So
 * "tested, serviced, logged it" starts at 0 instead of being due again at once. Work logged
 * later for an earlier day keeps the whole-day rule, as the order can't be known then.
 */
function manualSince(event: WorkRecord) {
  const recorded = Date.parse(event.date);
  if (!Number.isFinite(recorded)) return since(event);
  const loggedOn = domain.today(new Date(recorded));
  if (event.performedDate && event.performedDate !== loggedOn) return since(event);
  return new Date(recorded).toISOString();
}

/** A manual test's lap count, read exactly as "Record test" validated it (text such as "25"). */
function testLaps(value: unknown) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

/** Laps of manual track tests per reminder, for tests recorded at or after its start. */
function manualLaps(reader: Reader, wanted: LapWanted[]) {
  const counts = new Map<string, number>(wanted.map(w => [w.key, 0]));
  const cars = [...new Set<string>(wanted.map(w => w.carId))];
  if (!cars.length) return counts;
  const rows = reader.db
    .prepare(
      `SELECT q.car_id carId,json_extract(l.json,'$') laps,json_extract(d.json,'$') date
    FROM query_records q
    JOIN record_fields l ON l.record=q.key AND l.path='["laps"]'
    JOIN record_fields d ON d.record=q.key AND d.path='["date"]'
    WHERE q.bucket='["tests"]' AND q.car_id IN (SELECT value FROM json_each(?))`
    )
    .all(JSON.stringify(cars)) as { carId: string; laps: unknown; date: string }[];
  for (const w of wanted) {
    const from = w.manualFrom || w.from;
    const start = from ? Date.parse(from) : -Infinity;
    for (const row of rows) {
      if (row.carId !== w.carId) continue;
      const at = Date.parse(row.date);
      if (Number.isFinite(at) && at >= start) counts.set(w.key, counts.get(w.key)! + testLaps(row.laps));
    }
  }
  return counts;
}

// Every page view reads the reminder summary, so the last count is kept until the collection
// changes. The reader's token (database, revision, change epoch) changes with every save,
// including new Timing results, so a stale count is never used.
let lastCount: { key: string; counts: Map<string, number> } | null = null;

/** Laps driven since each reminder's work: {key → laps}. One pass for all reminders. */
function count(reader: Reader, wanted: LapWanted[]): Map<string, number> {
  const key = reader.file && reader.token ? JSON.stringify([reader.file, reader.token, wanted]) : null;
  if (key && lastCount?.key === key) return new Map<string, number>(lastCount.counts);
  const timing: Map<string, number> = (
    require('./shared-library-timing-read.cjs') as import('./shared-library-timing-read.cjs').SharedLibraryTimingReadApi
  ).datedLapCounts(reader, wanted);
  const manual = manualLaps(reader, wanted);
  const counts = new Map<string, number>(wanted.map(w => [w.key, (timing.get(w.key) || 0) + (manual.get(w.key) || 0)]));
  if (key) lastCount = { key, counts: new Map<string, number>(counts) };
  return counts;
}

/**
 * Adds lap progress to reminder rows from Reader.reminders() and sorts them: anything due
 * (date passed or laps reached) first, then by date, then by laps left.
 */
function attach(
  reader: Reader,
  rows: ReminderInput[],
  day = domain.today(),
  { counter = count }: { counter?: (reader: Reader, wanted: LapWanted[]) => Map<string, number> } = {}
): ReminderRow[] {
  const wanted = [];
  for (const row of rows) {
    if (row.laps === null || row.laps === undefined) {
      row.laps = null;
      continue;
    }
    const event = reader.record(row.key, { assetHandle: true }) as CarEvent | null;
    if (event) wanted.push({ key: row.key, carId: event.carId, from: since(event), manualFrom: manualSince(event) });
  }
  const counts = wanted.length ? counter(reader, wanted) : new Map<string, number>();
  for (const row of rows) {
    if (row.laps === null) continue;
    const every = Number(row.laps),
      laps = counts.get(row.key) || 0;
    (row as unknown as ReminderRow).laps = { driven: laps, interval: every, reached: laps >= every };
  }
  // Every row now has its progress (or null).
  return (rows as unknown as ReminderRow[]).sort(
    (a, b) =>
      Number(due(b, day)) - Number(due(a, day)) ||
      (a.due || '9999-12-31').localeCompare(b.due || '9999-12-31') ||
      left(a) - left(b) ||
      a.key.localeCompare(b.key)
  );
}
const left = (row: ReminderRow) => (row.laps ? row.laps.interval - row.laps.driven : Number.MAX_SAFE_INTEGER);

/**
 * Adds the lap progress to a maintenance record read for the screen (a fresh copy from the
 * database, not the stored collection). lapStatus is for display only and never saved.
 */
function decorate<E extends CarEvent | null>(event: E, row: Pick<ReminderRow, 'laps'> | null | undefined) {
  if (event && row?.laps) event.lapStatus = { ...row.laps };
  return event;
}

/** Whether a reminder row is due now (date reached or laps reached). */
function due(row: Pick<ReminderRow, 'laps' | 'due'>, day = domain.today()) {
  return !!(row.laps?.reached || (row.due && row.due <= day));
}

const api = { interval, since, manualSince, testLaps, manualLaps, count, attach, decorate, due, MAX_LAPS };
module.exports = api;
export type LapRemindersApi = typeof api;
type Reader = InstanceType<import('./sqlite-query.cjs').SqliteQueryApi['Reader']>;
type CarEvent = import('../types/domain.js').CarEvent;
/** A maintenance record's dates: when it was saved (ISO time) and, if entered, the day the work was done. */
export type WorkRecord = { date: string; performedDate?: unknown };
/** One reminder to count laps for: since `from` for Timing sessions, since `manualFrom` for manual tests. */
export type LapWanted = { key: string; carId: string; from: string | null; manualFrom?: string | null };
/** Laps driven since the work against the reminder's interval. */
export type LapProgress = { driven: number; interval: number; reached: boolean };
/**
 * A reminder row from Reader.reminders(): the newest maintenance record per car and task.
 * `laps` holds the lap interval as read from the database (a number, or null for none) until
 * attach() replaces it with the progress.
 */
/** A reminder with its lap progress (attach()). */
export type ReminderRow = { key: string; due: string; carId: string; laps: LapProgress | null };
/** A reminder as attach() takes it: `laps` is the lap interval, or null for a date-only reminder. */
export type ReminderInput = Omit<ReminderRow, 'laps' | 'carId'> & { carId?: string; laps?: number | null };
