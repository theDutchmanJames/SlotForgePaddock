'use strict';
// The top bar with live figures (docs/ui-reference/app-critique-2026-12, option C "timing ticker", reworked
// as buttons on request): one slim row with the mark, the collection pill (the old database bar), search and
// Review; under it the page buttons in their groups, each with a small mono figure when it has something to
// say (cars, open jobs, to buy, warnings). The buttons keep data-action="nav" and data-id as before.

/** A shorter name in the ticker; the page itself keeps its full title. */
const tickerNames: Record<string, string> = {
  Showroom: 'Display',
  Cars: 'Manage',
  'Shopping List': 'Shopping',
  'Build from Scratch': 'Build',
  Library: 'Names & lists'
};

type TickerFigure = { value: string; unit: string; tone?: 'warn' | 'quiet' };

/** Settings answers that need you, the same count as the "Is my data safe?" pill. */
function tickerSettingsNeeds() {
  if (!local() || !autoBackupState) return 0;
  try {
    return settingsAnswers().filter((a) => a.state === 'warn').length;
  } catch {
    return 0; // A status still loading must not break the header.
  }
}

function tickerFigure(name: string): TickerFigure | null {
  const t = db._view?.ticker,
    n = (v: number | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : null),
    count = (v: number | null, one: string, many: string, warn = false): TickerFigure | null =>
      v === null ? null : { value: v.toLocaleString(), unit: v === 1 ? one : many, tone: v ? (warn ? 'warn' : undefined) : 'quiet' };
  switch (name) {
    case 'Cars':
      return count(n(t?.cars), 'car', 'cars');
    case 'Parts':
      return count(n(t?.parts), 'in stock', 'in stock');
    case 'Shopping List':
      return count(n(t?.shopping), 'to buy', 'to buy');
    case 'Workshop': {
      const jobs = n(t?.jobs),
        due = n(t?.due) || 0;
      if (jobs === null) return null;
      return due
        ? { value: jobs.toLocaleString(), unit: `open · ${due} due`, tone: 'warn' }
        : count(jobs, 'open job', 'open jobs');
    }
    case 'Connections': {
      const on = !!(net.sharing || clubState?.active || clubState?.role === 'coordinator' || !local());
      return { value: on ? 'On' : 'Off', unit: '', tone: on ? undefined : 'quiet' };
    }
    case 'Settings': {
      const needs = tickerSettingsNeeds();
      return needs ? { value: String(needs), unit: needs === 1 ? 'needs you' : 'need you', tone: 'warn' } : { value: 'OK', unit: '', tone: 'quiet' };
    }
    default:
      return { value: '—', unit: '', tone: 'quiet' };
  }
}

/** The collection pill: which database is open and whether it is saved, in place of the old database bar. */
function tickerCollectionPill(remote: typeof db | null) {
  const state = local()
      ? clubState?.active
        ? clubState.state === 'connected'
          ? 'Dealership connected'
          : clubState.state === 'outdated'
            ? 'Collection copy out of date'
            : 'Dealership offline · saved copy'
        : 'Saved on this computer'
      : net.remote?.state === 'connected'
        ? 'Connected'
        : 'Saved view · offline',
    kind = local()
      ? clubState?.active
        ? 'Dealership collection copy'
        : clubState?.role === 'coordinator'
          ? 'Dealership Mode'
          : 'Local database'
      : net.remote?.permissions?.submit
        ? 'Shared collection · Submit for review'
        : 'Shared collection · Browse only',
    offline = local() ? !!(clubState?.active && clubState.state !== 'connected') : net.remote?.state !== 'connected';
  return (
    `<label class="tk-coll ${offline ? 'is-offline' : ''}" title="${esc(kind)} · ${esc(state)}"><span class="dot ${offline ? 'offline' : ''}" aria-hidden="true"></span>` +
    `<select id="database-select" aria-label="Current database: ${esc(kind)}, ${esc(state)}"><option value="local">${esc(db.settings.name)}</option>${remote ? `<option value="remote" ${source === 'remote' ? 'selected' : ''}>${esc(remote.settings.name)} · Shared</option>` : ''}</select>` +
    `${kind === 'Local database' ? '' : `<span class="tk-kind">${esc(kind)}</span>`}<span class="sr-only">${esc(state)}</span></label>`
  );
}

