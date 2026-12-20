'use strict';
// Help & Guides, as in SlotForge Anvil and Frame (their src/help.ts): a window with a start page, topics grouped like
// the main menu and search; a "? Help F1" pill beside every page's title; and a drawer at the right with the article
// for the page in use, which follows you from page to page. The articles are in help-articles.ts, the look in help.css.
// Loaded before app.js, which draws the first page at once: nothing here may use app.js's names while loading.
type HelpTopic = (typeof HelpArticles)['all'][number];
const helpById = new Map(HelpArticles.all.map(t => [t.id, t] as const));
/** The start page's steps: title, line, and the article each one opens. */
const helpFirstSteps: [title: string, line: string, id: string][] = [
  ['Add a car', 'A name is enough. Ctrl+N works from any page.', 'manage'],
  ['Give it a photo', 'Drop a picture on the car, or use Photos & documents.', 'photos'],
  ['See it on display', 'Garage › Display is your showroom.', 'display'],
  ['Count your parts', 'A stock-take goes through your drawers one by one.', 'stock-take'],
  ['Keep a copy somewhere else', 'Settings › Backups, with a folder on another drive.', 'backups']
];
const helpState = { topic: 'home', query: '', open: new Set<string>(), recent: [] as string[], here: '' };
const helpSide = { topic: '', query: '' };
let helpWindow: HTMLDialogElement | null = null,
  helpDrawer: HTMLElement | null = null;

/** The article for what is on screen, or ''. */
function helpHere() {
  if (typeof db === 'undefined' || !db) return '';
  const tab =
    page === 'Cars'
      ? carId && car()
        ? 'Car: ' + section
        : wishlistTab()
          ? 'Cars: Wishlist'
          : ''
      : page === 'Parts'
        ? document.querySelector('#main .stocktake')
          ? 'Parts: Stock-take'
          : 'Parts: ' + partsTab
        : page === 'Workshop'
          ? 'Workshop: ' + (workshopJob ? 'Job' : toolboxTab)
          : page === 'Library'
            ? libraryTab === 'parts'
              ? 'Library: Parts catalogue'
              : libraryTab === 'fields'
                ? 'Library: Custom fields'
                : ''
            : page === 'Settings'
              ? 'Settings: ' + settingsSectionName(settingsSection)
              : '';
  return HelpArticles.at(tab, page);
}
const helpChips = (ids: string[]) =>
  `<div class="help-related">${ids.map(id => `<button class="help-chip" type="button" data-help="${id}">${esc(helpById.get(id)!.title)} →</button>`).join('')}</div>`;
