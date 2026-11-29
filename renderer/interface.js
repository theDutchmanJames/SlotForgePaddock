// Shared presentation for the Timing-inspired collection and workshop interface.
// Rendering uses the existing data and action handlers; no preview records live here.
const uiIcons = {
  archive: '<path d="M3 4h18v4H3zM5 8v12h14V8M10 12h4"/>',
  restore: '<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',
  shopping:
    '<path d="M3 3h2l3 12h11l3-9H6M8 15l-1 3h13"/><circle cx="9" cy="21" r="1"/><circle cx="19" cy="21" r="1"/>',
  flag: '<path d="M5 21V3m0 1c5-3 9 3 15 0v10c-6 3-10-3-15 0"/><path d="M10 3v10m5-8v10M5 9c5-3 9 3 15 0"/>',
  home: '<path d="m3 10 9-7 9 7v10H3zM9 20v-7h6v7"/>',
  showroom: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M1 6v12M23 6v12M5 15l4-4 4 4 3-2 3 3"/>',
  library: '<path d="M4 3v18M8 3v18M12 3v18M16 4l5 16M3 7h10M3 17h10"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m9 3 6 0 1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z"/>',
  transfer: '<path d="M3 7h17l-4-4M21 17H4l4 4M20 7l-4 4M4 17l4-4"/>',
  history: '<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6M12 7v5l4 2"/>',
  identity:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="10" r="2"/><path d="M5 16c0-4 6-4 6 0M14 9h4M14 13h4"/>',
  setup: '<path d="M4 3v6m0 4v8M12 3v10m0 4v4M20 3v2m0 4v12M1 9h6M9 17h6M17 5h6"/>',
  photos:
    '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="2"/><path d="m3 17 5-5 5 5 4-7 4 7"/>',
  timer: '<circle cx="12" cy="14" r="8"/><path d="M9 2h6M12 2v4m6 1 2-2M12 10v5l3 2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M7 14h3M14 14h3M7 18h3"/>',
  palette:
    '<path d="M12 3a9 9 0 1 0 0 18h2a2 2 0 0 0 0-4h-1a2 2 0 0 1 0-4h5c4 0 4-9-6-9z"/><circle cx="7" cy="9" r="1"/><circle cx="11" cy="6" r="1"/><circle cx="16" cy="7" r="1"/>',
  bookmark: '<path d="M5 3h14v18l-7-4-7 4z"/>',
  banner: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M7 14h10M7 17h6"/>',
  edit: '<path d="m4 16 12-12 4 4L8 20H4zM14 6l4 4"/>',
  next: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  inbox: '<path d="M3 4h18v16H3zM3 13h5l2 3h4l2-3h5"/>',
  upload: '<path d="M12 17V3m-5 5 5-5 5 5M4 17v4h16v-4"/>',
  assembly: '<path d="m3 7 4-2 4 2v5l-4 2-4-2zm10 0 4-2 4 2v5l-4 2-4-2zM8 16l4-2 4 2v5l-4 2-4-2z"/>',
  gear: '<circle cx="12" cy="12" r="4"/><path d="M9 3h6v3l3 2 3-1v6l-3 1-1 3 1 3-6 1-1-3-3-1-3 1-2-6 3-1 1-3z"/>'
};
const uiPageIcons = {
  Review: 'inbox',
  Overview: 'home',
  Showroom: 'showroom',
  Cars: 'car',
  Parts: 'box',
  'Shopping List': 'shopping',
  'Build from Scratch': 'car',
  Workshop: 'tool',
  Library: 'library',
  Connections: 'share',
  'Import & Export': 'transfer',
  Settings: 'settings'
};
const uiSectionIcons = {
  'Overview': 'grid',
  'Identity & ownership': 'identity',
  'Technical & parts': 'gear',
  'Setups': 'setup',
  'Maintenance': 'tool',
  'Real Car History': 'history',
  'Performance': 'timer',
  'Photos & documents': 'photos',
  'History': 'history'
};
const uiSettingsSections = [
  ['Appearance', 'palette'],
  ['Welcome banner', 'banner'],
  ['Database', 'database'],
  ['Custom fields', 'list'],
  ['Saved views', 'bookmark']
];
let settingsSection = 'Appearance';
function uiTile(name, tone = 'accent') {
  return `<span class="section-icon tone-${tone}">${icon(name)}</span>`;
}
function uiPanelIcon(title) {
  if (/work|maintenance|service|job/i.test(title)) return 'tool';
  if (/config|gear|motor|technical|transmission|chassis|factory/i.test(title)) return 'gear';
  if (/histor|activity|recorded/i.test(title)) return 'history';
  if (/photo|document/i.test(title)) return 'photos';
  if (/theme|colour/i.test(title)) return 'palette';
  if (/welcome/i.test(title)) return 'banner';
  if (/database|backup/i.test(title)) return 'database';
  if (/club|connect|submi/i.test(title)) return 'share';
  if (/stock|inventory|part|component|assembl/i.test(title)) return 'box';
  if (/view/i.test(title)) return 'bookmark';
  return 'list';
}
function uiHeading(title, subtitle, actions) {
  return `<div class="page-head"><div class="page-heading">${uiTile(uiPageIcons[page] || 'car', page === 'Shopping List' ? 'shopping' : ['Workshop', 'Review'].includes(page) ? 'amber' : page === 'Connections' ? 'blue' : 'accent')}<div><h1>${esc(title)}</h1>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}</div></div><div class="actions">${actions}${QuickLinksUI.button()}</div></div>`;
}
function uiPanel(title, body, className = '') {
  return `<section class="panel section-panel${className ? ' ' + esc(className) : ''}"><div class="panel-heading"><h2>${icon(uiPanelIcon(title))}${esc(title)}</h2></div><div class="panel-content">${body}</div></section>`;
}
function uiSectionHeading(title, action = '') {
  return `<div class="section-heading"><h2>${esc(title)}</h2><div class="actions">${action}</div></div>`;
}
// Overview: the latest car and the welcome on top, the workbench below, then activity,
// recent cars and the collection value. The look follows SlotForge Timing's Home.
function homeDigits(value) {
  const text = String(value ?? 0);
  return `<span class="home-digits" aria-label="${esc(text)}">${[...text].map(ch => `<i aria-hidden="true">${esc(ch)}</i>`).join('')}</span>`;
}
function homeFeature(c) {
  if (!c)
    return `<section class="home-feature no-photo"><div class="home-feature-photo">${icon('car')}</div><div class="home-feature-copy"><span class="home-kicker">Your garage</span><h2 class="home-feature-name">No cars yet</h2><span class="home-feature-sub">The car you changed last is parked here.</span></div></section>`;
  // With a photo: the broadcast look of the Showroom (photo fills the card, caption bottom left).
  if (c.picture) return homeBroadcastFeature(c);
  const meta = [c.maker, c.scale].filter(Boolean).join(' · '),
    sub = [c.updated ? 'Updated ' + date(c.updated) : '', c.number].filter(Boolean).join(' · ');
  return `<section class="home-feature${c.picture ? '' : ' no-photo'}">${c.picture ? `<span class="home-feature-backdrop" aria-hidden="true"><img src="${esc(thumbnailSource(c.picture))}" alt="" decoding="async"></span>` : ''}<div class="home-feature-photo">${c.picture ? `<img src="${esc(c.picture)}" alt="" data-focus-car="${esc(c.id)}" data-focus-photo="main" decoding="async">` : icon('car')}</div><div class="home-feature-copy"><span class="home-kicker">Latest in the garage</span>${meta ? `<span class="home-feature-meta">${esc(meta)}</span>` : ''}<h2 class="home-feature-name">${esc(c.name)}</h2>${sub ? `<span class="home-feature-sub">${esc(sub)}</span>` : ''}<div class="home-feature-actions">${btn('Open car ' + icon('next'), 'open-car', 'primary', c.id)}${btn(icon('showroom') + ' Visit the Showroom', 'nav', 'outline', 'Showroom')}</div></div></section>`;
}
function homeBroadcastFeature(c) {
  return `<section class="home-feature tvb-garage"><div class="home-feature-photo"><img src="${esc(c.picture)}" alt="" data-focus-car="${esc(c.id)}" data-focus-photo="main" decoding="async"></div><div class="tvb-shade"></div><div class="tvb-cover-bug"><span class="tvb-live">Latest in the garage</span>${c.updated ? `<span class="tvb-chip">Updated ${esc(date(c.updated))}</span>` : ''}</div><div class="home-feature-copy tvb-garage-copy">${broadcastPlate(c)}<h2 class="tvb-name">${esc(c.name)}</h2><p class="tvb-sub">${broadcastSub(c)}</p><div class="home-feature-actions">${btn('Open car ' + icon('next'), 'open-car', 'primary', c.id)}${btn(icon('showroom') + ' Visit the Showroom', 'nav', 'tvb-ctl', 'Showroom')}</div></div></section>`;
}
function homeJobCards(jobs) {
  return `<div class="home-jobs">${jobs
    .map(j => {
      const c = db.cars.find(c => c.id === j.carId) || { name: 'Unknown car' },
        image = ShowroomModel.photos(c)[0],
        category = JobTypes.get(j.category),
        plan = jobPlan(j.id),
        steps = plan.checklist,
        done = steps.filter(s => s.done).length,
        overdue = plan.targetDate && plan.targetDate < slotforgeDomain.today(),
        note =
          j.log.filter(e => e.action !== 'job.edit').at(-1)?.note ||
          j.notes ||
          (j.kind === 'general' ? 'No work instructions added yet.' : 'Work towards the saved configuration.');
      const bar = !steps.length
        ? '<i></i>'
        : steps.length > 12
          ? `<i class="part" style="--done:${Math.round((done / steps.length) * 100)}%"></i>`
          : steps.map(s => `<i class="${s.done ? 'done' : ''}"></i>`).join('');
      const when = [
        plan.priority + ' priority',
        plan.targetDate ? (overdue ? 'Overdue · ' : 'Target ') + date(plan.targetDate) : ''
      ].filter(Boolean);
      return `<article class="home-card home-job job-tone-${category.tone}" data-action="open-job" data-id="${esc(j.id)}" aria-label="Resume ${esc(j.name)} for ${esc(c.name)}"><header><span class="home-chip">${icon(category.icon)}${esc(category.label)}</span><span class="home-job-status${plan.waiting ? ' waiting' : ''}"><span class="home-dot"></span>${plan.waiting ? 'Waiting for parts' : 'Active'}</span></header><div class="home-job-body"><span class="home-job-photo">${image ? `<img src="${esc(thumbnailSource(image.data))}" alt="" loading="lazy">` : icon('car')}</span><span class="home-job-names"><strong>${esc(c.name)}</strong><span>${esc(j.name)}</span>${j.kind === 'general' ? '' : '<small>Saved setup plan</small>'}</span><span class="home-steps">${bar}</span><span class="home-job-meta"><span>${steps.length ? `${done} of ${steps.length} steps` : 'No steps'}</span><span class="${overdue ? 'overdue' : ''}">${esc(when.join(' · '))}</span></span><p class="home-job-note">${esc(note)}</p></div><footer><span>Updated ${date(j.updated)}</span><span class="actions">${btn('Edit', 'edit-job', 'ghost small', j.id)}${btn('Resume ' + icon('next'), 'open-job', 'small outline', j.id)}</span></footer></article>`;
    })
    .join('')}</div>`;
}
function homeTimeline(events) {
  if (!events.length) return '<p class="muted">Nothing recorded yet.</p>';
  return `<ul class="home-timeline">${events
    .map(e => {
      const kind = JobTypes.valid(e.workCategory) ? JobTypes.get(e.workCategory) : null;
      const detail = [
        kind ? kind.label : e.type === 'created' ? '' : e.type,
        e.nextDue || e.nextDueLaps ? 'next due ' + slotforgeDomain.reminderText(e) : ''
      ]
        .filter(Boolean)
        .join(' · ');
      return `<li class="tone-${kind ? kind.tone : 'accent'}"><b>${esc(e.title)}</b><time>${date(e.performedDate || e.date)}</time>${detail ? `<span>${esc(detail)}</span>` : ''}</li>`;
    })
    .join('')}</ul>`;
}
function renderOverviewDesign() {
  const d = current(),
    cars = d.cars.filter(slotforgeDomain.activeCar),
    jobs = local() ? d.jobs.filter(j => j.status === 'active') : [],
    due = local() ? slotforgeDomain.reminders(d.events).filter(e => cars.some(c => c.id === e.carId)) : [];
  const stats = local()
    ? [
        ['Cars in collection', d._view?.stats?.cars ?? cars.length, 'Cars', 'Your collection'],
        [
          'Owned part types',
          d._view?.stats?.parts ?? d.parts.filter(p => p.quantity > 0).length,
          'Parts',
          (d._view?.stats?.available ?? d.parts.reduce((n, p) => n + available(p), 0)) +
            ' available pieces · ' +
            (d._view?.stats?.catalogue ?? d.parts.length) +
            ' catalogue entries'
        ],
        ['Open jobs', d._view?.stats?.jobs ?? jobs.length, 'Workshop', 'Work in progress'],
        ['Service reminders', d._view?.stats?.maintenance ?? due.length, 'Workshop', 'Upcoming maintenance']
      ]
    : [
        ['Cars in collection', cars.length, 'Cars', 'Shared collection'],
        ['Shared setups', d.setups.length, 'Cars', 'Saved configurations']
      ];
  const recent = cars
    .slice()
    .sort((a, b) => String(b.updated).localeCompare(String(a.updated)))
    .slice(0, 4);
  const others = recent.slice(1);
  const welcome = `<section class="home-welcome">${bannerMarkup(d.settings)}${local() ? `<div class="home-welcome-actions">${btn(icon('plus') + (cars.length ? ' Add car' : ' Add your first car'), 'add-car', 'primary')}${btn(icon('edit') + ' Customise welcome', 'settings-welcome', 'outline')}</div>` : `<div class="row">${badge('Shared collection', 'good')}${badge('Read only')}</div>`}</section>`;
  const counts = `<div class="home-stats">${stats.map(([title, value, to, help]) => `<button type="button" class="home-stat${to === 'Workshop' && title === 'Open jobs' && value ? ' busy' : ''}" data-action="nav" data-id="${to}"><span class="home-stat-label">${title}</span>${homeDigits(value)}<span class="home-stat-help">${esc(help)}</span></button>`).join('')}</div>`;
  const workbench = local()
    ? `<div class="home-heading"><h2>On the workbench</h2>${jobs.length ? `<span class="muted">${jobs.length < (d._view?.stats?.jobs ?? jobs.length) ? `${jobs.length} of ${d._view.stats.jobs} open jobs` : `${jobs.length} open ${jobs.length === 1 ? 'job' : 'jobs'}`}</span>` : ''}<span class="actions">${btn('Workshop ' + icon('next'), 'nav', 'ghost small', 'Workshop')}</span></div>` +
      (jobs.length
        ? homeJobCards(jobs.slice(0, 3))
        : `<div class="workbench-empty">${uiTile('tool', 'amber')}<div><h3>Your workbench is ready</h3><p class="muted">Plan maintenance, a modification or the steps towards a saved setup.</p></div>${btn(icon('plus') + ' New workshop job', 'new-job', 'primary')}</div>`)
    : '';
  const activity = `<section class="home-card"><header><h3>Recent activity</h3></header><div class="home-card-body">${homeTimeline(d.events.slice(0, 4))}</div></section>`;
  const collection = `<section class="home-card"><header><h3>Back to your collection</h3><span class="home-tag">Recently changed</span></header><div class="home-card-body">${
    others.length
      ? others
          .map(
            c =>
              `<div class="home-recent"><span class="home-recent-photo">${photo(c, true)}</span><span class="home-recent-name"><strong>${esc(c.name)}</strong><small>${esc([c.maker, c.scale].filter(Boolean).join(' · '))}</small></span>${btn('Open ' + icon('next'), 'open-car', 'ghost small', c.id)}</div>`
          )
          .join('')
      : `<p class="muted">${cars.length ? 'Other cars you change will appear here.' : 'Your recently changed cars will appear here.'}</p>`
  }</div><footer>${btn(icon('showroom') + ' Visit the Showroom', 'nav', 'small outline', 'Showroom')}</footer></section>`;
  return (
    `<div class="home-top">${homeFeature(recent[0])}<div class="home-side">${welcome}${counts}</div></div>` +
    workbench +
    `<div class="home-grid">${activity}${collection}${local() ? renderCollectionValue(d._view?.value) : ''}</div>`
  );
}
function exchangeGroup(title, note, cards) {
  return `<div class="exchange-group"><div class="exchange-group-head"><h2>${title}</h2><span class="muted">${note}</span></div><div class="exchange-grid">${cards.map(([title, ic, tone, desc, label, action, cls, id]) => `<section class="panel exchange-card tone-${tone}"><header>${uiTile(ic, tone)}<h3>${title}</h3></header><p class="muted">${desc}</p><div class="actions">${btn(label, action, cls, id)}</div></section>`).join('')}</div></div>`;
}
function renderExchangeDesign() {
  if (!local())
    return empty('Use your local database', 'Switch to your collection to import, export or back up records.');
  if (catalogueReview?.active) return renderCatalogueReview();
  const cards = [
    [
      'Import car spreadsheet',
      'list',
      'blue',
      'Import CSV or Excel (.xlsx) car tables. Match columns to editable car fields and review the rows before saving. Resume unfinished imports from Review.',
      'Choose CSV / XLSX',
      'sheet-pick',
      '',
      ''
    ],
    [
      'Import cars',
      'download',
      'blue',
      'Open a Paddock car file or a Timing JSON export. Review every car before importing.',
      'Choose a JSON file',
      'import',
      'primary',
      ''
    ],
    [
      'Export cars',
      'upload',
      'accent',
      'Export selected cars as a Paddock car file (.json), keeping My Cars or Wishlist status. Owned cars can also be exported for Timing.',
      'Choose cars',
      'choose-export-cars',
      '',
      ''
    ],
    [
      'Back up this database',
      'database',
      'green',
      'Keep a complete copy of cars, stock, jobs, photos, history and settings. Portable backups include original photos and private information. Progress and cancellation are available.',
      'Create backup',
      'backup',
      'primary',
      ''
    ],
    [
      'Restore a backup',
      'history',
      'amber',
      'Replace this database from a saved backup. Review and confirm before replacing it; the previous file is kept as a recovery copy.',
      'Choose backup',
      'restore-backup',
      'danger',
      ''
    ]
  ];
  return (
    heading('Import & Export', 'Bring cars and manufacturer information in, take cars out, and keep backups.') +
    exchangeGroup('Cars', 'Spreadsheets, Paddock car files and Timing exports', cards.slice(0, 3)) +
    exchangeGroup('Backups', 'A complete copy of this database, and restoring one', cards.slice(3)) +
    `<div class="exchange-group"><div class="exchange-group-head"><h2>Catalogue</h2><span class="muted">Product information and pictures, researched with your own AI</span></div><div class="exchange-catalogue">${catalogueImportCard()}</div></div>` +
    uiSectionHeading(
      'Review inbox',
      badge(
        (db._view?.review?.incoming ?? pendingItems().length) + ' cars awaiting review',
        (db._view?.review?.incoming ?? pendingItems().length) ? 'warn' : ''
      )
    ) +
    `<div class="panel review-inbox-summary"><div>${uiTile('inbox', 'blue')}<div><h3>${(db._view?.review?.incoming ?? pendingItems().length) ? 'Incoming cars are ready to review' : 'Your inbox is clear'}</h3><p class="muted">New entries and updates are approved here before changing your collection.</p></div></div>${btn('Open review inbox ' + icon('next'), 'open-review-inbox')}</div>` +
    `<details class="panel transfer-help mt"><summary>What is included in a Timing import?</summary><p class="muted mt">SlotForge Timing version 1 JSON exports can contain one or several cars. Timing tyre information becomes rear tyres. Lap/service counters and custom values are retained as reference notes, not live statistics. Photo framing and race sessions are not imported. Previously imported Timing IDs are recognised; separately entered cars are not matched by name.</p><p class="muted">Car-sharing packages exclude private ownership, storage, prices and documents. Timing and RaceCoordinatorAI live connections remain planned for a later release.</p></details>`
  );
}
function renderCarOverviewDesign(c) {
  const d = current(),
    events = d.events.filter(e => e.carId === c.id),
    job = local() ? d.jobs.find(j => j.carId === c.id && j.status === 'active') : null;
  const work = job
    ? uiPanel(
        'On the workbench',
        `<div class="row">${badge(job.kind === 'general' ? JobTypes.get(job.category).label : 'Setup job', 'warn')}${badge('Active', 'good')}</div><h3 class="mt">${esc(job.name)}</h3><p class="prewrap muted">${esc(job.notes || 'Work towards the saved configuration.')}</p><div class="actions">${btn('Open job ' + icon('next'), 'open-job', '', job.id)}</div>`,
        'overview-workbench'
      )
    : uiPanel(
        'Maintenance',
        timeline(d._view?.maintenance || events.filter(e => e.type === 'maintenance').slice(0, 2)),
        'overview-workbench'
      );
  return `<div class="profile-top"><div class="stack"><section class="profile-photo-card"><div class="hero-photo">${photo(c)}</div><div class="profile-photo-footer">${c.picture ? photoFitControls() : ''}${btn(icon('photos') + ' Photos & documents', 'section', 'ghost small', 'Photos & documents')}</div></section>${slotforgeDomain.isWishlist(c) ? '' : work}</div><div class="stack">${renderRealHistorySummary(c)}${renderOverviewPanel(c, 'details')}${renderRebuildLinks(c)}</div></div><div class="mt">${panel('Recent activity', timeline(events.slice(0, 4)))}</div>`;
}
function renderSettingsDesign() {
  if (!local())
    return (
      empty(
        'Settings belong to your local database',
        'Switch to your collection to change preferences and custom fields.'
      ) + btn('Open connection settings', 'connection-settings')
    );
  return (
    heading('Settings', 'Make SlotForge feel like your own workshop.') +
    `<div class="settings-layout"><nav class="rail settings-rail" aria-label="Settings sections">${uiSettingsSections.map(([name, ic]) => `<button type="button" data-action="settings-section" data-id="${name}" class="${settingsSection === name ? 'active' : ''}" aria-current="${settingsSection === name ? 'page' : 'false'}">${icon(ic)}${name}</button>`).join('')}</nav><div class="stack settings-content">${renderSettingsSection()}</div></div>`
  );
}
function renderSettingsSection() {
  if (settingsSection === 'Appearance') return renderAppearance('theme');
  if (settingsSection === 'Welcome banner') return renderAppearance('banner');
  const storage = db._view?.storage,
    storageSize = n =>
      Number.isFinite(n)
        ? (n / (n >= 1073741824 ? 1073741824 : 1048576)).toLocaleString(undefined, { maximumFractionDigits: 1 }) +
          (n >= 1073741824 ? ' GiB' : ' MiB')
        : 'Unavailable';
  const storageInfo = storage
    ? '<h3 class="mt">Storage usage</h3>' +
      dl([
        ['Database file', storageSize(storage.fileBytes)],
        [
          'Unique photos & documents (encoded)',
          storageSize(storage.mediaBytes) +
            ' · ' +
            storage.mediaCount +
            (storage.mediaCount === 1 ? ' asset' : ' assets')
        ],
        ['Media retained for recovery & sync', storageSize(storage.retainedMediaBytes)],
        ['Logical collection', storageSize(storage.logicalBytes)],
        ['Working metadata / limit', storageSize(storage.metadataBytes) + ' / ' + storageSize(storage.metadataLimit)],
        ['Free space on this drive', storageSize(storage.freeBytes)]
      ]) +
      '<p class="tiny muted">The file includes records, indexes, recovery data and reusable space. Shared images are stored once. Photos and documents have no collection-wide size cap; individual file limits and available disk space still apply. Working metadata has a separate memory safeguard. Keep portable backups on another drive.</p>'
    : '';
  if (settingsSection === 'Database')
    return (
      renderSharedLibraryStatus() +
      renderAutoBackupSettings() +
      renderUpdateSettings() +
      renderIntegrationSettings() +
      panel(
        clubState?.active ? 'Selected Dealership copy' : 'Current collection',
        dl([
          ['Database name', db.settings.name],
          ['Version', version],
          ['Autosave', 'After every change']
        ]) +
          storageInfo +
          `<div class="actions mt">${btn(icon('edit') + ' Edit preferences', 'preferences', 'primary')}${btn(icon('database') + ' Back up database', 'backup')}${btn('Export previous revision', 'backup-previous', 'outline')}${btn('Reset database…', 'database-reset', 'danger')}</div><h3 class="mt">Data location</h3><div class="settings-path">${esc(dataPath)}</div><p class="tiny muted mt">Portable .sfpbackup files stream records and original media separately. Legacy JSON backups remain supported. SQLite keeps the preceding committed revision internally. Original JSON collections remain untouched after migration; restoring a backup also creates a separate recovery backup.</p>`
      )
    );
  if (settingsSection === 'Custom fields')
    return panel(
      'Custom car fields',
      `<p class="muted">Add the details that matter to your collection. Custom fields are private and included in complete backups. Choose the car section each one shows in, rename, reorder or delete them under Library › Custom fields.</p>${db.customFields.map(f => `<div class="list-row"><strong>${esc(f.label)}</strong><span class="tiny muted">${esc(CustomFields.section(f))}</span><span class="badge">${esc(CustomFields.TYPES[f.type] || f.type)}</span></div>`).join('') || '<p class="muted">No custom fields yet.</p>'}<div class="actions mt">${btn(icon('plus') + ' Add custom field', 'custom-add', 'primary')}${btn(icon('library') + ' Open in Library', 'custom-library')}</div>`
    );
  return panel(
    'Saved views',
    db.views
      .map(
        v =>
          `<div class="list-row"><div><strong>${esc(v.name)}</strong><div class="tiny muted">${esc(v.query || 'All cars')} · ${esc(v.mode)}</div></div><div class="actions">${btn('Open', 'open-saved-view', 'small', v.id)}${binBtn('Remove saved view', 'delete-view', v.id)}</div></div>`
      )
      .join('') ||
      '<p class="muted">Save a view from Cars to remember your search, usage filters, columns and layout.</p>'
  );
}
function libraryRail() {
  const keys = ['maker', 'location', 'tech_motor', 'tech_rearTyres', 'raceClass', 'track', 'driver'],
    items = keys.map(k => choiceCatalogue.choices.find(f => f.key === k)).filter(Boolean);
  if (!items.some(f => f.key === choiceField)) {
    const active = choiceCatalogue.choices.find(f => f.key === choiceField);
    if (active) items.push(active);
  }
  return `<nav class="rail library-rail" aria-label="Common reusable fields"><div class="label">Frequently used fields</div>${items.map(f => `<button type="button" class="${choiceField === f.key ? 'active' : ''}" aria-current="${choiceField === f.key ? 'page' : 'false'}" data-action="library-section" data-id="${esc(f.key)}">${icon(f.key.startsWith('tech_') ? 'gear' : f.key === 'location' ? 'pin' : 'list')}${esc(f.key.startsWith('tech_') ? columnLabel(f.key) : f.label)}</button>`).join('')}</nav>`;
}
function submissionFieldRow(row, existing) {
  const technical = row.key.startsWith('technical.'),
    label = technical ? techLabels[row.field] || fieldLabel(row.field) : fieldLabel(row.field);
  const fitted = technical ? ReviewModel.stockConflicts(db, existing, { [row.field]: row.after }) : [];
  const returns = fitted.map(i => {
    const part = db.parts.find(p => p.id === i.partId),
      assembly = db.assemblies.find(a => a.id === i.assemblyId);
    return `${i.quantity} × ${part?.name || i.name}${assembly ? ' (removed from ' + assembly.name + ')' : ''}`;
  });
  return `<section class="review-field ${returns.length ? 'review-stock-return' : ''}"><label class="check-row"><input type="checkbox" data-review-choice data-review-field="${esc(row.key)}" ${returns.length ? `data-review-manual data-stock-override="${esc(row.field)}"` : 'checked'}><strong>${esc(label)}</strong>${returns.length ? badge('Returns fitted stock', 'warn') : ''}</label><div class="review-values"><div class="review-value"><small>Current record</small><div class="prewrap">${esc(valuePreview(row.field, row.before))}</div></div><div class="review-value incoming"><small>Incoming value</small><div class="prewrap">${esc(valuePreview(row.field, row.after))}</div></div></div>${returns.length ? `<p class="review-return-note">${icon('box')} Selecting this change returns ${esc(returns.join(', '))} to <strong>Used spares</strong>, then writes the incoming specification. No replacement stock is fitted automatically.</p>` : ''}</section>`;
}
function renderSubmissionReview() {
  if (!local())
    return empty('Review on your local database', 'Switch to your own database to approve incoming submissions.');
  const items = pendingItems(),
    active = items.find(x => x.sub.id === reviewId && x.incoming.id === reviewCarId) || items[0];
  if (!active)
    return empty(
      'Your review inbox is clear',
      'New car packages and network submissions appear here for approval.',
      btn('Import car package', 'import', 'primary')
    );
  reviewId = active.sub.id;
  reviewCarId = active.incoming.id;
  const incoming = active.incoming,
    existing = db.cars.find(c => c.id === incoming.id),
    link = active.sub.localTransfer?.items.find(i => i.paddockCarId === incoming.id && i.action === 'link'),
    fields = link ? [] : ReviewModel.incomingFields(incoming, existing);
  const destination = active.sub.wishlistImport?.carIds.includes(incoming.id) ? 'wishlist' : 'collection',
    membershipConflict = existing && (existing.collectionStatus || 'collection') !== destination;
  return `<div class="review-layout"><aside class="queue" aria-label="Submissions awaiting review">${items.map(({ sub, incoming: c }) => `<button type="button" class="queue-item ${sub.id === reviewId && c.id === reviewCarId ? 'on' : ''}" data-action="review-select" data-id="${sub.id}" data-car="${c.id}" aria-current="${sub.id === reviewId && c.id === reviewCarId ? 'true' : 'false'}"><strong>${esc(c.name)}</strong><small>${esc(sub.package.sender)} · ${date(sub.received)}</small><span class="row mt">${badge(sub.localTransfer?.items.some(i => i.paddockCarId === c.id && i.action === 'link') ? 'Link' : db.cars.some(x => x.id === c.id) ? 'Update' : 'New car', 'usage')}</span></button>`).join('')}</aside><section class="panel review-card" data-review-selection data-review-submission="${esc(reviewId)}" data-review-car="${esc(reviewCarId)}" data-review-database="${esc(db.id)}"><div class="row"><div><div class="label">Submission review</div><h2>${esc(incoming.name)}</h2></div><span class="spacer"></span>${badge(link ? 'Link only' : fields.length + ' proposed fields', 'usage')}</div><p class="muted">${link ? 'Link an existing Timing car without changing Paddock fields' : existing ? 'Update to an existing car' : 'New car submission'} · Source name: ${esc(active.sub.package.sender)}</p><p class="note info">Destination: <strong>${destination === 'wishlist' ? 'Wishlist' : 'My Cars'}</strong>. ${membershipConflict ? 'This ID already belongs to the other list. Reject this submission; imports cannot change collection membership.' : destination === 'wishlist' ? 'This car will remain a Wishlist entry until marked purchased.' : ''}</p><p class="tiny muted">Source names come from the submitted package; verify the sender with the club.</p>${link ? `<p class="note info">Approve the link for Timing car <strong>${esc(link.timingCarId)}</strong>. Paddock’s car details, configuration and stock stay unchanged. If the car has changed since Timing selected it, reject this request and choose the match again in Timing.</p>` : '<p class="note info">Choose each change to apply. Existing values can be replaced; unchecked fields stay unchanged. Select all skips fitted-part replacements; select those individually to return that stock.</p>'}${link ? '' : ReviewSelection.toolbar()}<div class="review-changes">${fields.map(row => submissionFieldRow(row, existing)).join('') || '<p>No field differences. Accepting will record the review.</p>'}</div>${incoming.sharedSetups?.length ? `<label class="check-row"><input type="checkbox" id="review-setups" data-review-choice checked>Include ${incoming.sharedSetups.length} shared setup(s)</label>` : ''}<div class="note info">Club storage, inspection notes, ownership and private fields stay unchanged. Omitted information is not deleted.</div><label class="field">Reviewer note<textarea id="review-note" placeholder="Optional explanation"></textarea></label><div class="actions mt">${btn('Reject submission', 'reject-review', 'danger')}${membershipConflict ? '' : btn(icon('check') + (link ? ' Approve link' : ' Accept selected changes'), 'accept-review', 'primary')}</div><input type="hidden" id="review-revision" value="${existing?.revision || 0}"></section></div>`;
}
function renderGeneralJobDesign(m, head) {
  const j = m.job,
    c = db.cars.find(c => c.id === j.carId),
    photo = ShowroomModel.photos(c)[0];
  const actions =
    j.status === 'active'
      ? `<div class="actions mt">${btn('Record progress', 'job-note', 'primary', j.id)}${btn('Record test', 'add-test', '', j.carId)}${j.category === 'rebuild' ? btn('Complete in rebuild editor', 'rebuild-resume', '', j.carId) : btn('Complete job…', 'finish-job', '', j.id)}${btn('Cancel job…', 'cancel-job', 'danger', j.id)}</div>`
      : `<div class="note info mt">${j.status === 'completed' ? 'Completed' : 'Cancelled'} ${date(j.finished)}. The recorded configuration is preserved.</div>`;
  return (
    head +
    `<div class="two-col general-job-layout"><div class="stack">${panel('Planned work', `<div class="row">${badge(JobTypes.get(j.category).label, 'warn')}${badge(j.status === 'active' ? 'In progress' : j.status === 'completed' ? 'Completed' : 'Cancelled', j.status === 'cancelled' ? '' : 'good')}</div><p class="prewrap mt">${esc(j.notes || 'No additional instructions.')}</p>${actions}`)}${jobLog(j)}</div><div class="stack">${panel(m.carName, `<div class="hero-photo">${photo ? `<img src="${esc(photo.data)}" alt="${esc(m.carName)}">` : placeholder()}</div><div class="actions mt">${btn('Open car ' + icon('next'), 'open-car', '', j.carId)}</div>`)}${
      panel(
        'Job details',
        dl([
          ['Created', date(j.created)],
          ['Updated', date(j.updated)]
        ])
      ) +
      (j.status === 'active'
        ? '<div class="note info">Progress notes record the work you have done. Update fitted parts and specifications on the car’s Technical & parts page.</div>'
        : '')
    }</div></div><details class="panel mt"><summary>Configuration ${j.status === 'active' ? 'at the start' : 'at the start and finish'}</summary><div class="two-col mt">${panel('Before work', snapshotDetails(j.baseline))}${j.actual ? panel(c?.rebuild?.to && j.category === 'rebuild' ? 'Original before rebuild' : 'When closed', snapshotDetails(j.actual)) : ''}</div></details>`
  );
}
async function interfaceAction(action, id) {
  switch (action) {
    case 'settings-section':
      if (!uiSettingsSections.some(([s]) => s === id)) return true;
      settingsSection = id;
      render();
      return true;
    case 'settings-welcome':
      settingsSection = 'Welcome banner';
      page = 'Settings';
      carId = null;
      render();
      return true;
    case 'open-review-inbox':
      openReview('Incoming cars');
      return true;
    case 'library-section':
      if (!choiceCatalogue?.choices.some(f => f.key === id)) return true;
      choiceField = id;
      choiceQuery = '';
      render();
      return true;
    case 'open-saved-view': {
      const view = db.views.find(v => v.id === id);
      if (!view) return true;
      ({ query, usage, matchAll, mode, sort, archived } = structuredClone(view));
      tableColumns = [...(view.columns || db.settings.columns)];
      selected.clear();
      carId = null;
      page = 'Cars';
      render();
      return true;
    }
  }
  return false;
}
