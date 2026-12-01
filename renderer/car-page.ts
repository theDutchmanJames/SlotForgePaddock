'use strict';
// The car page as "Race weekend" (docs/ui-reference/car-page-2026-11, option D): a pinned side
// panel with the name, actions and every section, and on the overview a broadcast hero (photo
// fills the banner, race-number plate, big name) above Timing-style cards.
/** The text of a car's Real Car History (src/real-history.cts); other keys hold sources and photos. */
type CarHistoryText = Partial<Record<'classification' | 'team' | 'drivers' | 'event' | 'year' | 'raceNumber' | 'qualifying' | 'finish' | 'history', string>> & Record<string, unknown>;
/** The figures' service reminder with its lap interval (src/lap-reminders.cts); types/view.d.ts leaves laps and done untyped. */
type CarPageService = {
  task: unknown;
  done?: string;
  due: string;
  laps?: { driven: number; interval: number; reached: boolean } | null;
};
function carPageFigures(c: import('../types/domain.js').Car): import('../types/view.js').CarFigures {
  const f = local() && db._view?.carFigures;
  if (f) return f;
  // Remote (Dealership) collections hold their records in memory: count from those.
  const d = current(),
    mine = <T extends Record<string, unknown>>(list: T[]) => (list || []).filter(x => x.carId === c.id);
  return {
    timing: null,
    setups: mine(d.setups).length,
    documents: mine(d.documents).length,
    events: mine(d.events).length,
    services: mine(d.events).filter(e => e.type === 'maintenance').length,
    service: null
  };
}
function carSpecs(c: import('../types/domain.js').Car) {
  const rows = Object.values(techGroups)
    .flat()
    .filter(([k]) => k !== 'technicalNotes');
  const filled = rows.filter(([k]) => String(c.technical?.[k] ?? '').trim());
  return { filled, total: rows.length };
}
function carSideCount(c: import('../types/domain.js').Car, s: string, f: import('../types/view.js').CarFigures) {
  if (s === 'Technical & parts') return carSpecs(c).filled.length;
  if (s === 'Setups') return f.setups;
  if (s === 'Maintenance') return f.services;
  if (s === 'Performance') return f.timing?.races || 0;
  if (s === 'Photos & documents') return ShowroomModel.photos(c).length + (f.documents || 0);
  if (s === 'History') return f.events;
  return null;
}
function renderCarSide(c: import('../types/domain.js').Car, wish: boolean) {
  const f = carPageFigures(c),
    h: CarHistoryText = c.realHistory || {},
    chips = [
      c.reference,
      c.raceClass,
      [h.year, h.raceNumber ? 'No. ' + h.raceNumber : ''].filter(Boolean).join(' · '),
      ...(c.usage || [])
    ].filter(Boolean);
  const purchase =
    wish && wishlistUi && !c.archived
      ? db._view?.wishlistPurchasePending
        ? badge('Purchase awaiting Review', 'warn')
        : btn('Mark purchased', 'purchase-car', 'primary car-side-main', c.id)
      : '';
  const actions = local()
    ? `${wish ? purchase : btn(icon('tool') + ' Record work', 'add-work', 'primary car-side-main', c.id)}<div class="car-side-actions">${btn(icon('edit') + ' Edit details', 'edit-car', '', c.id)}${btn(icon('plus') + ' Add setup', 'save-setup', '', c.id)}${!wish && !c.archived && !(c.rebuild as RebuildLinks | undefined)?.to ? btn(icon('restore') + ' Rebuild', 'rebuild-start', '', c.id) : ''}${btn('Compare', 'car-compare', '', c.id)}${btn(icon('search') + ' Google', 'google-car', '', c.id)}${btn('More', 'car-more', '', c.id)}</div>`
    : badge('Shared · Read only');
  const list = sections
    .filter(s => !wish || !['Maintenance', 'Performance'].includes(s))
    .map((s, i) => {
      const n = carSideCount(c, s, f);
      return `<button class="${section === s ? 'active' : ''}" data-action="section" data-id="${s}" aria-current="${section === s ? 'page' : 'false'}"><span class="car-side-no">${String(i).padStart(2, '0')}</span>${icon(uiSectionIcons[s as keyof typeof uiSectionIcons])}<span class="car-side-label">${s}</span>${n === null ? '' : `<em>${n}</em>`}</button>`;
    })
    .join('');
  return `<aside class="car-side" aria-label="Car sections">${btn(icon('arrow') + (wish ? ' Wishlist' : ' Cars'), 'back-cars', 'ghost small car-side-back')}<div class="car-side-title"><span class="label">${esc([c.maker, c.scale].filter(Boolean).join(' · '))}</span><h1>${esc(c.name)}</h1>${c.number ? `<span class="tiny muted">${esc(c.number)}</span>` : ''}</div>${chips.length ? `<div class="car-side-chips">${chips.map(x => `<span>${esc(x)}</span>`).join('')}</div>` : ''}${actions}<nav class="car-side-nav"><span class="label">Sections</span>${list}</nav></aside>`;
}
function carLap(ms: number | null) {
  return Number.isFinite(ms) ? (ms! / 1000).toFixed(3) : '';
}
function carDigits(n: number) {
  return `<span class="car-digits" aria-label="${esc(n)}">${String(Math.max(0, n || 0))
    .padStart(4, '0')
    .split('')
    .map(d => `<i aria-hidden="true">${d}</i>`)
    .join('')}</span>`;
}
function carCard(title: string, tag: string, body: string, foot = '', cls = '') {
  return `<section class="cpg-card ${cls}"><div class="cpg-card-head"><h3>${esc(title)}</h3>${tag ? `<span>${esc(tag)}</span>` : ''}</div><div class="cpg-card-body">${body}</div>${foot ? `<div class="cpg-card-foot">${foot}</div>` : ''}</section>`;
}
function carGo(label: string, s: string) {
  return `<button type="button" class="cpg-card-go" data-action="section" data-id="${s}">${esc(label)} ${icon('next')}</button>`;
}
function carGauge(driven: number, interval: number) {
  const pct = interval ? Math.min(1, driven / interval) : 0,
    r = 46,
    len = Math.PI * 1.5 * r,
    reached = interval && driven >= interval;
  return `<svg class="car-gauge" viewBox="0 0 112 112" aria-hidden="true"><circle cx="56" cy="56" r="${r}" fill="none" stroke="color-mix(in srgb,var(--ink) 10%,transparent)" stroke-width="10" stroke-dasharray="${len} 999" transform="rotate(135 56 56)" stroke-linecap="round"/><circle cx="56" cy="56" r="${r}" fill="none" stroke="${reached ? 'var(--accent)' : 'var(--green)'}" stroke-width="10" stroke-dasharray="${Math.max(2, len * pct)} 999" transform="rotate(135 56 56)" stroke-linecap="round"/><text x="56" y="60" text-anchor="middle" class="car-gauge-n">${driven}</text><text x="56" y="80" text-anchor="middle" class="car-gauge-of">of ${interval} laps</text></svg>`;
}
function carHero(c: import('../types/domain.js').Car) {
  const h: CarHistoryText = c.realHistory || {},
    chips = [c.raceClass, ...(c.usage || []).slice(0, 2)].filter(Boolean);
  return `<section class="car-hero">${c.picture ? `<img class="car-hero-backdrop" src="${esc(thumbnailSource(c.picture))}" alt="" aria-hidden="true" decoding="async">` : ''}<div class="hero-photo">${photo(c)}</div><div class="car-hero-shade"></div><div class="car-hero-bug">${slotforgeDomain.isWishlist(c) ? '<span class="tvb-live">Wishlist</span>' : '<span class="tvb-live">In the garage</span>'}${chips.map(x => `<span class="tvb-chip">${esc(x)}</span>`).join('')}</div><div class="car-hero-cap">${broadcastPlate(c)}<h2 class="car-hero-name">${esc(c.name)}</h2><p class="car-hero-sub">${[
    c.maker,
    c.scale,
    c.reference,
    h.finish
  ]
    .filter(Boolean)
    .map(v => `<span>${esc(v)}</span>`)
    .join(
      ''
    )}</p></div><div class="car-hero-tools">${c.picture ? photoFitControls() : ''}${btn(icon('photos') + ' Photos & documents', 'section', 'car-hero-btn', 'Photos & documents')}</div></section>`;
}
function renderCarOverviewDesign(c: import('../types/domain.js').Car) {
  const d = current(),
    wish = slotforgeDomain.isWishlist(c),
    f = carPageFigures(c),
    t = f.timing,
    events = d.events.filter(e => e.carId === c.id),
    job = local() ? d.jobs.find(j => j.carId === c.id && j.status === 'active') : null,
    h: CarHistoryText = c.realHistory || {},
    hasHistory = ['team', 'event', 'year', 'drivers', 'raceNumber', 'history'].some(k => String(h[k] ?? '').trim()),
    spec = carSpecs(c);
  const bench = job
    ? `<div class="car-bench overview-workbench-job">${icon('tool')}<div><span class="label">On the workbench</span><strong>${esc(job.name)}</strong><span class="tiny muted">${esc(job.kind === 'general' ? JobTypes.get(job.category).label : 'Setup job')}</span></div><span class="car-grow"></span>${btn('Open job ' + icon('next'), 'open-job', '', job.id)}</div>`
    : '';
  const record = t
    ? `<div class="car-record">${carLap(t.bestLapMs)}<small>s</small></div><div class="car-vs"><span>best</span><span>average ${carLap(t.averageLapMs)} s</span></div><div class="car-bar"><i data-style-width="${t.averageLapMs ? Math.round((t.bestLapMs! / t.averageLapMs) * 100) : 0}"></i></div><p class="cpg-card-note">${t.races} ${t.races === 1 ? 'race' : 'races'} · ${t.validLaps} valid laps</p>`
    : `<div class="car-record is-empty">–.–––<small>s</small></div><p class="cpg-card-note">Race it in SlotForge Timing and its best lap shows here.</p>`;
  const odometer = `<div class="car-odo"><div>${carDigits(t?.laps || 0)}<small>laps in Timing</small></div><div>${carDigits(t?.races || 0)}<small>races</small></div><div>${carDigits(f.services)}<small>services</small></div><div>${carDigits(f.setups)}<small>saved setups</small></div></div>`;
  const s = f.service as CarPageService | null;
  const service = s?.laps
    ? `<div class="car-service">${carGauge(s.laps.driven, s.laps.interval)}<div><strong>${esc(s.task)}</strong><p class="cpg-card-note">${s.laps.reached ? 'Due now.' : `Due in ${(s.laps.interval - s.laps.driven).toLocaleString()} laps.`}${s.done ? ' Last done ' + esc(date(s.done)) + '.' : ''}</p>${local() ? btn(icon('tool') + ' Record work', 'add-work', 'small', c.id) : ''}</div></div>`
    : s?.due
      ? `<div class="car-service is-date"><div><strong>${esc(s.task)}</strong><p class="cpg-card-note">Due ${esc(date(s.due))}.</p>${local() ? btn(icon('tool') + ' Record work', 'add-work', 'small', c.id) : ''}</div></div>`
      : `<div class="car-service is-empty"><div><strong>No service reminder</strong><p class="cpg-card-note">Record work with a lap interval or a next date to get a reminder here.</p>${local() ? btn(icon('tool') + ' Record work', 'add-work', 'small', c.id) : ''}</div></div>`;
  const story = hasHistory
    ? `${broadcastPlate(c)}${h.history ? `<p class="car-story">${esc(h.history)}</p>` : ''}`
    : `<div class="overview-history-empty">${icon('history')}<h3>The story starts here</h3><p class="muted">Add the team, drivers and race represented by this slotcar.</p></div>`;
  const historyCard = `<section class="cpg-card cpg-wide overview-racing-history"><div class="cpg-card-head"><h3>The car behind the model</h3><span>Real Car History</span></div><div class="cpg-card-body">${story}</div><div class="cpg-card-foot"><span>${esc(h.qualifying ? 'Qualified ' + h.qualifying : h.classification || 'Not yet classified')}</span>${carGo(hasHistory ? 'Read the full history' : 'Add the history', 'Real Car History')}</div></section>`;
  const specCard = carCard(
    'Spec sheet',
    spec.filled.length + ' of ' + spec.total + ' filled',
    spec.filled.length
      ? `<div class="car-tower">${spec.filled
          .slice(0, 6)
          .map(
            ([k, label], i) =>
              `<div><span class="car-tower-p">${String(i + 1).padStart(2, '0')}</span><span class="car-tower-k">${esc(label)}</span><span class="car-tower-v">${esc(c.technical[k])}</span></div>`
          )
          .join('')}</div>`
      : '<p class="cpg-card-note">No specifications yet.</p>',
    `<span>Technical & parts</span>${carGo('All specifications', 'Technical & parts')}`
  );
  const cards = [
    wish
      ? ''
      : carCard(
          'Record to beat',
          t ? 'SlotForge Timing' : 'no races yet',
          record,
          `<span>Lane records and pace</span>${carGo('Performance', 'Performance')}`,
          'car-record-card'
        ),
    wish ? '' : carCard('Odometer', 'all time', odometer),
    wish
      ? ''
      : carCard(
          'Service',
          s?.laps ? 'every ' + s.laps.interval + ' laps' : '',
          service,
          `<span>Service journal</span>${carGo('Maintenance', 'Maintenance')}`,
          'overview-workbench'
        ),
    historyCard,
    specCard,
    `<div class="car-details-card">${renderOverviewPanel(c, 'details')}</div>`,
    `<section class="cpg-card cpg-wide"><div class="cpg-card-head"><h3>Recent activity</h3><span>${f.events} ${f.events === 1 ? 'entry' : 'entries'}</span></div><div class="cpg-card-body">${timeline(events.slice(0, 4))}</div><div class="cpg-card-foot"><span>Everything that happened to this car</span>${carGo('History', 'History')}</div></section>`
  ].join('');
  return `${carHero(c)}${bench}<div class="cpg-grid">${cards}</div>${renderRebuildLinks(c)}`;
}
