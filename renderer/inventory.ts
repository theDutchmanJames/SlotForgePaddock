type InventoryPart = import('../types/domain.js').Part;
/** A workshop supply's amounts, as a supply and each entry of its amount history have them (src/toolbox.cts). */
interface InventorySupplyAmount {
  kind: string;
  quantity: number;
  remaining: number | null;
  minimum: number | null;
  unit: string;
}
interface InventorySupplyHistoryEntry {
  date: string;
  before: InventorySupplyAmount;
  after: InventorySupplyAmount;
}
/** A workshop supply as src/toolbox.cts saves it. */
interface InventorySupplyRecord extends InventorySupplyAmount, IconItem {
  id: string;
  name: string;
  category: string;
  partType: string;
  maker: string;
  reference: string;
  location: string;
  condition: string;
  notes: string;
  picture: string;
  archived: boolean;
  history: InventorySupplyHistoryEntry[];
  /** Catalogue details, icon choices and time stamps. */
  [key: string]: unknown;
}
/** One main group's figures in the Parts page data (db._view.groups). */
interface InventoryGroupFigures {
  category: string;
  count: number;
  available: number;
  quantity: number;
  /** The same figures per part type (src/view-query.cts PartType). */
  types?: { type: string; count: number; quantity: number; available: number }[];
}
let partCategory = '',
  partTypeFilter = '',
  partMakerFilter = '',
  toolboxTab = 'Jobs',
  supplyQuery = '',
  supplyCategory = '',
  supplyArchived = false,
  supplyLow = false,
  inventoryPhoto = '';
function itemVisual(p: IconItem, large = false) {
  return (
    '<div class="item-visual ' +
    (large ? 'large ' : '') +
    (p.picture ? 'has-photo' : '') +
    '" data-icon-colour="' +
    iconColour(p) +
    '">' +
    (p.picture ? '<img src="' + esc(p.picture) + '" alt="' + esc(p.name) + '">' : itemIcon(p)) +
    '</div>'
  );
}
function categorySelect(name: string, label: string, value: string, values: string[], blank = false) {
  return (
    '<label class="field">' +
    esc(label) +
    '<select name="' +
    name +
    '" id="' +
    name +
    '">' +
    (blank ? '<option value="">All categories</option>' : '') +
    values
      .map(v => '<option value="' + esc(v) + '" ' + (v === value ? 'selected' : '') + '>' + esc(v) + '</option>')
      .join('') +
    '</select></label>'
  );
}
function photoEditor(item: IconItem) {
  return (
    '<div class="row mt"><div id="item-photo-preview">' +
    itemVisual({ ...item, name: 'Selected photograph', picture: inventoryPhoto }) +
    '</div>' +
    btn('Choose photograph', 'item-photo') +
    btn('Remove photograph', 'item-photo-remove') +
    '</div>'
  );
}
function stockSuggestions(kind: 'parts' | 'supplies', key: string) {
  return (
    db._view?.[kind === 'parts' ? 'partSuggestions' : 'supplySuggestions']?.[key] ||
    db[kind].map(p => p[key]).filter(Boolean)
  );
}
function partTypeInput(category: string, value = '') {
  return field('partType', 'Part type', value, 'text', [
    ...(slotforgeCatalogue.parts[category] || []),
    ...(db._view?.partSuggestions?.typesByCategory || db.parts)
      .filter((p: { category?: string }) => p.category === category)
      .map((p: { partType?: string }) => p.partType)
      .filter(Boolean)
  ]);
}
// The part window, after docs/ui-reference/part-window-2026-11 (option A, "part sheet"): a live part card
// with photo, icon, colour and a stock counter on the left; the details in short sections on the right.
// Every value keeps its form name (category, tracking, condition and scale sit in hidden inputs that the
// tiles and switches set), so saving and the rest of the app see exactly the same data as before.
const partConditions = ['New', 'Used', 'Needs inspection'],
  partScales = ['1:24', '1:32', '1:43', 'HO'];
