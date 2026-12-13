// @ts-check
'use strict';
import type {
  Assembly,
  Car,
  CarEvent,
  Collection,
  CustomField,
  Document,
  Installation,
  Job,
  Part,
  Setup,
  Supply,
  Test
} from '../types/domain.js';
import type { ViewRequest, ViewToken } from '../types/view.js';
type Reader = import('./sqlite-query.cjs').Reader;
type Store = import('../types/any-src-core.js').Store;
type Planning = import('./planning.cjs').Planning;
type JobPlan = import('./planning.cjs').JobPlan;
type Focus = import('./planning.cjs').Focus;
type LaneRecord = import('./query-performance.cjs').LaneRecord;
/** An open collection; the main process attaches the race results inbox (src/result-inbox.cjs) when it has one. */
type ViewStore = Store & {
  resultInbox?: Pick<InstanceType<import('./result-inbox.cjs').ResultInboxApi['ResultInbox']>, 'read'>;
};
const queries: import('./sqlite-query.cjs').SqliteQueryApi = require('./sqlite-query.cjs'),
  { cloneJSON }: import('./json-data.cjs').JsonData = require('./json-data.cjs');
const arrays = [
  'buildDrafts',
  'supplies',
  'jobs',
  'cars',
  'parts',
  'assemblies',
  'installations',
  'setups',
  'events',
  'tests',
  'submissions',
  'choiceAliases',
  'documents',
  'views',
  'customFields'
];
// The Cars page sort: a custom field sorts by its type; a removed field falls back to Name.
function carSort(db: ViewDb, request: ViewRequest) {
  // renderer/car-sort.js has no module types; only the calls made here are typed.
  const CarSort: { valid(sort: unknown): boolean; kind(sort: string, customFields: CustomField[]): string } =
      require('../renderer/car-sort.js'),
    sort = request.sort || 'name';
  if (!CarSort.valid(sort) || (sort.startsWith('custom_') && !db.customFields.some(f => 'custom_' + f.id === sort)))
    return { sort: 'name' };
  return { sort, direction: request.sortDirection, sortKind: CarSort.kind(sort, db.customFields) };
}
/**
 * The collection's settings with every record list empty; each page fills in what it shows.
 */