function helpSeen(id: string) {
  if (helpById.has(id)) helpState.recent = [id, ...helpState.recent.filter(x => x !== id)];
}
function helpMarked(text: string, query: string) {
  const terms = HelpArticles.fold(query)
    .split(' ')
    .filter(w => w.length > 1);
  if (!terms.length) return esc(text);
  return text
    .split(new RegExp(`(${terms.join('|')})`, 'gi'))
    .map((part, i) => (i % 2 ? `<mark>${esc(part)}</mark>` : esc(part)))
    .join('');
}
function helpSnippet(t: HelpTopic, query: string) {
  const text = HelpArticles.plain(`${t.note} ${t.body}`),
    found = HelpArticles.fold(query)
      .split(' ')
      .map(w => text.toLowerCase().indexOf(w))
      .find(n => n >= 0),
    from = Math.max(0, (found ?? 0) - 50);
  return (from ? '…' : '') + text.slice(from, from + 150) + (from + 150 < text.length ? '…' : '');
}
function helpHits(query: string) {
  const hits = HelpArticles.search(query);
  return `<div class="help-crumb">Help / Search</div><h3 tabindex="-1">Find an answer</h3><p class="muted" role="status">${hits.length} ${hits.length === 1 ? 'topic' : 'topics'} matching “${esc(query)}”</p>${
    hits
      .map(
        t =>
          `<button type="button" class="help-hit" data-help="${t.id}"><strong>${helpMarked(t.title, query)}</strong><small>${esc(t.group.title)}</small><span>${helpMarked(helpSnippet(t, query), query)}</span></button>`
      )
      .join('') || '<p class="muted">Try other words, or browse the topics.</p>'
  }`;
}
/** An article, in the Help window (full, with a button to its page) or in the drawer. */
function helpArticleHtml(t: HelpTopic, full: boolean) {
  const i = HelpArticles.all.indexOf(t),
    step = (x: HelpTopic | undefined, dir: 'prev' | 'next') =>
      x
        ? `<button type="button" class="help-step ${dir}" data-help="${x.id}"><small>${dir === 'prev' ? '← Before' : 'Next →'}</small>${esc(x.title)}</button>`
        : '<span></span>',
    related = (t.related || []).filter(id => helpById.has(id) && id !== t.id);
  return `<article class="help-article"><div class="help-crumb">Help / ${esc(t.group.title)}</div><h3 tabindex="-1">${esc(t.title)}</h3>${
    t.id === helpState.here ? '<span class="help-here">About this page</span>' : ''
  }<div class="help-plain"><b>In plain words</b><p>${t.note}</p></div><div class="help-body">${t.body}</div>${
    full && t.open && t.id !== helpState.here
      ? `<div class="help-actions"><button class="btn small" type="button" data-help-open="${t.id}">Open ${esc(t.open[1] || tickerNames[t.open[0]] || t.open[0])} ↗</button></div>`
      : ''
  }${related.length ? `<span class="help-k">Related guides</span>${helpChips(related)}` : ''}<nav class="help-nextprev" aria-label="More articles">${step(HelpArticles.all[i - 1], 'prev')}${step(HelpArticles.all[i + 1], 'next')}</nav></article>`;
}
/** Goes to an article's page, and to its tab or section there. */
function helpGo(t: HelpTopic) {
  const [to, tab] = t.open!;
  if (paletteBusy()) return;
  if (to === 'Settings') return paletteGo('Settings', tab || 'Backups');
  if (to === 'Review') return paletteRunAction('open-review');
  if (to === 'Cars') carScope = tab === 'Wishlist' && wishlistUi ? 'wishlist' : 'collection';
  if (to === 'Parts') partsTab = tab || 'Stock';
  if (to === 'Library') libraryTab = tab === 'Parts catalogue' ? 'parts' : tab === 'Custom fields' ? 'fields' : 'choices';
  if (to === 'Workshop') {
    workshopJob = null;
    toolboxTab = tab || 'Jobs';
  }
  paletteRunAction('nav', to);
}

