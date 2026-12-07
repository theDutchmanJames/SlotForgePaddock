'use strict';
// Parts › My stock as a parts cabinet (option B, docs/ui-reference/parts-2026-12): each main group is a labelled
// drawer whose front shows a compartment per part type with its free pieces. Opening a drawer shows its tray, a
// compartment per type with a bag per part; the chosen part's label hangs on the right (partInspector).

/** "Drawer 3 of 11 · My stock" above the open drawer's name. */
function partDrawerEye(searching: boolean) {
  const scope = stockScope === 'catalogue' ? 'Catalogue' : 'My stock',
    groups = partGroups(),
    n = groups.indexOf(partCategory);
  if (searching) return 'Search across all drawers · ' + scope;
  if (!partCategory || n < 0) return 'All drawers · ' + scope;
  return 'Drawer ' + (n + 1) + ' of ' + groups.length + ' · ' + scope;
}

/** The part types of a group in catalogue order, then any others the stock uses. */
function partCabinetTypes(category: string, extra: string[] = []) {
  return [...new Set([...(slotforgeCatalogue.parts[category] || []), ...extra.filter(Boolean)])];
}

/** The closed cabinet: one drawer per main group, plus Assemblies. */
function partCabinet(total: number) {
  const owned = stockScope !== 'catalogue',
    groups = partGroups(),
    pieces = groups.reduce((n, g) => n + partGroupFigures(g).total, 0);
  const drawers = groups
    .map((category, index) => {
      const { count, free, fitted, total: qty, types } = partGroupFigures(category),
        byType = new Map(types.map(t => [t.type, t])),
        names = partCabinetTypes(category, types.map(t => t.type)),
        none = types.filter(t => t.count && t.available <= 0).length;
      const comps = names
        .map(name => {
          const t = byType.get(name),
            shown = owned ? t?.available : t?.count;
          return t && t.count
            ? '<span class="cab-comp has' +
                (owned && t.available <= 0 ? ' low' : '') +
                '" title="' +
                esc(name) +
                ': ' +
                (owned ? t.available + ' free of ' + t.quantity : t.count + ' records') +
                '"><i class="mono">' +
                shown +
                '</i><small>' +
                esc(name) +
                '</small></span>'
            : '<span class="cab-comp" title="' + esc(name) + ': empty"><i>·</i><small>' + esc(name) + '</small></span>';
        })
        .join('');
      return (
        '<button type="button" class="part-group-card cab-drawer ' +
        (count ? '' : 'is-empty') +
        '" data-action="part-group" data-id="' +
        esc(category) +
        '"><span class="cab-label"><span class="cab-no mono">' +
        (index + 1) +
        '</span>' +
        itemVisual({ category, partType: names[0] || '' }) +
        '<span class="cab-title"><span class="pg-eye">' +
        names.length +
        ' part ' +
        (names.length === 1 ? 'type' : 'types') +
        '</span><strong>' +
        esc(category) +
        '</strong></span></span><span class="cab-comps">' +
        comps +
        '</span><span class="cab-foot"><span class="cab-facts"><span class="pg-count"><b class="mono">' +
        count +
        '</b> part record' +
        (count === 1 ? '' : 's') +
        '</span>' +
        (count
          ? owned
            ? '<span class="pg-stock"><span class="mono">' +
              free +
              '</span> available · <span class="mono">' +
              fitted +
              '</span> fitted / reserved</span>'
            : '<span class="pg-stock"><span class="mono">' + qty + '</span> in stock</span>'
          : '<span class="pg-stock">' + (owned ? 'Ready for your first part' : 'No catalogue entries yet') + '</span>') +
        '</span><i class="cab-handle" aria-hidden="true"></i><span class="cab-state">' +
        (owned && none ? '<span class="cab-none">' + none + ' none free</span>' : count ? 'Open' : '') +
        '</span></span></button>'
      );
    })
    .join('');
  const assemblies = db._view?.assemblies ?? liveAssemblies().length;
  return (
    '<section class="cab ' +
    (owned ? 'stock-groups' : 'catalogue-groups') +
    '"><div class="cab-head"><span class="pg-eye">Parts cabinet</span><h2>' +
    (owned ? 'My stock' : 'Catalogue') +
    '</h2><span class="muted"><span class="mono">' +
    total +
    '</span> part records · <span class="mono">' +
    groups.length +
    '</span> drawers' +
    (owned ? ' · <span class="mono">' + pieces + '</span> pieces' : '') +
    '</span><span class="cab-legend">' +
    (owned
      ? '<span>Number = free pieces of that part type</span><span><i class="cab-dot"></i>None free</span>'
      : '<span>Number = part records of that type</span>') +
    '</span></div><div class="cab-drawers">' +
    drawers +
    '<button type="button" class="cab-drawer cab-assemblies" data-action="parts-tab" data-id="Assemblies"><span class="cab-label"><span class="cab-no mono">' +
    icon('assembly') +
    '</span><span class="cab-title"><span class="pg-eye">Assemblies · <span class="mono">' +
    assemblies +
    '</span></span><strong>Built-up units</strong></span></span><span class="cab-note">Components joined into one unit, ready to install. Parts in an assembly count as reserved.</span><span class="cab-foot"><span class="cab-facts"></span><i class="cab-handle" aria-hidden="true"></i><span class="cab-state">Open</span></span></button></div></section>'
  );
}