function shell(db: ViewDb): ViewShell {
  return {
    schema: db.schema,
    id: db.id,
    revision: db.revision,
    catalogueRevision: db.catalogueRevision,
    settings: cloneJSON(db.settings),
    choices: cloneJSON(db.choices),
    customFields: cloneJSON(db.customFields),
    views: cloneJSON(db.views),
    choiceAliases: cloneJSON(db.choiceAliases),
    ...(Object.fromEntries(
      arrays.filter(k => !['customFields', 'views', 'choiceAliases'].includes(k)).map(k => [k, []])
    ) as Record<ViewBucket, never[]>),
    planning: { shopping: [], jobs: [], shelves: [], focus: [] },
    timing: { key: null, sessions: [] },
    club: db.club ? { id: db.club.id, replica: db.club.replica, proposals: [] } : null
  };
}
// Pages and editor contexts are projected independently. A visible page is
// never treated as the complete collection for selectors or stock checks.
function view(store: ViewStore, request: ViewRequest = {} as ViewRequest): ViewCollection {
  if (!request || typeof request !== 'object' || typeof request.page !== 'string')
    throw queries.fault('INVALID_QUERY', 'Choose a page.');
  const pages = [
    'Overview',
    'Cars',
    'Review',
    'Parts',
    'Shopping List',
    'Build from Scratch',
    'Workshop',
    'Showroom',
    'Library',
    'Connections',
    'Import & Export',
    'Settings'
  ];
  if (!pages.includes(request.page)) throw queries.fault('INVALID_QUERY', 'Unknown page.');
  for (const value of [request.offset, ...Object.values(request.detailOffsets || {})])
    if (value !== undefined && (!Number.isSafeInteger(value) || (value as number) < 0))
      throw queries.fault('INVALID_QUERY', 'Invalid page offset.');
  if (request.build) {
    for (const key of ['types', 'partIds', 'assemblyIds'])
      if (
        request.build[key] !== undefined &&
        (!Array.isArray(request.build[key]) ||
          request.build[key].length > 1000 ||
          request.build[key].some((v: unknown) => typeof v !== 'string'))
      )
        throw queries.fault('INVALID_QUERY', 'Invalid build selection.');
  }
  if (request.editor)
    for (const key of ['selected', 'matchIds'])
      if (
        request.editor[key] !== undefined &&
        (!Array.isArray(request.editor[key]) ||
          request.editor[key].length > 1000 ||
          request.editor[key].some((v: unknown) => typeof v !== 'string'))
      )
        throw queries.fault('INVALID_QUERY', 'Invalid editor selection.');
  if (!store.file || store.expectedIdentity === null)
    return { ...(store.snapshot() as ViewDb), _view: { request, compatibility: true } };
  return queries.read(store, request.token, (r: Reader) => {
    const { token, ...viewRequest } = request;
    const db = store.data as ViewDb,
      data = shell(db) as ViewCollection,
      info: ViewInfo = { request: viewRequest, token: r.token };
    data._view = info;
    if (request.page === 'Settings' && !request.editor) info.storage = store.storageUsage(r.db);
    const summary: ViewStats = r.summary();
    info.review = {
      incoming: summary.incoming,
      jobs: summary.jobs,
      due: summary.due,
      maintenance: summary.maintenance,
      club: store.pendingClubReviews()
    };
    info.ticker = {
      cars: summary.cars,
      jobs: summary.jobs,
      parts: summary.parts,
      due: summary.due,
      shopping: openShopping(r)
    };
    if (request.page === 'Cars')
      info.sourceApplications = (require('./shared-library-sources.cjs') as import('./shared-library-sources.cjs').SharedLibrarySourcesApi).otherApplications(r as never);
    info.resultInbox = store.resultInbox?.read(
      r,
      request.page === 'Review' && request.reviewTab === 'Race results' ? request.offset || 0 : null
    );
    info.historyImports = (require('./history-imports.cjs') as import('./history-imports.cjs').HistoryImportsApi).inbox(
      r,
      request.page === 'Review' && request.reviewTab === 'Historical imports' ? request.offset || 0 : null
    );
    info.timingCollection =
      (require('./timing-collection-review.cjs') as import('./timing-collection-review.cjs').TimingCollectionReviewApi).inbox(
        r,
        request.page === 'Review' && request.reviewTab === 'Timing collection'
      );
    if (
      (require('./car-merge-storage.cjs') as import('./car-merge-storage.cjs').CarMergeStorageApi).enabled() &&
      !db.club?.replica
    ) {
      const pending = (bucket: string) =>
        r.db
          .prepare(
            `SELECT count(*) n FROM records r JOIN record_fields f ON f.record=r.key AND f.path='["status"]' AND f.json='"pending"' WHERE r.bucket=?`
          )
          .get(JSON.stringify([bucket]))!.n as number;
      const proposals = pending('mergeProposals'),
        history = pending('mergeInclusions');
      info.carMerges = { proposals, history, total: proposals + history };
    }
    const addCar = (id: string | null | undefined) => {
      if (id && !data.cars.some(c => c.id === id)) {
        const c = r.one('cars', id) as Car | null;
        if (c) data.cars.push(c);
      }
    };
    if (
      request.editor &&
      (require('./editor-query.cjs') as import('./editor-query.cjs').EditorQueryApi).focused(
        request.editor.action
      )
    ) {
      // The modal replaces the page until it closes; fetch its own context only.
    } else if ((require('./view-context.cjs') as import('./view-context.cjs').ViewContextApi).extraView(db, data, r, request)) {
      // Page-specific context supplied above.
    } else if (request.page === 'Overview') {
      data.cars = r.list('cars', { collectionStatus: 'collection', archived: false, sort: 'updated', limit: 4 }).rows;
      data.events = r.list('events', { limit: 4 }).rows;
      data.jobs = r.list('jobs', { status: 'active', limit: 3 }).rows;
      data.jobs.forEach(j => addCar(j.carId));
      info.stats = summary;
      info.value =
        (require('./collection-value.cjs') as import('./collection-value.cjs').CollectionValue).summary(r);
    } else if (request.page === 'Parts') {
      // These describe the whole catalogue and scan every part. They are the same on every
      // visit until something is saved, so each is remembered for the revision.
      const {
        remember
      }: import('./revision-memory.cjs').RevisionMemory = require('./revision-memory.cjs');
      const owned = request.stockScope === 'owned';
      const used = remember(r, 'parts:used', () => {
        const used = new Map<string, number>();
        for (const row of r.db
          .prepare(
            "SELECT json_extract(aux,'$.partId') id,sum(json_extract(aux,'$.quantity')) n FROM query_records WHERE bucket='[\"installations\"]' AND json_extract(aux,'$.removed')=0 GROUP BY id"
          )
          .all() as unknown as UsedRow[])
          used.set(row.id, row.n);
        for (const row of r.db
          .prepare(
            "SELECT json_extract(c.value,'$.partId') id,sum(json_extract(c.value,'$.quantity')) n FROM query_records q,json_each(q.aux,'$.components') c WHERE q.bucket='[\"assemblies\"]' GROUP BY id"
          )
          .all() as unknown as UsedRow[])
          used.set(row.id, (used.get(row.id) || 0) + row.n);
        return used;
      });
      const overview = remember(r, 'parts:overview:' + owned, () => {
        // One row per category and part type; the drawer fronts on Parts show each type's free pieces.
        const rows = r.db
          .prepare(
            "SELECT json_extract(aux,'$.category') category,coalesce(json_extract(aux,'$.partType'),'') type,count(*) count,sum(json_extract(aux,'$.quantity')) quantity FROM query_records WHERE bucket=? " +
              (owned ? "AND json_extract(aux,'$.quantity')>0 " : '') +
              'GROUP BY category,type'
          )
          .all('["parts"]') as unknown as (Omit<PartType, 'available'> & { category: string | null })[];
        const where = new Map(
          r.db
            .prepare(
              "SELECT identity,json_extract(aux,'$.category') category,coalesce(json_extract(aux,'$.partType'),'') type FROM records r JOIN query_records q ON q.key=r.key WHERE r.bucket='[\"parts\"]'"
            )
            .all()
            .map((p): [string, [unknown, unknown]] => [(p.identity as string).slice(3), [p.category, p.type]])
        );
        const usedIn = (category: string | null, type?: string) =>
          [...used]
            .filter(([id]) => {
              const w = where.get(id);
              return !!w && w[0] === category && (type === undefined || w[1] === type);
            })
            .reduce((n, [, q]) => n + q, 0);
        const groups = new Map<string | null, PartGroup>();
        for (const row of rows) {
          let g = groups.get(row.category);
          if (!g) groups.set(row.category, (g = { category: row.category, count: 0, quantity: 0, available: 0, types: [] }));
          g.count += row.count;
          g.quantity += row.quantity;
          g.types!.push({ type: row.type, count: row.count, quantity: row.quantity, available: row.quantity - usedIn(row.category, row.type) });
        }
        return {
          groups: [...groups.values()].map((g): PartGroup => ({ ...g, available: g.quantity - usedIn(g.category) })),
          assemblies: r.db
            .prepare(
              "SELECT count(*) n FROM query_records WHERE bucket='[\"assemblies\"]' AND json_extract(aux,'$.dismantled')=0"
            )
            .get()!.n as number,
          makers: r.db
            .prepare(
              "SELECT min(json_extract(f.json,'$')) maker FROM query_records q JOIN record_fields f ON f.record=q.key AND f.path='[\"maker\"]' WHERE q.bucket='[\"parts\"]' AND q.maker<>'' " +
                (owned ? "AND json_extract(q.aux,'$.quantity')>0 " : '') +
                'GROUP BY q.maker ORDER BY q.maker'
            )
            .all()
            .map(x => x.maker as string)
        };
      });
      // Copies: the page data is handed on and must not share the remembered objects.
      info.groups = overview.groups.map(g => ({ ...g, types: g.types?.map(t => ({ ...t })) }));
      info.assemblies = overview.assemblies;
      info.partMakers = [...overview.makers];
      info.partTypes = [
        ...remember(r, 'parts:types:' + (request.partCategory || ''), () =>
          r.db
            .prepare(
              "SELECT DISTINCT json_extract(aux,'$.partType') type FROM query_records WHERE bucket='[\"parts\"]' AND (?='' OR json_extract(aux,'$.category')=?) ORDER BY type"
            )
            .all(request.partCategory || '', request.partCategory || '')
            .map(x => x.type as string | null)
            .filter(Boolean) as string[]
        )
      ];
      if (request.partCategory || request.partType || request.partMaker || request.partQuery?.trim()) {
        const result = r.list('parts', {
          owned,
          maker: request.partMaker || undefined,
          category: request.partCategory || undefined,
          partType: request.partType || undefined,
          query: request.partQuery?.trim() || '',
          offset: request.offset || 0,
          limit: 50
        });
        data.parts = result.rows;
        info.partIds = (result.rows as Part[]).map(p => p.id);
        info.available = Object.fromEntries(data.parts.map(p => [p.id, p.quantity! - (used.get(p.id) || 0)]));
        info.list = { total: result.total, nextOffset: result.nextOffset, offset: request.offset || 0, limit: 50 };
      }
    } else if (request.page === 'Review') {
      const offset = request.offset || 0,
        limit = 20;
      if (!Number.isSafeInteger(offset) || offset < 0) throw queries.fault('INVALID_QUERY', 'Invalid review page.');
      const tab = request.reviewTab || 'Incoming cars';
      let total = 0;
      if (tab === 'Timing collection') {
        total = 0;
      } else if (tab === 'Historical imports') {
        total = info.historyImports.count as number; // a SQL count
      } else if (tab === 'Race results') {
        total = (info.resultInbox?.total as number | undefined) || 0; // a SQL count
        for (const row of (info.resultInbox as { rows?: { cars: string[] }[] } | undefined)?.rows || [])
          row.cars.slice(0, 5).forEach(addCar);
      } else if (tab === 'Club changes') {
        const all: ClubProposal[] = db.club?.proposals || [],
          pending = all.filter(p => (request.reviewHistory ? p.status !== 'pending' : p.status === 'pending'));
        info.reviewedCount = all.filter(p => p.status !== 'pending').length;
        total = pending.length;
        data.club!.proposals = cloneJSON(pending.slice(offset, offset + limit));
        info.proposalContexts = {};
        for (const p of data.club!.proposals as ClubProposal[]) {
          // renderer/review-model.js has no module types; only this call is typed.
          const context = (
            require('../renderer/review-model.js') as {
              proposalContext(db: ViewDb, proposal: ClubProposal): ProposalContext;
            }
          ).proposalContext(db, p);
          info.proposalContexts[p.id] = context;
          addCar(context.carId);
        }
      } else if (tab === 'Incoming cars') {
        const pending = (db.submissions as IncomingSubmission[])
          .filter(s => s.status === 'pending')
          .flatMap(s => s.package.cars.filter(c => !s.outcomes[c.id]).map(c => ({ s, c })));
        total = pending.length;
        for (const { s, c } of pending.slice(offset, offset + limit)) {
          let sub = data.submissions.find(x => x.id === s.id);
          if (!sub) {
            sub = {
              ...Object.fromEntries(
                Object.entries(s)
                  .filter(([k]) => k !== 'package' && k !== 'outcomes')
                  .map(([k, v]) => [k, cloneJSON(v)])
              ),
              package: { ...s.package, cars: [] },
              outcomes: {}
            } as unknown as IncomingSubmission;
            data.submissions.push(sub);
          }
          sub.package.cars.push(cloneJSON(c));
          addCar(c.id);
        }
        for (const c of data.cars) {
          const installed = (
            r.list('installations', { carId: c.id, removed: false, hasField: true, limit: 200 }).rows as Installation[]
          ).filter(i => !i.removed);
          data.installations.push(...installed);
          for (const i of installed)
            if (!data.parts.some(p => p.id === i.partId)) {
              const p = r.one('parts', i.partId) as Part | null;
              if (p) data.parts.push(p);
            }
        }
      } else if (tab === 'Workshop jobs') {
        const result = r.list('jobs', { status: 'active', offset, limit });
        total = result.total;
        data.jobs = result.rows;
        data.jobs.forEach(j => addCar(j.carId));
        data.planning.jobs = cloneJSON(db.planning.jobs.filter(p => data.jobs.some(j => j.id === p.jobId)));
      } else if (tab === 'Maintenance') {
        const reminders: import('./lap-reminders.cjs').ReminderRow[] = r.reminders();
        total = reminders.length;
        data.events = reminders
          .slice(offset, offset + limit)
          .map(x =>
            (require('./lap-reminders.cjs') as import('./lap-reminders.cjs').LapRemindersApi).decorate(
              r.record(x.key) as CarEvent,
              x
            )
          );
        data.events.forEach(e => addCar(e.carId));
        data.jobs = db.jobs.filter(j => j.status === 'active' && data.cars.some(c => c.id === j.carId)).map(cloneJSON);
      } else throw queries.fault('INVALID_QUERY', 'Unknown review section.');
      info.list = { offset, limit, total, nextOffset: offset + limit < total ? offset + limit : null };
    } else if (request.page === 'Cars' && !request.carId) {
      const result = r.list('cars', {
        collectionStatus: request.collectionStatus ?? 'collection',
        query: request.query || '',
        usage: request.usage || [],
        matchAll: !!request.matchAll,
        archived: !!request.archived,
        ...carSort(db, request),
        offset: request.offset || 0,
        limit: 48
      });
      data.cars = result.rows;
      info.list = { total: result.total, nextOffset: result.nextOffset, offset: request.offset || 0, limit: 48 };
      info.activeCars = r.count('cars', { archived: false, collectionStatus: 'collection' });
      info.carCounts = {
        collection: info.activeCars,
        wishlist: r.count('cars', { archived: false, collectionStatus: 'wishlist' })
      };
      info.usage = r.db
        .prepare(
          `SELECT DISTINCT u.value FROM query_records q,json_each(q.usage) u WHERE q.bucket=? AND (EXISTS (SELECT 1 FROM record_fields f WHERE f.record=q.key AND f.path='["collectionStatus"]' AND f.json='"wishlist"'))=? ORDER BY u.value`
        )
        .all('["cars"]', request.collectionStatus === 'wishlist' ? 1 : 0)
        .map(x => x.value as string);
    } else if (request.page === 'Cars') {
      addCar(request.carId);
      if (!data.cars.length) throw queries.fault('CAR_NOT_FOUND', 'This car no longer exists.');
      info.wishlistPurchasePending = !!db.club?.proposals.some(
        (p: ClubProposal) => p.action === 'car.purchase' && p.status === 'pending' && p.payload!.id === request.carId
      );
      const section = request.section || 'Overview';
      // Counts for the side menu on every section; Timing and service figures for the overview cards.
      info.carFigures = (require('./car-figures.cjs') as import('./car-figures.cjs').CarFiguresApi).figures(
        r,
        request.carId
      );
      if (section === 'Overview') {
        const c = data.cars.find(c => c.id === request.carId);
        info.rebuildLinks = {};
        for (const kind of ['from', 'to']) {
          const edge = (c?.rebuild as Record<string, { id: string } | undefined> | undefined)?.[kind];
          if (edge) {
            const related = r.one('cars', edge.id) as Car | null;
            if (related) {
              const entry = { id: related.id, name: related.name };
              if (Object.hasOwn(related, 'picture'))
                (require('./lazy-assets.cjs') as import('./lazy-assets.cjs').LazyAssetsApi).copyProperty(entry, 'picture', related);
              info.rebuildLinks[kind] = entry;
            }
          }
        }
        data.jobs = r.list('jobs', { carId: request.carId, status: 'active', limit: 1 }).rows;
        info.maintenance = r.list('events', { carId: request.carId, types: ['maintenance'], limit: 2 }).rows;
      }
      if (section === 'Performance') {
        info.originalHistoryCount =
          (require('./shared-library-originals.cjs') as import('./shared-library-originals.cjs').SharedLibraryOriginalsApi).count(
            r,
            request.carId
          );
        const timing = request.historyView
          ? { records: [], lanes: [] as LaneRecord[], background: true }
          : (require('./query-timing.cjs') as import('./query-timing.cjs').QueryTimingApi).page(
              r,
              request.carId,
              request.sessionOffset || 0
            );
        info.timing = timing;
        data.timing.sessions = timing.records;
        const tests = r.list('tests', { carId: request.carId, offset: request.offset || 0, limit: 20 });
        data.tests = tests.rows;
        data.setups = [...new Set<string>(data.tests.map(t => t.setupId).filter(Boolean) as string[])]
          .map(id => r.one('setups', id) as Setup | null)
          .filter(Boolean) as Setup[];
        info.history = { offset: request.offset || 0, limit: 20, total: tests.total, nextOffset: tests.nextOffset };
        // renderer/pace-model.js has no module types; only this call is typed.
        const manual = (require('../renderer/pace-model.js') as { laneRecords(db: unknown, carId: string): LaneRecord[] }).laneRecords(
          {
            ...data,
            timing: { sessions: [] },
            tests: (require('./page-query.cjs') as import('./page-query.cjs').PageQueryApi)
              .relatedIds(r, 'tests', request.carId)
              .map(id => r.one('tests', id) as Test)
          },
          request.carId
        );
        info.lanes = [...timing.lanes, ...manual].sort(
          (a, b) =>
            a.kind.localeCompare(b.kind) ||
            a.track.localeCompare(b.track) ||
            a.trackKey.localeCompare(b.trackKey) ||
            a.lane.localeCompare(b.lane, undefined, { numeric: true })
        );
        info.timing = { ...timing, records: undefined, lanes: undefined };
      }
      if (['Overview', 'History', 'Maintenance'].includes(section)) {
        const result = r.list('events', {
          carId: request.carId,
          types: section === 'Maintenance' ? ['maintenance', 'modification', 'installation', 'removal'] : undefined,
          offset: request.offset || 0,
          limit: section === 'Overview' ? 8 : 50
        });
        data.events = result.rows;
        if (section !== 'Overview')
          info.history = { total: result.total, nextOffset: result.nextOffset, offset: request.offset || 0, limit: 50 };
      }
      if (section === 'Setups') {
        const result = r.list('setups', { carId: request.carId, offset: request.offset || 0, limit: 24 });
        data.setups = result.rows;
        info.history = { ...result, rows: undefined, offset: request.offset || 0, limit: 24 };
      }
      if (section === 'Photos & documents') {
        const result = r.list('documents', { carId: request.carId, limit: 50, offset: request.offset || 0 });
        data.documents = (result.rows as Document[]).map(
          d =>
            Object.fromEntries(
              Object.keys(d)
                .filter(k => k !== 'data')
                .map(k => [k, d[k]])
            ) as Document
        );
        info.history = { total: result.total, nextOffset: result.nextOffset, offset: request.offset || 0, limit: 50 };
      }
    }
    if (
      !(
        request.editor &&
        (require('./editor-query.cjs') as import('./editor-query.cjs').EditorQueryApi).focused(
          request.editor.action
        )
      ) &&
      request.page === 'Parts' &&
      request.partsTab === 'Stock' &&
      request.stockScope !== 'shopping' &&
      request.partId
    ) {
      const h = (require('./view-context.cjs') as import('./view-context.cjs').ViewContextApi).helpers(db, data, r);
      h.add('parts', request.partId);
      const result = r.list('installations', {
        partId: request.partId,
        offset: request.detailOffsets?.partHistory || 0,
        limit: 50
      });
      data.installations = result.rows;
      info.partHistory = {
        pager: 'partHistory',
        offset: request.detailOffsets?.partHistory || 0,
        limit: 50,
        total: result.total,
        nextOffset: result.nextOffset
      };
      data.installations.forEach(i => addCar(i.carId));
      data.assemblies = db.assemblies
        .filter(a => !a.dismantled && a.components.some((c: { partId: string }) => c.partId === request.partId))
        .map(a => r.one('assemblies', a.id) as Assembly);
      data.planning.shopping = cloneJSON(db.planning.shopping.filter(s => s.partId === request.partId));
    }
    (require('./view-context.cjs') as import('./view-context.cjs').ViewContextApi).editor(db, data, r, request);
    const eq: import('./editor-query.cjs').EditorQueryApi = require('./editor-query.cjs');
    data.planning.jobs = eq.relatedPlanning<JobPlan>(
      r,
      'jobs',
      'jobId',
      data.jobs.map(j => j.id)
    );
    data.planning.focus = eq.relatedPlanning<Focus>(
      r,
      'focus',
      'carId',
      data.cars.map(c => c.id)
    );
    return data;
  }).value;
}
const api = { view, shell };
module.exports = api;
export type ViewQueryApi = typeof api;
/** A record in page data: the whole record, or only the fields that page or editor needs. */
export type Projected<T> = Partial<T> & { id: string };
/** The record lists pages fill in, with whole records or projections. */
export type ViewBucket =
  | 'cars'
  | 'parts'
  | 'assemblies'
  | 'installations'
  | 'jobs'
  | 'setups'
  | 'tests'
  | 'events'
  | 'documents'
  | 'supplies'
  | 'submissions'
  | 'buildDrafts';
