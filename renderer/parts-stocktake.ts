'use strict';
// Parts, when nothing is in your stock yet: a stock-take instead of an empty cabinet
// (docs/ui-reference/app-critique-2026-12, "Empty and zero states" option B). Choose a drawer, and the
// catalogue's parts for it are listed with a counter; you count what is in the drawer, and one button adds
// every counted part to your stock. Counting is a draft on this screen until you press Add to my stock;
// each part is then added with planning.receive (the same as Add to my stock on a part, without a purchase).

const stockTake = {
  /** On while the stock-take replaces the empty cabinet. */
  on: false,
  /** Left by the person, so an empty stock shows the cabinet again until Parts is reopened. */
  dismissed: false,
  drawer: '',
  counts: new Map<string, number>(),
  saving: false
};

function stockTakeActive() {
  if (!stockTake.on || page !== 'Parts' || partsTab !== 'Stock' || stockScope !== 'owned') return false;
  // As soon as anything is in your stock (added here or with Add parts), the cabinet is back.
  if ((db._view?.ticker?.parts || 0) > 0) {
    stockTake.on = false;
    return false;
  }
  return true;
}
const stockTakeDrawer = () => stockTake.drawer || partGroups()[0] || '';

/** Called by the Parts page when your stock turns out empty. True when the stock-take takes over. */
function stockTakeOffer() {
  if (stockTake.dismissed || stockTake.on || !local()) return false;
  stockTake.on = true;
  stockTake.drawer = stockTake.drawer || partGroups()[0] || '';
  queueMicrotask(() => render());
  return true;
}

function stockTakeCounted() {
  let pieces = 0,
    types = 0;
  for (const n of stockTake.counts.values())
    if (n > 0) {
      pieces += n;
      types++;
    }
  return { pieces, types };
}

function stockTakeRow(p: import('../types/domain.js').Part) {
  const n = stockTake.counts.get(p.id) || 0,
    individual = p.tracking === 'individual',
    max = individual ? Math.max(0, 1 - (p.quantity || 0)) : 1000000,
    name = esc(p.name),
    meta = [p.maker, p.reference].filter(Boolean).join(' · ');
  return `<div class="stocktake-row ${n ? 'is-counted' : ''}" data-stocktake-row="${esc(p.id)}"><span class="stocktake-pic">${itemVisual(p)}</span><div class="stocktake-copy"><strong title="${name}">${name}</strong>${meta ? `<span class="mono">${esc(meta)}</span>` : ''}</div><span class="stocktake-have tiny muted">${p.quantity > 0 ? `<b class="mono">${p.quantity}</b> in your stock` : 'From the catalogue'}</span><span class="stocktake-step" role="group" aria-label="Pieces of ${name} in your drawer"><button type="button" class="btn small" data-action="stocktake-minus" data-id="${esc(p.id)}" aria-label="One fewer ${name}" ${n ? '' : 'disabled'}>−</button><b class="mono" aria-live="polite">${n}</b><button type="button" class="btn small" data-action="stocktake-plus" data-id="${esc(p.id)}" aria-label="One more ${name}" ${n >= max ? 'disabled' : ''}>+</button></span></div>`;
}

