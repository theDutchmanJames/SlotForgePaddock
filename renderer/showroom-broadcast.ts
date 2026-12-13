'use strict';
// Showroom presentation as a TV race broadcast (docs/ui-reference/showroom-presentation-2026-11,
// option A): the photo fills the screen and slowly zooms, a name caption sits bottom left, a
// timing tower top right shows the car's Timing figures (or its spec sheet), and the controls
// only appear while the mouse moves. Moving to another car runs a short red wipe.
const showroomBroadcast: {
  /** When each photo's slow zoom started, by car id and photo index. */
  drift: Map<string, number>;
  awakeTimer: ReturnType<typeof setTimeout> | null;
  wiping: boolean;
  shownId: string;
  quietFocus: boolean;
} = {
  drift: new Map<string, number>(),
  awakeTimer: null,
  wiping: false,
  shownId: '',
  quietFocus: false
};
const broadcastTwo = (n: number) => String(n).padStart(2, '0');
function broadcastSeconds(state: { seconds?: number }) {
  return state.seconds || showroom.preferences.presentation.seconds;
}
function broadcastLap(ms: number | null) {
  return Number.isFinite(ms) ? (ms! / 1000).toFixed(3) + ' s' : '—';
}
function broadcastDistance(m: number | null) {
  if (!Number.isFinite(m)) return '';
  return m! >= 1000 ? (m! / 1000).toFixed(2) + ' km' : m!.toFixed(1) + ' m';
}
// The tower: Timing races when the car has them, otherwise up to five filled-in specifications.
function broadcastTower(c: import('../types/domain.js').Car) {
  const timing = local() && db._view?.viewerTiming && showroom.viewer?.id === c.id ? db._view.viewerTiming : null;
  if (timing)
    return {
      title: 'On track',
      source: racingLabel(timing.applications),
      rows: [
        ['Races', String(timing.races)],
        ['Best lap', broadcastLap(timing.bestLapMs), 'best'],
        ['Average', broadcastLap(timing.averageLapMs)],
        ['Valid laps', String(timing.validLaps ?? 0)],
        ...(broadcastDistance(timing.distanceM) ? [['Distance', broadcastDistance(timing.distanceM)]] : [])
      ]
    };
  const labels = typeof techLabels === 'object' ? techLabels : {};
  const rows = ['motor', 'chassis', 'motorLayout', 'gear', 'rearTyres', 'weight', 'guide']
    .filter(k => String(c.technical?.[k] || '').trim())
    .slice(0, 5)
    .map(k => [labels[k] || k, String(c.technical[k])]);
  return rows.length ? { title: 'Spec sheet', source: c.maker || '', rows, note: true } : null;
}
// Keep the slow zoom going across redraws (pause, a new photo frame) instead of restarting it.
function broadcastDriftDelay(key: string) {
  if (!showroomBroadcast.drift.has(key)) {
    if (showroomBroadcast.drift.size > 50) showroomBroadcast.drift.clear();
    showroomBroadcast.drift.set(key, Date.now());
  }
  return -((Date.now() - showroomBroadcast.drift.get(key)!) / 1000);
}
// The race-number plate: white number box, red stripe and the year/event and drivers/team box,
// all leaning at the same angle. Shared by the presentation and the Showroom cover.
function broadcastPlate(c: import('../types/domain.js').Car) {
  const history = c.realHistory || {},
    number = history.raceNumber || c.raceNumber || '',
    when = [history.year, history.event].filter(Boolean).join(' · '),
    who = [history.drivers, history.team].filter(Boolean).join(' · ');
  if (!when && !who && !number) return '';
  return `<div class="tvb-plate">${number ? `<span class="tvb-num"><span>${esc(number)}</span></span>` : ''}<span class="tvb-stripe"></span>${when || who ? `<span class="tvb-who">${when ? `<span class="tvb-when">${esc(when)}</span>` : ''}${who ? `<strong>${esc(who)}</strong>` : ''}</span>` : ''}</div>`;
}
function broadcastSub(c: import('../types/domain.js').Car) {
  return [c.maker, c.scale, c.realHistory?.finish]
    .filter(Boolean)
    .map(v => `<span>${esc(v)}</span>`)
    .join('');
}
// The Showroom cover in the same look: the photo fills the banner, the caption sits bottom left.
function renderShowroomCover(c: import('../types/domain.js').Car) {
  const story = c.realHistory?.history || '';
  return `<section class="showroom-hero tvb-cover" aria-label="In the spotlight: ${esc(c.name)}"><button class="showroom-hero-photo" data-action="showroom-open" data-id="${esc(c.id)}" aria-label="View photographs of ${esc(c.name)}">${showroomPhoto(c, true)}</button><div class="tvb-shade"></div><div class="tvb-cover-bug"><span class="tvb-live">In the spotlight</span>${(
    c.usage || []
  )
    .slice(0, 3)
    .map(u => `<span class="tvb-chip">${esc(u)}</span>`)
    .join(
      ''
    )}</div><div class="showroom-hero-copy tvb-cover-copy">${broadcastPlate(c)}<h2 class="tvb-name">${esc(c.name)}</h2><p class="tvb-sub">${broadcastSub(c)}</p>${story ? `<p class="tvb-line">${esc(story)}</p>${btn('Read full history →', 'showroom-history', 'tvb-more', c.id)}` : ''}<div class="actions">${btn('View photos', 'showroom-open', 'primary', c.id)}${btn('View car →', 'showroom-car', 'tvb-ctl', c.id)}${showroom.preferences.cover.mode === 'rotate' ? btn(showroom.coverPaused ? 'Resume cover' : 'Pause cover', 'showroom-cover-pause', 'tvb-ctl') : ''}</div></div></section>`;
}
function renderShowroomBroadcast(
  c: import('../types/domain.js').Car,
  state: ShowroomViewer,
  photos: ReturnType<ShowroomModelApi['photos']>,
  list: ShowroomChoice[]
) {
  const photo = photos[state.photo],
    position = list.findIndex(x => x.id === c.id) + 1,
    history = c.realHistory || {},
    number = history.raceNumber || c.raceNumber || '',
    when = [history.year, history.event].filter(Boolean).join(' · '),
    who = [history.drivers, history.team].filter(Boolean).join(' · '),
    tower = broadcastTower(c),
    story = state.layout === 'history' ? history.history || '' : '',
    seconds = broadcastSeconds(state),
    key = c.id + '|' + state.photo;
  const image = photo
    ? `<img class="tvb-photo" src="${esc(photo.data)}" data-focus-car="${esc(c.id)}" data-focus-photo="${esc(photoKey(c, photo))}" alt="${esc(c.name + ' · ' + photo.name)}" data-style-delay="${broadcastDriftDelay(key)}">`
    : `<div class="showroom-placeholder tvb-placeholder">${icon('car')}<span>No photograph yet</span><p>Add photographs from this car’s Photos & documents section.</p></div>`;
  // The caption and tower slide in only when a new car arrives, not on every redraw.
  const entering = showroomBroadcast.shownId !== c.id;
  showroomBroadcast.shownId = c.id;
  return `<div class="tvb ${state.playing ? 'is-playing' : 'is-paused'}${entering ? ' tvb-enter' : ''}">
<div class="tvb-photo-wrap">${image}</div><div class="tvb-shade"></div>
<div class="tvb-bug"><span class="tvb-live">${state.playing ? '<i></i>Showroom' : 'Paused'}</span><span class="tvb-count">CAR ${broadcastTwo(position)} / ${broadcastTwo(list.length)}</span></div>
${
  tower
    ? `<section class="tvb-tower" aria-label="${esc(tower.title)}"><div class="tvb-tower-head"><h3>${esc(tower.title)}</h3><span>${esc(tower.source)}</span></div>${tower.rows.map(([k, v, cls], i) => `<div class="tvb-row ${cls || ''}"><span class="tvb-pos">${broadcastTwo(i + 1)}</span><span class="tvb-k">${esc(k)}</span><span class="tvb-v">${esc(v)}</span></div>`).join('')}${tower.note && local() ? '<p class="tvb-note">No races from Timing yet. Its best lap shows here after the first one.</p>' : ''}</section>`
    : ''
}
<div class="tvb-lower">
${when || who || number ? `<div class="tvb-plate">${number ? `<span class="tvb-num"><span>${esc(number)}</span></span>` : ''}<span class="tvb-stripe"></span>${when || who ? `<span class="tvb-who">${when ? `<span class="tvb-when">${esc(when)}</span>` : ''}${who ? `<strong>${esc(who)}</strong>` : ''}</span>` : ''}</div>` : ''}
<h2 id="showroom-viewer-title" class="tvb-name">${esc(c.name)}</h2>
<p class="tvb-sub">${[c.maker, c.scale, history.finish]
    .filter(Boolean)
    .map(v => `<span>${esc(v)}</span>`)
    .join('')}</p>
${story ? `<p class="tvb-line">${esc(story)}</p>${btn('Read full history →', 'showroom-history', 'tvb-more', c.id)}` : ''}
</div>
<div class="tvb-controls">${btn('← Previous car', 'showroom-prev', 'tvb-ctl')}${btn('Next car →', 'showroom-next', 'tvb-ctl')}${photos.length > 1 ? btn('‹ Photo', 'showroom-photo-prev', 'tvb-ctl') + `<span class="tvb-photo-count">Photo ${state.photo + 1} / ${photos.length}</span>` + btn('Photo ›', 'showroom-photo-next', 'tvb-ctl') : ''}<span class="tvb-grow"></span>${local() ? btn('Frame photo', 'viewer-photo-focus', 'tvb-ctl', c.id) : ''}${btn(state.playing ? 'Pause' : 'Play', 'showroom-toggle-play', 'tvb-ctl')}${btn(document.fullscreenElement ? 'Exit full screen' : 'Full screen', 'showroom-fullscreen', 'tvb-ctl')}${btn('View car →', 'showroom-car', 'tvb-ctl primary', c.id)}<button class="btn tvb-ctl" data-action="showroom-close" aria-label="Close the presentation">✕ Close</button></div>
<p class="tvb-hint">Move the mouse for controls · Arrow keys: previous / next car · P: ${state.playing ? 'pause' : 'play'} · Escape: close${state.playing ? ` · Next car in ${seconds} seconds` : ''}</p>
<div class="tvb-progress" aria-hidden="true"><i data-style-duration="${seconds}"></i></div>
<div class="tvb-wipe" aria-hidden="true"><div class="tvb-wipe-black"></div><div class="tvb-wipe-next"><span>Up next</span><strong></strong></div></div>
</div>`;
}
// The controls show while the mouse moves or a control has keyboard focus.
function broadcastWake() {
  const dialog = $<HTMLDialogElement>('#showroom-viewer');
  if (!dialog?.classList.contains('broadcast')) return;
  dialog.classList.add('tvb-awake');
  clearTimeout(showroomBroadcast.awakeTimer!);
  showroomBroadcast.awakeTimer = setTimeout(() => dialog.classList.remove('tvb-awake'), 2500);
}
// Restart the progress line whenever the timer for the next car starts.
function broadcastProgress() {
  const bar = $('#showroom-viewer .tvb-progress i');
  if (!bar) return;
  bar.style.animation = 'none';
  void bar.offsetWidth;
  bar.style.animation = '';
  bar.style.animationDuration = broadcastSeconds(showroom.viewer || {}) + 's';
}
// Red wipe naming the next car, then the change, then the wipe leaves.
async function broadcastWipe(nextCar: ShowroomChoice | undefined, change: () => Promise<void>) {
  const dialog = $<HTMLDialogElement>('#showroom-viewer'),
    wipe = dialog?.querySelector<HTMLElement>('.tvb-wipe');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!wipe || reduced || showroomBroadcast.wiping) return change();
  showroomBroadcast.wiping = true;
  try {
    wipe.querySelector('strong')!.textContent = nextCar?.name || '';
    wipe.classList.add('in');
    await new Promise<void>(r => setTimeout(r, 420));
    await change();
    const fresh = $('#showroom-viewer .tvb-wipe');
    if (fresh) {
      fresh.querySelector('strong')!.textContent = nextCar?.name || '';
      fresh.classList.add('hold');
      void fresh.offsetWidth;
      fresh.classList.add('out');
      setTimeout(() => fresh.classList.remove('hold', 'out'), 520);
    }
  } finally {
    showroomBroadcast.wiping = false;
  }
}
document.getElementById('showroom-viewer')!.addEventListener('mousemove', broadcastWake);
// Focus the app moves itself: opening the viewer (showModal focuses its first button), focusing Close,
// keeping focus across a redraw. The browser shows such focus as keyboard focus when the last input
// was a key press, so it runs as quiet focus, which does not wake the controls.
function showroomQuietly(change: () => void) {
  showroomBroadcast.quietFocus = true;
  try {
    change();
  } finally {
    showroomBroadcast.quietFocus = false;
  }
}
const showroomQuietFocus = (element: HTMLElement | null, options: FocusOptions) =>
  showroomQuietly(() => element?.focus(options));
// Keyboard focus (Tab) wakes the controls; focus the app moves itself does not.
document.getElementById('showroom-viewer')!.addEventListener('focusin', e => {
  if (!showroomBroadcast.quietFocus && (e.target as Element).matches?.(':focus-visible')) broadcastWake();
});