/** A pending submission (an incoming package from another app) as the Review page reads it. */
export type IncomingSubmission = import('../types/domain.js').Submission;
/** A proposal from the club (Review > Club changes). */
export type { ClubProposal } from '../types/domain.js';
type ClubProposal = import('../types/domain.js').ClubProposal;
/**
 * The page data (db in the interface): the collection's shape, with each record list holding only what
 * the page on screen shows, and the page's own figures in _view.
 */
export interface ViewCollection extends Omit<Collection, ViewBucket | 'planning'> {
  cars: Projected<Car>[];
  parts: Projected<Part>[];
  assemblies: Projected<Assembly>[];
  installations: Projected<Installation>[];
  jobs: Projected<Job>[];
  setups: Projected<Setup>[];
  tests: Projected<Test>[];
  events: Projected<CarEvent>[];
  documents: Projected<Document>[];
  supplies: Projected<Supply>[];
  submissions: IncomingSubmission[];
  buildDrafts: { id: string; [key: string]: unknown }[];
  planning: Planning;
  _view: ViewInfo;
}
/** The collection view() reads (the store's data), with planning typed. */
export type ViewDb = Omit<Collection, 'planning'> & { planning: Planning };
/** shell(): the page data before the page's figures are added. */
export type ViewShell = Omit<ViewCollection, '_view'> & { _view?: ViewInfo };
/** A page of a list: where it starts, its size, how many in all, and where the next page starts. */
export interface Pager {
  offset: number;
  limit: number;
  total: number;
  nextOffset: number | null;
  /** Which of a page's lists this pages (request.detailOffsets key). */
  pager?: string;
}
/** How a club proposal reads on the Review page (renderer/review-model.js proposalContext). */
export interface ProposalContext {
  carId?: string;
  name?: string;
  detail?: string;
  [key: string]: unknown;
}
/** A car page's Timing figures (View.timing): the session page's totals, or a background read for the history view. */
export type CarTiming = (
  | Omit<import('./query-timing.cjs').TimingPage, 'records' | 'lanes'>
  | { background: boolean }
) & { records?: import('./query-timing.cjs').TimingSessionRecord[]; lanes?: LaneRecord[] };
type ShoppingProjection = ReturnType<import('./shopping-query.cjs').ShoppingQueryApi['project']>;
type ShoppingDemand = import('./shopping-demand-query.cjs').ShoppingDemandQueryApi;
/**
 * The page's own figures (_view; View in types/view.d.ts): what view() and src/view-context.cjs put there.
 * Each page fills in only its own parts.
 */
