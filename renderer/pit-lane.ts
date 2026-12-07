// Workshop › Jobs as a pit lane (docs/ui-reference/workshop-2026-12, option C).
// Every car with an active job has its own garage box (one active job per car): the job hangs as a tag on
// the pegboard, the car stands on the floor with a gauge for its next service, and a lamp shows whether
// the work can go on (green) or waits for parts (amber). Cars due a service with no job queue at pit
// entry; recent work drives out at pit exit; the service book lists every reminder.
// Opening a box shows the job inside it (renderJob, wrapped by pitBoxInside()).

/** Boxes shown before "Show more boxes"; the most urgent come first. */
const PIT_LANE_BOXES = 8;
let pitLaneAllBoxes = false;

function pitReminders(): SlotforgeDomainReminder[] {
  return (db._view?.maintenance || slotforgeDomain.reminders(db.events)).filter((e: SlotforgeDomainReminder) =>
    db.cars.some(c => c.id === e.carId && !c.archived)
  );
}
/** The car's most pressing reminder (reminders() sorts due ones first). */
function pitCarReminder(reminders: SlotforgeDomainReminder[], carId: string) {
  return reminders.find(e => e.carId === carId);
}
function pitJobState(j: import('../types/domain.js').Job) {
  const p = jobPlan(j.id),
    overdue = j.status === 'active' && !!p.targetDate && p.targetDate < slotforgeDomain.today(),
    started = j.log.some((e: JobLogEntry) => e.action !== 'job.edit') || p.checklist.some(s => s.done);
  return { plan: p, overdue, waiting: !!p.waiting, label: p.waiting ? 'Waiting for parts' : started ? 'Work under way' : 'Booked in' };
}
/** Most urgent first: overdue, service due, waiting for parts, then the earliest target and the latest update. */
function pitSortJobs(jobs: import('../types/domain.js').Job[], reminders: SlotforgeDomainReminder[]) {
  const rank = (j: import('../types/domain.js').Job) => {
    const s = pitJobState(j),
      r = pitCarReminder(reminders, j.carId);
    return s.overdue ? 0 : r && slotforgeDomain.reminderDue(r) ? 1 : s.waiting ? 2 : 3;
  };
  return jobs
    .slice()
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (jobPlan(a.id).targetDate || '9999-12-31').localeCompare(jobPlan(b.id).targetDate || '9999-12-31') ||
        String(b.updated).localeCompare(String(a.updated))
    );
}
/** A ring gauge for a reminder: laps driven of the interval, or days left until the date. */
function pitGauge(e: SlotforgeDomainReminder | undefined, size = 52) {
  if (!e) return '';
  const due = slotforgeDomain.reminderDue(e);
  let fraction: number, value: string, caption: string;
  if (e.lapStatus) {
    fraction = e.lapStatus.interval ? e.lapStatus.driven / e.lapStatus.interval : 1;
    const left = e.lapStatus.interval - e.lapStatus.driven;
    value = String(Math.max(0, left));
    caption = due ? 'Due' : left === 1 ? 'lap to go' : 'laps to go';
  } else if (e.nextDue) {
    const days = Math.round((Date.parse(e.nextDue) - Date.parse(slotforgeDomain.today())) / 86400000);
    fraction = due ? 1 : Math.max(0.05, 1 - days / 60);
    value = String(Math.max(0, days));
    caption = due ? 'Due' : days === 1 ? 'day to go' : 'days to go';
  } else return '';
  const r = size / 2 - 4,
    length = 2 * Math.PI * r,
    filled = Math.min(1, Math.max(0, fraction)) * length;
  return `<div class="pit-gauge${due ? ' due' : ''}" title="${esc((e.task || e.title) + ' · ' + slotforgeDomain.reminderText(e))}"><svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="pit-gauge-track"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="pit-gauge-fill" stroke-dasharray="${filled.toFixed(1)} ${length.toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/><text x="50%" y="50%" dy=".35em" text-anchor="middle">${esc(value)}</text></svg><small><strong>${esc(e.task || e.title)}</strong>${esc(caption)}</small></div>`;
}
function pitCarPicture(c: import('../types/domain.js').Car | undefined, large = false) {
  const image = c && ShowroomModel.photos(c)[0];
  return image
    ? `<img src="${esc(large ? image.data : thumbnailSource(image.data))}" alt="${esc(c!.name)}" loading="lazy" decoding="async">`
    : `<span class="pit-car-placeholder">${icon('car')}</span>`;
}
function pitTag(j: import('../types/domain.js').Job) {
  const category = JobTypes.get(j.category),
    { plan } = pitJobState(j),
    done = plan.checklist.filter(s => s.done).length,
    note =
      j.log.filter((e: JobLogEntry) => e.action !== 'job.edit').at(-1)?.note ||
      j.notes ||
      (j.kind === 'general' ? 'No work instructions added yet.' : 'Work towards the saved configuration.');
  return `<button type="button" class="pit-tag job-tone-${category.tone}" data-action="open-job" data-id="${esc(j.id)}" aria-label="Open the box: ${esc(j.name)}"><span class="job-kind">${icon(category.icon)}${category.label}</span><strong>${esc(j.name)}</strong><span class="pit-tag-note">${esc(note)}</span>${plan.checklist.length ? `<span class="pit-tag-progress"><progress value="${done}" max="${plan.checklist.length}"></progress><span>${done}/${plan.checklist.length}</span></span>` : ''}${jobPlanBadges(j)}</button>`;
}
function pitBox(j: import('../types/domain.js').Job, n: number, reminders: SlotforgeDomainReminder[]) {
  const c = db.cars.find(c => c.id === j.carId),
    s = pitJobState(j),
    awaited = s.waiting ? openShoppingFor(j.id) : 0;
  const gauge = pitGauge(pitCarReminder(reminders, j.carId), 46),
    plate = [c?.number ? '#' + c.number : '', c?.maker, j.kind === 'general' ? '' : 'Saved setup plan'].filter(Boolean).join(' · ');
  // The car's photo heads the box; the box number and its state sit on the photo.
  return `<article class="pit-box${s.waiting ? ' waiting' : ''}${s.overdue ? ' overdue' : ''}" data-job="${esc(j.id)}"><div class="pit-photo">${pitCarPicture(c, true)}<header class="pit-box-head"><span class="pit-lamp" title="${s.waiting ? 'Waiting for parts' : 'Ready to work'}"></span><h3>Box ${String(n).padStart(2, '0')}</h3><span class="pit-box-state">${s.label}</span></header>${s.waiting ? `<span class="pit-crate">${icon('shopping')}${awaited ? awaited + (awaited === 1 ? ' part' : ' parts') + ' awaited' : 'Parts awaited'}</span>` : ''}${gauge ? `<div class="pit-photo-gauge">${gauge}</div>` : ''}</div><div class="pit-box-title"><strong>${esc(c?.name || 'Unknown car')}</strong><span class="pit-plate">${esc([plate, 'Updated ' + date(j.updated)].filter(Boolean).join(' · '))}</span></div><div class="pit-peg">${pitTag(j)}</div><footer class="pit-box-foot">${btn('Edit', 'edit-job', 'small', j.id)}${btn('Open car', 'open-car', 'small ghost', j.carId)}${btn('Resume job →', 'open-job', 'small', j.id)}</footer></article>`;
}
/** Open shopping lines of a job (the parts it waits for). */
function openShoppingFor(jobId: string) {
  return (db.planning?.shopping || []).filter(
    (s: PlanShoppingLine) => s.jobId === jobId && !shopDeleted(s) && !shopDone(s)
  ).length;
}
function pitReminderRow(e: SlotforgeDomainReminder, action: string) {
  const c = db.cars.find(c => c.id === e.carId),
    lap = e.lapStatus;
  return `<div class="pit-arrival${slotforgeDomain.reminderDue(e) ? ' due' : ''}"><span class="pit-arrival-car">${pitCarPicture(c)}</span><div><strong>${esc(e.task || e.title)}</strong><div class="tiny muted">${esc(c?.name)} · ${slotforgeDomain.reminderDue(e) ? '<strong class="reminder-due">Due</strong> · ' : ''}${esc(slotforgeDomain.reminderText(e))}</div>${lap ? `<progress value="${Math.min(lap.driven, lap.interval)}" max="${lap.interval || 1}"></progress>` : ''}</div><div class="actions">${action}${btn('Open car', 'open-car', 'small ghost', e.carId)}</div></div>`;
}
function renderPitLane() {
  const reminders = pitReminders(),
    query = !!db._view?.jobCounts,
    all = db.jobs.filter(j => query || !jobCategory || (j.category || 'general') === jobCategory),
    active = pitSortJobs(
      all.filter(j => j.status === 'active'),
      reminders
    ),
    closed = all.filter(j => j.status !== 'active'),
    busy = new Set(db.jobs.filter(j => j.status === 'active').map(j => j.carId)),
    arrivals = reminders.filter(e => !busy.has(e.carId)),
    shown = pitLaneAllBoxes ? active : active.slice(0, PIT_LANE_BOXES),
    counts = db._view?.jobCounts,
    waiting = active.filter(j => pitJobState(j).waiting).length,
    overdue = active.filter(j => pitJobState(j).overdue).length,
    serviceDue = reminders.filter(e => slotforgeDomain.reminderDue(e)).length;
  // One slim row: how many boxes are busy, then only the counts that have something in them.
  const inBoxes = counts ? counts.active : active.length,
    flags = [
      waiting ? `<span class="pit-flag warn"><b>${waiting}</b> waiting for parts</span>` : '',
      overdue ? `<span class="pit-flag bad"><b>${overdue}</b> overdue</span>` : '',
      serviceDue ? `<span class="pit-flag bad"><b>${serviceDue}</b> service due</span>` : ''
    ].join('');
  const wall = `<section class="pit-strip" aria-label="Pit lane"><span class="pit-count"><b>${inBoxes}</b> ${inBoxes === 1 ? 'car' : 'cars'} in the boxes</span>${flags || (inBoxes ? '<span class="pit-flag ok">All clear</span>' : '')}<div class="pit-wall-controls">${jobCategoryFilter()}${query ? btn('Completed & cancelled (' + counts!.closed + ')', 'query-closed-jobs') : closed.length ? btn('Completed & cancelled (' + closed.length + ')', 'pit-closed') : ''}</div></section>`;
  const boxes = `<div class="pit-boxes">${shown.map((j, i) => pitBox(j, i + 1, reminders)).join('')}<article class="pit-box empty"><span class="pit-empty-plus" aria-hidden="true">+</span><strong>Empty box</strong><span class="tiny muted">Bring a car in to start a workshop job.</span>${btn(icon('plus') + ' New workshop job', 'new-job', 'primary small')}</article></div>${active.length > PIT_LANE_BOXES ? `<div class="pit-more">${btn(pitLaneAllBoxes ? 'Show the first ' + PIT_LANE_BOXES + ' boxes' : 'Show ' + (active.length - PIT_LANE_BOXES) + ' more boxes', 'pit-more-boxes', 'small')}</div>` : ''}${query ? viewPager(db._view!.list as unknown as QueryPager) : ''}`;
  // Pit entry and the service book only appear once the collection has service reminders.
  const entry = reminders.length ? `<div><div class="pit-road-head"><span class="pit-arrow" aria-hidden="true">→</span><h3>Pit entry</h3><span class="tiny muted">Service coming up on cars with no job yet</span></div>${arrivals.length ? `<div class="pit-arrivals">${arrivals.slice(0, 6).map(e => pitReminderRow(e, btn('Bring in for this', 'pit-bring-in', 'small', e.id))).join('')}</div>` : '<p class="tiny muted">Nobody waiting at pit entry. Record maintenance on a car and set a next due date or a number of laps to create a reminder.</p>'}<details class="pit-service-book"><summary>Service book <span class="badge">${reminders.length}</span><span class="tiny muted">Every service reminder, including cars already in a box</span></summary>${reminders.length ? reminders.map(e => pitReminderRow(e, busy.has(e.carId) ? '' : btn('Bring in for this', 'pit-bring-in', 'small', e.id))).join('') : '<p class="muted">No service reminders.</p>'}${viewPager(db._view?.reminders)}</details></div>` : '';
  const lane = `<section class="pit-lane-road${reminders.length ? '' : ' exit-only'}">${entry}<div><div class="pit-road-head"><h3>Pit exit</h3><span class="tiny muted">Recent work</span><span class="pit-arrow" aria-hidden="true">→</span></div><div class="pit-exit-log" id="recent-work-content">${renderRecentWork()}</div></div></section>`;
  const history = !query && closed.length ? `<details class="job-history pit-history" id="pit-closed-jobs"><summary>Completed & cancelled jobs <span class="badge">${closed.length}</span></summary>${jobCards(closed)}</details>` : '';
  return `<div class="pit-lane">${wall}${boxes}${lane}${history}</div>`;
}
/** The job page as the inside of its box: a box header, then the job's own panels on the pegboard. */
function pitBoxInside(view: JobView, body: string) {
  const j = view.job,
    c = db.cars.find(c => c.id === j.carId),
    active = j.status === 'active',
    s = pitJobState(j),
    reminders = pitReminders(),
    order = pitSortJobs(
      db.jobs.filter(x => x.status === 'active'),
      reminders
    ),
    n = order.findIndex(x => x.id === j.id) + 1,
    category = JobTypes.get(j.category);
  const lamp = active ? (s.waiting ? 'waiting' : '') : 'closed',
    where = active
      ? (n ? 'Box ' + String(n).padStart(2, '0') + ' · ' : '') + s.label
      : j.status === 'completed'
        ? 'Completed · ' + date(j.finished)
        : 'Cancelled · ' + date(j.finished);
  return `<div class="pit-inside"><header class="pit-inside-head ${lamp}">${btn('← Pit lane', 'jobs-back', 'small ghost')}<span class="pit-lamp"></span><span class="pit-eye">${esc(where)}</span><div class="pit-inside-title page-head"><span class="job-kind">${icon(category.icon)}${category.label}</span><h1>${esc(j.name)}</h1><span class="muted">${esc([view.carName, c?.number, c?.maker].filter(Boolean).join(' · '))}</span></div><div class="pit-inside-lift">${pitCarPicture(c, true)}${pitGauge(pitCarReminder(reminders, j.carId), 60)}</div><div class="actions">${jobPlanBadges(j)}${active ? btn(icon('edit') + ' Edit details', 'edit-job', 'small', j.id) : ''}${btn('Open car →', 'open-car', 'small ghost', j.carId)}</div></header><div class="pit-room">${body}</div></div>`;
}
function pitLaneAction(action: string, id: string | undefined) {
  if (action === 'pit-more-boxes') {
    pitLaneAllBoxes = !pitLaneAllBoxes;
    render();
    return true;
  }
  if (action === 'pit-bring-in') {
    const e = pitReminders().find(e => e.id === id);
    if (e) newWorkshopJob(e.carId, e.task || e.title);
    return true;
  }
  if (action === 'pit-closed') {
    const d = document.querySelector<HTMLDetailsElement>('#pit-closed-jobs');
    if (d) {
      d.open = true;
      d.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    return true;
  }
  return false;
}