function tickerCell(name: string) {
  const on = page === name,
    fig = tickerFigure(name),
    label = tickerNames[name] || name,
    // A figure shows only when it says something: a count above zero, a warning, or a connection that is on.
    shown = fig && fig.tone !== 'quiet' && fig.value !== '—' ? fig : null;
  return `<button type="button" class="nav-btn tk-cell ${on ? 'active' : ''}" data-action="nav" data-id="${esc(name)}" aria-current="${on ? 'page' : 'false'}" aria-label="${esc(label)}${shown ? `: ${esc(shown.value)} ${esc(shown.unit)}` : ''}"${shown ? ` title="${esc(shown.value)} ${esc(shown.unit)}"` : ''}>${icon(uiPageIcons[name as keyof typeof uiPageIcons])}<span class="tk-name">${esc(label)}</span>${shown ? `<span class="tk-fig ${shown.tone ? 'is-' + shown.tone : ''}" aria-hidden="true">${esc(shown.value)}</span>` : ''}</button>`;
}

/** Draws the header and empties the old database bar (kept in the page for older styles and tests). */
function renderTickerHeader(remote: typeof db | null) {
  const header = $('#header');
  header.className = 'ticker-header';
  header.innerHTML =
    `<div class="tk-top"><div class="brand"><span class="brand-mark" aria-hidden="true"><span class="paddock-brand-symbol"></span></span><div class="brand-copy"><span class="brand-wordmark" role="img" aria-label="SlotForge Paddock"><img class="brand-wordmark-light" src="../assets/paddock-wordmark-light.svg" alt="" width="600" height="90"><img class="brand-wordmark-dark" src="../assets/paddock-wordmark-dark.svg" alt="" width="600" height="90"></span><small>Collection & workshop</small></div></div>` +
    tickerCollectionPill(remote) +
    `<nav class="main-nav tk-nav" aria-label="Main navigation">${navGroups
      .map(
        (group) =>
          `<span class="nav-group">${group
            .filter((name) => name !== 'Cars')
            .map((name) =>
              // Showroom and Cars are one Garage with two lenses: Display and Manage.
              name === 'Showroom'
                ? `<span class="tk-garage ${['Showroom', 'Cars'].includes(page) ? 'on' : ''}" role="group" aria-label="Garage"><span class="tk-garage-name">${icon('car')}Garage</span>${tickerCell('Showroom')}${tickerCell('Cars')}</span>`
                : tickerCell(name)
            )
            .join('')}</span>`
      )
      .join('')}</nav>` +
    `<span class="tk-status">${net.sharing ? badge(net.hostingMode === 'dealership' ? 'Dealership online' : 'Sharing enabled', 'good') : ''}${updateNoticeHtml()}</span>` +
    `<div class="header-tools">${paletteButtonHtml()}${helpButtonHtml()}${reviewButton()}</div></div>`;

  $('#database-bar').innerHTML = '';
}

/** The Garage's two lenses at the top of Showroom (Display) and Cars (Manage); search carries across. */
function garageLens(active: 'Showroom' | 'Cars') {
  const one = (id: 'Showroom' | 'Cars', ic: string, label: string) =>
    `<button type="button" data-action="garage-lens" data-id="${id}" class="btn small ${active === id ? 'on' : ''}" aria-pressed="${active === id}">${icon(ic)}${label}</button>`;
  return `<span class="segment garage-lens" role="group" aria-label="Garage view">${one('Showroom', 'photos', 'Display')}${one('Cars', 'list', 'Manage')}</span>`;
}
/** Carries the search to the other lens; app.ts then opens it the same way as its nav button. */
function garageLensAction(id: string | undefined) {
  if (id !== 'Showroom' && id !== 'Cars') return false;
  if (id === 'Cars' && page === 'Showroom') query = showroom.query || '';
  if (id === 'Showroom' && page === 'Cars') showroom.query = query || '';
  return true;
}

// The small ⋯ menus (a car card's, a shopping line's) are <details>: close them on a click elsewhere or Esc.
document.addEventListener('click', (e) => {
  const inside = (e.target as Element | null)?.closest?.('details.car-card-more, details.shop-more');
  for (const d of document.querySelectorAll<HTMLDetailsElement>('details.car-card-more[open], details.shop-more[open]'))
    if (d !== inside) d.open = false;
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const open = document.querySelector<HTMLDetailsElement>('details.car-card-more[open], details.shop-more[open]');
  if (!open) return;
  open.open = false;
  open.querySelector('summary')?.focus();
});