export interface ViewInfo {
  token?: ViewToken;
  /** The request that produced this view (without its token). */
  request?: Record<string, unknown>;
  editor?: boolean;
  compatibility?: boolean;
  /** The page's main list. */
  list?: Pager;
  /** Overview: the collection's totals. */
  stats?: ViewStats;
  /** Review badges. */
  review?: { incoming: number; jobs: number; due: number; maintenance: number; club: number };
  /** The figures in the header's timing ticker, on every page: cars, open jobs, part records owned, reminders due, shopping lines to buy. */
  ticker?: { cars: number; jobs: number; parts: number; due: number; shopping: number };
  /** Races recorded by another SlotForge application than Timing: source ID → session ID → application (Cars page). */
  sourceApplications?: Record<string, Record<string, string>>;
  resultInbox?: ReturnType<InstanceType<import('./result-inbox.cjs').ResultInboxApi['ResultInbox']>['read']>;
  historyImports?: ReturnType<import('./history-imports.cjs').HistoryImportsApi['inbox']>;
  timingCollection?: ReturnType<import('./timing-collection-review.cjs').TimingCollectionReviewApi['inbox']>;
  carMerges?: { proposals: number; history: number; total: number };
  /** Settings: disk use. */
  storage?: ReturnType<Store['storageUsage']>;
  /** Overview: the collection's value. */
  value?: ReturnType<import('./collection-value.cjs').CollectionValue['summary']>;
  /** Parts: the categories, and the counts and choices the filters offer. */
  groups?: PartGroup[];
  /** Parts: assemblies not dismantled; Assemblies tab: how many in all. */
  assemblies?: number;
  partMakers?: string[];
  partTypes?: string[];
  partIds?: string[];
  /** Quantity available of each part shown, by part id. */
  available?: Record<string, number>;
  /** Cars: active cars in the collection; Showroom: active cars. */
  activeCars?: number;
  carCounts?: { collection: number; wishlist: number };
  /** Cars and Showroom: the usage labels in use. */
  usage?: string[];
  reviewedCount?: number;
  proposalContexts?: Record<string, ProposalContext>;
  wishlistPurchasePending?: boolean;
  carFigures?: ReturnType<import('./car-figures.cjs').CarFiguresApi['figures']>;
  rebuildLinks?: Record<string, { id: string; name: string; picture?: unknown }>;
  /** Car overview: recent maintenance; Workshop: reminders with lap progress. */
  maintenance?: CarEvent[];
  originalHistoryCount?: ReturnType<import('./shared-library-originals.cjs').SharedLibraryOriginalsApi['count']>;
  timing?: CarTiming;
  lanes?: LaneRecord[];
  /** Car sections: the section's list pager. */
  history?: Pager & { rows?: undefined };
  partHistory?: Pager;
  reminders?: Pager;
  jobCounts?: { active: number; closed: number };
  recentTotal?: number;
  reminderTotal?: number;
  showroomChoices?: { id: string; name?: string }[];
  allShowroomChoices?: import('./page-query.cjs').CarSummary[];
  galleryIds?: string[];
  featuredId?: string;
  viewerTiming?: import('./view-context.cjs').ViewerTiming | null;
  shoppingFinder?: { makers: string[]; total: number; items: ReturnType<import('./view-context.cjs').ViewContextApi['partChoice']>[] };
  catalogueMakers?: string[];
  rebuild?: ReturnType<import('./page-query.cjs').PageQueryApi['rebuild']>;
  buildIds?: string[];
  shopping?: Pick<ShoppingProjection, 'makers' | 'suppliers' | 'counts' | 'listCounts' | 'totals'> & {
    sources: ReturnType<ShoppingDemand['sources']>;
    conflicts: ReturnType<ShoppingDemand['conflicts']>;
  };
  shoppingRequirements?: ReturnType<import('./shopping-requirements.cjs').ShoppingRequirementsApi['preview']>;
  partSuggestions?: import('./editor-query.cjs').Suggestions;
  supplySuggestions?: import('./editor-query.cjs').Suggestions;
  carCustomChoices?: Record<string, string[]>;
  /** Compare pace: every measured run. */
  paceRuns?: import('./query-timing.cjs').PaceRun[];
}
/**
 * Shopping lines still to buy: not deleted, and not done. Done is the checklist's own flag when it has one,
 * otherwise received ≥ quantity (shopping-checklist.cjs). Counted in SQL so no page loads the shopping list.
 */