let partAgain = false;
function partTypeChips(category: string, value = '') {
  const types = (slotforgeCatalogue.parts[category] || []).slice(0, 10);
  return types.length
    ? `<div class="ps-types" role="group" aria-label="Common part types">${types.map((t: string) => `<button type="button" class="${t === value ? 'on' : ''}" data-action="ps-type" data-id="${esc(t)}" aria-pressed="${t === value}">${esc(t)}</button>`).join('')}</div>`
    : '';
}
function partSwitch(name: string, value: string, options: string[], label: string) {
  const all = value && !options.includes(value) ? [...options, value] : options;
  return `<input type="hidden" name="${name}" value="${esc(value || '')}"><div class="ps-seg" role="group" aria-label="${esc(label)}" data-ps-for="${name}">${all.map(o => `<button type="button" class="${o === value ? 'on' : ''}" data-action="ps-pick" data-id="${esc(name + '|' + o)}" aria-pressed="${o === value}">${esc(o)}</button>`).join('')}</div>`;
}
function partCategoryTiles(value: string) {
  return `<input type="hidden" name="category" value="${esc(value)}"><div class="ps-cats" role="group" aria-label="Category" data-ps-for="category">${Object.keys(
    slotforgeCatalogue.parts
  )
    .map(
      c =>
        `<button type="button" class="${c === value ? 'on' : ''}" data-action="ps-pick" data-id="${esc('category|' + c)}" aria-pressed="${c === value}"><i aria-hidden="true">${iconSvg(slotforgeIcons.automatic({ category: c, partType: '' }))}</i><span>${esc(c)}</span></button>`
    )
    .join('')}</div>`;
}
function partTrackingCards(value: string) {
  const card = (v: string, title: string, text: string) =>
    `<button type="button" class="${v === value ? 'on' : ''}" data-action="ps-pick" data-id="tracking|${v}" aria-pressed="${v === value}"><b>${title}</b><small>${text}</small></button>`;
  return `<input type="hidden" name="tracking" value="${esc(value)}"><div class="ps-track" role="group" aria-label="How you keep this part" data-ps-for="tracking">${card('quantity', 'Count identical pieces', 'For screws, tyres, gears… you keep a number of the same part.')}${card('individual', 'One tracked piece', 'For a numbered motor or a tuned part you follow on its own.')}</div>`;
}
function partSheetTitle() {
  const form = $<HTMLFormElement>('#modal-form');
  if (!form?.querySelector('.part-sheet')) return;
  const v = (n: string) => (form.elements.namedItem(n) as HTMLInputElement | null)?.value?.trim() || '';
  $('#ps-title').textContent = v('name') || 'New part';
  $('#ps-title').classList.toggle('muted', !v('name'));
  $('#ps-sub').textContent =
    [v('maker'), v('reference'), v('scale')].filter(Boolean).join(' · ') ||
    'Name, manufacturer and reference appear here';
  $('#ps-chips').innerHTML =
    `<span class="ps-chip blue">${esc(v('category'))}</span>` +
    (v('partType') ? `<span class="ps-chip">${esc(v('partType'))}</span>` : '');
  $('#ps-qty-unit').textContent = v('tracking') === 'individual' ? 'tracked piece' : 'identical pieces';
}
// Keep the tiles and switches in step with their hidden value (also after a value is set from outside).
function partSheetSync(name: string) {
  const input = $<HTMLInputElement>(`#modal-form .part-sheet input[type=hidden][name="${name}"]`);
  if (!input) return;
  document.querySelectorAll<HTMLElement>(`[data-ps-for="${name}"] [data-action="ps-pick"]`).forEach(b => {
    const on = b.dataset.id === name + '|' + input.value;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  partSheetTitle();
}
function editPart(id?: string | null, defaults: { category?: string; maker?: string } = {}) {
  partAgain = false;
  const fromLibrary = page === 'Library' && libraryTab === 'parts',
    revision = db.revision,
    p: Partial<InventoryPart> = id
      ? db.parts.find(p => p.id === id)!
      : {
          quantity: 1,
          tracking: 'quantity',
          condition: 'New',
          category: defaults.category || partCategory || 'Other & custom parts',
          maker: defaults.maker || ''
        };
  inventoryPhoto = p.picture || '';
  const fitted = id
      ? (current().installations || [])
          .filter(i => i.partId === id && !i.removed)
          .map(i => ({ car: db.cars.find(c => c.id === i.carId), i }))
          .filter(x => x.car)
      : [],
    section = (title: string, note: string, html: string) =>
      `<section class="ps-sec"><h3>${title}${note ? ` <small>${note}</small>` : ''}</h3>${html}</section>`;
  modal(
    id ? 'Edit part' : fromLibrary ? 'Add catalogue entry' : 'Add parts',
    `<div class="part-sheet"><aside class="ps-left"><div class="ps-card"><div class="ps-visual"><div id="item-photo-preview">${itemVisual({ ...p, name: 'Selected photograph', picture: inventoryPhoto }, true)}</div><div class="ps-over">${btn('Photo…', 'item-photo', 'small')}${btn('Remove', 'item-photo-remove', 'small')}</div></div><div class="ps-card-text"><h4 id="ps-title"></h4><p id="ps-sub"></p><div class="ps-chips" id="ps-chips"></div></div></div><div class="ps-box"><div class="eye">In stock</div><div class="ps-stepper"><button type="button" data-action="ps-qty" data-id="-1" aria-label="One fewer">−</button><input name="quantity" type="number" min="0" step="1" value="${esc(p.quantity ?? 0)}" required aria-label="Owned quantity (individual pieces)"><button type="button" data-action="ps-qty" data-id="1" aria-label="One more">+</button><small id="ps-qty-unit">identical pieces</small></div></div><div class="ps-box ps-looks">${appearanceEditor(p)}</div></aside><div class="ps-right">${section(
      'What is it',
      '',
      `<div class="ps-grid"><div class="ps-name">${field('name', 'Part name', p.name || '', 'text', stockSuggestions('parts', 'name'))}</div>${field('maker', 'Manufacturer', p.maker || '', 'text', stockSuggestions('parts', 'maker').filter(Boolean))}${field('reference', 'Product reference', p.reference || '')}</div>`
    )}${section(
      'Category',
      'Where it lives on the Parts page',
      `${partCategoryTiles(p.category!)}<div id="part-type-field" class="ps-type">${partTypeInput(p.category!, p.partType || '')}${partTypeChips(p.category!, p.partType || '')}</div>`
    )}${section(
      'Stock',
      '',
      `${partTrackingCards(p.tracking || 'quantity')}<div class="ps-grid"><div class="field">Condition${partSwitch('condition', p.condition || '', partConditions, 'Condition')}</div>${field('location', 'Storage location', p.location || '', 'text', stockSuggestions('parts', 'location'))}</div>`
    )}${section(
      'Specifications',
      'Optional',
      `<div class="ps-grid three"><div class="field">Scale${partSwitch('scale', p.scale || '', partScales, 'Scale')}</div>${field('dimensions', 'Dimensions', p.dimensions || '')}${field('material', 'Material / compound', p.material || '', 'text', stockSuggestions('parts', 'material').filter(Boolean))}</div>${field('compatibility', 'Fits / compatibility', p.compatibility || '')}`
    )}${section('Notes', '', field('notes', 'Notes', p.notes || '', 'textarea'))}${
      fitted.length
        ? section(
            'Fitted to',
            fitted.length === 1 ? '1 car' : fitted.length + ' cars',
            `<div class="ps-fitted">${fitted.map(({ car, i }) => `<div><span class="ps-fitted-th">${car!.picture ? `<img src="${esc(car!.picture)}" alt="">` : ''}</span><span><b>${esc(car!.name)}</b><small>${esc(i.position || (typeof techLabels !== 'undefined' && techLabels[i.field]) || 'Fitted')} · ${i.quantity} ${i.quantity === 1 ? 'piece' : 'pieces'}</small></span></div>`).join('')}</div>`
          )
        : ''
    }</div></div>`,
    async (values: Record<string, string>) => {
      const again = partAgain;
      partAgain = false;
      partId = await change('part.save', { id, revision, data: { ...values, picture: inventoryPhoto } });
      if (again) setTimeout(() => editPart(null, { category: values.category, maker: values.maker }), 0);
      if (fromLibrary) {
        page = 'Library';
        libraryTab = 'parts';
        return;
      }
      page = 'Parts';
      partsTab = 'Stock';
      const saved = db.parts.find(item => item.id === partId) || {
        quantity: Number(values.quantity) || 0,
        category: values.category || ''
      };
      if (saved.quantity === 0) stockScope = 'catalogue';
      partCategory = saved.category as string;
      partTypeFilter = '';
      partMakerFilter = '';
      partQuery = '';
    },
    id ? 'Save part' : 'Add part'
  );
  const footer = $('#dialog .dialog-footer');
  footer.insertAdjacentHTML(
    'afterbegin',
    `<span class="ps-foot-note">${id ? (fitted.length ? `Fitted to <b>${fitted.length}</b> ${fitted.length === 1 ? 'car' : 'cars'}` : 'Not fitted to a car') : 'Only the name is required. Everything else can wait.'}</span>`
  );
  if (!id)
    footer
      .querySelector('[type=submit]')!
      .insertAdjacentHTML(
        'beforebegin',
        '<button type="button" class="btn" id="ps-again">Save &amp; add another</button>'
      );
  partSheetTitle();
  $('#dialog [name=name]').focus();
}
document.addEventListener('click', event => {
  if ((event.target as HTMLElement).id !== 'ps-again') return;
  partAgain = true;
  $<HTMLFormElement>('#modal-form').requestSubmit();
});
function partSheetAction(action: string, id: string) {
  if (action === 'ps-pick') {
    const [name, ...rest] = id.split('|'),
      value = rest.join('|'),
      input = $<HTMLInputElement>(`#modal-form .part-sheet input[type=hidden][name="${name}"]`);
    if (!input) return true;
    // Scale and condition can be cleared by clicking the chosen one again; category and tracking always keep one.
    input.value = input.value === value && ['scale', 'condition'].includes(name) ? '' : value;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  if (action === 'ps-type') {
    const input = $<HTMLInputElement>('#dialog [name=partType]');
    input.value = id;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  if (action === 'ps-qty') {
    const input = $<HTMLInputElement>('#dialog [name=quantity]');
    input.value = String(Math.max(0, (Number(input.value) || 0) + Number(id)));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  return false;
}
document.addEventListener('input', event => {
  const el = event.target as HTMLInputElement;
  if (!el.closest?.('.part-sheet')) return;
  if (el.type === 'hidden') partSheetSync(el.name);
  else if (el.name === 'partType')
    document.querySelectorAll<HTMLElement>('.ps-types [data-action="ps-type"]').forEach(b => {
      b.classList.toggle('on', b.dataset.id === el.value);
      b.setAttribute('aria-pressed', String(b.dataset.id === el.value));
    });
  partSheetTitle();
});
let stockScope = 'owned',
  partsLayout = 'tray'; // tray (the open drawer), list (table) or grid (cards)
const stockItems = () => db.parts.filter(p => stockScope !== 'owned' || p.quantity > 0);
// The one control row of the Parts page (Control Strip): what to show, then search and manufacturer.
function partsScopeSwitch() {
  const assemblies = db._view?.assemblies ?? liveAssemblies().length,
    on = (kind: string, id: string) =>
      kind === 'tab'
        ? id === 'Stock'
          ? partsTab === 'Stock' && stockScope === 'owned'
          : partsTab === id
        : partsTab === 'Stock' && stockScope === id;
  const one = (kind: string, id: string, label: string, extra = '') =>
    `<button type="button" class="btn ${on(kind, id) ? 'on active' : ''}" data-action="${kind === 'tab' ? 'parts-tab' : 'stock-scope'}" data-id="${id}" aria-pressed="${on(kind, id)}">${label}${extra}</button>`;
  return `<span class="segment parts-scope" role="group" aria-label="Show">${one('tab', 'Stock', 'My stock')}${one('scope', 'catalogue', 'Catalogue')}${one('tab', 'Assemblies', 'Assemblies', ` <span class="mono">${assemblies}</span>`)}</span>`;
}
function stockTabs() {
  return partsScopeSwitch();
}
function partsHeading() {
  const note =
    partsTab === 'Assemblies'
      ? 'Components joined into one physical unit, ready to install, transfer or dismantle.'
      : stockScope === 'catalogue'
        ? 'Every part record, owned or not: references, manufacturers and catalogue details.'
        : 'The parts you own, sorted into main groups. Open a group, or search everything at once.';
  const actions =
    partsTab === 'Assemblies'
      ? btn(icon('plus') + ' Build assembly', 'add-assembly', 'primary') +
        btn('Import Parts List', 'nav', 'outline', 'Import & Export')
      : btn(icon('plus') + ' Add parts', 'add-part', 'primary') +
        btn('Import Parts List', 'nav', 'outline', 'Import & Export');
  return heading('Parts', note, actions);
}
function partGroups() {
  return [
    ...new Set<string>([
      ...Object.keys(slotforgeCatalogue.parts),
      ...(db._view?.groups?.map((g: InventoryGroupFigures) => g.category) || db.parts.map(p => p.category as string))
    ])
  ];
}
function partGroupFigures(category: string) {
  const items = stockItems().filter(p => p.category === category),
    g: InventoryGroupFigures | undefined = db._view?.groups?.find((g: InventoryGroupFigures) => g.category === category),
    count = g?.count ?? items.length,
    free = g?.available ?? items.reduce((n, p) => n + available(p), 0),
    total = g?.quantity ?? items.reduce((n, p) => n + p.quantity, 0);
  // Per part type: from the query view when it sent them, otherwise counted from the parts in hand.
  const types =
    g?.types ??
    [...new Set(items.map(p => (p.partType as string) || ''))].map(type => {
      const of = items.filter(p => ((p.partType as string) || '') === type);
      return {
        type,
        count: of.length,
        quantity: of.reduce((n, p) => n + p.quantity, 0),
        available: of.reduce((n, p) => n + available(p), 0)
      };
    });
  return { count, free, fitted: total - free, total, types };
}
function partLayoutSwitch() {
  return (
    '<span class="segment" role="group" aria-label="Layout">' +
    [
      ['tray', 'Tray', 'box'],
      ['list', 'List', 'list'],
      ['grid', 'Grid', 'grid']
    ]
      .map(
        ([id, label, ic]) =>
          '<button type="button" class="btn ' +
          (partsLayout === id ? 'on' : '') +
          '" data-action="parts-layout" data-id="' +
          id +
          '" aria-pressed="' +
          (partsLayout === id) +
          '">' +
          icon(ic) +
          label +
          '</button>'
      )
      .join('') +
    '</span>'
  );
}
function partSubline(p: InventoryPart, searching: boolean) {
  return [searching ? p.category : '', p.location].filter(Boolean).join(' · ');
}
function partList(list: InventoryPart[], searching: boolean) {
  if (partsLayout === 'tray') return partTray(list, searching);
  if (partsLayout === 'grid')
    return (
      '<div class="part-cards">' +
      list
        .map(
          p =>
            '<button type="button" class="part-card part-select-row ' +
            (p.id === partId ? 'selected' : '') +
            '" data-action="select-part" data-id="' +
            esc(p.id) +
            '"><span class="part-card-visual">' +
            itemVisual(p) +
            '</span><span class="part-card-body"><strong>' +
            esc(p.name) +
            '</strong>' +
            [
              ['Type', p.partType, ''],
              ['Manufacturer', p.maker, ''],
              ['Reference', p.reference, 'mono'],
              ['Available', String(available(p)), 'mono']
            ]
              .filter(([, v]) => v)
              .map(
                ([l, v, k]) =>
                  '<span class="card-row"><span>' + l + '</span><b class="' + k + '">' + esc(v) + '</b></span>'
              )
              .join('') +
            '</span></button>'
        )
        .join('') +
      '</div>'
    );
  return (
    '<div class="table-wrap part-sheet"><table><thead><tr><th>Part</th><th>Type</th><th>Manufacturer</th><th>Reference</th><th class="num">Available</th><th class="num">Fitted / reserved</th></tr></thead><tbody>' +
    list
      .map(
        p =>
          '<tr data-action="select-part" data-id="' +
          esc(p.id) +
          '" class="part-select-row ' +
          (p.id === partId ? 'selected' : '') +
          '"><td><div class="item-row">' +
          itemVisual(p) +
          '<div>' +
          btn(esc(p.name), 'select-part', 'table-name', p.id) +
          (partSubline(p, searching) ? '<div class="tiny muted">' + esc(partSubline(p, searching)) + '</div>' : '') +
          '</div></div></td><td>' +
          esc(p.partType || '—') +
          '</td><td>' +
          esc(p.maker || '—') +
          '</td><td class="mono">' +
          esc(p.reference || '—') +
          '</td><td class="num mono">' +
          available(p) +
          '</td><td class="num mono">' +
          (p.quantity - available(p)) +
          '</td></tr>'
      )
      .join('') +
    '</tbody></table></div>'
  );
}
function partInspector(p: InventoryPart | null | undefined) {
  if (!p)
    return '<aside class="part-inspector part-tag is-empty"><strong>No part chosen</strong><p class="muted">Click a part in the drawer to hang its label here: photograph, specifications, stock and where it is fitted.</p></aside>';
  const rows = [
    ['Manufacturer', p.maker, ''],
    ['Reference', p.reference, 'mono'],
    ['Scale', p.scale, 'mono'],
    ['Dimensions', p.dimensions, 'mono'],
    ['Material / compound', p.material, ''],
    ['Compatibility', p.compatibility, ''],
    ['Condition', p.condition, ''],
    ['Tracking', p.tracking, ''],
    ['Location', p.location, ''],
    ['Available', String(available(p)), 'mono'],
    ['Fitted / reserved', String(p.quantity - available(p)), 'mono']
  ].filter(([, v]) => v);
  const history = db.installations.filter(i => i.partId === p.id);
  return (
    '<aside class="part-inspector part-tag" data-icon-colour="' +
    esc(iconColour(p)) +
    '"><div class="part-tag-window" data-photo-part="' +
    esc(p.id) +
    '">' +
    itemVisual(p, true) +
    '<small>Drop a photo from Explorer here</small></div><div class="part-inspector-body"><span class="part-inspector-eye">' +
    esc([p.category, p.partType].filter(Boolean).join(' · ')) +
    '</span><h3>' +
    esc(p.name) +
    '</h3>' +
    '<span class="part-tag-sub">' +
    esc([p.maker, p.reference, p.location].filter(Boolean).join(' · ')) +
    '</span>' +
    partPieces(p) +
    rows
      .map(([l, v, k]) => '<div class="card-row"><span>' + l + '</span><b class="' + k + '">' + esc(v) + '</b></div>')
      .join('') +
    catalogueDetails(p) +
    (p.notes ? '<p class="prewrap part-inspector-notes">' + esc(p.notes) + '</p>' : '') +
    '</div><div class="part-inspector-actions">' +
    (available(p) > 0 ? btn('Install on car', 'install-stock', 'primary small', p.id) : '') +
    stockEditAction(p) +
    purchaseStockActions(p) +
    btn('Icon & colour', 'part-appearance', 'small ghost', p.id) +
    binBtn('Delete part…', 'delete-part', p.id) +
    '</div><div class="part-inspector-history"><h4>Installation history</h4>' +
    (history.length
      ? history
          .map(
            i =>
              '<div class="list-row"><div>' +
              esc(db.cars.find(c => c.id === i.carId)?.name) +
              '<div class="tiny muted">' +
              i.quantity +
              ' piece(s) · ' +
              date(i.installed) +
              ' · ' +
              (i.removed ? 'Removed' : 'Installed') +
              '</div></div></div>'
          )
          .join('')
      : '<p class="tiny muted">Not fitted to a car yet.</p>') +
    viewPager(db._view?.partHistory) +
    '</div></aside>'
  );
}
function renderStock() {
  if (!local()) return empty('Inventory stays with its owner', 'Switch to your local database to manage parts.');
  if (stockScope === 'shopping')
    return (
      heading('Shopping list', 'Plan purchases, then record parts as they arrive.') +
      stockTabs() +
      shoppingList() +
      viewPager(db._view?.list as unknown as ShoppingListPage | undefined)
    );
  if (stockTakeActive()) return renderStockTake();
  const searching = !!partQuery.trim(),
    folders = !partCategory && !searching && !partTypeFilter && !partMakerFilter,
    list = stockItems().filter(
      p =>
        (!db._view?.partIds || db._view.partIds.includes(p.id)) &&
        (!partCategory || p.category === partCategory) &&
        (!partTypeFilter || p.partType === partTypeFilter) &&
        (!partMakerFilter || (p.maker || '').toLowerCase() === partMakerFilter.toLowerCase()) &&
        [p.name, p.category, p.partType, p.maker, p.reference, p.location, p.compatibility]
          .join(' ')
          .toLowerCase()
          .includes(partQuery.trim().toLowerCase())
    ),
    p = folders ? null : db.parts.find(p => p.id === partId);
  const makers =
    db._view?.partMakers ||
    [
      ...new Map<string, string>(
        stockItems()
          .filter(p => p.maker)
          .map((p): [string, string] => [p.maker!.toLowerCase(), p.maker!])
      ).values()
    ].sort((a, b) => a.localeCompare(b));
  const makerFilter =
    '<label class="parts-field"><span class="sr-only">Manufacturer</span><select id="part-maker-filter" aria-label="Manufacturer"><option value="">All manufacturers</option>' +
    [
      ...new Map<string, string>(
        [...makers, ...(partMakerFilter ? [partMakerFilter] : [])].map((m: string) => [m.toLowerCase(), m])
      ).values()
    ]
      .map(
        m => '<option value="' + esc(m) + '" ' + (m === partMakerFilter ? 'selected' : '') + '>' + esc(m) + '</option>'
      )
      .join('') +
    '</select></label>';
  const strip =
    '<div class="parts-strip">' +
    stockTabs() +
    '<div class="parts-strip-tools"><label class="search parts-search">' +
    icon('search') +
    '<input id="part-search" value="' +
    esc(partQuery) +
    '" placeholder="' +
    (stockScope === 'catalogue' ? 'Search the catalogue…' : 'Search all parts, references or locations…') +
    '" aria-label="Search all parts"></label>' +
    makerFilter +
    '</div></div>';
  const total = db._view?.groups?.reduce((n: number, g: InventoryGroupFigures) => n + g.count, 0) ?? stockItems().length;
  if (folders && stockScope === 'owned' && !total && stockTakeOffer())
    return partsHeading() + strip + '<p class="muted">Opening the stock-take…</p>';
  if (folders)
    return (
      partsHeading() +
      strip +
      (stockScope === 'owned' && !total
        ? '<div class="parts-empty-note"><div><strong>No parts in your stock yet</strong><span>Add the parts you own, or find them in the catalogue and choose Add to my stock.</span></div>' +
          btn('Browse the catalogue', 'stock-scope', 'outline', 'catalogue') +
          '</div>'
        : '') +
      partCabinet(total) +
      '<p class="footer-note">Counts show part records; stock quantities count individual pieces. Assemblies have their own view.</p>'
    );
  const shown = (db._view?.list as unknown as ShoppingListPage | undefined)?.total ?? list.length;
  const types = (
    db._view?.partTypes ||
    [
      ...new Set<string>(
        db.parts
          .filter(p => !partCategory || p.category === partCategory)
          .map(p => p.partType as string)
          .filter(Boolean)
      )
    ].sort()
  )
    .map((t: string) => '<option ' + (t === partTypeFilter ? 'selected' : '') + '>' + esc(t) + '</option>')
    .join('');
  const groupHead =
    '<div class="parts-group-head cabinet-lip"><div><span class="parts-group-eye">' +
    partDrawerEye(searching) +
    '</span><h2>' +
    (searching ? 'Search results' : esc(partCategory || 'All parts')) +
    '</h2><span class="muted"><span class="mono">' +
    shown +
    '</span> part record' +
    (shown === 1 ? '' : 's') +
    '</span></div><div class="parts-group-tools">' +
    btn(icon('arrow') + ' Close drawer', 'part-groups', 'ghost cabinet-close') +
    categorySelect('part-category-filter', 'Group', partCategory, partGroups(), true) +
    '<label class="field">Part type<select id="part-type-filter"><option value="">All types</option>' +
    types +
    '</select></label>' +
    partLayoutSwitch() +
    '</div></div>';
  const body = list.length
    ? partList(list, searching)
    : empty(
        searching || partTypeFilter || partMakerFilter ? 'No matching parts' : 'This group is empty',
        searching || partTypeFilter
          ? 'Try another search, manufacturer or part type.'
          : 'Add a part to start filling this group.',
        btn('Add parts', 'add-part', 'primary')
      );
  return (
    partsHeading() +
    strip +
    '<div class="parts-shell cabinet-open">' +
    partGroupRail() +
    '<div class="parts-main cabinet-box">' +
    groupHead +
    '<div class="part-layout cabinet-tray-wrap"><div>' +
    body +
    viewPager(db._view?.list as unknown as ShoppingListPage | undefined) +
    '</div></div><p class="cabinet-foot">' +
    (partsLayout === 'tray' ? 'Click a compartment name to show only that part type. ' : '') +
    'Drag a picture from Explorer onto any part to give it a photo. Stock quantities count individual pieces; tools and consumables live in Workshop → Workshop supplies.</p></div>' +
    partInspector(p) +
    '</div>'
  );
}

function toolboxTabs() {
  return (
    '<div class="workshop-strip"><span class="segment workshop-tabs" role="group" aria-label="Workshop">' +
    ['Jobs', 'Workshop supplies', 'Manuals and Part Guides']
      .map(
        tab =>
          '<button type="button" data-action="toolbox-tab" data-id="' +
          tab +
          '" class="btn ' +
          (toolboxTab === tab ? 'on active' : '') +
          '" aria-pressed="' +
          (toolboxTab === tab) +
          '">' +
          icon(tab === 'Jobs' ? 'tool' : tab === 'Workshop supplies' ? 'box' : 'photos') +
          tab +
          '</button>'
      )
      .join('') +
    '</span></div>'
  );
}

function renderWorkshop() {
  if (!local()) return empty('Workshop records are local', 'Switch to your local database to use your toolbox.');
  if (workshopJob) return renderJob();
  return toolboxTab === 'Manuals and Part Guides'
    ? renderGuides()
    : toolboxTab === 'Workshop supplies'
      ? renderSupplies()
      : renderWorkshopJobs();
}
const lowSupply = (s: InventorySupplyAmount) =>
  s.kind === 'Consumable' && s.remaining !== null && s.minimum !== null && s.remaining <= s.minimum;
function supplyAmount(s: InventorySupplyAmount) {
  return s.kind === 'Consumable'
    ? s.remaining === null
      ? 'Amount not recorded'
      : s.remaining + ' ' + s.unit
    : s.quantity + ' item(s)';
}
let supplyId: string | null = null;
/** How full a bottle is drawn: what is left against the most it has held. */
function supplyFull(s: InventorySupplyRecord) {
  return Math.max(
    s.remaining || 0,
    (s.minimum || 0) * 2,
    ...s.history.flatMap(h => [h.before.remaining || 0, h.after.remaining || 0])
  ) || 1;
}
function supplyBottle(s: InventorySupplyRecord, large = false) {
  const full = supplyFull(s),
    level = s.remaining === null ? 0 : Math.min(1, s.remaining / full),
    top = 24,
    h = 60,
    fill = top + h * (1 - level),
    line = s.minimum === null ? null : top + h * (1 - Math.min(1, s.minimum / full)),
    clip = 'sup-clip-' + (large ? 'l-' : '') + esc(s.id).replace(/[^\w-]/g, '');
  return (
    '<svg class="sup-bottle" viewBox="0 0 60 88" aria-hidden="true"' +
    (large ? ' width="64" height="94"' : '') +
    '><defs><clipPath id="' + clip + '"><rect x="9" y="' + top + '" width="42" height="' + h + '" rx="9"/></clipPath></defs>' +
    '<rect class="cap" x="22" y="3" width="16" height="9" rx="2"/><path class="neck" d="M24 12h12v8l6 4H18l6-4z"/>' +
    '<rect class="glass" x="9" y="' + top + '" width="42" height="' + h + '" rx="9"/>' +
    '<rect class="level" clip-path="url(#' + clip + ')" x="9" y="' + fill + '" width="42" height="' + (top + h - fill) + '"/>' +
    '<rect class="rim" x="9" y="' + top + '" width="42" height="' + h + '" rx="9"/>' +
    (line === null ? '' : '<line class="min" x1="4" x2="56" y1="' + line + '" y2="' + line + '"/>') +
    '</svg>'
  );
}
function supplyFacts(s: InventorySupplyRecord) {
  return (
    [
      s.kind === 'Consumable' && s.remaining !== null ? ['Amount', supplyAmount(s), 'mono'] : null,
      ['Quantity', String(s.quantity), 'mono'],
      ['Location', s.location, ''],
      ['Condition', s.condition, ''],
      ['Low stock at', s.minimum === null ? '' : s.minimum + ' ' + s.unit, 'mono']
    ].filter(r => r && r[1]) as string[][]
  )
    .map(([l, v, k]) => '<div class="card-row"><span>' + l + '</span><b class="' + k + '">' + esc(v) + '</b></div>')
    .join('');
}
/** The chosen tool or bottle's label: details, actions and amount history. */
function supplyTag(s: InventorySupplyRecord | undefined) {
  if (!s)
    return '<aside class="part-inspector part-tag sup-tag is-empty"><strong>Nothing chosen</strong><p class="muted">Click a tool on the pegboard or a bottle on the shelf to hang its label here.</p></aside>';
  return (
    '<aside class="part-inspector part-tag sup-tag' +
    (lowSupply(s) ? ' is-low' : '') +
    '" data-icon-colour="' +
    esc(iconColour(s)) +
    '"><div class="part-tag-window" data-photo-supply="' +
    esc(s.id) +
    '">' +
    (s.picture || s.kind !== 'Consumable' ? itemVisual(s, true) : supplyBottle(s, true)) +
    '<small>Drop a photo from Explorer here</small></div><div class="part-inspector-body"><span class="part-inspector-eye">' +
    esc([s.category, s.partType || s.kind].filter(Boolean).join(' · ')) +
    '</span><h3>' +
    esc(s.name) +
    '</h3><span class="part-tag-sub">' +
    esc([s.maker, s.reference, s.location].filter(Boolean).join(' · ')) +
    '</span><div class="part-pieces"><small>' +
    (s.kind === 'Consumable'
      ? '<b class="mono">' + esc(supplyAmount(s)) + '</b>' + (s.minimum === null ? '' : ' left · low at <b class="mono">' + s.minimum + ' ' + esc(s.unit) + '</b>')
      : '<b class="mono">×' + s.quantity + '</b>' + (s.condition ? ' · ' + esc(s.condition) : '')) +
    '</small>' +
    (lowSupply(s) ? '<span class="part-flag">Low stock</span>' : '') +
    (s.archived ? '<span class="part-flag is-plain">Archived</span>' : '') +
    '</div>' +
    supplyFacts(s) +
    catalogueDetails(s) +
    (s.notes ? '<p class="prewrap part-inspector-notes">' + esc(s.notes) + '</p>' : '') +
    '</div><div class="part-inspector-actions">' +
    btn(s.kind === 'Consumable' ? 'Update amount' : 'Edit', 'edit-supply', 'small primary', s.id) +
    btn(s.archived ? 'Restore' : 'Archive…', 'archive-supply', 'small ghost', s.id) +
    binBtn('Delete supply…', 'delete-supply', s.id) +
    '</div><div class="part-inspector-history"><h4>Amount history (' +
    s.history.length +
    ')</h4>' +
    (s.history.length
      ? s.history
          .slice()
          .reverse()
          .map(
            h =>
              '<p class="tiny">' +
              date(h.date) +
              ' · ' +
              esc(supplyAmount(h.before)) +
              ' → ' +
              esc(supplyAmount(h.after)) +
              ' · item quantity ' +
              h.before.quantity +
              ' → ' +
              h.after.quantity +
              '</p>'
          )
          .join('')
      : '<p class="tiny muted">No amount changes recorded yet.</p>') +
    '</div></aside>'
  );
}
// Workshop supplies (option B): tools hang on a pegboard, consumables stand on a shelf filled to what is left,
// and the chosen item's label hangs on the right.
function supplyCards() {
  const list = (db.supplies as InventorySupplyRecord[]).filter(
    s =>
      s.archived === supplyArchived &&
      (!supplyCategory || s.category === supplyCategory) &&
      (!supplyLow || lowSupply(s)) &&
      [s.name, s.partType, s.maker, s.reference, s.location].join(' ').toLowerCase().includes(supplyQuery.toLowerCase())
  );
  if (!list.length)
    return empty(
      'Your digital toolbox',
      'Add tools and consumables, or adjust the filters.',
      btn('Add toolbox item', 'add-supply', 'primary')
    );
  const chosen = list.find(s => s.id === supplyId) || list[0],
    tools = list.filter(s => s.kind !== 'Consumable'),
    bottles = list.filter(s => s.kind === 'Consumable');
  const item = (s: InventorySupplyRecord, kind: 'tool' | 'jar') =>
    '<button type="button" class="sup-' +
    kind +
    (s.id === chosen.id ? ' selected' : '') +
    (lowSupply(s) ? ' is-low' : '') +
    '" data-action="select-supply" data-id="' +
    esc(s.id) +
    '" data-photo-supply="' +
    esc(s.id) +
    '" aria-pressed="' +
    (s.id === chosen.id) +
    '">' +
    (kind === 'tool'
      ? '<span class="sup-hook" aria-hidden="true"></span><span class="sup-q mono">×' + s.quantity + '</span>' + itemVisual(s)
      : (lowSupply(s) ? '<span class="supply-flag">Low stock</span>' : '') + (s.picture ? itemVisual(s) : supplyBottle(s))) +
    '<strong>' +
    esc(s.name) +
    '</strong><small>' +
    esc(
      kind === 'tool'
        ? [s.partType, s.condition].filter(Boolean).join(' · ')
        : supplyAmount(s) + (s.minimum === null ? '' : ' · low at ' + s.minimum + ' ' + s.unit)
    ) +
    '</small>' +
    (s.location ? '<small>' + esc(s.location) + '</small>' : '') +
    '</button>';
  return (
    '<div class="sup-wall"><div class="sup-walls">' +
    (tools.length || !bottles.length
      ? '<section class="sup-peg"><div class="sup-wallhead"><span class="pg-eye">Pegboard</span><h2>Tools &amp; equipment</h2><span class="muted"><span class="mono">' +
        tools.length +
        '</span> item' +
        (tools.length === 1 ? '' : 's') +
        '</span></div><div class="sup-tools">' +
        (tools.map(s => item(s, 'tool')).join('') || '<p class="muted">No tools with these filters.</p>') +
        '</div></section>'
      : '') +
    (bottles.length
      ? '<section class="sup-shelf"><div class="sup-wallhead"><span class="pg-eye">Shelf</span><h2>Consumables</h2><span class="muted"><span class="mono">' +
        bottles.length +
        '</span> item' +
        (bottles.length === 1 ? '' : 's') +
        ' · filled to what is left, dashed line = low stock</span></div><div class="sup-jars">' +
        bottles.map(s => item(s, 'jar')).join('') +
        '</div></section>'
      : '') +
    '</div>' +
    supplyTag(chosen) +
    '</div>'
  );
}
function renderSupplies() {
  return (
    heading(
      'Workshop supplies',
      'Tools, equipment and consumables, ready for your next session.',
      btn(icon('plus') + ' Add toolbox item', 'add-supply', 'primary')
    ) +
    toolboxTabs() +
    '<div class="toolbar"><label class="search">' +
    icon('search') +
    '<input id="supply-search" aria-label="Search toolbox" placeholder="Find tools or supplies…" value="' +
    esc(supplyQuery) +
    '"></label>' +
    categorySelect(
      'supply-category-filter',
      'Category',
      supplyCategory,
      Object.keys(slotforgeCatalogue.supplies),
      true
    ) +
    '<label class="check-row"><input type="checkbox" id="supply-low" ' +
    (supplyLow ? 'checked' : '') +
    '>Low stock only</label><label class="check-row"><input type="checkbox" id="supply-archived" ' +
    (supplyArchived ? 'checked' : '') +
    '>Archived</label></div><div id="supply-results">' +
    supplyCards() +
    viewPager(db._view?.list as unknown as ShoppingListPage | undefined) +
    '</div>'
  );
}
function editSupply(id?: string) {
  const revision = db.revision,
    s: Partial<InventorySupplyRecord> = id
      ? (db.supplies.find(s => s.id === id) as InventorySupplyRecord)
      : {
          category: 'Hand tools',
          kind: 'Tool / equipment',
          quantity: 1,
          condition: 'Good',
          remaining: null,
          minimum: null
        };
  inventoryPhoto = s.picture || '';
  modal(
    id ? 'Edit toolbox item' : 'Add toolbox item',
    '<div class="form-grid">' +
      field('name', 'Item name', s.name || '') +
      categorySelect('supply-category', 'Category', s.category!, Object.keys(slotforgeCatalogue.supplies)) +
      field('partType', 'Item type', s.partType || '', 'text', [
        ...Object.values(slotforgeCatalogue.supplies).flat(),
        ...stockSuggestions('supplies', 'partType')
      ]) +
      field('kind', 'Kind', s.kind, 'select', ['Tool / equipment', 'Consumable']) +
      field('quantity', 'Item / container count', s.quantity, 'number') +
      field('maker', 'Manufacturer', s.maker || '', 'text', stockSuggestions('supplies', 'maker')) +
      field('reference', 'Reference', s.reference || '') +
      field('location', 'Location', s.location || '', 'text', stockSuggestions('supplies', 'location')) +
      field('condition', 'Condition', s.condition, 'text', ['New', 'Good', 'Used', 'Needs repair']) +
      field('notes', 'Notes', s.notes || '', 'textarea') +
      '</div><section id="consumable-fields" class="mt" ' +
      (s.kind === 'Consumable' ? '' : 'hidden') +
      '><p class="muted">Track the total remaining amount across your containers. Leave it blank if unknown; zero means empty.</p><div class="form-grid">' +
      field('remaining', 'Remaining amount', s.remaining ?? '', 'number') +
      field('unit', 'Amount unit', s.unit || '', 'text', ['ml', 'g', 'pieces', 'bottles', 'metres', 'sheets']) +
      field('minimum', 'Low-stock threshold', s.minimum ?? '', 'number') +
      '</div><p class="tiny muted">Keep the same unit when updating amounts. Changes are retained in history.</p></section>' +
      appearanceEditor(s) +
      photoEditor(s),
    async (values: Record<string, string>) => {
      await change('supply.save', {
        id,
        revision,
        data: { ...values, category: values['supply-category'], picture: inventoryPhoto }
      });
      supplyQuery = '';
      supplyCategory = '';
      supplyLow = false;
      toolboxTab = 'Workshop supplies';
      page = 'Workshop';
    },
    'Save toolbox item'
  );
  for (const name of ['remaining', 'minimum']) {
    const input = $<HTMLInputElement>('[name="' + name + '"]');
    input.step = 'any';
    input.min = '0';
  }
}
async function inventoryAction(action: string, id: string | undefined) {
  if (partSheetAction(action, id!)) return true;
  if (await stockTakeAction(action, id)) return true;
  switch (action) {
    case 'parts-layout':
      partsLayout = id === 'grid' || id === 'list' ? id : 'tray';
      render();
      return true;
    case 'part-type-only':
      partTypeFilter = partTypeFilter === id ? '' : id || '';
      if (partTypeFilter && db.parts.find(p => p.id === partId)?.partType !== partTypeFilter) partId = null;
      render();
      return true;
    case 'part-groups':
      partMakerFilter = '';
      partCategory = '';
      partTypeFilter = '';
      partQuery = '';
      partId = null;
      render();
      return true;
    case 'part-group':
      if (!partGroups().includes(id!)) return true;
      partCategory = id!;
      partTypeFilter = '';
      partQuery = '';
      partId = null;
      render();
      return true;
    case 'part-appearance':
      editPartAppearance(id!);
      return true;
    case 'delete-part': {
      const plan = await api('plan', 'part.delete', { id });
      if (plan.reasons.length) {
        modal(
          'This part is linked to your records',
          '<p><strong>' +
            esc(plan.name) +
            '</strong> is referenced by ' +
            esc(plan.reasons.join(', ')) +
            '.</p><p>Keep this part record to preserve those links. Unused parts can be deleted.</p>',
          null
        );
        return true;
      }
      modal(
        'Delete part?',
        '<p>Permanently delete <strong>' +
          esc(plan.name) +
          '</strong> and its ' +
          plan.quantity +
          ' piece(s) of stock?</p><p>This cannot be undone here.</p>',
        async () => {
          await change('part.delete', { id, revision: plan.revision });
          if (partId === id) partId = null;
          catalogueManagerSelected.delete(id!);
        },
        'Delete part'
      );
      return true;
    }
    case 'delete-supply': {
      const item = db.supplies.find(s => s.id === id)!,
        revision = db.revision;
      modal(
        'Delete workshop supply?',
        '<p>Permanently delete <strong>' +
          esc(item.name) +
          '</strong>, its photograph and all ' +
          item.history.length +
          ' amount history entries?</p><p>Use Archive instead if you want to keep its history. Deletion cannot be undone here.</p>',
        async () => change('supply.delete', { id, revision }),
        'Delete supply'
      );
      return true;
    }
    case 'toolbox-tab':
      toolboxTab = id!;
      workshopJob = null;
      render();
      return true;
    case 'select-supply':
      supplyId = id || null;
      render();
      return true;
    case 'add-supply':
      editSupply();
      return true;
    case 'edit-supply':
      editSupply(id);
      return true;
    case 'archive-supply': {
      const s = db.supplies.find(s => s.id === id)!,
        revision = db.revision;
      modal(
        s.archived ? 'Restore toolbox item' : 'Archive toolbox item',
        '<p>' +
          esc(s.name) +
          (s.archived
            ? ' will return to your toolbox.'
            : ' will be hidden from active items. Its history is retained.') +
          '</p>',
        async () => change('supply.archive', { id, revision }),
        s.archived ? 'Restore' : 'Archive'
      );
      return true;
    }
    case 'item-photo': {
      const image = await api('file', 'image');
      if (image) {
        inventoryPhoto = image.data;
        refreshItemAppearance();
      }
      return true;
    }
    case 'item-photo-remove':
      inventoryPhoto = '';
      refreshItemAppearance();
      return true;
  }
  return false;
}
document.addEventListener('change', event => {
  const el = event.target as HTMLInputElement;
  if (el.name === 'category' && el.closest?.('.part-sheet') && $('#part-type-field')) {
    const type = $<HTMLInputElement>('#dialog [name=partType]')?.value || '';
    $('#part-type-field').innerHTML = partTypeInput(el.value, type) + partTypeChips(el.value, type);
    partSheetSync('category');
  } else if (el.type === 'hidden' && el.closest?.('.part-sheet')) partSheetSync(el.name);
  if (el.name === 'kind' && $('#consumable-fields')) $('#consumable-fields').hidden = el.value !== 'Consumable';
  if (el.id === 'part-category-filter') {
    partCategory = el.value;
    partTypeFilter = '';
    if (db.parts.find(p => p.id === partId)?.category !== partCategory) partId = null;
    render();
  }
  if (el.id === 'part-maker-filter') {
    partMakerFilter = el.value;
    partId = null;
    render();
  }
  if (el.id === 'part-type-filter') {
    partTypeFilter = el.value;
    if (partTypeFilter && db.parts.find(p => p.id === partId)?.partType !== partTypeFilter) partId = null;
    render();
  }
  if (el.id === 'supply-category-filter') {
    supplyCategory = el.value;
    render();
  }
  if (el.id === 'supply-low') {
    supplyLow = el.checked;
    render();
  }
  if (el.id === 'supply-archived') {
    supplyArchived = el.checked;
    render();
  }
});
document.addEventListener('input', event => {
  if ((event.target as HTMLInputElement).id === 'supply-search') {
    supplyQuery = (event.target as HTMLInputElement).value;
    if (local() && db._view) scheduleView();
    else $('#supply-results').innerHTML = supplyCards();
  }
});