// ---------- the Help window ----------
function helpRail() {
  const cur = helpState.query ? '' : helpState.topic;
  return `<button type="button" class="help-topic help-start" data-help="home"${cur === 'home' ? ' aria-current="page"' : ''}>Help home</button>${HelpArticles.groups
    .map(
      g =>
        `<details class="help-group" data-help-group="${g.id}"${g.topics.some(t => t.id === cur) || helpState.open.has(g.id) ? ' open' : ''}><summary>${esc(g.title)}<em>${g.topics.length}</em></summary>${g.topics
          .map(
            t =>
              `<button type="button" class="help-topic" data-help="${t.id}"${t.id === cur ? ' aria-current="page"' : ''}>${esc(t.title)}${t.id === helpState.here ? '<span class="help-herek">this page</span>' : ''}</button>`
          )
          .join('')}</details>`
    )
    .join('')}`;
}
function helpHome() {
  const recent = helpState.recent.slice(0, 6);
  return `<div class="help-home"><section class="help-startcard"><span class="help-k">Start here</span><h3 tabindex="-1">Your first collection, step by step</h3><ol class="help-steps">${helpFirstSteps
    .map(
      ([title, line, id], i) =>
        `<li><button type="button" data-help="${id}"><i>Step ${i + 1}</i><b>${esc(title)}</b><small>${esc(line)}</small></button></li>`
    )
    .join('')}</ol><button type="button" class="btn small" data-help="first-collection">Read the whole guide →</button></section>${
    recent.length ? `<div><span class="help-k">You read lately</span>${helpChips(recent)}</div>` : ''
  }<div><span class="help-k">Browse by topic · ${HelpArticles.all.length} articles</span><div class="help-tiles">${HelpArticles.groups
    .map(
      g =>
        `<button type="button" class="help-tile" data-help="${g.topics[0].id}"><b>${esc(g.title)}</b><em>${g.topics.length}</em><small>${esc(g.words)}</small></button>`
    )
    .join('')}</div></div></div>`;
}
function drawHelpWindow(focus = false) {
  if (!helpWindow) return;
  helpWindow.querySelector('.help-rail')!.innerHTML = helpRail();
  const reader = helpWindow.querySelector<HTMLElement>('.help-reader')!,
    t = helpById.get(helpState.topic);
  reader.innerHTML = helpState.query.trim() ? helpHits(helpState.query) : t ? helpArticleHtml(t, true) : helpHome();
  reader.scrollTop = 0;
  if (focus) reader.querySelector<HTMLElement>('h3')?.focus({ preventScroll: true });
}
function showHelpTopic(id: string, focus = true) {
  helpState.query = '';
  helpWindow!.querySelector<HTMLInputElement>('[data-help-search]')!.value = '';
  helpState.topic = helpById.has(id) ? id : 'home';
  helpSeen(helpState.topic);
  drawHelpWindow(focus);
}
function buildHelpWindow() {
  const box = (helpWindow = document.createElement('dialog'));
  box.id = 'help-window';
  box.className = 'help-dialog';
  box.setAttribute('aria-label', 'Help and Guides');
  box.innerHTML = `<section class="help-hub"><div class="help-header"><div class="help-heading"><span class="help-k">SlotForge Paddock</span><h2>Help &amp; Guides</h2><p>From your first car to a full workshop.</p></div><label class="help-search"><span class="help-k">Find an answer</span><input type="search" data-help-search maxlength="200" placeholder="Search Help, such as backup or tyres"></label><button type="button" class="btn ghost small help-close" aria-label="Close Help">✕</button></div><div class="help-shell"><nav class="help-rail" aria-label="Help topics"></nav><div class="help-reader"></div></div></section>`;
  box.querySelector('.help-close')!.addEventListener('click', () => box.close());
  box.addEventListener('click', e => {
    if (e.target === box) return box.close();
    // A group stays open only when you opened it yourself. (A click on its heading comes before it opens or closes.)
    const group = (e.target as Element).closest('summary')?.parentElement as HTMLDetailsElement | undefined;
    if (group) helpState.open[group.open ? 'delete' : 'add'](group.dataset.helpGroup!);
    const b = (e.target as Element).closest<HTMLElement>('[data-help],[data-help-open]');
    if (!b) return;
    if (b.dataset.helpOpen) {
      box.close();
      helpGo(helpById.get(b.dataset.helpOpen)!);
    } else showHelpTopic(b.dataset.help!);
  });
  box.querySelector('[data-help-search]')!.addEventListener('input', e => {
    helpState.query = (e.target as HTMLInputElement).value;
    drawHelpWindow();
  });
  document.body.append(box);
}
function openHelp(id = 'home') {
  if (document.querySelector('dialog[open]')) return;
  helpState.here = helpHere();
  closeHelpDrawer();
  if (!helpWindow) buildHelpWindow();
  showHelpTopic(id, false);
  helpWindow!.showModal();
  helpWindow!.querySelector<HTMLElement>('.help-reader h3')?.focus({ preventScroll: true });
}