/** Inside a drawer: the other drawers as a small cabinet on the left; the open one slides out. */
function partGroupRail() {
  const current = !partQuery.trim() ? partCategory : '';
  return (
    '<nav class="parts-rail cab-mini" aria-label="Main groups"><span class="parts-rail-label">Cabinet</span>' +
    '<button type="button" class="parts-rail-item cab-mini-all" data-action="part-groups">' +
    icon('grid') +
    '<span>All drawers</span></button>' +
    partGroups()
      .map(category => {
        const { count } = partGroupFigures(category),
          on = category === current;
        return (
          '<button type="button" class="parts-rail-item ' +
          (on ? 'on' : '') +
          '" data-action="part-group" data-id="' +
          esc(category) +
          '" aria-current="' +
          (on ? 'true' : 'false') +
          '">' +
          itemVisual({ category, partType: (slotforgeCatalogue.parts[category] || [])[0] || '' }) +
          '<span>' +
          esc(category) +
          '</span><b class="mono">' +
          count +
          '</b></button>'
        );
      })
      .join('') +
    '</nav>'
  );
}

/** Free and fitted pieces as small blocks (solid = free, striped = fitted or reserved). */
function partPieces(p: InventoryPart) {
  const free = Math.max(0, available(p)),
    used = Math.max(0, p.quantity - available(p)),
    blocks =
      free + used <= 16
        ? '<span class="part-pips" aria-hidden="true">' + '<i></i>'.repeat(free) + '<i class="u"></i>'.repeat(used) + '</span>'
        : // The page allows no style attributes: the share free is drawn in tenths.
          '<span class="part-pipbar pip-' + Math.round((free / (free + used)) * 10) + '" aria-hidden="true"><i></i></span>',
    flag = free <= 0 ? 'None free' : free === 1 && p.quantity > 1 ? 'Last one' : '';
  return (
    '<div class="part-pieces">' +
    blocks +
    '<small><b class="mono">' +
    free +
    '</b> available · <b class="mono">' +
    used +
    '</b> fitted / reserved</small>' +
    (flag ? '<span class="part-flag">' + flag + '</span>' : '') +
    '</div>'
  );
}

/** The open drawer's tray: a compartment per part type, a bag per part. */
function partTray(list: InventoryPart[], searching: boolean) {
  const figures = partCategory && !searching ? partGroupFigures(partCategory).types : [],
    byType = new Map(figures.map(t => [t.type, t])),
    present = [...new Set(list.map(p => (p.partType as string) || ''))],
    order =
      partCategory && !searching ? partCabinetTypes(partCategory, present).filter(t => present.includes(t)) : present;
  if (present.includes('') && !order.includes('')) order.push('');
  const bag = (p: InventoryPart) => {
    const free = available(p),
      flag = free <= 0 ? 'None free' : free === 1 && p.quantity > 1 ? 'Last one' : '';
    return (
      '<button type="button" class="cab-bag part-select-row ' +
      (p.id === partId ? 'selected' : '') +
      '" data-action="select-part" data-id="' +
      esc(p.id) +
      '" aria-pressed="' +
      (p.id === partId) +
      '">' +
      itemVisual(p) +
      '<strong>' +
      esc(p.name) +
      '</strong>' +
      (p.reference ? '<span class="cab-ref mono">' + esc(p.reference) + '</span>' : '') +
      (searching && p.category ? '<span class="cab-where">' + esc(p.category) + '</span>' : '') +
      '<span class="cab-count"><b class="mono">' +
      free +
      '</b> free of <b class="mono">' +
      p.quantity +
      '</b>' +
      (p.location ? ' · ' + esc(p.location) : '') +
      '</span>' +
      (flag ? '<span class="part-flag">' + flag + '</span>' : '') +
      '</button>'
    );
  };
  const comps = order
    .map(type => {
      const bags = list.filter(p => ((p.partType as string) || '') === type),
        f = byType.get(type),
        records = f?.count ?? bags.length,
        free = f?.available ?? bags.reduce((n, p) => n + available(p), 0),
        qty = f?.quantity ?? bags.reduce((n, p) => n + p.quantity, 0),
        only = !!type && partTypeFilter === type;
      return (
        '<section class="cab-comp-open' +
        (only ? ' only' : '') +
        '"><div class="cab-comp-head">' +
        (type
          ? '<button type="button" class="cab-comp-name" data-action="part-type-only" data-id="' +
            esc(type) +
            '" title="' +
            (only ? 'Show every compartment' : 'Show only this compartment') +
            '">' +
            esc(type) +
            (only ? ' · showing only this ✕' : '') +
            '</button>'
          : '<span class="cab-comp-name">No part type</span>') +
        '<small><span class="mono">' +
        records +
        '</span> record' +
        (records === 1 ? '' : 's') +
        (stockScope === 'catalogue' ? '' : ' · <span class="mono">' + free + '</span> free of <span class="mono">' + qty + '</span>') +
        '</small></div><div class="cab-bags">' +
        bags.map(bag).join('') +
        '</div></section>'
      );
    })
    .join('');
  const empties =
    partCategory && !searching && !partTypeFilter
      ? partCabinetTypes(partCategory).filter(t => !present.includes(t) && !byType.get(t)?.count)
      : [];
  return (
    '<div class="cab-tray">' +
    comps +
    (empties.length
      ? '<div class="cab-empties"><span class="pg-eye">Empty compartments</span>' +
        empties.map(t => '<span>' + esc(t) + '</span>').join('') +
        btn(icon('plus') + ' Add parts to this drawer', 'add-part', 'small ghost') +
        '</div>'
      : '') +
    '</div>'
  );
}
