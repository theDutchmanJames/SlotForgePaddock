'use strict';
const { slots }: import('./build.cjs').BuildModel = require('../renderer/build-model.js');
const { createHash }: typeof import('node:crypto') = require('node:crypto');
const normal = (v: unknown) =>
  String(v || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const check: (ok: unknown, message: string) => asserts ok = (ok: unknown, message: string) => {
  if (!ok) throw Error(message);
};
const specs = (p: SuggestPart): Specification[] => p.catalogue?.product?.specifications || [];
const fingerprint = (p: SuggestPart) =>
  createHash('sha256')
    .update(JSON.stringify([p.name, p.maker, p.reference, p.partType, specs(p)]))
    .digest('hex');
const sourceMap = (car: Pick<Car, 'factory' | 'technical'>, source: unknown): Specifications => {
  check(['factory', 'current'].includes(source as string), 'Choose Factory specifications or Current configuration.');
  return source === 'factory' ? car.factory || {} : car.technical || {};
};
function planInfo(value: any): import('../types/domain.js').SetupPlan { // any: untrusted IPC payload
  check(
    value &&
      ['factory', 'current'].includes(value.source) &&
      Number.isSafeInteger(value.carRevision) &&
      value.carRevision > 0,
    'Invalid setup plan source.'
  );
  return { source: value.source, carRevision: value.carRevision };
}
function sameMeasure(label: Measure, value: unknown, spec: Specification) {
  const units: Record<Measure, string[]> = {
    RPM: ['', 'rpm', 'r/min'],
    Voltage: ['', 'v', 'volt', 'volts'],
    Teeth: ['', 't', 'tooth', 'teeth'],
    Diameter: ['', 'mm']
  };
  if (
    !(units)[label].includes(
      String(spec.unit || '')
        .trim()
        .toLowerCase()
    )
  )
    return false;
  // No guessing units or interpreting ambiguous thousands separators.
  const number = (v: unknown) => (/^\d+(?:\.\d+)?$/.test(String(v).trim()) ? Number(v) : null);
  const a = number(value),
    b = number(spec.value);
  return a !== null && b !== null && a === b;
}
function target(slot: BuildSlot, technical: Specifications) {
  const value = technical[slot.field] || '';
  const numeric: [Measure, string | undefined][] =
    slot.id === 'motor'
      ? [
          ['RPM', technical.ratedRpm],
          ['Voltage', technical.ratedVoltage]
        ]
      : slot.id === 'pinionPart'
        ? [['Teeth', technical.pinion]]
        : slot.id === 'gearPart'
          ? [['Teeth', technical.gear]]
          : slot.id === 'frontTyres'
            ? [['Diameter', technical.frontDiameter]]
            : slot.id === 'rearTyres'
              ? [['Diameter', technical.rearDiameter]]
              : [];
  return { value, numeric: numeric.filter(([, v]) => v) };
}
function rank(p: SuggestPart, t: Target) {
  const text = normal(t.value),
    name = normal(p.name),
    ref = normal(p.reference);
  let score = 0;
  const reasons = [];
  if (text && text === name) {
    score += 100;
    reasons.push('Exact saved part name');
  }
  if (ref && ref.length >= 2 && text && (' ' + text + ' ').includes(' ' + ref + ' ')) {
    score += 80;
    reasons.push('Product reference appears in specifications');
  }
  const words = text.split(' ').filter(w => w.length > 2),
    matches = words.filter(w => (' ' + name + ' ').includes(' ' + w + ' '));
  if (matches.length) {
    score += matches.length * 3;
    reasons.push('Name contains ' + matches.join(', '));
  }
  for (const [label, value] of t.numeric) {
    const aliases: Record<Measure, string[]> = {
      RPM: ['rpm', 'rated rpm', 'speed', 'no load speed', 'motor rpm'],
      Voltage: ['voltage', 'rated voltage'],
      Teeth: ['teeth', 'tooth count', 'number of teeth'],
      Diameter: ['diameter', 'outer diameter', 'tyre diameter']
    };
    const candidates = specs(p).filter(s => (aliases)[label].includes(normal(s.name)));
    if (candidates.some(s => sameMeasure(label, value, s))) {
      score += 15;
      reasons.push(label + ' matches ' + value);
    } else if (candidates.length) {
      score -= 30;
      reasons.push(label + ' differs: ' + candidates.map(s => [s.value, s.unit].filter(Boolean).join(' ')).join(' / '));
    }
  }
  return { score, reasons };
}
function model(car: SuggestCar | null | undefined, parts: Iterable<SuggestPart>, source: unknown) {
  check(car, 'Car not found.');
  check(!car.rebuild?.to, 'Save new setups on the rebuilt successor car.');
  const technical = { ...sourceMap(car, source) },
    maker = String(car.maker || '').toLowerCase();
  const rows = slots
    .map(slot => ({ slot, t: target(slot, technical), count: 0, candidates: [] as Candidate[] }))
    .filter(r => r.t.value || r.t.numeric.length);
  for (const p of maker && rows.length ? parts : []) {
    if (!maker || String(p.maker || '').toLowerCase() !== maker) continue;
    for (const row of rows) {
      if (!row.slot.types.includes(p.partType!)) continue;
      const match = rank(p, row.t);
      if (match.score <= 0) continue;
      row.count++;
      row.candidates.push({
        id: p.id,
        name: p.name!,
        reference: p.reference || '',
        signature: fingerprint(p),
        reason: match.reasons.join('; '),
        score: match.score
      });
      row.candidates.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
      row.candidates.length = Math.min(row.candidates.length, 8);
    }
  }
  return {
    carId: car.id,
    carRevision: car.revision,
    source,
    maker: car.maker || '',
    technical,
    rows: rows.map(({ slot, t, count, candidates }) => ({
      slot: slot.id,
      label: slot.label,
      quantity: slot.quantity,
      specification: [t.value, ...t.numeric.map(([k, v]) => k + ': ' + v)].filter(Boolean).join(' · '),
      candidateCount: count,
      candidates: candidates.map(({ score, ...p }) => p)
    }))
  };
}
function* catalogueParts(r: Reader, maker: string): Generator<SuggestPart> {
  // Stream only matching manufacturer fields. Keep one part and eight candidates
  // per position in memory; do not hydrate photographs, stock users or the model.
  const paths = ['name', 'maker', 'reference', 'partType']
    .map(k => JSON.stringify([k]))
    .concat(JSON.stringify(['catalogue', 'product', 'specifications']));
  const query = r.db.prepare(
    `SELECT r.identity,f.path,f.json FROM records r JOIN query_records q ON q.key=r.key JOIN record_fields f ON f.record=r.key WHERE r.bucket='["parts"]' AND q.maker=? AND f.path IN (SELECT value FROM json_each(?)) ORDER BY r.key`
  );
  let part: SuggestPart | null = null;
  for (const row of query.iterate(maker, JSON.stringify(paths)) as Iterable<{ identity: string; path: string; json: string }>) {
    const id = row.identity.slice(3);
    if (part && part.id !== id) {
      yield part;
      part = null;
    }
    if (!part) part = { id };
    const keys = JSON.parse(row.path);
    let owner: Record<string, unknown> = part;
    for (const key of keys.slice(0, -1)) owner = ((owner)[key] ??= {}) as Record<string, unknown>;
    (owner)[keys.at(-1)] = JSON.parse(row.json);
  }
  if (part) yield part;
}
function plan(store: Store, p: { source?: string; carId: string }) {
  const source = p.source || 'factory';
  if (!store.deferredState)
    return {
      ...model(
        store.data.cars.find(c => c.id === p.carId) as SuggestCar | undefined,
        store.data.parts,
        source
      ),
      databaseId: store.data.id
    };
  return store.deferredState.read((r: Reader) => {
    const car = r.one('cars', p.carId) as SuggestCar | null;
    check(car, 'Car not found.');
    return { ...model(car, catalogueParts(r, (car.maker || '').toLowerCase()), source), databaseId: r.id };
  });
}
function save(db: Collection, car: Car, p: any) { // any: untrusted IPC payload
  const proposal = p.suggestion,
    fields = (require('./store.cjs') as import('./store.cjs').StoreApi).TECH_FIELDS,
    own = proposal?.specifications ?? {};
  // Values typed in Add setup replace the source's value for that position; an empty one clears it.
  check(
    own &&
      typeof own === 'object' &&
      !Array.isArray(own) &&
      Object.entries(own).every(([k, v]) => fields.includes(k) && typeof v === 'string' && v.length <= 2000),
    'Invalid setup specifications.'
  );
  const technical: Specifications = { ...sourceMap(car, proposal?.source) };
  for (const [k, v] of Object.entries(own) as [string, string][]) {
    if (v.trim()) technical[k] = v.trim();
    else delete technical[k];
  }
  check(p.carRevision === car.revision, 'The car changed. Reopen the setup suggestions.');
  check(
    Object.values(technical).some(v => typeof v === 'string' && v.trim()),
    'No specifications are saved for this source.'
  );
  check(Array.isArray(proposal.rows) && proposal.rows.length <= slots.length, 'Invalid suggested setup parts.');
  const used = new Set<string>(),
    installations = [];
  for (const row of proposal.rows) {
    const slot = slots.find(s => s.id === row?.slot);
    check(slot && !used.has(slot.id), 'Invalid or duplicate setup position.');
    used.add(slot.id);
    const part = db.parts.find(v => v.id === row.partId);
    check(
      part && slot.types.includes(part.partType!),
      'The selected catalogue part is missing or has changed type. Reopen suggestions.'
    );
    // A suggested part carries the fingerprint it was offered with; a part found by search is checked by type only.
    if (row.signature !== undefined)
      check(fingerprint(part) === row.signature, 'A selected catalogue part changed. Reopen suggestions.');
    check(
      Number.isSafeInteger(row.quantity) && row.quantity > 0 && row.quantity <= 1000,
      'Enter a whole quantity from 1 to 1000.'
    );
    const field = (require('./store.cjs') as import('./store.cjs').StoreApi).TECH_FIELDS.includes(slot.field) ? slot.field : '';
    installations.push({ partId: part.id, quantity: row.quantity, position: slot.label, field, name: part.name });
  }
  const snapshot: Specifications = { ...technical };
  for (const i of installations) if (i.field) snapshot[i.field] = i.name;
  return { technical: snapshot, installations, plan: { source: proposal.source, carRevision: car.revision } };
}
const api = { plan, model, save, fingerprint, planInfo };
module.exports = api;
export type SetupSuggestionsApi = typeof api;
type Store = import('../types/any-src-core.js').Store;
type Collection = import('../types/domain.js').Collection;
type Car = import('../types/domain.js').Car;
type Specifications = import('../types/domain.js').Specifications;
type Reader = InstanceType<import('./sqlite-query.cjs').SqliteQueryApi['Reader']>;
type BuildSlot = import('./build.cjs').BuildSlot;
/** A measurement that a position's specification and a catalogue part's specification can both state. */
type Measure = 'RPM' | 'Voltage' | 'Teeth' | 'Diameter';
/** One catalogue specification (src/catalogue-import.cjs). */
export type Specification = { name: string; value: string; unit?: string };
/** The catalogue part fields suggestions use: a stored part, or the fields streamed by catalogueParts(). */
export type SuggestPart = {
  id: string;
  name?: string;
  maker?: string;
  reference?: string;
  partType?: string;
  catalogue?: { product?: { specifications?: Specification[] } };
};
/** The car fields suggestions use. */
type SuggestCar = Pick<Car, 'id' | 'revision' | 'factory' | 'technical' | 'maker'> & {
  rebuild?: import('./workshop.cjs').RebuildLinks;
};
type Target = ReturnType<typeof target>;
/** A catalogue part offered for one position. */
type Candidate = { id: string; name: string; reference: string; signature: string; reason: string; score: number };