// ---------- the drawer ----------
const helpDrawerOpen = () => !!helpDrawer && !helpDrawer.hidden;
function drawHelpDrawer(focus = false) {
  const body = helpDrawer!.querySelector<HTMLElement>('.help-dbody')!,
    t = helpById.get(helpSide.topic);
  body.innerHTML = helpSide.query.trim()
    ? helpHits(helpSide.query)
    : t
      ? helpArticleHtml(t, false)
      : '<p class="muted">No help for this page yet. Open Help for every guide.</p>';
  body.scrollTop = 0;
  if (focus) body.querySelector<HTMLElement>('h3')?.focus({ preventScroll: true });
}
/** The drawer starts under the top bar, and reaches the top once the bar has scrolled away. */
function placeHelpDrawer() {
  if (helpDrawerOpen())
    helpDrawer!.style.setProperty('--help-top', Math.max(0, Math.round($('#header').getBoundingClientRect().bottom)) + 'px');
}
function setHelpSide(id: string, focus: boolean) {
  helpSide.topic = id;
  helpSide.query = '';
  helpDrawer!.querySelector<HTMLInputElement>('[data-help-dsearch]')!.value = '';
  helpSeen(id);
  drawHelpDrawer(focus);
}
function buildHelpDrawer() {
  const el = (helpDrawer = document.createElement('aside'));
  el.className = 'help-drawer';
  el.setAttribute('aria-label', 'Help for this page');
  el.hidden = true;
  el.innerHTML = `<div class="help-dhead"><label class="help-dsearch"><span class="help-k">Search Help</span><input type="search" data-help-dsearch maxlength="200" placeholder="Search Help"></label><button type="button" class="help-key" data-help-dclose aria-label="Close help" title="Close (Esc)">Esc</button></div><div class="help-dbody"></div><div class="help-dfoot"><span><kbd>F1</kbd> help for this page</span><button type="button" class="btn small help-dopen" data-help-dfull>Open in Help ↗</button></div>`;
  el.addEventListener('click', e => {
    const at = e.target as Element;
    if (at.closest('[data-help-dclose]')) return closeHelpDrawer();
    if (at.closest('[data-help-dfull]')) return openHelp(helpSide.query.trim() ? 'home' : helpSide.topic || 'home');
    const b = at.closest<HTMLElement>('[data-help]');
    if (b) setHelpSide(b.dataset.help!, true);
  });
  el.querySelector('[data-help-dsearch]')!.addEventListener('input', e => {
    helpSide.query = (e.target as HTMLInputElement).value;
    drawHelpDrawer();
  });
  document.body.append(el);
}
function openHelpDrawer(focus = true) {
  const id = helpHere();
  if (!helpDrawer) buildHelpDrawer();
  helpState.here = id;
  helpDrawer!.hidden = false;
  document.body.classList.add('help-drawer-open');
  placeHelpDrawer();
  setHelpSide(id, focus);
}
function closeHelpDrawer() {
  if (!helpDrawerOpen()) return;
  const inside = helpDrawer!.contains(document.activeElement);
  helpDrawer!.hidden = true;
  document.body.classList.remove('help-drawer-open');
  if (inside) document.querySelector<HTMLElement>('#main .help-pill')?.focus({ preventScroll: true });
}

// ---------- the button in the top bar and the pill on every page ----------
function helpButtonHtml() {
  return '<button type="button" class="btn help-btn" data-help-window title="Help &amp; Guides (F1: help for this page)"><span class="help-q" aria-hidden="true">?</span><span>Help</span></button>';
}
/** Puts the pill beside the page's title, after every redraw of the page. */
function placeHelpPill() {
  const main = $('#main');
  if (main.querySelector('.help-pill') || !helpHere()) return;
  const pill = document.createElement('button');
  pill.type = 'button';
  pill.className = 'help-pill';
  pill.title = 'Help for this page (F1)';
  pill.innerHTML = '<span class="q" aria-hidden="true">?</span>Help<kbd>F1</kbd>';
  // On one line with the page's title, or with "← Cars" on a car's page.
  const beside = main.querySelector('.car-side-back, .page-heading h1');
  if (beside) {
    const row = document.createElement('div');
    row.className = 'help-row';
    beside.before(row);
    row.append(beside, pill);
  } else main.querySelector('.pit-inside-head, .home-welcome-actions')?.append(pill);
}
new MutationObserver(() => {
  placeHelpPill();
  if (!helpDrawerOpen()) return;
  placeHelpDrawer();
  // The drawer follows you to another page, unless you are searching in it.
  const id = helpHere();
  if (id && id !== helpState.here && !helpSide.query.trim()) {
    helpState.here = id;
    setHelpSide(id, false);
  }
}).observe(document.querySelector('#main')!, { childList: true });
window.addEventListener('scroll', placeHelpDrawer, { passive: true });
window.addEventListener('resize', placeHelpDrawer);
document.addEventListener('click', e => {
  const at = e.target as Element | null;
  if (at?.closest?.('[data-help-window]')) openHelp();
  else if (at?.closest?.('.help-pill')) helpDrawerOpen() ? closeHelpDrawer() : openHelpDrawer();
});
document.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.isComposing || typeof db === 'undefined' || !db) return;
  if (document.querySelector('dialog[open]')) return;
  if (e.key === 'F1') {
    e.preventDefault();
    if (helpDrawerOpen()) closeHelpDrawer();
    else openHelpDrawer();
  } else if (e.key === 'Escape' && helpDrawerOpen()) closeHelpDrawer();
});