function openShopping(r: Reader): number {
  const field = (path: string) => `(SELECT f.json FROM record_fields f WHERE f.record=r.key AND f.path='${path}')`;
  return (
    r.db
      .prepare(
        `SELECT count(*) n FROM records r WHERE r.bucket='["planning","shopping"]'
         AND coalesce(${field('["purchase","checklist","deleted"]')},'false')<>'true'
         AND coalesce(${field('["purchase","checklist","done"]')},
           CASE WHEN coalesce(CAST(${field('["received"]')} AS REAL),0)>=coalesce(CAST(${field('["quantity"]')} AS REAL),1) THEN 'true' ELSE 'false' END)<>'true'`
      )
      .get() as { n: number }
  ).n;
}
/** The collection's totals (Reader.summary(); View.stats on Overview, and the Review badges). */
export interface ViewStats {
  cars: number;
  parts: number;
  catalogue: number;
  available: number;
  jobs: number;
  incoming: number;
  maintenance: number;
  due: number;
}
/** One part category on the Parts page (View.groups). */
export interface PartGroup {
  category: string | null;
  /** Parts in the category. */
  count: number;
  /** Their quantity in stock. */
  quantity: number;
  /** Quantity not fitted or reserved by an assembly. */
  available: number;
  /** The same figures for each part type in the category ('' for parts without a type). */
  types?: PartType[];
}
/** One part type inside a PartGroup. */
export interface PartType {
  type: string;
  count: number;
  quantity: number;
  available: number;
}
/** A part's quantity in use. */
interface UsedRow {
  id: string;
  n: number;
}