function renderStockTake() {
  const drawer = stockTakeDrawer(),
    rows = db.parts.filter(
      (p) => (!db._view?.partIds || db._view.partIds.includes(p.id)) && (!drawer || p.category === drawer)
    ),
    { pieces, types } = stockTakeCounted(),
    makers = (db._view?.partMakers || []) as string[];
  const rail = partGroups()
    .map((g) => {
      const counted = db.parts.filter((p) => p.category === g && (stockTake.counts.get(p.id) || 0) > 0).length;
      return `<button type="button" class="stocktake-drawer ${g === drawer ? 'active' : ''}" data-action="stocktake-drawer" data-id="${esc(g)}" aria-current="${g === drawer ? 'true' : 'false'}"><span>${esc(g)}</span>${counted ? `<b class="mono">${counted}</b>` : ''}</button>`;
    })
    .join('');
  const search = `<div class="stocktake-tools"><label class="search parts-search">${icon('search')}<input id="part-search" value="${esc(partQuery)}" placeholder="Search ${esc(drawer.toLowerCase() || 'parts')} by name, maker or reference…" aria-label="Search the catalogue"></label><label class="parts-field"><span class="sr-only">Manufacturer</span><select id="part-maker-filter" aria-label="Manufacturer"><option value="">All manufacturers</option>${makers.map((m) => `<option value="${esc(m)}" ${m === partMakerFilter ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label></div>`;
  const list = rows.length
    ? `<div class="stocktake-list">${rows.map(stockTakeRow).join('')}</div>${viewPager(db._view?.list as unknown as ShoppingListPage | undefined)}`
    : `<div class="stocktake-none"><strong>${partQuery || partMakerFilter ? 'No catalogue parts match' : 'No catalogue parts in this drawer yet'}</strong><span class="muted">Add a part that isn't listed, or try another drawer.</span></div>`;
  return (
    heading(
      'Stock-take',
      'Your drawers are empty here. Count what is in them: choose a drawer and give each part you have a number.',
      btn(icon('plus') + ' Add a part that isn\'t listed', 'add-part')
    ) +
    `<div class="stocktake"><nav class="stocktake-rail" aria-label="Drawers"><span class="stocktake-rail-label">Drawers</span>${rail}</nav><section class="stocktake-main"><div class="stocktake-head"><h2>${esc(drawer || 'All parts')}</h2><span class="muted tiny">From the catalogue · only parts you give a number are added</span></div>${search}${list}</section></div>` +
    `<div class="stocktake-bench" role="status"><span class="stocktake-total">${pieces ? `${icon('check')}<b class="mono">${pieces}</b> ${pieces === 1 ? 'piece' : 'pieces'} counted in <b class="mono">${types}</b> part ${types === 1 ? 'type' : 'types'}` : 'Nothing counted yet'}</span><span class="spacer"></span>${btn('Show the empty cabinet', 'stocktake-leave', 'ghost')}${pieces ? btn(icon('plus') + ' Add to my stock', 'stocktake-save', 'primary') : `<button type="button" class="btn primary" disabled>${icon('plus')} Add to my stock</button>`}</div>`
  );
}

async function stockTakeSave() {
  if (stockTake.saving) return;
  const todo = [...stockTake.counts].filter(([, n]) => n > 0);
  if (!todo.length) return;
  stockTake.saving = true;
  let added = 0;
  try {
    for (const [partId, quantity] of todo) {
      await change('planning.receive', { revision: db.revision, partId, quantity, confirmed: true });
      stockTake.counts.delete(partId);
      added += quantity;
    }
    stockTake.on = false;
    partQuery = '';
    partMakerFilter = '';
    toast(`${added} ${added === 1 ? 'piece' : 'pieces'} added to your stock.`);
  } catch (e) {
    toast((e as Error).message, true);
  } finally {
    stockTake.saving = false;
    await loadView();
  }
}

/** The stock-take's buttons. True when the action was one of them. */
async function stockTakeAction(action: string, id: string | undefined) {
  switch (action) {
    case 'stocktake-drawer':
      if (!partGroups().includes(id || '')) return true;
      stockTake.drawer = id!;
      partQuery = '';
      partMakerFilter = '';
      render();
      return true;
    case 'stocktake-plus':
    case 'stocktake-minus': {
      const p = db.parts.find((x) => x.id === id);
      if (!p) return true;
      const max = p.tracking === 'individual' ? Math.max(0, 1 - (p.quantity || 0)) : 1000000,
        n = Math.min(max, Math.max(0, (stockTake.counts.get(p.id) || 0) + (action === 'stocktake-plus' ? 1 : -1)));
      if (n) stockTake.counts.set(p.id, n);
      else stockTake.counts.delete(p.id);
      const row = document.querySelector(`[data-stocktake-row="${CSS.escape(p.id)}"]`),
        bench = document.querySelector('.stocktake-bench');
      // Redraw only the row and the bench so focus stays on the counter you are pressing.
      if (row && bench) {
        const focused = (document.activeElement as HTMLElement | null)?.dataset.action;
        row.outerHTML = stockTakeRow(p);
        const fresh = document.createElement('div');
        fresh.innerHTML = renderStockTake();
        bench.replaceWith(fresh.querySelector('.stocktake-bench')!);
        const rail = document.querySelector('.stocktake-rail');
        if (rail) rail.replaceWith(fresh.querySelector('.stocktake-rail')!);
        const again = document.querySelector<HTMLButtonElement>(`[data-stocktake-row="${CSS.escape(p.id)}"] [data-action="${focused}"]`);
        (again && !again.disabled ? again : document.querySelector<HTMLButtonElement>(`[data-stocktake-row="${CSS.escape(p.id)}"] [data-action="stocktake-plus"]`))?.focus();
      } else render();
      return true;
    }
    case 'stocktake-leave':
      stockTake.on = false;
      stockTake.dismissed = true;
      partQuery = '';
      partMakerFilter = '';
      render();
      return true;
    case 'stocktake-save':
      await stockTakeSave();
      return true;
  }
  return false;
}
