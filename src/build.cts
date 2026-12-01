const { randomUUID }: typeof import('node:crypto') = require('node:crypto');
const w: import('./workshop.cjs').WorkshopApi = require('./workshop.cjs');
const Model: BuildModel = require('../renderer/build-model.js');
const Performance: PerformanceModel = require('../renderer/performance-model.js');
const purchasing: import('./purchasing.cjs').PurchasingApi = require('./purchasing.cjs');
const check: (ok: unknown, message: string) => asserts ok = (ok: unknown, message: string) => {
  if (!ok) throw Error(message);
};
const object = (v: unknown) => v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max: number) => typeof v === 'string' && v.length <= max;
const id = (v: unknown) =>
  typeof v === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(v) && !Object.hasOwn(Object.prototype, v) && v !== 'prototype';
function validateData(d: any) { // any: untrusted IPC payload
  check(object(d), 'Invalid build.');
  (require('./rebuild.cjs') as import('./rebuild.cjs').RebuildApi).validatePlan(d.rebuild);
  for (const [k, max] of [
    ['name', 200],
    ['maker', 200],
    ['scale', 200],
    ['notes', 20000]
  ] as [string, number][])
    check(text(d[k], max), 'Invalid build ' + k + '.');
  check(typeof d.saveSetup === 'boolean', 'Invalid setup preference.');
  Performance.clean(d.performance);
  Performance.baseline(d.performanceBaseline);
  if (d.gearing !== undefined) {
    check(object(d.gearing), 'Invalid build gearing.');
    for (const key of ['pinion', 'gear'])
      check(
        d.gearing[key] === '' || (text(d.gearing[key], 16) && Model.toothCount(d.gearing[key])),
        'Enter a positive whole tooth count for ' + (key === 'pinion' ? 'the pinion.' : 'the crown / axle gear.')
      );
  }
  check(
    Array.isArray(d.usage) && d.usage.length <= 100 && d.usage.every((v: unknown) => text(v, 160)),
    'Invalid build usage labels.'
  );
  check(
    Array.isArray(d.parts) && d.parts.length <= 100 && Array.isArray(d.assemblies) && d.assemblies.length <= 25,
    'Choose at most 100 part assignments and 25 assemblies.'
  );
  const keys = new Set<string>(),
    slots = new Set<string>();
  for (const row of d.parts) {
    check(object(row) && id(row.key) && !keys.has(row.key) && id(row.partId), 'Invalid build part identity.');
    keys.add(row.key);
    check(Number.isSafeInteger(row.quantity) && row.quantity > 0, 'Choose a positive whole quantity.');
    check(row.slot === '' || Model.slots.some(s => s.id === row.slot), 'Invalid build position.');
    if (row.slot) {
      check(!slots.has(row.slot), 'Choose one assignment per diagram position.');
      slots.add(row.slot);
    }
    check(text(row.position, 160) && text(row.name, 200), 'Invalid build part description.');
  }
  const assemblies = new Set<string>();
  for (const a of d.assemblies) {
    check(
      object(a) && id(a.id) && !assemblies.has(a.id) && text(a.name, 200) && text(a.signature, 100000),
      'Invalid build assembly.'
    );
    assemblies.add(a.id);
  }
  return d;
}
function cleanData(input: any): BuildData { // any: untrusted IPC payload
  validateData(input);
  return {
    name: input.name.trim(),
    maker: input.maker.trim(),
    scale: input.scale.trim(),
    notes: input.notes,
    usage: [...new Set<string>(input.usage.map((v: string) => v.trim()).filter(Boolean))],
    saveSetup: input.saveSetup,
    ...(input.rebuild ? { rebuild: (require('./json-data.cjs') as import('./json-data.cjs').JsonData).cloneJSON(input.rebuild as RebuildPlan) } : {}),
    gearing: { pinion: input.gearing?.pinion.trim() || '', gear: input.gearing?.gear.trim() || '' },
    performance: Performance.clean(input.performance),
    performanceBaseline: Performance.baseline(input.performanceBaseline),
    parts: input.parts.map((r: BuildPart) =>
      Object.fromEntries(['key', 'partId', 'quantity', 'slot', 'position', 'name'].map(k => [k, r[k as keyof BuildPart]])) as BuildPart
    ),
    assemblies: input.assemblies.map((a: BuildAssembly) => ({ id: a.id, name: a.name, signature: a.signature }))
  };
}
function validateDrafts(db: Collection) {
  check(Array.isArray(db.buildDrafts) && db.buildDrafts.length <= 100, 'Invalid build drafts.');
  const ids = new Set<string>();
  for (const draft of db.buildDrafts as BuildDraft[]) {
    check(
      object(draft) && id(draft.id) && !ids.has(draft.id) && text(draft.created, 100) && text(draft.updated, 100),
      'Invalid build draft.'
    );
    ids.add(draft.id);
    validateData(draft.data);
  }
  // Drafts are plans: missing or no-longer-available inventory is checked when building, not on unrelated edits.
}
function plan(db: Collection, p: any): BuildPlan { // any: untrusted IPC payload
  const data = cleanData(p.data);
  check(data.name, 'Enter a name for your new car.');
  if (p.draftId) {
    const draft = (db.buildDrafts as BuildDraft[]).find(d => d.id === p.draftId);
    check(draft, 'This draft no longer exists. Start a new build or reload a saved draft.');
    check(
      (draft.data.rebuild?.jobId || null) === (data.rebuild?.jobId || null) &&
        (draft.data.rebuild?.carId || null) === (data.rebuild?.carId || null),
      'This draft belongs to a different build or rebuild job. Reopen the correct draft.'
    );
  }
  const rebuild = (require('./rebuild.cjs') as import('./rebuild.cjs').RebuildApi).plan(db, data);
  check(
    data.parts.length || data.assemblies.length || rebuild?.rows.length,
    'Choose at least one inventory part, reused part or assembly.'
  );
  const rows: BuildRow[] = [],
    claimed = new Set<string>(),
    totals = new Map<string, number>();
  const claim = (field: string) => {
    if (field) {
      check(
        !claimed.has(field),
        'More than one selection occupies ' +
          (Model.slots.find(s => s.field === field)?.label || field) +
          '. Remove the overlapping assignment or assembly.'
      );
      claimed.add(field);
    }
  };
  for (const row of rebuild?.rows || []) {
    claim(row.field);
    rows.push(row);
  }
  for (const selected of data.assemblies) {
    const a = db.assemblies.find(a => a.id === selected.id && !a.dismantled);
    check(a, 'An assembly is missing or dismantled. Remove it from the build.');
    check(!a.carId, a.name + ' is already installed on a car. Only stored assemblies can be used.');
    check(
      Model.signature(a) === selected.signature,
      a.name + ' has changed. Remove and select it again to review its current components.'
    );
    for (const component of a.components as AssemblyComponent[]) {
      const part = db.parts.find(p => p.id === component.partId);
      check(part, 'An assembly component is missing.');
      claim(component.field);
      rows.push({
        partId: part.id,
        name: part.name,
        quantity: component.quantity,
        field: component.field,
        position: component.position,
        assemblyId: a.id,
        assemblyName: a.name
      });
    }
  }
  for (const selected of data.parts) {
    const part = db.parts.find(p => p.id === selected.partId);
    check(part, (selected.name || 'Selected part') + ' no longer exists. Remove or replace it.');
    check(
      !w.assemblyForPart(db, part.id),
      part.name + ' belongs to an assembly. Select the complete assembly or dismantle it first.'
    );
    const slot = Model.slots.find(s => s.id === selected.slot),
      field = slot?.field || '';
    claim(field);
    totals.set(part.id, (totals.get(part.id) || 0) + selected.quantity);
    check(
      totals.get(part.id)! <= w.available(db, part),
      part.name + ' has insufficient available stock for this build.'
    );
    rows.push({
      partId: part.id,
      name: part.name,
      quantity: selected.quantity,
      field,
      position: slot?.label || selected.position || 'Additional part'
    });
  }
  const gearing = Model.gearing(
    {
      ...data,
      parts: [
        ...data.parts,
        ...(rebuild?.rows || [])
          .filter(r => ['pinionPart', 'gearPart'].includes(r.field))
          .map(r => ({ partId: r.partId, slot: r.field }))
      ]
    },
    db
  );
  return {
    revision: db.revision,
    data,
    rows,
    ...(rebuild
      ? {
          rebuild: {
            name: rebuild.car.name,
            returnedPieces: w
              .active(db)
              .filter(
                i =>
                  i.carId === rebuild.car.id &&
                  !data.rebuild!.reuse.includes(i.id) &&
                  !data.rebuild!.assemblies.includes(i.assemblyId)
              )
              .reduce((n: number, i) => n + i.quantity, 0)
          }
        }
      : {}),
    gearing: { pinion: gearing.pinion.value, gear: gearing.gear.value },
    pieces: rows.reduce((n, r) => n + r.quantity, 0)
  };
}
function mutate(db: Collection, action: string, p: any, remember: (car: Car) => void): string { // any: untrusted IPC payload
  check(
    p.revision === db.revision,
    'The database changed. Refresh stock and review this build again; your selections are kept.'
  );
  if (action === 'build.draft.delete') {
    check(
      db.buildDrafts.some((d: BuildDraft) => d.id === p.id),
      'Draft not found.'
    );
    check(!db.buildDrafts.find((d: BuildDraft) => d.id === p.id).data.rebuild, 'Cancel this rebuild from its Workshop job.');
    purchasing.cancelBuild(db, p.id, new Date().toISOString());
    db.buildDrafts = db.buildDrafts.filter((d: BuildDraft) => d.id !== p.id);
    return p.id;
  }
  if (action === 'build.draft.save') {
    const data = cleanData(p.data),
      stamp = new Date().toISOString();
    const draft: Partial<BuildDraft> & { id: string } | undefined = p.id ? db.buildDrafts.find((d: BuildDraft) => d.id === p.id) : { id: randomUUID(), created: stamp };
    check(draft, 'Draft not found.');
    check(
      !data.rebuild ||
        db.jobs.some(
          j =>
            j.id === data.rebuild!.jobId &&
            j.carId === data.rebuild!.carId &&
            j.status === 'active' &&
            j.kind === 'general' &&
            j.category === 'rebuild'
        ),
      'This rebuild job is closed or missing.'
    );
    check(
      !draft.data ||
        ((draft.data.rebuild?.jobId || null) === (data.rebuild?.jobId || null) &&
          (draft.data.rebuild?.carId || null) === (data.rebuild?.carId || null)),
      'A saved draft cannot become an unrelated build or rebuild.'
    );
    check(
      !data.rebuild || !db.buildDrafts.some((d: BuildDraft) => d.id !== draft.id && d.data.rebuild?.jobId === data.rebuild!.jobId),
      'This rebuild already has a draft. Open that draft before saving.'
    );
    Object.assign(draft, { data, updated: stamp });
    if (!p.id) db.buildDrafts.unshift(draft);
    syncShopping(db, draft as BuildDraft, stamp);
    return draft.id;
  }
  check(action === 'build.create', 'Unknown build action.');
  check(p.confirmed === true, 'Review and confirm the parts to fit before saving.');
  const preview = plan(db, p),
    d = preview.data,
    stamp = new Date().toISOString();
  const car: Car = {
    id: randomUUID(),
    revision: 1,
    created: stamp,
    updated: stamp,
    name: d.name,
    maker: d.maker,
    scale: d.scale,
    privateNotes: d.notes,
    usage: d.usage,
    tags: [],
    technical: {},
    factory: {},
    photos: [],
    custom: {},
    ownership: 'Owned',
    availability: 'Available'
  };
  db.cars.push(car);
  (require('./rebuild.cjs') as import('./rebuild.cjs').RebuildApi).complete(db, preview, car);
  for (const a of d.assemblies)
    w.installAssembly(
      db,
      db.assemblies.find(item => item.id === a.id)!,
      car.id
    );
  for (const r of preview.rows.filter(r => !r.assemblyId && !r.reuse))
    w.addInstallation(db, car.id, r.partId, r.quantity, r.field, r.position);
  for (const key of ['pinion', 'gear'] as const) if ((preview.gearing)[key]) (car.technical)[key] = (preview.gearing)[key];
  if (Performance.keys.some(key => d.performance[key] && d.performance[key] !== 'Unknown'))
    for (const key of Performance.keys) if (d.performance[key]) (car.technical)[key] = d.performance[key];
  const installations = w
    .active(db)
    .filter(i => i.carId === car.id)
    .map(i => ({
      partId: i.partId,
      name: db.parts.find(p => p.id === i.partId)!.name,
      quantity: i.quantity,
      field: i.field,
      position: i.position,
      ...(i.assemblyId
        ? { assemblyId: i.assemblyId, assemblyName: db.assemblies.find(a => a.id === i.assemblyId)!.name }
        : {})
    }));
  const event = (type: string, title: string) =>
    db.events.unshift({
      id: randomUUID(),
      carId: car.id,
      type,
      title,
      date: stamp,
      notes: '',
      technical: (require('./json-data.cjs') as import('./json-data.cjs').JsonData).cloneJSON(car.technical),
      installations: (require('./json-data.cjs') as import('./json-data.cjs').JsonData).cloneJSON(installations)
    });
  event('created', 'Built from scratch');
  if (d.saveSetup) {
    db.setups.unshift({
      id: randomUUID(),
      carId: car.id,
      name: 'As built',
      date: stamp,
      track: '',
      notes: '',
      technical: (require('./json-data.cjs') as import('./json-data.cjs').JsonData).cloneJSON(car.technical),
      installations: (require('./json-data.cjs') as import('./json-data.cjs').JsonData).cloneJSON(installations)
    });
    event('setup', 'Saved As built');
  }
  remember(car);
  for (const line of db.planning.shopping.filter(
    (s: ShoppingLine) => s.buildId === p.draftId || (d.rebuild && s.buildId && s.jobId === d.rebuild.jobId)
  )) {
    line.buildCarId = car.id;
    line.buildName = car.name;
  }
  for (const draft of db.buildDrafts.filter(
    (draft: BuildDraft) => draft.id === p.draftId || (d.rebuild && draft.data.rebuild?.jobId === d.rebuild.jobId)
  ))
    (require('./shopping-requirements.cjs') as import('./shopping-requirements.cjs').ShoppingRequirementsApi).build(db, draft, stamp, 'completed');
  if (p.draftId) db.buildDrafts = db.buildDrafts.filter((d: BuildDraft) => d.id !== p.draftId);
  if (d.rebuild) db.buildDrafts = db.buildDrafts.filter((draft: BuildDraft) => draft.data.rebuild?.jobId !== d.rebuild!.jobId);
  return car.id;
}
function syncShopping(db: Collection, draft: BuildDraft, stamp: string) {
  for (const row of draft.data.parts) {
    const part = db.parts.find(p => p.id === row.partId);
    check(part, 'A selected part no longer exists. Remove it from the plan.');
    check(!w.assemblyForPart(db, part.id), 'Choose the complete assembly rather than its component stock.');
  }
  (require('./shopping-requirements.cjs') as import('./shopping-requirements.cjs').ShoppingRequirementsApi).build(db, draft, stamp);
}
const api = { validateDrafts, plan, mutate };
module.exports = api;
export type BuildApi = typeof api;
type Collection = import('../types/domain.js').Collection;
type Car = import('../types/domain.js').Car;
type Assembly = import('../types/domain.js').Assembly;
type ShoppingLine = import('./planning.cjs').ShoppingLine;
type AssemblyComponent = import('./workshop.cjs').AssemblyComponent;
type RebuildPlan = import('./rebuild.cjs').RebuildPlan;
/** A diagram position in the build editor (renderer/build-model.js slots). */
export type BuildSlot = { id: string; label: string; field: string; quantity: number; types: string[] };
/** A gear's tooth count: the one typed in, else the one read from the chosen part's catalogue specifications. */
export type ToothCount = { value: string; automatic: string; manual: boolean; partName: string };
/** renderer/build-model.js, shared with the build editor. */
export type BuildModel = {
  slots: BuildSlot[];
  blank(): Omit<BuildData, 'rebuild' | 'performance' | 'performanceBaseline'>;
  signature(a: Assembly): string;
  toothCount(value: unknown): string;
  gearing(
    data: { parts: { partId: string; slot: string }[]; assemblies: { id: string }[]; gearing?: { pinion: string; gear: string } },
    db: Pick<Collection, 'parts' | 'assemblies'>
  ): Record<'pinion' | 'gear', ToothCount>;
};
/** Motor and tyre figures for the performance estimate, by field name (renderer/performance-model.js). */
export type PerformanceInputs = Record<string, string>;
/** renderer/performance-model.js: the parts the main process uses. */
type PerformanceModel = {
  keys: string[];
  clean(input: unknown): PerformanceInputs;
  baseline(input: unknown): PerformanceInputs | null;
};
/** A stock part assigned to a build, optionally at a diagram position (`slot`, or '' for none). */
export type BuildPart = { key: string; partId: string; quantity: number; slot: string; position: string; name: string };
/** A stored assembly chosen for a build; `signature` is its components when chosen (BuildModel.signature). */
export type BuildAssembly = { id: string; name: string; signature: string };
/** A build plan as the build editor saves it (validated by validateData). */
export type BuildData = {
  name: string;
  maker: string;
  scale: string;
  notes: string;
  usage: string[];
  saveSetup: boolean;
  rebuild?: RebuildPlan;
  gearing: { pinion: string; gear: string };
  performance: PerformanceInputs;
  performanceBaseline: PerformanceInputs | null;
  parts: BuildPart[];
  assemblies: BuildAssembly[];
};
/**
 * A saved build plan (Collection.buildDrafts). A rebuild's first draft has no performance figures yet
 * (BuildModel.blank); cleanData fills them in on the next save.
 */
export type BuildDraft = {
  id: string;
  created: string;
  updated: string;
  data: Omit<BuildData, 'performance' | 'performanceBaseline'> & Partial<Pick<BuildData, 'performance' | 'performanceBaseline'>>;
};
/** One part the build fits: from stock, from an assembly, or reused from the original car of a rebuild. */
export type BuildRow = {
  partId: string;
  name: string | undefined;
  quantity: number;
  field: string;
  position: string;
  assemblyId?: string;
  assemblyName?: string;
  reuse?: boolean;
  installationId?: string;
};
/** What build.preview shows and build.create fits. */
export type BuildPlan = {
  revision: number;
  data: BuildData;
  rows: BuildRow[];
  rebuild?: { name: string; returnedPieces: number };
  gearing: { pinion: string; gear: string };
  pieces: number;
};
